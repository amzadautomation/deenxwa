"""
Shared Inbox service.

Everything the Inbox does goes through here: listing/filtering
conversations, sending every WhatsApp message type, notes, reactions,
assignment, priority, snooze, close/reopen, timeline events, SLA stats,
auto-assignment and per-workspace inbox settings.

Real-time: after every change the session is committed first and then
the full, serialized object is broadcast over the workspace WebSocket,
so open browsers update instantly without re-fetching.
"""
import re
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.models.contact import Contact
from app.models.identity import User, Workspace, WorkspaceMember
from app.models.messaging import Conversation, ConversationEvent, Message
from app.models.whatsapp import WhatsAppAccount
from app.repositories.conversation_repository import (
    ConversationRepository,
    MessageRepository,
    view_condition,
)
from app.repositories.whatsapp_repository import WhatsAppRepository
from app.schemas.conversation import (
    ConversationResponse,
    InboxSettings,
    MessageResponse,
    SendMessageRequest,
    UpdateConversationRequest,
)
from app.services.whatsapp_service import get_decrypted_token
from app.websocket.manager import manager

logger = get_logger(__name__)

SESSION_WINDOW = timedelta(hours=24)

# WhatsApp Cloud API media rules (type → allowed MIME types, max bytes)
MEDIA_RULES: dict[str, tuple[set[str], int]] = {
    "image": ({"image/jpeg", "image/png"}, 5 * 1024 * 1024),
    "video": ({"video/mp4", "video/3gpp"}, 16 * 1024 * 1024),
    "audio": ({"audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"}, 16 * 1024 * 1024),
    "document": ({
        "application/pdf", "text/plain", "text/csv",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }, 100 * 1024 * 1024),
}

STATUS_RANK = {"sending": 0, "queued": 0, "sent": 1, "delivered": 2, "read": 3}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def conv_json(conv: Conversation) -> dict:
    return ConversationResponse.model_validate(conv).model_dump(mode="json")


def msg_json(msg: Message) -> dict:
    return MessageResponse.model_validate(msg).model_dump(mode="json")


async def _reload(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> Conversation:
    """Fresh copy with contact + tags loaded (safe to serialize)."""
    from sqlalchemy.orm import selectinload
    res = await db.execute(
        select(Conversation)
        .options(selectinload(Conversation.contact).selectinload(Contact.tags))
        .where(Conversation.id == conversation_id, Conversation.workspace_id == workspace_id)
        .execution_options(populate_existing=True)
    )
    conv = res.scalar_one_or_none()
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return conv


async def _get_conv(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> Conversation:
    conv = await ConversationRepository(db).get_with_contact(conversation_id, workspace_id)
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return conv


def _event(db: AsyncSession, conv: Conversation, actor_id: uuid.UUID | None, event_type: str, **data) -> None:
    db.add(ConversationEvent(
        workspace_id=conv.workspace_id, conversation_id=conv.id,
        actor_id=actor_id, event_type=event_type, data=data,
    ))


async def _broadcast_conv(db: AsyncSession, conv: Conversation, event: str = "conversation_updated", **extra) -> None:
    await db.commit()
    fresh = await _reload(db, conv.workspace_id, conv.id)
    await manager.broadcast(
        str(conv.workspace_id), event,
        {"conversation_id": str(conv.id), "conversation": conv_json(fresh), **extra},
    )


def window_open(conv: Conversation) -> bool:
    """WhatsApp 24-hour customer-service window."""
    now = _now()
    if conv.session_expires_at and conv.session_expires_at > now:
        return True
    return bool(conv.last_inbound_at and conv.last_inbound_at + SESSION_WINDOW > now)


# ── Listing ────────────────────────────────────────────────────────────

async def list_conversations(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    status_filter: str | None = None,
    handling: str | None = None,
    page: int = 1,
    page_size: int = 30,
):
    return await ConversationRepository(db).list_by_workspace(
        workspace_id, status=status_filter, handling=handling, page=page, page_size=page_size,
    )


async def search_conversations(db: AsyncSession, workspace_id: uuid.UUID, **filters):
    return await ConversationRepository(db).search(workspace_id, **filters)


async def view_counts(db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID) -> dict[str, int]:
    return await ConversationRepository(db).view_counts(workspace_id, user_id)


async def get_conversation(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> Conversation:
    return await _get_conv(db, workspace_id, conversation_id)


async def get_messages(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    *,
    limit: int = 50,
    before: datetime | None = None,
) -> tuple[Conversation, list[Message], bool, int]:
    conv = await _get_conv(db, workspace_id, conversation_id)
    repo = MessageRepository(db)
    messages, has_more = await repo.latest(conversation_id, workspace_id, limit=limit, before=before)
    total = (await db.execute(
        select(func.count()).where(Message.conversation_id == conversation_id,
                                   Message.workspace_id == workspace_id)
    )).scalar_one()
    if conv.unread_count > 0 and before is None:
        conv.unread_count = 0
        await db.flush()
        await _broadcast_conv(db, conv)
        # An agent opened the chat: the customer sees blue ticks.
        await notify_customer(db, conv, typing=False, wait=False)
    return conv, messages, has_more, total


async def notify_customer(db: AsyncSession, conv: Conversation, *, typing: bool, wait: bool = True) -> None:
    """Blue ticks (and optionally "typing…") on the customer's latest
    message. Silently does nothing when it cannot apply: window closed,
    number not connected, no real inbound message yet."""
    import asyncio
    from app.services.whatsapp_service import mark_read

    if not window_open(conv):
        return
    wamid = (await db.execute(
        select(Message.wamid)
        .where(Message.conversation_id == conv.id, Message.workspace_id == conv.workspace_id,
               Message.direction == "inbound", Message.wamid.is_not(None))
        .order_by(Message.created_at.desc()).limit(1)
    )).scalar_one_or_none()
    if not wamid:
        return
    try:
        account = await _account_for(db, conv)
        token = get_decrypted_token(account)
    except HTTPException:
        return
    call = mark_read(token, account.phone_number_id, wamid, typing=typing)
    if wait:
        await call
    else:
        asyncio.create_task(call)


async def list_events(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID) -> list[ConversationEvent]:
    await _get_conv(db, workspace_id, conversation_id)
    res = await db.execute(
        select(ConversationEvent)
        .where(ConversationEvent.conversation_id == conversation_id,
               ConversationEvent.workspace_id == workspace_id)
        .order_by(ConversationEvent.created_at.asc())
        .limit(500)
    )
    return list(res.scalars().all())


# ── WhatsApp Graph API ─────────────────────────────────────────────────

class SendFailure(Exception):
    def __init__(self, code: str | None, message: str):
        self.code = code
        self.message = message
        super().__init__(message)


def _parse_graph_error(response: httpx.Response) -> SendFailure:
    code, message = str(response.status_code), response.text[:300]
    try:
        err = response.json().get("error", {})
        code = str(err.get("code") or code)
        details = (err.get("error_data") or {}).get("details")
        message = details or err.get("message") or message
    except Exception:
        pass
    return SendFailure(code, _friendly_error(code, message))


def _friendly_error(code: str | None, message: str) -> str:
    hints = {
        "131047": "More than 24 hours have passed since the customer last replied. Send an approved template instead.",
        "131026": "The message could not be delivered — the number may not be on WhatsApp or has an old app version.",
        "131051": "This message type is not supported by WhatsApp.",
        "131052": "WhatsApp could not download the media file.",
        "131053": "The media file could not be uploaded — check the file type and size.",
        "130429": "Sending too fast — Meta rate limit reached. Try again shortly.",
        "131056": "Too many messages to this customer in a short time. Wait a moment and retry.",
        "132000": "Template variables don't match the approved template.",
        "132001": "This template doesn't exist in this language or isn't approved.",
        "190": "The WhatsApp access token has expired. Reconnect WhatsApp in Settings.",
        "131031": "The WhatsApp Business account is locked or restricted by Meta.",
        "200": "Meta blocked API access for this token. Create a permanent System User token with the whatsapp_business_messaging and whatsapp_business_management permissions (and assign this WhatsApp account to that system user), then reconnect WhatsApp in Settings. Also check the Meta App Dashboard for restrictions.",
        "10": "The access token does not have permission to send from this number. Reconnect WhatsApp with a token that has whatsapp_business_messaging permission.",
        "100": "Meta rejected the request parameters — check the phone number ID, template name and language.",
        "131030": "This number is not in your Meta test recipient list. Add it in the Meta App Dashboard → WhatsApp → API Setup, or use a live (verified) number.",
        "131005": "Access denied by Meta — the token lacks permission for this WhatsApp account.",
        "131009": "One of the message values is invalid (check buttons, links or template variables).",
        "133010": "This phone number is not registered with the WhatsApp Cloud API yet. Complete number registration in Meta.",
        "368": "Meta temporarily blocked this account for a policy violation. Check WhatsApp Manager for details.",
    }
    return hints.get(code or "", message)


async def graph_send(token: str, phone_number_id: str, to: str, payload: dict) -> str:
    url = f"{settings.graph_api_base}/{phone_number_id}/messages"
    body = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": to, **payload}
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.post(url, json=body, headers={"Authorization": f"Bearer {token}"})
    except httpx.HTTPError as e:
        raise SendFailure("network", f"Could not reach WhatsApp: {str(e)[:120]}")
    if response.status_code != 200:
        logger.warning("graph_send_failed", status=response.status_code, body=response.text[:300])
        raise _parse_graph_error(response)
    return response.json().get("messages", [{}])[0].get("id", "")


async def _account_for(db: AsyncSession, conv: Conversation) -> WhatsAppAccount:
    account = None
    if conv.whatsapp_account_id:
        account = await db.get(WhatsAppAccount, conv.whatsapp_account_id)
        if account is not None and account.workspace_id != conv.workspace_id:
            account = None
    if account is None:
        account = await WhatsAppRepository(db).get_by_workspace(conv.workspace_id)
    if account is None or account.status != "live":
        raise HTTPException(status_code=400, detail="WhatsApp number is not connected. Connect it in Settings → WhatsApp.")
    return account


# ── Sending ────────────────────────────────────────────────────────────

def _fmt_price(paise: int, currency: str) -> str:
    amount = paise / 100
    symbol = "₹" if currency.upper() == "INR" else f"{currency.upper()} "
    return f"{symbol}{amount:,.2f}".replace(".00", "")


async def _build_outbound(
    db: AsyncSession, conv: Conversation, req: SendMessageRequest
) -> tuple[dict, str, str, dict, uuid.UUID | None]:
    """Returns (graph payload, message_type, preview text, extra payload, template_id)."""
    t = req.message_type
    text = (req.content or "").strip()
    extra: dict = {}

    if t == "text":
        if not text:
            raise HTTPException(status_code=422, detail="Type a message first.")
        return {"type": "text", "text": {"body": text, "preview_url": True}}, "text", text, extra, None

    if t in ("image", "video", "audio", "document"):
        if not req.media_id:
            raise HTTPException(status_code=422, detail="Attach a file first.")
        media: dict = {"id": req.media_id}
        if text and t != "audio":
            media["caption"] = text[:1024]
        if t == "document":
            media["filename"] = req.filename or "document"
        extra = {"filename": req.filename, "media_id": req.media_id}
        preview = text or {"image": "📷 Photo", "video": "🎥 Video", "audio": "🎵 Audio",
                           "document": f"📄 {req.filename or 'Document'}"}[t]
        return {"type": t, t: media}, t, preview, extra, None

    if t == "template":
        from app.models.template import Template
        if not req.template_id:
            raise HTTPException(status_code=422, detail="Choose a template.")
        tpl = await db.get(Template, req.template_id)
        if tpl is None or tpl.workspace_id != conv.workspace_id:
            raise HTTPException(status_code=404, detail="Template not found.")
        if tpl.status != "approved":
            raise HTTPException(status_code=422, detail="Only templates approved by Meta can be sent.")
        if conv.contact.opted_in is False:
            raise HTTPException(status_code=422, detail="This customer opted out of messages. Templates can't be sent to them.")
        variables = {k: req.template_variables[k] for k in sorted(req.template_variables, key=lambda k: int(k) if k.isdigit() else 99)}
        needed = sorted(set(re.findall(r"\{\{(\d+)\}\}", tpl.body_text or "")), key=int)
        missing = [n for n in needed if not str(variables.get(n, "")).strip()]
        if missing:
            raise HTTPException(status_code=422, detail=f"Fill in template variable(s): {', '.join('{{' + m + '}}' for m in missing)}")
        components: list[dict] = []
        if tpl.header_type in ("image", "video", "document"):
            if not tpl.header_media_id:
                raise HTTPException(status_code=422, detail="This template's media header has no file on record — recreate it in Templates.")
            components.append({"type": "header", "parameters": [
                {"type": tpl.header_type, tpl.header_type: {"id": tpl.header_media_id}}]})
        if variables:
            components.append({"type": "body", "parameters": [
                {"type": "text", "text": str(variables[n])} for n in needed]})
        preview = tpl.body_text or tpl.name
        for k, v in variables.items():
            preview = preview.replace("{{" + k + "}}", str(v))
        extra = {"template_name": tpl.name, "language": tpl.language, "variables": variables,
                 "footer": tpl.footer_text}
        return ({"type": "template", "template": {"name": tpl.name, "language": {"code": tpl.language},
                                                   "components": components}},
                "template", preview, extra, tpl.id)

    if t == "buttons":
        labels = [b.strip() for b in req.buttons if b.strip()]
        if not text or not labels:
            raise HTTPException(status_code=422, detail="Buttons need a message and at least one button.")
        if any(len(b) > 20 for b in labels):
            raise HTTPException(status_code=422, detail="Button labels can be at most 20 characters.")
        if len(set(b.lower() for b in labels)) != len(labels):
            raise HTTPException(status_code=422, detail="Button labels must be different.")
        extra = {"buttons": labels}
        return ({"type": "interactive", "interactive": {
            "type": "button", "body": {"text": text[:1024]},
            "action": {"buttons": [{"type": "reply", "reply": {"id": f"btn_{i + 1}", "title": b}}
                                   for i, b in enumerate(labels)]}}},
                "buttons", text, extra, None)

    if t == "list":
        if not text or req.list_message is None:
            raise HTTPException(status_code=422, detail="List messages need a message and at least one option.")
        rows = [{"id": f"row_{i + 1}", "title": r.title, **({"description": r.description} if r.description else {})}
                for i, r in enumerate(req.list_message.rows)]
        extra = {"list": {"button": req.list_message.button, "rows": [r.model_dump() for r in req.list_message.rows]}}
        return ({"type": "interactive", "interactive": {
            "type": "list", "body": {"text": text[:1024]},
            "action": {"button": req.list_message.button, "sections": [{"title": "Options", "rows": rows}]}}},
                "list", text, extra, None)

    if t == "location":
        if req.location is None:
            raise HTTPException(status_code=422, detail="Enter a location.")
        loc = req.location.model_dump(exclude_none=True)
        extra = {"location": loc}
        label = loc.get("name") or loc.get("address") or f"{loc['latitude']}, {loc['longitude']}"
        return {"type": "location", "location": loc}, "location", f"📍 {label}", extra, None

    if t == "contact":
        if req.contact_card is None:
            raise HTTPException(status_code=422, detail="Enter the contact's name and phone.")
        c = req.contact_card
        extra = {"contact_card": c.model_dump()}
        return ({"type": "contacts", "contacts": [{
            "name": {"formatted_name": c.name, "first_name": c.name},
            "phones": [{"phone": c.phone, "type": "CELL"}]}]},
                "contact", f"👤 {c.name}", extra, None)

    if t == "product":
        from app.models.catalogue import Product
        if not req.product_id:
            raise HTTPException(status_code=422, detail="Choose a product.")
        p = await db.get(Product, req.product_id)
        if p is None or p.workspace_id != conv.workspace_id:
            raise HTTPException(status_code=404, detail="Product not found.")
        caption = f"*{p.name}*\n{_fmt_price(p.price, p.currency)}"
        if p.description:
            caption += f"\n\n{p.description[:700]}"
        if text:
            caption = f"{text}\n\n{caption}"
        extra = {"product_id": str(p.id), "product_name": p.name, "image_url": p.image_url}
        if p.image_url and p.image_url.startswith("https://"):
            return ({"type": "image", "image": {"link": p.image_url, "caption": caption[:1024]}},
                    "product", caption, extra, None)
        return {"type": "text", "text": {"body": caption}}, "product", caption, extra, None

    raise HTTPException(status_code=422, detail="Unsupported message type.")


async def send_message(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    req: SendMessageRequest,
    sent_by_id: uuid.UUID,
) -> Message:
    conv = await _get_conv(db, workspace_id, conversation_id)

    # Duplicate-send protection: the composer sends a unique id per
    # message; a double click / network retry returns the first result.
    if req.client_message_id:
        dup = (await db.execute(
            select(Message).where(Message.conversation_id == conv.id,
                                  Message.client_message_id == req.client_message_id)
        )).scalar_one_or_none()
        if dup is not None:
            return dup

    if conv.contact.is_blocked:
        raise HTTPException(status_code=422, detail="This contact is blocked. Unblock them to send messages.")
    if req.message_type != "template" and not window_open(conv):
        raise HTTPException(
            status_code=422,
            detail="The 24-hour reply window is closed. WhatsApp only allows an approved template until the customer replies.",
        )

    graph_payload, msg_type, preview, extra, template_id = await _build_outbound(db, conv, req)

    reply_to: Message | None = None
    if req.reply_to_message_id:
        reply_to = await db.get(Message, req.reply_to_message_id)
        if reply_to is None or reply_to.conversation_id != conv.id:
            raise HTTPException(status_code=404, detail="The message you're replying to was not found.")
        if reply_to.wamid and not reply_to.wamid.startswith(("bot_", "local_")):
            graph_payload["context"] = {"message_id": reply_to.wamid}

    account = await _account_for(db, conv)
    token = get_decrypted_token(account)

    msg = Message(
        workspace_id=workspace_id,
        conversation_id=conv.id,
        contact_id=conv.contact_id,
        direction="outbound",
        message_type=msg_type,
        content=preview,
        media_url=req.media_id if msg_type in ("image", "video", "audio", "document") else None,
        media_mime_type=req.media_mime_type,
        payload={**extra, "request": req.model_dump(mode="json", exclude_none=True)},
        status="sending",
        sent_by_id=sent_by_id,
        template_id=template_id,
        replied_to_wamid=reply_to.wamid if reply_to else None,
        client_message_id=req.client_message_id,
    )

    try:
        msg.wamid = await graph_send(token, account.phone_number_id, conv.contact.phone, graph_payload)
        msg.status = "sent"
    except SendFailure as e:
        msg.status = "failed"
        msg.error_code = e.code
        msg.error_message = e.message
        msg.wamid = None
    db.add(msg)

    now = _now()
    if msg.status == "sent":
        conv.last_message_at = now
        conv.last_message_preview = preview[:255]
        conv.last_outbound_at = now
        if conv.first_response_at is None:
            conv.first_response_at = now
        if conv.snoozed_until and conv.snoozed_until > now:
            conv.snoozed_until = None
        if conv.status == "resolved":
            conv.status = "open"
            conv.resolved_at = None
            _event(db, conv, sent_by_id, "reopened", reason="reply")
        if conv.handling != "intervened":
            conv.handling = "intervened"
        if conv.assigned_agent_id is None:
            conv.assigned_agent_id = sent_by_id
            _event(db, conv, sent_by_id, "assigned", to=str(sent_by_id), reason="replied")
    await db.flush()
    await db.commit()

    fresh = await _reload(db, workspace_id, conv.id)
    await manager.broadcast(str(workspace_id), "new_message", {
        "conversation_id": str(conv.id), "direction": "outbound",
        "message": msg_json(msg), "conversation": conv_json(fresh),
    })
    return msg


async def retry_message(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                        message_id: uuid.UUID, user_id: uuid.UUID) -> Message:
    msg = await db.get(Message, message_id)
    if msg is None or msg.conversation_id != conversation_id or msg.workspace_id != workspace_id:
        raise HTTPException(status_code=404, detail="Message not found.")
    if msg.status != "failed" or msg.direction != "outbound":
        raise HTTPException(status_code=422, detail="Only failed messages can be retried.")
    original = (msg.payload or {}).get("request")
    if not original:
        raise HTTPException(status_code=422, detail="This message can't be retried — send it again instead.")
    req = SendMessageRequest(**{**original, "client_message_id": None})
    new_msg = await send_message(db, workspace_id, conversation_id, req, user_id)
    if new_msg.status != "failed":
        await db.delete(msg)
        await db.commit()
        await manager.broadcast(str(workspace_id), "message_deleted",
                                {"conversation_id": str(conversation_id), "message_id": str(message_id)})
    return new_msg


async def react(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                message_id: uuid.UUID, emoji: str, user_id: uuid.UUID) -> Message:
    conv = await _get_conv(db, workspace_id, conversation_id)
    msg = await db.get(Message, message_id)
    if msg is None or msg.conversation_id != conv.id:
        raise HTTPException(status_code=404, detail="Message not found.")
    if not msg.wamid or msg.wamid.startswith(("bot_", "local_")):
        raise HTTPException(status_code=422, detail="Reactions can only be added to messages delivered through WhatsApp.")
    account = await _account_for(db, conv)
    try:
        await graph_send(get_decrypted_token(account), account.phone_number_id, conv.contact.phone,
                         {"type": "reaction", "reaction": {"message_id": msg.wamid, "emoji": emoji}})
    except SendFailure as e:
        raise HTTPException(status_code=502, detail=e.message)
    reactions = dict((msg.payload or {}).get("reactions") or {})
    if emoji:
        reactions["business"] = emoji
    else:
        reactions.pop("business", None)
    msg.payload = {**(msg.payload or {}), "reactions": reactions}
    await db.flush()
    await db.commit()
    await manager.broadcast(str(workspace_id), "message_updated",
                            {"conversation_id": str(conv.id), "message": msg_json(msg)})
    return msg


async def add_note(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                   content: str, mentions: list[uuid.UUID], author_id: uuid.UUID) -> Message:
    conv = await _get_conv(db, workspace_id, conversation_id)
    valid_mentions: list[str] = []
    if mentions:
        rows = await db.execute(select(WorkspaceMember.user_id).where(
            WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id.in_(mentions)))
        valid_mentions = [str(r[0]) for r in rows.all()]
    note = Message(
        workspace_id=workspace_id, conversation_id=conv.id, contact_id=conv.contact_id,
        direction="note", message_type="note", content=content.strip(),
        payload={"mentions": valid_mentions}, status="note", sent_by_id=author_id,
    )
    db.add(note)
    await db.flush()
    await db.commit()
    await manager.broadcast(str(workspace_id), "new_message", {
        "conversation_id": str(conv.id), "direction": "note", "message": msg_json(note),
    })
    if valid_mentions:
        author = await db.get(User, author_id)
        await manager.broadcast(str(workspace_id), "mention", {
            "conversation_id": str(conv.id), "user_ids": valid_mentions,
            "by": author.full_name if author else "A teammate",
            "contact": conv.contact.name or conv.contact.phone,
            "preview": content[:140],
        })
    return note


# ── Media ──────────────────────────────────────────────────────────────

def _kind_for(mime: str) -> str | None:
    for kind, (types, _) in MEDIA_RULES.items():
        if mime in types:
            return kind
    return None


async def upload_media(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                       file: UploadFile) -> dict:
    conv = await _get_conv(db, workspace_id, conversation_id)
    mime = (file.content_type or "").split(";")[0].strip().lower()
    kind = _kind_for(mime)
    if kind is None:
        raise HTTPException(
            status_code=422,
            detail="WhatsApp doesn't accept this file type. Use JPG/PNG images, MP4 video, MP3/AAC/OGG audio, or PDF/Office documents.",
        )
    limit = MEDIA_RULES[kind][1]
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=422, detail=f"File is too large. WhatsApp allows up to {limit // (1024 * 1024)} MB for {kind}s.")
    if not data:
        raise HTTPException(status_code=422, detail="The file is empty.")

    account = await _account_for(db, conv)
    token = get_decrypted_token(account)
    filename = (file.filename or f"file.{mime.split('/')[-1]}")[:240]
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                f"{settings.graph_api_base}/{account.phone_number_id}/media",
                data={"messaging_product": "whatsapp", "type": mime},
                files={"file": (filename, data, mime)},
                headers={"Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as e:
        raise HTTPException(status_code=502, detail=f"Could not reach WhatsApp: {str(e)[:120]}")
    if resp.status_code != 200 or not resp.json().get("id"):
        raise HTTPException(status_code=502, detail=_parse_graph_error(resp).message)
    return {"media_id": resp.json()["id"], "mime_type": mime, "filename": filename, "kind": kind, "size": len(data)}


async def fetch_media(db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
                      message_id: uuid.UUID) -> tuple[bytes, str]:
    conv = await _get_conv(db, workspace_id, conversation_id)
    msg = await db.get(Message, message_id)
    if msg is None or msg.conversation_id != conv.id or not msg.media_url:
        raise HTTPException(status_code=404, detail="Media not found.")
    account = await _account_for(db, conv)
    token = get_decrypted_token(account)
    headers = {"Authorization": f"Bearer {token}"}
    try:
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
            if msg.media_url.startswith("https://"):
                r = await client.get(msg.media_url)
                if r.status_code != 200:
                    raise HTTPException(status_code=404, detail="Media is no longer available.")
                return r.content, msg.media_mime_type or r.headers.get("content-type", "application/octet-stream")
            meta = await client.get(f"{settings.graph_api_base}/{msg.media_url}", headers=headers)
            if meta.status_code != 200:
                raise HTTPException(status_code=404, detail="WhatsApp no longer has this file (media expires after 30 days).")
            info = meta.json()
            r = await client.get(info["url"], headers=headers)
            if r.status_code != 200:
                raise HTTPException(status_code=404, detail="Media download failed.")
            return r.content, info.get("mime_type") or msg.media_mime_type or "application/octet-stream"
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Could not reach WhatsApp to load this file.")


# ── Conversation updates ───────────────────────────────────────────────

async def _ensure_member(db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID) -> None:
    ok = (await db.execute(select(WorkspaceMember.id).where(
        WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id))).first()
    if not ok:
        raise HTTPException(status_code=422, detail="That person is not a member of this workspace.")


async def _apply_update(db: AsyncSession, conv: Conversation, payload: UpdateConversationRequest,
                        actor_id: uuid.UUID | None) -> None:
    sent = payload.model_fields_set
    now = _now()

    if "assigned_agent_id" in sent or payload.clear_agent:
        new_agent = None if payload.clear_agent else payload.assigned_agent_id
        if new_agent is not None:
            await _ensure_member(db, conv.workspace_id, new_agent)
        if new_agent != conv.assigned_agent_id:
            prev = conv.assigned_agent_id
            conv.assigned_agent_id = new_agent
            if new_agent is None:
                _event(db, conv, actor_id, "unassigned", **({"from": str(prev)} if prev else {}))
            else:
                _event(db, conv, actor_id, "assigned", to=str(new_agent), **({"from": str(prev)} if prev else {}))

    if payload.handling is not None and payload.handling != conv.handling:
        _event(db, conv, actor_id, "handling", **{"from": conv.handling, "to": payload.handling})
        conv.handling = payload.handling

    if payload.status is not None and payload.status != conv.status:
        if payload.status == "resolved":
            conv.status = "resolved"
            conv.resolved_at = now
            conv.resolved_by_id = actor_id
            conv.snoozed_until = None
            conv.unread_count = 0
            conv.closing_note = payload.closing_note or None
            conv.resolution_category = payload.resolution_category or None
            _event(db, conv, actor_id, "resolved",
                   **({"category": conv.resolution_category} if conv.resolution_category else {}),
                   **({"note": conv.closing_note} if conv.closing_note else {}))
        else:
            other = await ConversationRepository(db).get_by_contact(conv.contact_id, conv.workspace_id)
            if other is not None and other.id != conv.id:
                raise HTTPException(status_code=409, detail="This customer already has another open conversation.")
            conv.status = "open"
            conv.resolved_at = None
            conv.resolved_by_id = None
            _event(db, conv, actor_id, "reopened")

    if payload.priority is not None and payload.priority != conv.priority:
        _event(db, conv, actor_id, "priority", **{"from": conv.priority, "to": payload.priority})
        conv.priority = payload.priority

    if payload.is_starred is not None and payload.is_starred != conv.is_starred:
        conv.is_starred = payload.is_starred

    if payload.is_archived is not None and payload.is_archived != conv.is_archived:
        conv.is_archived = payload.is_archived
        _event(db, conv, actor_id, "archived" if payload.is_archived else "unarchived")

    if "snoozed_until" in sent:
        until = payload.snoozed_until
        if until is not None:
            if until.tzinfo is None:
                until = until.replace(tzinfo=timezone.utc)
            if until <= now:
                raise HTTPException(status_code=422, detail="Pick a snooze time in the future.")
            conv.snoozed_until = until
            conv.snooze_note = payload.snooze_note
            _event(db, conv, actor_id, "snoozed", until=until.isoformat(),
                   **({"note": payload.snooze_note} if payload.snooze_note else {}))
        elif conv.snoozed_until is not None:
            conv.snoozed_until = None
            conv.snooze_note = None
            _event(db, conv, actor_id, "unsnoozed")

    if payload.collaborator_ids is not None:
        ids = list(dict.fromkeys(payload.collaborator_ids))
        for uid in ids:
            await _ensure_member(db, conv.workspace_id, uid)
        new = [str(u) for u in ids]
        old = list(conv.collaborator_ids or [])
        if set(new) != set(old):
            conv.collaborator_ids = new
            _event(db, conv, actor_id, "collaborators",
                   added=[u for u in new if u not in old], removed=[u for u in old if u not in new])


async def update_conversation(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    conversation_id: uuid.UUID,
    payload: UpdateConversationRequest,
    actor_id: uuid.UUID | None = None,
) -> Conversation:
    conv = await _get_conv(db, workspace_id, conversation_id)
    await _apply_update(db, conv, payload, actor_id)
    await db.flush()
    await _broadcast_conv(db, conv)
    return await _reload(db, workspace_id, conv.id)


async def bulk_update(db: AsyncSession, workspace_id: uuid.UUID, ids: list[uuid.UUID],
                      payload: UpdateConversationRequest, actor_id: uuid.UUID) -> int:
    res = await db.execute(select(Conversation).where(
        Conversation.workspace_id == workspace_id, Conversation.id.in_(ids)))
    convs = list(res.scalars().all())
    for conv in convs:
        try:
            await _apply_update(db, conv, payload, actor_id)
        except HTTPException as e:
            if e.status_code != 409:   # skip reopen conflicts, fail on real errors
                raise
    await db.flush()
    await db.commit()
    await manager.broadcast(str(workspace_id), "conversations_bulk_updated",
                            {"conversation_ids": [str(c.id) for c in convs]})
    return len(convs)


# ── Settings, saved views, availability ───────────────────────────────

def get_inbox_settings(workspace: Workspace) -> InboxSettings:
    raw = (workspace.settings or {}).get("inbox") or {}
    try:
        return InboxSettings(**raw)
    except Exception:
        return InboxSettings()


async def save_inbox_settings(db: AsyncSession, workspace: Workspace, new: InboxSettings) -> InboxSettings:
    current = dict(workspace.settings or {})
    inbox = dict(current.get("inbox") or {})
    inbox.update(new.model_dump(mode="json"))
    current["inbox"] = inbox
    workspace.settings = current
    await db.flush()
    return new


def get_saved_views(workspace: Workspace, user_id: uuid.UUID) -> list[dict]:
    return list(((workspace.settings or {}).get("inbox_views") or {}).get(str(user_id)) or [])


async def save_views(db: AsyncSession, workspace: Workspace, user_id: uuid.UUID, views: list[dict]) -> list[dict]:
    current = dict(workspace.settings or {})
    all_views = dict(current.get("inbox_views") or {})
    all_views[str(user_id)] = views
    current["inbox_views"] = all_views
    workspace.settings = current
    await db.flush()
    return views


async def set_availability(db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID, online: bool) -> bool:
    member = (await db.execute(select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id))).scalar_one_or_none()
    if member is None:
        raise HTTPException(status_code=404, detail="Membership not found.")
    member.is_online = online
    member.last_seen_at = _now()
    await db.flush()
    await db.commit()
    await manager.broadcast(str(workspace_id), "agent_availability", {"user_id": str(user_id), "online": online})
    return online


# ── Auto-assignment ───────────────────────────────────────────────────

async def auto_assign(db: AsyncSession, conv: Conversation) -> None:
    """Round-robin / least-busy assignment for brand-new conversations,
    configured in Inbox settings. Only members who can reply count."""
    from app.models.identity import Permission, Role
    workspace = await db.get(Workspace, conv.workspace_id)
    if workspace is None:
        return
    cfg = get_inbox_settings(workspace)
    if cfg.auto_assign == "off":
        return

    stmt = (
        select(WorkspaceMember.user_id)
        .join(Role, Role.id == WorkspaceMember.role_id)
        .join(Role.permissions)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == conv.workspace_id,
               Permission.code == "conversations.write",
               User.is_active.is_(True))
        .order_by(WorkspaceMember.created_at.asc())
    )
    if cfg.only_online:
        stmt = stmt.where(WorkspaceMember.is_online.is_(True))
    candidates = [r[0] for r in (await db.execute(stmt)).all()]
    if not candidates:
        return

    if cfg.auto_assign == "least_busy":
        counts = dict((await db.execute(
            select(Conversation.assigned_agent_id, func.count())
            .where(Conversation.workspace_id == conv.workspace_id, Conversation.status == "open",
                   Conversation.assigned_agent_id.in_(candidates))
            .group_by(Conversation.assigned_agent_id)
        )).all())
        chosen = min(candidates, key=lambda u: (counts.get(u, 0), candidates.index(u)))
    else:
        inbox = dict((workspace.settings or {}).get("inbox") or {})
        last = inbox.get("rr_last_user_id")
        ids = [str(c) for c in candidates]
        idx = (ids.index(last) + 1) % len(ids) if last in ids else 0
        chosen = candidates[idx]
        inbox["rr_last_user_id"] = str(chosen)
        workspace.settings = {**(workspace.settings or {}), "inbox": inbox}

    conv.assigned_agent_id = chosen
    _event(db, conv, None, "assigned", to=str(chosen), reason=cfg.auto_assign)


# ── Analytics ─────────────────────────────────────────────────────────

async def stats(db: AsyncSession, workspace: Workspace, days: int, user_id: uuid.UUID) -> dict:
    ws_id = workspace.id
    now = _now()
    start = now - timedelta(days=days)
    cfg = get_inbox_settings(workspace)
    sla = timedelta(minutes=cfg.sla_first_response_minutes)

    counts = await view_counts(db, ws_id, user_id)
    frt = func.greatest(0, func.extract("epoch", Conversation.first_response_at - Conversation.created_at))
    res_t = func.greatest(0, func.extract("epoch", Conversation.resolved_at - Conversation.created_at))

    row = (await db.execute(
        select(
            func.count().filter(Conversation.created_at >= start),
            func.avg(frt).filter(Conversation.created_at >= start, Conversation.first_response_at.is_not(None)),
            func.count().filter(Conversation.created_at >= start, Conversation.first_response_at.is_not(None)),
            func.count().filter(Conversation.created_at >= start, Conversation.first_response_at.is_not(None),
                                Conversation.first_response_at - Conversation.created_at <= sla),
            func.count().filter(Conversation.resolved_at >= start, Conversation.status == "resolved"),
            func.avg(res_t).filter(Conversation.resolved_at >= start, Conversation.status == "resolved"),
            func.count().filter(Conversation.resolved_at >= start, Conversation.status == "resolved",
                                Conversation.first_response_at.is_(None)),
        ).where(Conversation.workspace_id == ws_id)
    )).one()
    total, avg_frt, responded, within_sla, resolved, avg_res, bot_only = row

    overdue = (await db.execute(
        select(func.count()).select_from(Conversation)
        .join(Contact, Contact.id == Conversation.contact_id)
        .where(Conversation.workspace_id == ws_id, view_condition("unreplied", user_id),
               Conversation.last_inbound_at < now - sla)
    )).scalar_one()

    members = (await db.execute(
        select(WorkspaceMember.user_id, User.full_name, WorkspaceMember.is_online)
        .join(User, User.id == WorkspaceMember.user_id)
        .where(WorkspaceMember.workspace_id == ws_id)
    )).all()
    open_by = dict((await db.execute(
        select(Conversation.assigned_agent_id, func.count())
        .where(Conversation.workspace_id == ws_id, Conversation.status == "open",
               Conversation.assigned_agent_id.is_not(None))
        .group_by(Conversation.assigned_agent_id))).all())
    resolved_by = dict((await db.execute(
        select(Conversation.resolved_by_id, func.count())
        .where(Conversation.workspace_id == ws_id, Conversation.status == "resolved",
               Conversation.resolved_at >= start, Conversation.resolved_by_id.is_not(None))
        .group_by(Conversation.resolved_by_id))).all())
    replies_by = dict((await db.execute(
        select(Message.sent_by_id, func.count())
        .where(Message.workspace_id == ws_id, Message.direction == "outbound",
               Message.created_at >= start, Message.sent_by_id.is_not(None))
        .group_by(Message.sent_by_id))).all())
    frt_by = dict((await db.execute(
        select(Conversation.assigned_agent_id, func.avg(frt))
        .where(Conversation.workspace_id == ws_id, Conversation.created_at >= start,
               Conversation.first_response_at.is_not(None), Conversation.assigned_agent_id.is_not(None))
        .group_by(Conversation.assigned_agent_id))).all())

    sla_base = responded + overdue
    return {
        "days": days,
        "total_conversations": total,
        "open_conversations": counts.get("open", 0),
        "unassigned_conversations": counts.get("unassigned", 0),
        "unreplied_conversations": counts.get("unreplied", 0),
        "overdue_conversations": overdue,
        "resolved_conversations": resolved,
        "avg_first_response_seconds": float(avg_frt) if avg_frt is not None else None,
        "avg_resolution_seconds": float(avg_res) if avg_res is not None else None,
        "sla_target_minutes": cfg.sla_first_response_minutes,
        "sla_compliance_percent": round(within_sla * 100 / sla_base, 1) if sla_base else None,
        "bot_resolved_percent": round(bot_only * 100 / resolved, 1) if resolved else None,
        "agents": [
            {
                "user_id": uid, "full_name": name, "is_online": online,
                "open_assigned": open_by.get(uid, 0),
                "resolved": resolved_by.get(uid, 0),
                "replies": replies_by.get(uid, 0),
                "avg_first_response_seconds": float(frt_by[uid]) if frt_by.get(uid) is not None else None,
            }
            for uid, name, online in members
        ],
    }


# ── Inbound (webhook) ─────────────────────────────────────────────────

async def create_inbound_message(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    contact: Contact,
    wamid: str,
    content: str,
    message_type: str = "text",
    media_url: str | None = None,
    *,
    media_mime_type: str | None = None,
    payload: dict | None = None,
    replied_to_wamid: str | None = None,
    account: WhatsAppAccount | None = None,
) -> tuple[Conversation, Message]:
    conv_repo = ConversationRepository(db)
    msg_repo = MessageRepository(db)

    existing = await msg_repo.get_by_wamid(wamid)
    if existing:
        conv = await conv_repo.get_with_contact(existing.conversation_id, workspace_id)
        return conv, existing

    conv = await conv_repo.get_by_contact(contact.id, workspace_id)
    is_new = conv is None
    if conv is None:
        if account is None:
            account = await WhatsAppRepository(db).get_by_workspace(workspace_id)
        if account is None:
            raise HTTPException(status_code=400, detail="No WhatsApp account connected to this workspace.")
        conv = Conversation(
            workspace_id=workspace_id,
            contact_id=contact.id,
            whatsapp_account_id=account.id,
            status="open",
            handling="bot",
            collaborator_ids=[],
        )
        db.add(conv)
        await db.flush()

    now = _now()
    msg = Message(
        workspace_id=workspace_id,
        conversation_id=conv.id,
        contact_id=contact.id,
        wamid=wamid,
        direction="inbound",
        message_type=message_type,
        content=content,
        media_url=media_url,
        media_mime_type=media_mime_type,
        payload=payload or {},
        replied_to_wamid=replied_to_wamid,
        status="received",
    )
    db.add(msg)

    conv.last_message_at = now
    conv.last_message_preview = (content or _type_preview(message_type))[:255]
    conv.unread_count = (conv.unread_count or 0) + 1
    conv.session_expires_at = now + SESSION_WINDOW
    conv.last_inbound_at = now
    contact.last_message_at = now
    if conv.snoozed_until is not None:
        # the customer wrote back → the conversation wakes up
        conv.snoozed_until = None
        conv.snooze_note = None
        _event(db, conv, None, "unsnoozed", reason="customer_replied")

    if is_new:
        await auto_assign(db, conv)

    await db.flush()
    await db.commit()

    fresh = await _reload(db, workspace_id, conv.id)
    await manager.broadcast(str(workspace_id), "new_message", {
        "conversation_id": str(conv.id), "message_id": str(msg.id), "direction": "inbound",
        "message": msg_json(msg), "conversation": conv_json(fresh),
    })
    return fresh, msg


def _type_preview(message_type: str) -> str:
    return {"image": "📷 Photo", "video": "🎥 Video", "audio": "🎵 Audio", "document": "📄 Document",
            "sticker": "Sticker", "location": "📍 Location", "contacts": "👤 Contact"}.get(message_type, "Message")


# ── WhatsApp Cloud API helpers ────────────────────────────────────────

async def send_whatsapp_text(
    token: str, phone_number_id: str, to: str, text: str
) -> str:
    """Send plain text message. Returns wamid."""
    url = f"{settings.graph_api_base}/{phone_number_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "text",
        "text": {"body": text},
    }
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
        )
    if response.status_code != 200:
        logger.error("whatsapp_send_failed",
            status=response.status_code, body=response.text)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"WhatsApp API error: {response.text}",
        )
    data = response.json()
    return data.get("messages", [{}])[0].get("id", "")


async def upload_whatsapp_media(token: str, phone_number_id: str, file_bytes: bytes,
                                filename: str, mime: str = "application/pdf") -> str:
    """Upload a file to Meta's Media API; returns the media id."""
    upload_url = f"{settings.graph_api_base}/{phone_number_id}/media"
    async with httpx.AsyncClient(timeout=30) as client:
        upload_resp = await client.post(
            upload_url,
            data={"messaging_product": "whatsapp", "type": mime},
            files={"file": (filename, file_bytes, mime)},
            headers={"Authorization": f"Bearer {token}"},
        )
    if upload_resp.status_code != 200:
        logger.error("whatsapp_media_upload_failed", status=upload_resp.status_code, body=upload_resp.text)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Meta media upload failed: {upload_resp.text[:200]}")
    media_id = upload_resp.json().get("id")
    if not media_id:
        raise HTTPException(status_code=502, detail="Meta did not return a media id.")
    return media_id


async def send_whatsapp_document(
    token: str, phone_number_id: str, to: str,
    file_bytes: bytes, filename: str, caption: str | None = None,
) -> tuple[str, str]:
    """Sends a PDF: upload to Meta's Media API, then a document message
    that references it. Returns (wamid, media_id) so the caller can show
    the same file in the Inbox. Used by the AI PDF tools."""
    media_id = await upload_whatsapp_media(token, phone_number_id, file_bytes, filename)
    url = f"{settings.graph_api_base}/{phone_number_id}/messages"
    payload = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "document",
        "document": {"id": media_id, "filename": filename, **({"caption": caption} if caption else {})},
    }
    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(url, json=payload, headers={"Authorization": f"Bearer {token}"})
    if response.status_code != 200:
        logger.error("whatsapp_document_send_failed", status=response.status_code, body=response.text)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"WhatsApp API error: {response.text}")
    data = response.json()
    return data.get("messages", [{}])[0].get("id", ""), media_id


async def send_whatsapp_interactive_buttons(
    token: str,
    phone_number_id: str,
    to: str,
    body_text: str,
    buttons: list[str],
) -> str:
    """
    Send WhatsApp interactive reply buttons (clickable bubbles).
    Max 3 buttons, each title max 20 chars.
    Auto-fallback to numbered plain text if API rejects.
    """
    url = f"{settings.graph_api_base}/{phone_number_id}/messages"

    btn_list = [
        {
            "type": "reply",
            "reply": {
                "id": f"btn_{i + 1}",
                "title": label[:20]
            }
        }
        for i, label in enumerate(buttons[:3])
    ]

    payload = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "interactive",
        "interactive": {
            "type": "button",
            "body": {"text": body_text or "Please choose:"},
            "action": {"buttons": btn_list}
        }
    }

    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code != 200:
        logger.warning("interactive_buttons_fallback",
            status=response.status_code, body=response.text[:200])
        # Fallback to numbered plain text
        fallback = (body_text or "") + "\n\n" + "\n".join(
            f"{i + 1}. {b}" for i, b in enumerate(buttons)
        )
        return await send_whatsapp_text(token, phone_number_id, to, fallback)

    data = response.json()
    return data.get("messages", [{}])[0].get("id", "")


async def send_whatsapp_list_message(
    token: str,
    phone_number_id: str,
    to: str,
    header_text: str,
    body_text: str,
    button_label: str,
    sections: list[dict],
) -> str:
    """
    Send WhatsApp List Message (dropdown style).
    sections = [{"title": "Section", "rows": [{"id": "r1", "title": "Option"}]}]
    Auto-fallback to plain text if API rejects.
    """
    url = f"{settings.graph_api_base}/{phone_number_id}/messages"

    payload = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "interactive",
        "interactive": {
            "type": "list",
            "header": {"type": "text", "text": header_text[:60]},
            "body": {"text": body_text or " "},
            "action": {
                "button": (button_label or "Choose")[:20],
                "sections": sections
            }
        }
    }

    async with httpx.AsyncClient(timeout=15) as client:
        response = await client.post(
            url,
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
        )

    if response.status_code != 200:
        logger.warning("list_message_fallback",
            status=response.status_code, body=response.text[:200])
        rows_text = "\n".join(
            f"• {row.get('title', '')}"
            for sec in sections
            for row in sec.get("rows", [])
        )
        fallback = f"*{header_text}*\n{body_text}\n\n{rows_text}"
        return await send_whatsapp_text(token, phone_number_id, to, fallback)

    data = response.json()
    return data.get("messages", [{}])[0].get("id", "")