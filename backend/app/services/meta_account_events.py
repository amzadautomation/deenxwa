"""
Non-message Meta webhook events for connected WABAs.

Meta sends these on the same webhook as messages, with `entry.id` set
to the WABA ID and `changes[].field` naming the event:

  message_template_status_update    template approved / rejected / paused / disabled
  message_template_quality_update   template quality GREEN / YELLOW / RED
  phone_number_quality_update       number flagged / messaging limit changed
  business_capability_update        daily messaging limit changed
  phone_number_name_update          display name approved / rejected
  account_update                    ban, restriction, violation, app removed, WABA deleted

Every handler is best-effort: an unknown WABA or template is logged and
skipped, never raised, so Meta always gets a 200 and does not retry.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.encryption import decrypt_value
from app.core.logging import get_logger
from app.models.template import Template
from app.models.whatsapp import WhatsAppAccount
from app.repositories.whatsapp_repository import WhatsAppRepository

logger = get_logger(__name__)

HANDLED_FIELDS = {
    "message_template_status_update",
    "message_template_quality_update",
    "phone_number_quality_update",
    "business_capability_update",
    "phone_number_name_update",
    "account_update",
}

TEMPLATE_EVENT_STATUS = {
    "APPROVED": "approved",
    "REJECTED": "rejected",
    "PENDING": "pending",
    "PAUSED": "paused",
    "DISABLED": "rejected",
    "REINSTATED": "approved",
    "FLAGGED": "approved",       # still sendable; quality warning only
    "PENDING_DELETION": "rejected",
    "DELETED": "rejected",
    "ARCHIVED": "rejected",
    "LIMIT_EXCEEDED": "rejected",
}

# Events after which our app can no longer act for this WABA.
DISCONNECT_EVENTS = {"PARTNER_REMOVED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_DELETED"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _digits(value: str | None) -> str:
    return re.sub(r"\D", "", value or "")


def _humanize(value: str | None) -> str:
    return (value or "").replace("_", " ").strip().capitalize()


async def handle_event(db: AsyncSession, waba_id: str | None, field: str, value: dict[str, Any]) -> None:
    if field not in HANDLED_FIELDS:
        logger.info("meta_webhook_field_ignored", field=field)
        return
    if not waba_id:
        logger.warning("meta_webhook_no_waba", field=field)
        return

    accounts = await WhatsAppRepository(db).list_by_waba(str(waba_id))
    if not accounts:
        logger.warning("meta_webhook_unknown_waba", field=field, waba_id=str(waba_id))
        return

    if field == "message_template_status_update":
        await _template_status(db, accounts, value)
    elif field == "message_template_quality_update":
        await _template_quality(db, accounts, value)
    elif field == "phone_number_quality_update":
        await _phone_quality(db, accounts, value)
    elif field == "business_capability_update":
        await _capability(db, accounts, value)
    elif field == "phone_number_name_update":
        await _name_update(db, accounts, value)
    elif field == "account_update":
        await _account_update(db, accounts, value)

    await db.flush()
    await db.commit()
    await _broadcast(accounts, field)


# ── Templates ──────────────────────────────────────────────────────────

async def _find_templates(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> list[Template]:
    workspace_ids = [a.workspace_id for a in accounts]
    meta_id = str(value.get("message_template_id") or "")
    if meta_id:
        res = await db.execute(select(Template).where(
            Template.workspace_id.in_(workspace_ids), Template.meta_template_id == meta_id))
        found = list(res.scalars().all())
        if found:
            return found
    name = value.get("message_template_name")
    if not name:
        return []
    query = select(Template).where(Template.workspace_id.in_(workspace_ids), Template.name == name)
    if value.get("message_template_language"):
        query = query.where(Template.language == value["message_template_language"])
    res = await db.execute(query)
    return list(res.scalars().all())


async def _template_status(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    event = str(value.get("event") or "").upper()
    new_status = TEMPLATE_EVENT_STATUS.get(event)
    templates = await _find_templates(db, accounts, value)
    if not templates:
        logger.info("template_status_unknown_template", name=value.get("message_template_name"), meta_event=event)
        return
    reason = value.get("reason")
    other = value.get("other_info") or {}
    for t in templates:
        if value.get("message_template_id") and not t.meta_template_id:
            t.meta_template_id = str(value["message_template_id"])
        if new_status:
            t.status = new_status
        if new_status == "approved":
            t.rejection_reason = None
        elif event in ("REJECTED", "DISABLED", "PAUSED", "FLAGGED", "PENDING_DELETION", "LIMIT_EXCEEDED"):
            detail = other.get("description") or other.get("title")
            parts = [p for p in (_humanize(event), _humanize(reason) if reason and reason != "NONE" else None, detail) if p]
            t.rejection_reason = " · ".join(parts)
    logger.info("template_status_updated", meta_event=event, count=len(templates))


async def _template_quality(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    score = str(value.get("new_quality_score") or "").upper() or None
    for t in await _find_templates(db, accounts, value):
        t.quality_score = score
    logger.info("template_quality_updated", score=score)


# ── Phone number / limits ──────────────────────────────────────────────

def _match_number(accounts: list[WhatsAppAccount], display: str | None) -> list[WhatsAppAccount]:
    wanted = _digits(display)
    if wanted:
        matched = [a for a in accounts if _digits(a.display_phone_number) == wanted]
        if matched:
            return matched
    return accounts if len(accounts) == 1 else []


async def _refresh_quality(account: WhatsAppAccount) -> None:
    """The quality webhook doesn't carry the rating itself, so read it."""
    if not account.access_token_encrypted:
        return
    try:
        token = decrypt_value(account.access_token_encrypted)
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                f"{settings.graph_api_base}/{account.phone_number_id}",
                params={"fields": "quality_rating,whatsapp_business_manager_messaging_limit"},
                headers={"Authorization": f"Bearer {token}"},
            )
        if resp.status_code == 200:
            data = resp.json()
            account.quality_rating = data.get("quality_rating") or account.quality_rating
            account.messaging_limit_tier = data.get("whatsapp_business_manager_messaging_limit") or account.messaging_limit_tier
    except Exception as e:  # network / decrypt — keep the webhook values
        logger.warning("quality_refresh_failed", error=str(e)[:120])


async def _phone_quality(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    event = str(value.get("event") or "").upper()
    limit = value.get("current_limit") or value.get("max_daily_conversations_per_business")
    for acc in _match_number(accounts, value.get("display_phone_number")):
        if limit:
            acc.messaging_limit_tier = str(limit)
        if event == "FLAGGED":
            acc.quality_rating = "RED"
        await _refresh_quality(acc)
        logger.info("phone_quality_updated", meta_event=event, limit=limit, workspace_id=str(acc.workspace_id))


async def _capability(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    limit = value.get("max_daily_conversations_per_business") or value.get("max_daily_conversation_per_phone")
    if not limit:
        return
    for acc in accounts:
        acc.messaging_limit_tier = str(limit)


async def _name_update(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    decision = str(value.get("decision") or "").upper()
    name = value.get("requested_verified_name")
    for acc in _match_number(accounts, value.get("display_phone_number")):
        if decision == "APPROVED" and name:
            acc.verified_business_name = name
        elif decision in ("REJECTED", "DEFERRED"):
            acc.status_reason = f"Display name \"{name}\" was {decision.lower()} by Meta." + (
                f" Reason: {_humanize(value.get('rejection_reason'))}." if value.get("rejection_reason") else "")
            acc.status_updated_at = _now()


# ── Account health ─────────────────────────────────────────────────────

async def _account_update(db: AsyncSession, accounts: list[WhatsAppAccount], value: dict) -> None:
    event = str(value.get("event") or "").upper()
    targets = accounts
    if value.get("phone_number"):
        targets = _match_number(accounts, value.get("phone_number")) or accounts

    for acc in targets:
        if event in DISCONNECT_EVENTS:
            acc.status = "disconnected"
            acc.access_token_encrypted = None
            acc.webhook_subscribed = False
            acc.status_reason = {
                "PARTNER_REMOVED": "This WhatsApp account removed DeenX's access in Meta Business Settings. Reconnect to keep using it.",
                "PARTNER_APP_UNINSTALLED": "DeenX's app was removed from this WhatsApp account. Reconnect to keep using it.",
                "ACCOUNT_DELETED": "This WhatsApp Business account was deleted in Meta.",
            }[event]

        elif event == "DISABLED_UPDATE":
            ban = value.get("ban_info") or {}
            state = str(ban.get("waba_ban_state") or "").upper()
            if state == "REINSTATE":
                acc.status = "live" if acc.access_token_encrypted else acc.status
                acc.status_reason = None
            elif state == "DISABLE":
                acc.status = "restricted"
                acc.status_reason = "Meta disabled this WhatsApp Business account. Open WhatsApp Manager → Account quality to request a review."
            elif state == "SCHEDULE_FOR_DISABLE":
                when = ban.get("waba_ban_date")
                acc.status_reason = "Meta has scheduled this account to be disabled" + (f" on {when}" if when else "") + ". Check WhatsApp Manager → Account quality."

        elif event == "ACCOUNT_RESTRICTION":
            items = value.get("restriction_info") or []
            if not items:
                acc.status_reason = None
            else:
                parts = []
                for r in items:
                    kind = _humanize(r.get("restriction_type"))
                    exp = r.get("expiration")
                    parts.append(kind + (f" until {datetime.fromtimestamp(int(exp), timezone.utc):%d %b %Y}" if str(exp or "").isdigit() else ""))
                acc.status_reason = "Meta restricted this account: " + "; ".join(parts) + "."

        elif event == "ACCOUNT_VIOLATION":
            kind = _humanize((value.get("violation_info") or {}).get("violation_type")) or "Policy violation"
            acc.status_reason = f"Meta reported a policy issue on this account: {kind}. Check WhatsApp Manager → Account quality."

        elif event == "VERIFIED_ACCOUNT":
            if acc.status_reason and "verif" in acc.status_reason.lower():
                acc.status_reason = None

        else:
            # PARTNER_ADDED, PARTNER_APP_INSTALLED, country/pricing updates — the
            # signup flow already stored this WABA; nothing to change.
            logger.info("account_update_noted", meta_event=event, workspace_id=str(acc.workspace_id))
            continue

        acc.status_updated_at = _now()
        logger.info("account_update_applied", meta_event=event, status=acc.status, workspace_id=str(acc.workspace_id))


async def _broadcast(accounts: list[WhatsAppAccount], field: str) -> None:
    from app.websocket.manager import manager

    event = "templates_updated" if field.startswith("message_template") else "whatsapp_account_updated"
    for ws_id in {str(a.workspace_id) for a in accounts}:
        try:
            await manager.broadcast(ws_id, event, {"field": field})
        except Exception as e:
            logger.warning("meta_event_broadcast_failed", error=str(e)[:120])
