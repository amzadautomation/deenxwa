"""
Meta WhatsApp webhook processor.

Trigger priority (strict — only ONE fires per message):
  1. Active FlowSession  → resume flow
  2. Flow keyword_trigger match → start flow
  3. ChatbotRule match → rule reply / rule-linked flow
  4. No match → ignore silently

Interactive messages (button click, list select) are parsed into
plain text so they pass through the same flow resume logic.
"""
import hashlib
import hmac
import uuid
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.models.contact import Contact
from app.repositories.contact_repository import ContactRepository
from app.repositories.whatsapp_repository import WhatsAppRepository

logger = get_logger(__name__)


def verify_webhook_signature(request_body: bytes, signature_header: str) -> bool:
    if not settings.META_APP_SECRET:
        # Without the app secret the signature can't be checked. Allowed
        # for local development only — production must set META_APP_SECRET.
        if settings.is_production:
            logger.error("webhook_rejected_no_app_secret")
            return False
        return True
    expected = "sha256=" + hmac.new(
        settings.META_APP_SECRET.encode(), request_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature_header or "")


async def handle_inbound(db: AsyncSession, payload: dict[str, Any]) -> None:
    from app.services.conversation_service import create_inbound_message

    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            value           = change.get("value", {})
            field           = change.get("field") or "messages"
            from app.services import coexistence_service
            if field in coexistence_service.COEX_FIELDS:
                # Coexistence: phone-app replies, past chats, phone contacts.
                pid = (value.get("metadata") or {}).get("phone_number_id")
                wa_repo = WhatsAppRepository(db)
                account = await wa_repo.get_by_phone_number_id(pid) if pid else None
                if account is None and entry.get("id"):
                    accounts = await wa_repo.list_by_waba(entry.get("id"))
                    account = accounts[0] if accounts else None
                if account is None:
                    logger.warning("coexistence_unknown_account", field=field)
                else:
                    await coexistence_service.handle(db, account, field, value)
                continue
            if field != "messages":
                # Template status/quality, number quality, limits, bans,
                # app removed — keyed by WABA ID (entry.id), not a phone.
                from app.services import meta_account_events
                await meta_account_events.handle_event(db, entry.get("id"), field, value)
                continue
            phone_number_id = value.get("metadata", {}).get("phone_number_id")
            if not phone_number_id:
                continue

            wa_repo = WhatsAppRepository(db)
            account = await wa_repo.get_by_phone_number_id(phone_number_id)
            if account is None:
                logger.warning("webhook_unknown_pid", pid=phone_number_id)
                continue

            workspace_id = account.workspace_id
            contact_repo = ContactRepository(db)

            for msg in value.get("messages", []):
                wamid      = msg.get("id", "")
                from_phone = msg.get("from", "")
                msg_type   = msg.get("type", "text")
                profile_name = (value.get("contacts") or [{}])[0].get("profile", {}).get("name")

                # Upsert contact
                contact = await contact_repo.get_by_phone(workspace_id, from_phone)
                if contact is None:
                    contact = Contact(
                        workspace_id=workspace_id,
                        phone=from_phone,
                        name=profile_name,
                        source="inbound",
                    )
                    db.add(contact)
                    await db.flush()
                elif not contact.name and profile_name:
                    contact.name = profile_name

                # Reactions are attached to the message they react to —
                # they are not separate chat bubbles.
                if msg_type == "reaction":
                    await _handle_reaction(db, workspace_id, msg.get("reaction") or {})
                    continue

                # Meta re-sends a webhook it thinks we missed: handle each
                # message once, or the bot would answer it twice.
                from app.repositories.conversation_repository import MessageRepository
                if wamid and await MessageRepository(db).get_by_wamid(wamid) is not None:
                    logger.info("webhook_duplicate_skipped", wamid=wamid)
                    continue

                content, media_url, mime, extra, msg_type = _parse_inbound(msg, msg_type)
                replied_to = (msg.get("context") or {}).get("id")

                # Opt-out / opt-in keywords (WhatsApp policy: honour STOP)
                keyword = (content or "").strip().upper()
                if msg_type == "text" and keyword in OPT_OUT_WORDS and contact.opted_in:
                    contact.opted_in = False
                    contact.opted_out_at = _utcnow()
                elif msg_type == "text" and keyword in OPT_IN_WORDS and not contact.opted_in:
                    contact.opted_in = True
                    contact.opted_out_at = None

                conv, _ = await create_inbound_message(
                    db=db,
                    workspace_id=workspace_id,
                    contact=contact,
                    wamid=wamid,
                    content=content,
                    message_type=msg_type,
                    media_url=media_url,
                    media_mime_type=mime,
                    payload=extra,
                    replied_to_wamid=replied_to,
                    account=account,
                )

                # Bot trigger — only in bot mode, never for blocked contacts
                if msg_type == "text" and content and conv.handling == "bot" and not contact.is_blocked:
                    await _trigger_bot_response(
                        db, workspace_id, contact, content, account, conv.id,
                        inbound_wamid=wamid,
                    )
                elif (
                    msg_type in ("image", "video", "audio", "document", "location")
                    and conv.handling == "bot" and not contact.is_blocked
                ):
                    # Files / locations only continue a flow that is waiting
                    # for an answer (e.g. an "Ask File" step) — they never
                    # start a new flow or an AI reply.
                    await _trigger_bot_response(
                        db, workspace_id, contact, content or media_url or msg_type,
                        account, conv.id, reply_type=msg_type, resume_only=True,
                        inbound_wamid=wamid,
                    )

            # Status updates
            for status_update in value.get("statuses", []):
                await _handle_status_update(db, workspace_id, status_update)


OPT_OUT_WORDS = {"STOP", "UNSUBSCRIBE", "STOP ALL", "OPT OUT", "OPTOUT"}
OPT_IN_WORDS = {"START", "SUBSCRIBE", "UNSTOP", "OPT IN", "OPTIN"}


def _utcnow():
    from datetime import datetime, timezone
    return datetime.now(timezone.utc)


def _parse_inbound(msg: dict, msg_type: str) -> tuple[str, str | None, str | None, dict, str]:
    """Normalise every inbound WhatsApp message type into
    (content, media_ref, mime_type, extra_payload, message_type)."""
    content, media_url, mime, extra = "", None, None, {}

    if msg_type == "text":
        content = msg.get("text", {}).get("body", "")
    elif msg_type == "interactive":
        interactive = msg.get("interactive", {})
        reply = interactive.get("button_reply") or interactive.get("list_reply") or {}
        content = reply.get("title", "")
        extra = {"reply_id": reply.get("id"), "interactive_type": interactive.get("type")}
        msg_type = "text"
    elif msg_type == "button":   # quick-reply button on a template
        content = msg.get("button", {}).get("text", "")
        extra = {"payload": msg.get("button", {}).get("payload")}
        msg_type = "text"
    elif msg_type in ("image", "audio", "video", "document", "sticker"):
        media = msg.get(msg_type, {})
        media_url = media.get("link") or media.get("id", "")
        mime = media.get("mime_type")
        content = media.get("caption", "")
        if msg_type == "document":
            extra = {"filename": media.get("filename")}
        if msg_type == "audio":
            extra = {"voice": bool(media.get("voice"))}
        if msg_type == "sticker":
            msg_type = "image"
            extra = {"sticker": True}
    elif msg_type == "location":
        loc = msg.get("location", {})
        extra = {"location": {k: loc.get(k) for k in ("latitude", "longitude", "name", "address") if loc.get(k) is not None}}
        content = "📍 " + (loc.get("name") or loc.get("address") or f"{loc.get('latitude')}, {loc.get('longitude')}")
    elif msg_type == "contacts":
        cards = []
        for c in msg.get("contacts", []):
            phones = [p.get("phone") for p in c.get("phones", []) if p.get("phone")]
            cards.append({"name": (c.get("name") or {}).get("formatted_name", ""), "phone": phones[0] if phones else ""})
        extra = {"contact_cards": cards}
        content = "👤 " + ", ".join(c["name"] for c in cards if c["name"])
        msg_type = "contact"
    else:
        content = "[This message type isn't supported in the inbox yet]"
        extra = {"unsupported_type": msg_type}
        msg_type = "unsupported"

    return content, media_url, mime, extra, msg_type


async def _handle_reaction(db: AsyncSession, workspace_id: uuid.UUID, reaction: dict) -> None:
    from app.models.messaging import Message
    from app.services.conversation_service import msg_json
    from app.websocket.manager import manager

    target_wamid = reaction.get("message_id")
    if not target_wamid:
        return
    res = await db.execute(select(Message).where(
        Message.wamid == target_wamid, Message.workspace_id == workspace_id))
    target = res.scalar_one_or_none()
    if target is None:
        return
    reactions = dict((target.payload or {}).get("reactions") or {})
    emoji = reaction.get("emoji") or ""
    if emoji:
        reactions["customer"] = emoji
    else:
        reactions.pop("customer", None)
    target.payload = {**(target.payload or {}), "reactions": reactions}
    await db.flush()
    await db.commit()
    await manager.broadcast(str(workspace_id), "message_updated",
                            {"conversation_id": str(target.conversation_id), "message": msg_json(target)})


async def _trigger_bot_response(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    contact: Contact,
    message_text: str,
    account,
    conversation_id: uuid.UUID,
    reply_type: str = "text",
    resume_only: bool = False,
    inbound_wamid: str | None = None,
) -> None:
    """Strict priority — only ONE branch fires then returns."""
    from app.repositories.chatbot_repository import (
        ChatbotFlowRepository,
        FlowSessionRepository,
    )
    from app.services import chatbot_service, flow_engine
    from app.services.whatsapp_service import get_decrypted_token

    try:
        token = get_decrypted_token(account)
    except HTTPException:
        logger.warning("no_wa_token", workspace=str(workspace_id))
        return

    # ✅ Pass db context so flow_engine can save interactive messages to DB
    ctx = {
        "token": token,
        "phone_number_id": account.phone_number_id,
        "to": contact.phone,
        "db": db,
        "workspace_id": workspace_id,
        "conversation_id": conversation_id,
        "contact_id": contact.id,
        "reply_type": reply_type,
    }

    async def typing() -> None:
        # Blue ticks + "typing…" on the customer's phone, before any bot
        # reply (flow, rule or AI). Meta clears it when the reply lands.
        if inbound_wamid:
            await _send_typing(token, account.phone_number_id, inbound_wamid)

    # PRIORITY 1: Active FlowSession → resume
    session_repo   = FlowSessionRepository(db)
    active_session = await session_repo.get_active(workspace_id, contact.id)

    if active_session is not None:
        flow_repo = ChatbotFlowRepository(db)
        flow      = await flow_repo.get_by_id(active_session.flow_id)
        # The flow the customer started in; a Go To Flow may have moved the
        # session into a sub-flow that is kept off on purpose.
        root = flow
        root_id = str((active_session.variables or {}).get("__root_flow__") or "")
        if flow is not None and root_id and root_id != str(flow.id):
            try:
                root = await flow_repo.get_by_id(uuid.UUID(root_id))
            except ValueError:
                root = flow
        if flow is None or root is None or not root.is_active:
            # The flow was turned off (or deleted) while this customer was in
            # the middle of it: end their session and carry on with the next
            # priorities (other flows, rules, AI) as if there was none.
            active_session.status = "completed"
            await db.flush()
            logger.info("flow_session_stopped_flow_off", flow_id=str(active_session.flow_id))
            flow = None
        if flow is not None:
            await typing()
            messages = await flow_engine.resume_flow_session(
                db=db,
                workspace_id=workspace_id,
                flow=flow,
                session=active_session,
                contact=contact,
                user_reply=message_text,
                ctx=ctx,
            )
            logger.info("flow_resumed",
                flow_id=str(flow.id), messages=len(messages))
            await _save_and_broadcast(
                db, workspace_id, contact, conversation_id, messages, ctx
            )
            return

    if resume_only:
        return

    # PRIORITY 2: Flow keyword_trigger match
    matched_flow = await chatbot_service.match_flow_trigger(
        db, workspace_id, message_text
    )
    if matched_flow is not None:
        await typing()
        messages = await flow_engine.start_flow_session(
            db=db,
            workspace_id=workspace_id,
            flow=matched_flow,
            contact=contact,
            trigger_data={"message": message_text},
            ctx=ctx,
        )
        logger.info("flow_started",
            flow_id=str(matched_flow.id), messages=len(messages))
        await _save_and_broadcast(
            db, workspace_id, contact, conversation_id, messages, ctx
        )
        return

    # PRIORITY 3: ChatbotRule match
    rule = await chatbot_service.match_message(db, workspace_id, message_text)
    if rule is not None:
        await typing()
        messages: list[str] = []
        if rule.flow_id is not None:
            flow_repo = ChatbotFlowRepository(db)
            flow      = await flow_repo.get_by_id(rule.flow_id)
            if flow is not None and flow.is_active:
                messages = await flow_engine.start_flow_session(
                    db=db,
                    workspace_id=workspace_id,
                    flow=flow,
                    contact=contact,
                    trigger_data={"message": message_text},
                    ctx=ctx,
                )
        elif rule.reply_text:
            messages = [rule.reply_text]

        if messages:
            await _save_and_broadcast(
                db, workspace_id, contact, conversation_id, messages, ctx
            )
        return

    # PRIORITY 4: AI reply (AI Hub — configured provider/model/prompt)
    from app.services import llm_service

    # "typing…" + blue ticks while the model thinks (a few seconds).
    await typing()

    ai_text = await llm_service.generate_ai_reply(
        db, workspace_id, conversation_id, message_text,
        contact_id=contact.id, ctx=ctx,
    )
    if ai_text:
        await _save_and_broadcast(
            db, workspace_id, contact, conversation_id,
            llm_service.split_for_whatsapp(ai_text), ctx,
        )
        logger.info("ai_reply_sent", chars=len(ai_text))
        return

    logger.debug("no_bot_match", msg=message_text[:40])


async def _send_typing(token: str, phone_number_id: str, wamid: str) -> None:
    """Blue ticks + "typing…" on the customer's phone. Best effort."""
    from app.services.whatsapp_service import mark_read
    await mark_read(token, phone_number_id, wamid, typing=True)


async def _save_and_broadcast(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    contact: Contact,
    conversation_id: uuid.UUID,
    messages: list[str],
    ctx: dict,
) -> None:
    """Save plain text bot messages to DB and broadcast to Inbox.
    Interactive messages (buttons/lists/images) are already sent+saved
    by flow_engine node handlers via _save_bot_message_to_db().
    """
    from datetime import datetime, timezone
    from app.models.messaging import Message
    from app.repositories.conversation_repository import ConversationRepository
    from app.services.conversation_service import send_whatsapp_text
    from app.websocket.manager import manager

    now = datetime.now(timezone.utc)
    last_text = None

    for reply_text in (messages or []):
        if not reply_text or not reply_text.strip():
            continue

        send_status = "sent"
        try:
            wamid = await send_whatsapp_text(
                token=ctx["token"],
                phone_number_id=ctx["phone_number_id"],
                to=ctx["to"],
                text=reply_text,
            )
        except Exception as e:
            logger.error("bot_send_failed", error=str(e)[:300])
            wamid = f"bot_{uuid.uuid4().hex}"
            send_status = "failed"

        bot_msg = Message(
            workspace_id=workspace_id,
            conversation_id=conversation_id,
            contact_id=contact.id,
            wamid=wamid,
            direction="outbound",
            message_type="text",
            content=reply_text,
            status=send_status,
            sent_by_id=None,
        )
        db.add(bot_msg)
        last_text = reply_text

    if last_text:
        conv_repo = ConversationRepository(db)
        conv      = await conv_repo.get_by_id(conversation_id)
        if conv:
            conv.last_message_at      = now
            conv.last_outbound_at     = now
            conv.last_message_preview = last_text[:255]

    await db.flush()
    await db.commit()

    await manager.broadcast(
        str(workspace_id),
        "new_message",
        {
            "conversation_id": str(conversation_id),
            "direction": "outbound",
            "bot": True,
        },
    )


async def _handle_status_update(
    db: AsyncSession, workspace_id: uuid.UUID, status_update: dict
) -> None:
    from datetime import datetime, timezone
    from app.repositories.conversation_repository import MessageRepository
    from app.websocket.manager import manager

    wamid      = status_update.get("id")
    new_status = status_update.get("status")
    if not wamid or not new_status:
        return

    now = datetime.now(timezone.utc)

    # ── 1. Inbox messages table ──
    msg_repo = MessageRepository(db)
    msg      = await msg_repo.get_by_wamid(wamid)
    if msg is not None:
        rank = {"sending": 0, "sent": 1, "delivered": 2, "read": 3}
        if new_status == "failed":
            msg.status = "failed"
            errs = status_update.get("errors") or []
            if errs:
                from app.services.conversation_service import _friendly_error
                e0 = errs[0]
                code = str(e0.get("code", "")) or None
                detail = (e0.get("error_data") or {}).get("details") or e0.get("message") or e0.get("title") or ""
                msg.error_code = code
                msg.error_message = _friendly_error(code, detail)[:500]
        elif new_status in rank and msg.status != "failed" and rank[new_status] > rank.get(msg.status, 0):
            # webhooks can arrive out of order — never downgrade read → delivered
            msg.status = new_status
            if new_status in ("delivered", "read") and msg.delivered_at is None:
                msg.delivered_at = now
            if new_status == "read":
                msg.read_at = now

        await db.flush()
        await db.commit()
        # Push to Inbox instantly — ticks / failure reason update live.
        await manager.broadcast(
            str(workspace_id),
            "message_status_update",
            {"conversation_id": str(msg.conversation_id), "message_id": str(msg.id), "status": msg.status,
             "error_code": msg.error_code, "error_message": msg.error_message},
        )

    # ── 2. Campaign recipients (wamid stored in variables JSONB) ──
    from app.models.campaign import Campaign, CampaignRecipient

    rec_res = await db.execute(
        select(CampaignRecipient, Campaign)
        .join(Campaign, Campaign.id == CampaignRecipient.campaign_id)
        .where(
            Campaign.workspace_id == workspace_id,
            CampaignRecipient.variables["_wamid"].astext == wamid,
        )
    )
    row = rec_res.first()
    if row is not None:
        recipient, campaign = row
        prev = recipient.status
        changed = False
        if new_status == "delivered" and prev in ("sent", "pending"):
            recipient.status = "delivered"
            campaign.delivered_count += 1
            changed = True
        elif new_status == "read" and prev in ("sent", "delivered", "pending"):
            if prev != "delivered":
                campaign.delivered_count += 1
            recipient.status = "read"
            campaign.read_count += 1
            changed = True
        elif new_status == "failed" and prev != "failed":
            recipient.status = "failed"
            campaign.failed_count += 1
            errs = status_update.get("errors") or []
            if errs:
                e0 = errs[0]
                detail = (e0.get("error_data") or {}).get("details") or e0.get("message") or e0.get("title") or ""
                recipient.error_message = f"[{e0.get('code','')}] {detail}"[:500]
            changed = True

        if changed:
            await db.flush()
            # Push updated counters straight to the Campaigns page —
            # this is what replaces the 4-5s polling loop.
            await manager.broadcast(
                str(workspace_id),
                "campaign_recipient_update",
                {
                    "campaign_id": str(campaign.id),
                    "recipient_id": str(recipient.id),
                    "status": recipient.status,
                    "error_message": recipient.error_message,
                    "total_count": campaign.total_count,
                    "sent_count": campaign.sent_count,
                    "delivered_count": campaign.delivered_count,
                    "read_count": campaign.read_count,
                    "failed_count": campaign.failed_count,
                },
            )

    await db.flush()