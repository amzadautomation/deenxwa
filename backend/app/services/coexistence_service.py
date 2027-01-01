"""
WhatsApp Coexistence — one number on both the WhatsApp Business App
(phone) and the Cloud API (DeenX).

  Connect   Embedded Signup with featureType "whatsapp_business_app_onboarding".
            The number is NOT re-registered (that would log the phone out).
  Sync      Within 24 h of connecting we ask Meta, once each, to send:
              contacts   POST /{phone_number_id}/smb_app_data  sync_type=smb_app_state_sync
              history    POST /{phone_number_id}/smb_app_data  sync_type=history
            They arrive on the webhook as fields "smb_app_state_sync" and
            "history" (history in chunks with a progress %; only if the
            business chose to share it in the phone app).
  Echoes    Messages the business sends from the phone app arrive as
            "smb_message_echoes" and are shown in the Inbox as
            "Sent from phone". A phone reply pauses the bot for that chat,
            like an agent taking over, so the customer never gets two answers.

The three webhook fields must be subscribed in the Meta App Dashboard
(WhatsApp → Configuration → Webhook fields).
"""
import re
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.models.contact import Contact
from app.models.messaging import Conversation, Message
from app.models.whatsapp import WhatsAppAccount

logger = get_logger(__name__)

COEX_FIELDS = {"smb_message_echoes", "history", "smb_app_state_sync"}


def _digits(s: str | None) -> str:
    return re.sub(r"\D", "", s or "")


def _ts(value: Any) -> datetime:
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc)
    except (TypeError, ValueError):
        return datetime.now(timezone.utc)


def _set_sync(account: WhatsAppAccount, **kv) -> None:
    account.coexistence_sync = {**(account.coexistence_sync or {}), **kv}


# ─── Sync request (right after connecting) ───────────────────────────

async def request_sync(account: WhatsAppAccount, token: str) -> None:
    """Ask Meta to send the phone app's contacts and chat history.
    Meta allows this within 24 h of onboarding, once per type."""
    now = datetime.now(timezone.utc).isoformat()
    url = f"{settings.graph_api_base}/{account.phone_number_id}/smb_app_data"
    headers = {"Authorization": f"Bearer {token}"}
    results: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=20) as client:
        for key, sync_type in (("contacts", "smb_app_state_sync"), ("history", "history")):
            try:
                r = await client.post(url, headers=headers,
                                      json={"messaging_product": "whatsapp", "sync_type": sync_type})
                results[key] = "requested" if r.status_code == 200 else "failed"
                if r.status_code != 200:
                    logger.warning("coexistence_sync_request_failed", sync=sync_type, body=r.text[:300])
                    results[f"{key}_error"] = _meta_error(r)
            except httpx.HTTPError as e:
                results[key] = "failed"
                results[f"{key}_error"] = f"Could not reach Meta: {str(e)[:100]}"
    _set_sync(account, requested_at=now, **results)


def _meta_error(r: httpx.Response) -> str:
    try:
        err = r.json().get("error", {})
        return (err.get("error_user_msg") or err.get("message") or r.text)[:300]
    except ValueError:
        return r.text[:300]


# ─── Shared helpers ───────────────────────────────────────────────────

async def _contact(db: AsyncSession, workspace_id, phone: str, name: str | None = None) -> Contact:
    from app.repositories.contact_repository import ContactRepository
    contact = await ContactRepository(db).get_by_phone(workspace_id, phone)
    if contact is None:
        contact = Contact(workspace_id=workspace_id, phone=phone, name=name or None, source="phone_app")
        db.add(contact)
        await db.flush()
    elif name and not contact.name:
        contact.name = name
    return contact


async def _conversation(db: AsyncSession, account: WhatsAppAccount, contact: Contact) -> tuple[Conversation, bool]:
    from app.repositories.conversation_repository import ConversationRepository
    conv = await ConversationRepository(db).get_by_contact(contact.id, account.workspace_id)
    if conv is not None:
        return conv, False
    conv = Conversation(
        workspace_id=account.workspace_id, contact_id=contact.id, whatsapp_account_id=account.id,
        status="open", handling="bot", collaborator_ids=[],
    )
    db.add(conv)
    await db.flush()
    return conv, True


async def _exists(db: AsyncSession, wamid: str) -> bool:
    if not wamid:
        return False
    return (await db.execute(select(Message.id).where(Message.wamid == wamid).limit(1))).first() is not None


# ─── Webhook handlers ─────────────────────────────────────────────────

async def handle(db: AsyncSession, account: WhatsAppAccount, field: str, value: dict) -> None:
    if field == "smb_message_echoes":
        await _handle_echoes(db, account, value)
    elif field == "smb_app_state_sync":
        await _handle_state_sync(db, account, value)
    elif field == "history":
        await _handle_history(db, account, value)


async def _handle_echoes(db: AsyncSession, account: WhatsAppAccount, value: dict) -> None:
    """The business replied from the phone app: show it in the Inbox."""
    from app.services.conversation_service import _broadcast_conv, _event, _type_preview, msg_json
    from app.services.webhook_service import _parse_inbound
    from app.websocket.manager import manager

    for echo in value.get("message_echoes") or []:
        wamid = echo.get("id", "")
        to = _digits(echo.get("to"))
        if not to or await _exists(db, wamid):
            continue
        content, media_url, mime, extra, msg_type = _parse_inbound(echo, echo.get("type", "text"))
        contact = await _contact(db, account.workspace_id, to)
        conv, _ = await _conversation(db, account, contact)
        when = _ts(echo.get("timestamp"))
        msg = Message(
            workspace_id=account.workspace_id, conversation_id=conv.id, contact_id=contact.id,
            wamid=wamid or None, direction="outbound", message_type=msg_type, content=content,
            media_url=media_url, media_mime_type=mime, payload={**extra, "source": "phone_app"},
            status="sent", sent_by_id=None, created_at=when,
        )
        db.add(msg)
        conv.last_message_at = when
        conv.last_outbound_at = when
        conv.last_message_preview = (content or _type_preview(msg_type))[:255]
        if conv.first_response_at is None:
            conv.first_response_at = when
        if conv.handling == "bot":
            # A person is answering from the phone: keep the bot quiet here.
            _event(db, conv, None, "handling", **{"from": "bot", "to": "human", "reason": "phone_reply"})
            conv.handling = "human"
        await db.flush()
        await _broadcast_conv(db, conv)
        await manager.broadcast(str(account.workspace_id), "new_message", {
            "conversation_id": str(conv.id), "direction": "outbound", "message": msg_json(msg),
        })


async def _handle_state_sync(db: AsyncSession, account: WhatsAppAccount, value: dict) -> None:
    """Contacts saved in the phone app (import only adds, never deletes)."""
    added = 0
    for item in value.get("state_sync") or []:
        if item.get("type") != "contact" or item.get("action") == "remove":
            continue
        c = item.get("contact") or {}
        phone = _digits(c.get("phone_number"))
        if not phone:
            continue
        name = (c.get("full_name") or c.get("first_name") or "").strip()[:255] or None
        before = (await db.execute(select(Contact.id).where(
            Contact.workspace_id == account.workspace_id, Contact.phone == phone))).first()
        await _contact(db, account.workspace_id, phone, name)
        if before is None:
            added += 1
    prev = int((account.coexistence_sync or {}).get("imported_contacts") or 0)
    _set_sync(account, contacts="done", imported_contacts=prev + added)
    await db.flush()
    await db.commit()
    logger.info("coexistence_contacts_synced", added=added)


async def _handle_history(db: AsyncSession, account: WhatsAppAccount, value: dict) -> None:
    """Past chats from the phone app, in chunks. Imported silently: no
    bot replies, no unread counts, original timestamps kept."""
    from app.services.conversation_service import _type_preview
    from app.services.webhook_service import _parse_inbound

    biz = _digits(account.display_phone_number)
    imported = 0
    progress = None
    for chunk in value.get("history") or []:
        if chunk.get("errors"):
            err = (chunk["errors"] or [{}])[0]
            declined = "turned off" in str(err.get("title", "")).lower() or err.get("code") == 2593109
            _set_sync(account, history="declined" if declined else "failed",
                      history_error=str(err.get("title") or err.get("message") or "")[:300])
            continue
        meta = chunk.get("metadata") or {}
        if meta.get("progress") is not None:
            progress = int(meta.get("progress") or 0)
        for thread in chunk.get("threads") or []:
            customer = _digits(thread.get("id"))
            if not customer:
                continue
            contact = await _contact(db, account.workspace_id, customer)
            conv, _ = await _conversation(db, account, contact)
            for m in thread.get("messages") or []:
                wamid = m.get("id", "")
                if await _exists(db, wamid):
                    continue
                content, media_url, mime, extra, msg_type = _parse_inbound(m, m.get("type", "text"))
                outbound = bool(biz) and _digits(m.get("from")) == biz
                when = _ts(m.get("timestamp"))
                db.add(Message(
                    workspace_id=account.workspace_id, conversation_id=conv.id, contact_id=contact.id,
                    wamid=wamid or None, direction="outbound" if outbound else "inbound",
                    message_type=msg_type, content=content, media_url=media_url, media_mime_type=mime,
                    payload={**extra, "source": "phone_history"},
                    status="sent" if outbound else "received", sent_by_id=None, created_at=when,
                ))
                imported += 1
                if conv.last_message_at is None or when > conv.last_message_at:
                    conv.last_message_at = when
                    conv.last_message_preview = (content or _type_preview(msg_type))[:255]
                if outbound:
                    if conv.last_outbound_at is None or when > conv.last_outbound_at:
                        conv.last_outbound_at = when
                else:
                    if conv.last_inbound_at is None or when > conv.last_inbound_at:
                        conv.last_inbound_at = when
                    if contact.last_message_at is None or when > contact.last_message_at:
                        contact.last_message_at = when
            await db.flush()

    sync = account.coexistence_sync or {}
    if sync.get("history") not in ("declined", "failed") or imported:
        kv: dict[str, Any] = {"imported_messages": int(sync.get("imported_messages") or 0) + imported}
        if progress is not None:
            kv["history_progress"] = progress
            kv["history"] = "done" if progress >= 100 else "importing"
        _set_sync(account, **kv)
    await db.flush()
    await db.commit()
    logger.info("coexistence_history_chunk", imported=imported, progress=progress)
