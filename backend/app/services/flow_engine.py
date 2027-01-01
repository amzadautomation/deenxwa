"""
Production Flow Execution Engine.

FlowSession.status: "active" | "waiting" | "completed"
FlowSession has NO is_active field — uses status field.

Interactive messages (buttons, lists, images) are:
  1. Sent directly via WhatsApp API inside node handlers
  2. Saved to messages table via _save_bot_message_to_db()
  3. NOT returned in messages list (to avoid double-send)

Plain text messages are returned as list[str] and sent by webhook_service.
"""
from __future__ import annotations

import asyncio
import random
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.models.automation import ChatbotFlow, FlowSession
from app.models.contact import Contact

logger = get_logger(__name__)

MAX_STEPS = 50


# ── Graph helpers ──────────────────────────────────────────────────────

def _find_node(nodes: list[dict], node_id: str) -> dict | None:
    return next((n for n in nodes if n.get("id") == node_id), None)


TRIGGER_TYPES = (
    "keyword_trigger", "new_message_trigger",
    "webhook_trigger", "schedule_trigger",
)


def _find_start_node(nodes: list[dict], edges: list[dict]) -> dict | None:
    """The trigger node if the flow has one, else the first node with no
    incoming edge. Preferring the trigger stops a stray, unconnected
    node from hijacking the start of the flow."""
    trigger = next((n for n in nodes if n.get("type") in TRIGGER_TYPES), None)
    if trigger is not None:
        return trigger
    target_ids = {e.get("target") for e in edges}
    candidates = [n for n in nodes if n.get("id") not in target_ids]
    return candidates[0] if candidates else (nodes[0] if nodes else None)


def _next_node_id(
    edges: list[dict], from_id: str, handle: str = "default"
) -> str | None:
    candidates = [e for e in edges if e.get("source") == from_id]
    for e in candidates:
        sh = e.get("sourceHandle") or "default"
        if sh == handle:
            return e.get("target")
    # A named branch (true/false, success/error, found/not_found) that
    # isn't connected ends the path — it must never fall through into a
    # different branch. Only a plain "default" step may take the first
    # connected edge (e.g. an unrecognised reply to a buttons message).
    if handle != "default":
        plain = next((e for e in candidates if not e.get("sourceHandle") or e.get("sourceHandle") == "default"), None)
        return plain.get("target") if plain else None
    if candidates:
        return candidates[0].get("target")
    return None


_UNFILLED = re.compile(r"\{\{\s*[\w.]+\s*\}\}")


def _interpolate(text: str, variables: dict) -> str:
    """Fill {{name}} placeholders. Placeholders with no value are removed so
    a customer never sees raw template syntax."""
    if not text:
        return text or ""
    for k, v in variables.items():
        text = text.replace(f"{{{{{k}}}}}", "" if v is None else str(v))
    return _UNFILLED.sub("", text)


def _get(node: dict, key: str, variables: dict, default: Any = "") -> Any:
    raw = node.get("data", {}).get(key, default)
    if isinstance(raw, str):
        return _interpolate(raw, variables)
    return raw


# ── DB save helper ─────────────────────────────────────────────────────

async def _save_bot_message_to_db(
    ctx: dict,
    wamid: str,
    content: str,
    message_type: str = "text",
) -> None:
    """Save a bot-sent message to DB so it appears in Inbox."""
    db = ctx.get("db")
    if not db:
        return
    try:
        from app.models.messaging import Message
        msg = Message(
            workspace_id=ctx["workspace_id"],
            conversation_id=ctx["conversation_id"],
            contact_id=ctx["contact_id"],
            wamid=wamid or f"bot_{uuid.uuid4().hex}",
            direction="outbound",
            message_type=message_type,
            content=content[:500] if content else "",
            status="sent",
            sent_by_id=None,
        )
        db.add(msg)
        from datetime import datetime, timezone as _tz
        from app.models.messaging import Conversation
        conv = await db.get(Conversation, ctx["conversation_id"])
        if conv is not None:
            now = datetime.now(_tz.utc)
            conv.last_message_at = now
            conv.last_outbound_at = now
            if content:
                conv.last_message_preview = content[:255]
        await db.flush()
        logger.info("bot_msg_saved_to_db", type=message_type, content=content[:40])
    except Exception as e:
        logger.error("save_bot_msg_failed", error=str(e))


# ── Node executor ──────────────────────────────────────────────────────

async def _exec_node(
    node: dict,
    variables: dict,
    ctx: dict,
) -> tuple[list[str], str, bool, str | None]:
    """
    Execute one node.
    Returns: (messages_to_send, output_handle, wait_for_input, save_as_variable)

    IMPORTANT:
    - Plain text messages are returned in list[str] → sent by webhook_service
    - Interactive messages (buttons/lists) are sent DIRECTLY here + saved to DB
    - Return [] for messages when interactive is sent (avoid double-send)
    """
    t = node.get("type", "")
    d = node.get("data", {})

    # TRIGGERS — pass through
    if t in ("keyword_trigger", "new_message_trigger",
             "webhook_trigger", "schedule_trigger"):
        return [], "default", False, None

    # SEND TEXT
    if t == "send_text":
        msg    = _interpolate(d.get("message", ""), variables)
        footer = _interpolate(d.get("footer", ""), variables)
        if footer:
            msg = f"{msg}\n\n_{footer}_"
        return ([msg] if msg else []), "default", False, None

    # SEND IMAGE
    if t == "send_image":
        url     = _interpolate(d.get("image_url", ""), variables)
        caption = _interpolate(d.get("caption", ""), variables)
        if url and ctx.get("token"):
            await _send_media(ctx, "image", url, caption)
            await _save_bot_message_to_db(
                ctx=ctx,
                wamid=f"img_{uuid.uuid4().hex}",
                content=f"[Image] {caption or url}",
                message_type="image",
            )
        return [], "default", False, None

    # SEND VIDEO
    if t == "send_video":
        url     = _interpolate(d.get("video_url", ""), variables)
        caption = _interpolate(d.get("caption", ""), variables)
        if url and ctx.get("token"):
            await _send_media(ctx, "video", url, caption)
            await _save_bot_message_to_db(
                ctx=ctx,
                wamid=f"vid_{uuid.uuid4().hex}",
                content=f"[Video] {caption or url}",
                message_type="video",
            )
        return [], "default", False, None

    # SEND AUDIO
    if t == "send_audio":
        url = _interpolate(d.get("audio_url", ""), variables)
        if url and ctx.get("token"):
            await _send_media(ctx, "audio", url, None)
            await _save_bot_message_to_db(
                ctx=ctx,
                wamid=f"aud_{uuid.uuid4().hex}",
                content=f"[Audio] {url}",
                message_type="audio",
            )
        return [], "default", False, None

    # SEND DOCUMENT
    if t == "send_document":
        url      = _interpolate(d.get("file_url", ""), variables)
        filename = _interpolate(d.get("file_name", "document"), variables)
        if url and ctx.get("token"):
            await _send_media(ctx, "document", url, filename)
            await _save_bot_message_to_db(
                ctx=ctx,
                wamid=f"doc_{uuid.uuid4().hex}",
                content=f"[Document] {filename}",
                message_type="document",
            )
        return [], "default", False, None

    # SEND BUTTONS — real interactive buttons with DB save
    if t == "send_buttons":
        msg  = _interpolate(d.get("message", ""), variables)
        btns = []
        for i in range(1, 4):
            b = _interpolate(d.get(f"button_{i}", ""), variables)
            if b and b.strip():
                btns.append(b.strip())

        if not btns:
            return [], "default", False, None

        if ctx.get("token") and ctx.get("phone_number_id") and ctx.get("to"):
            from app.services.conversation_service import send_whatsapp_interactive_buttons
            try:
                wamid = await send_whatsapp_interactive_buttons(
                    token=ctx["token"],
                    phone_number_id=ctx["phone_number_id"],
                    to=ctx["to"],
                    body_text=msg or "Please choose:",
                    buttons=btns,
                )
                variables["_buttons"] = ",".join(btns)
                variables["_buttons_wamid"] = wamid
                # ✅ Save to DB so Inbox shows buttons message
                btn_preview = "\n".join(f"{i+1}. {b}" for i, b in enumerate(btns))
                full_preview = f"{msg}\n\n{btn_preview}" if msg else btn_preview
                await _save_bot_message_to_db(
                    ctx=ctx,
                    wamid=wamid,
                    content=full_preview,
                    message_type="interactive",
                )
                return [], "default", True, "_button_choice"
            except Exception as e:
                logger.error("interactive_buttons_failed", error=str(e))
                # Fallback to plain text
                btn_text = "\n".join(f"{i+1}. {b}" for i, b in enumerate(btns))
                full_msg  = f"{msg}\n\n{btn_text}" if msg else btn_text
                variables["_buttons"] = ",".join(btns)
                return [full_msg], "default", True, "_button_choice"
        else:
            # Test mode — return as text
            btn_text = "\n".join(f"{i+1}. {b}" for i, b in enumerate(btns))
            full_msg  = f"{msg}\n\n{btn_text}" if msg else btn_text
            variables["_buttons"] = ",".join(btns)
            return [full_msg], "default", True, "_button_choice"

    # SEND LIST — real WhatsApp list message with DB save
    if t == "send_list":
        title    = _interpolate(d.get("title", "Choose an option"), variables)
        desc     = _interpolate(d.get("description", ""), variables)
        sections = d.get("sections", [])

        if ctx.get("token") and ctx.get("phone_number_id") and ctx.get("to") and sections:
            from app.services.conversation_service import send_whatsapp_list_message
            api_sections = []
            k = 0  # row ids must be unique across ALL sections
            for sec in sections:
                rows = []
                for row in sec.get("rows", []):
                    row_title = _interpolate(row.get("title", ""), variables)[:24]
                    if not row_title.strip():
                        continue
                    k += 1
                    rows.append({
                        "id": f"row_{k}",
                        "title": row_title,
                        "description": _interpolate(row.get("description", ""), variables)[:72],
                    })
                if rows:
                    api_sections.append({
                        "title": (sec.get("title") or "Options")[:24],
                        "rows": rows,
                    })
            try:
                wamid = await send_whatsapp_list_message(
                    token=ctx["token"],
                    phone_number_id=ctx["phone_number_id"],
                    to=ctx["to"],
                    header_text=title,
                    body_text=desc or " ",
                    button_label="Choose",
                    sections=api_sections,
                )
                await _save_bot_message_to_db(
                    ctx=ctx,
                    wamid=wamid or f"lst_{uuid.uuid4().hex}",
                    content=f"[List] {title}",
                    message_type="interactive",
                )
                return [], "default", True, "_list_choice"
            except Exception as e:
                logger.error("list_message_failed", error=str(e))
                return [_list_as_text(title, desc, sections, variables)], "default", True, "_list_choice"
        else:
            return [_list_as_text(title, desc, sections, variables)], "default", True, "_list_choice"

    # SEND TEMPLATE
    if t == "send_template":
        name = _interpolate(d.get("template_name", ""), variables).strip()
        lang = (d.get("language") or "en").strip() or "en"
        if not name:
            return [], "default", False, None
        if ctx.get("token") and ctx.get("phone_number_id") and ctx.get("to"):
            try:
                async with httpx.AsyncClient(timeout=15) as client:
                    from app.core.config import settings
                    resp = await client.post(
                        f"{settings.graph_api_base}/{ctx['phone_number_id']}/messages",
                        json={
                            "messaging_product": "whatsapp",
                            "to": ctx["to"],
                            "type": "template",
                            "template": {"name": name, "language": {"code": lang}},
                        },
                        headers={"Authorization": f"Bearer {ctx['token']}"},
                    )
                resp.raise_for_status()
                wamid = (resp.json().get("messages") or [{}])[0].get("id")
                await _save_bot_message_to_db(
                    ctx=ctx, wamid=wamid or f"tpl_{uuid.uuid4().hex}",
                    content=f"[Template] {name}", message_type="template",
                )
            except Exception as e:
                logger.error("flow_template_send_failed", template=name, error=str(e))
            return [], "default", False, None
        return [f"[Template: {name}]"], "default", False, None

    # ASK QUESTION
    if t == "ask_question":
        q       = _interpolate(d.get("question", ""), variables)
        save_as = d.get("variable_name", "user_answer") or "user_answer"
        return ([q] if q else []), "default", True, save_as

    # ASK NAME
    if t == "ask_name":
        save_as = d.get("variable_name", "contact_name") or "contact_name"
        return [_interpolate(d.get("question") or "", variables) or "Please share your full name:"], "default", True, save_as

    # ASK PHONE
    if t == "ask_phone":
        save_as = d.get("variable_name", "phone_number") or "phone_number"
        return [_interpolate(d.get("question") or "", variables) or "Please share your phone number:"], "default", True, save_as

    # ASK EMAIL
    if t == "ask_email":
        save_as = d.get("variable_name", "email") or "email"
        return [_interpolate(d.get("question") or "", variables) or "Please share your email address:"], "default", True, save_as

    # ASK NUMBER
    if t == "ask_number":
        save_as = d.get("variable_name", "number") or "number"
        mn = d.get("min", ""); mx = d.get("max", "")
        prompt  = f"Please enter a number{f' ({mn}–{mx})' if mn or mx else ''}:"
        return [_interpolate(d.get("question") or "", variables) or prompt], "default", True, save_as

    # ASK DATE
    if t == "ask_date":
        save_as = d.get("variable_name", "date") or "date"
        fmt     = d.get("format", "DD/MM/YYYY")
        return [_interpolate(d.get("question") or "", variables) or f"Please enter the date ({fmt}):"], "default", True, save_as

    # ASK FILE
    if t == "ask_file":
        save_as = d.get("variable_name", "file") or "file"
        allowed = d.get("allowed_types", "any")
        return [_interpolate(d.get("question") or "", variables) or f"Please upload a file ({allowed}):"], "default", True, save_as

    # IF / ELSE
    if t == "if_else":
        var_name = str(d.get("variable", "") or "").strip().strip("{}").strip()
        operator = d.get("operator", "equals")
        cmp_val  = _interpolate(d.get("value", ""), variables)
        actual   = str(variables.get(var_name, ""))
        result   = False
        if operator == "equals":        result = actual.strip().lower() == cmp_val.strip().lower()
        elif operator == "not_equals":  result = actual != cmp_val
        elif operator == "contains":    result = cmp_val.lower() in actual.lower()
        elif operator == "starts_with": result = actual.lower().startswith(cmp_val.lower())
        elif operator == "ends_with":   result = actual.lower().endswith(cmp_val.lower())
        elif operator == "is_empty":    result = actual.strip() == ""
        elif operator == "is_not_empty": result = actual.strip() != ""
        elif operator == "greater_than":
            try: result = float(actual) > float(cmp_val)
            except: result = False
        elif operator == "less_than":
            try: result = float(actual) < float(cmp_val)
            except: result = False
        return [], "true" if result else "false", False, None

    # SWITCH — one path per value ("case_1", "case_2", …) + "other"
    if t == "switch":
        var_name = str(d.get("variable", "") or "").strip().strip("{}").strip()
        actual   = str(variables.get(var_name, "")).strip().lower()
        cases_raw = d.get("cases_raw")
        if isinstance(cases_raw, str) and cases_raw.strip():
            contains = d.get("match") == "contains"
            for i, case in enumerate(_split_csv(cases_raw), 1):
                cv = _interpolate(case, variables).strip().lower()
                if cv and (actual == cv or (contains and cv in actual)):
                    return [], f"case_{i}", False, None
            return [], "other", False, None
        for case in d.get("cases", []):
            if str(case.get("value", "")).lower() == actual:
                return [], case.get("handle", "default"), False, None
        return [], "default", False, None

    # DELAY
    if t == "delay":
        secs = (
            int(d.get("seconds", 0) or 0) +
            int(d.get("minutes", 0) or 0) * 60 +
            int(d.get("hours",   0) or 0) * 3600
        )
        if 0 < secs <= 30 and not ctx.get("simulate"):
            await asyncio.sleep(secs)
        return [], "default", False, None

    # WAIT FOR REPLY
    if t == "wait_for_reply":
        save_as = str(d.get("variable_name") or "").strip() or "_wait_reply"
        return [], "default", True, save_as

    # GO TO FLOW
    if t == "go_to_flow":
        target = _interpolate(d.get("target_flow", ""), variables)
        variables["_goto_flow"] = target
        return [], "stop", False, None

    # SAVE VARIABLE
    if t == "save_variable":
        var_name = d.get("variable_name", "")
        val      = _interpolate(d.get("value", ""), variables)
        if var_name:
            variables[var_name] = val
        return [], "default", False, None

    # UPDATE VARIABLE
    if t == "update_variable":
        var_name = d.get("variable_name", "")
        new_val  = _interpolate(d.get("new_value", ""), variables)
        if var_name:
            variables[var_name] = new_val
        return [], "default", False, None

    # DELETE VARIABLE
    if t == "delete_variable":
        variables.pop(d.get("variable_name", ""), None)
        return [], "default", False, None

    # CONTACT OPS — real DB writes
    if t in ("add_tag", "remove_tag"):
        tag_name = _interpolate(d.get("tag_name", ""), variables).strip()
        db = ctx.get("db")
        contact_id = ctx.get("contact_id")
        if tag_name and db is not None and contact_id:
            try:
                from sqlalchemy.orm import selectinload
                from app.models.contact import Tag

                res = await db.execute(
                    select(Contact)
                    .options(selectinload(Contact.tags))
                    .where(
                        Contact.id == contact_id,
                        Contact.workspace_id == ctx["workspace_id"],
                    )
                )
                contact = res.scalar_one_or_none()
                if contact is not None:
                    res = await db.execute(
                        select(Tag).where(
                            Tag.workspace_id == ctx["workspace_id"],
                            Tag.name == tag_name,
                        )
                    )
                    tag = res.scalar_one_or_none()
                    if t == "add_tag":
                        if tag is None:
                            tag = Tag(
                                workspace_id=ctx["workspace_id"],
                                name=tag_name, color=None,
                            )
                            db.add(tag)
                            await db.flush()
                        if all(x.id != tag.id for x in contact.tags):
                            contact.tags.append(tag)
                    elif tag is not None:
                        contact.tags = [x for x in contact.tags if x.id != tag.id]
                    await db.flush()
                    logger.info(f"flow_{t}_applied", tag=tag_name)
            except Exception as e:
                logger.error(f"flow_{t}_failed", error=str(e))
        return [], "default", False, None

    if t == "update_contact":
        db = ctx.get("db")
        contact_id = ctx.get("contact_id")
        if db is not None and contact_id:
            try:
                res = await db.execute(
                    select(Contact).where(
                        Contact.id == contact_id,
                        Contact.workspace_id == ctx["workspace_id"],
                    )
                )
                contact = res.scalar_one_or_none()
                if contact is not None:
                    for field in ("name", "email", "city"):
                        val = _interpolate(d.get(field, "") or "", variables).strip()
                        if val:
                            setattr(contact, field, val[:320 if field == "email" else 255 if field == "name" else 128])
                    status_val = str(d.get("status") or "").strip()
                    if status_val in CONTACT_STATUSES:
                        contact.status = status_val
                    await db.flush()
                    logger.info("flow_update_contact_applied")
            except Exception as e:
                logger.error("flow_update_contact_failed", error=str(e))
        return [], "default", False, None

    if t == "create_contact":
        db = ctx.get("db")
        phone = _interpolate(d.get("phone", "") or "", variables).strip()
        if db is not None and phone:
            try:
                res = await db.execute(
                    select(Contact).where(
                        Contact.workspace_id == ctx["workspace_id"],
                        Contact.phone == phone,
                    )
                )
                if res.scalar_one_or_none() is None:
                    name  = _interpolate(d.get("name", "") or "", variables).strip() or None
                    email = _interpolate(d.get("email", "") or "", variables).strip() or None
                    db.add(Contact(
                        workspace_id=ctx["workspace_id"],
                        phone=phone, name=name, email=email,
                        source="flow", status="new",
                    ))
                    await db.flush()
                    logger.info("flow_create_contact_applied", phone=phone)
            except Exception as e:
                logger.error("flow_create_contact_failed", error=str(e))
        return [], "default", False, None

    # TEAM OPS — real assignment
    if t == "assign_agent":
        db = ctx.get("db")
        conv_id = ctx.get("conversation_id")
        if db is not None and conv_id:
            try:
                from sqlalchemy import func as sa_func
                from app.models.identity import WorkspaceMember
                from app.models.messaging import Conversation

                agent_uuid = None
                raw_agent = _interpolate(d.get("agent_id", "") or "", variables).strip()
                if d.get("strategy") == "specific" and raw_agent:
                    try:
                        agent_uuid = uuid.UUID(raw_agent)
                    except ValueError:
                        agent_uuid = None
                if agent_uuid is None:
                    # round_robin / least_busy: member with fewest open chats
                    res = await db.execute(
                        select(
                            WorkspaceMember.user_id,
                            sa_func.count(Conversation.id).label("open_count"),
                        )
                        .outerjoin(
                            Conversation,
                            (Conversation.assigned_agent_id == WorkspaceMember.user_id)
                            & (Conversation.workspace_id == ctx["workspace_id"])
                            & (Conversation.status == "open"),
                        )
                        .where(
                            WorkspaceMember.workspace_id == ctx["workspace_id"],
                            WorkspaceMember.is_active == True,  # noqa: E712
                        )
                        .group_by(WorkspaceMember.user_id)
                        .order_by(sa_func.count(Conversation.id).asc())
                        .limit(1)
                    )
                    row = res.first()
                    agent_uuid = row[0] if row else None
                if agent_uuid is not None:
                    res = await db.execute(
                        select(Conversation).where(
                            Conversation.id == conv_id,
                            Conversation.workspace_id == ctx["workspace_id"],
                        )
                    )
                    conv = res.scalar_one_or_none()
                    if conv is not None:
                        conv.assigned_agent_id = agent_uuid
                        conv.handling = "requested"
                        await db.flush()
                        logger.info("flow_assign_agent_applied", agent=str(agent_uuid))
            except Exception as e:
                logger.error("flow_assign_agent_failed", error=str(e))
        return [], "default", False, None

    if t == "transfer_chat":
        # Hand conversation to humans (team routing = assignment above)
        db = ctx.get("db")
        conv_id = ctx.get("conversation_id")
        if db is not None and conv_id:
            try:
                from app.models.messaging import Conversation
                res = await db.execute(
                    select(Conversation).where(
                        Conversation.id == conv_id,
                        Conversation.workspace_id == ctx["workspace_id"],
                    )
                )
                conv = res.scalar_one_or_none()
                if conv is not None:
                    conv.handling = "requested"
                    await db.flush()
                    logger.info("flow_transfer_chat_applied", team=d.get("team"))
            except Exception as e:
                logger.error("flow_transfer_chat_failed", error=str(e))
        return [], "default", False, None

    if t == "create_ticket":
        logger.info("flow_create_ticket", subject=d.get("subject"))
        return [], "default", False, None

    # API REQUEST
    if t == "api_request":
        method  = _interpolate(d.get("method", "GET"), variables)
        url     = _interpolate(d.get("url", ""), variables)
        body    = _interpolate(d.get("body", ""), variables) or None
        save_as = d.get("save_response_variable", "_api_response")
        if not url:
            return [], "error", False, None
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.request(
                    method.upper(), url,
                    content=body.encode() if body else None,
                    headers={"Content-Type": "application/json"} if body else {},
                )
            resp.raise_for_status()
            if save_as:
                variables[save_as] = resp.text
            return [], "success", False, None
        except Exception as e:
            variables["_api_error"] = str(e)
            return [], "error", False, None

    # DATABASE — contacts table supported
    if t == "find_record":
        db = ctx.get("db")
        table = (d.get("table") or "").strip().lower()
        if db is not None and table in ("contact", "contacts"):
            try:
                import json as _json
                raw = _interpolate(d.get("conditions", "") or "{}", variables)
                try:
                    conds = _json.loads(raw) if raw.strip() else {}
                except Exception:
                    conds = {}
                stmt = select(Contact).where(
                    Contact.workspace_id == ctx["workspace_id"]
                )
                if conds.get("phone"):
                    stmt = stmt.where(Contact.phone == str(conds["phone"]).strip())
                if conds.get("name"):
                    stmt = stmt.where(Contact.name.ilike(f"%{conds['name']}%"))
                if conds.get("email"):
                    stmt = stmt.where(Contact.email == str(conds["email"]).strip())
                res = await db.execute(stmt.limit(1))
                found = res.scalar_one_or_none()
                if found is not None:
                    variables["_record_id"]    = str(found.id)
                    variables["_record_name"]  = found.name or ""
                    variables["_record_phone"] = found.phone
                    variables["_record_email"] = found.email or ""
                    return [], "found", False, None
            except Exception as e:
                logger.error("flow_find_record_failed", error=str(e))
        return [], "not_found", False, None

    if t in ("create_record", "update_record"):
        db = ctx.get("db")
        table = (d.get("table") or "").strip().lower()
        if db is not None and table in ("contact", "contacts") and t == "create_record":
            try:
                import json as _json
                raw = _interpolate(d.get("data", "") or "{}", variables)
                try:
                    payload = _json.loads(raw) if raw.strip() else {}
                except Exception:
                    payload = {}
                phone = str(payload.get("phone", "")).strip()
                if phone:
                    res = await db.execute(
                        select(Contact).where(
                            Contact.workspace_id == ctx["workspace_id"],
                            Contact.phone == phone,
                        )
                    )
                    if res.scalar_one_or_none() is None:
                        db.add(Contact(
                            workspace_id=ctx["workspace_id"],
                            phone=phone,
                            name=(str(payload.get("name", "")).strip() or None),
                            email=(str(payload.get("email", "")).strip() or None),
                            city=(str(payload.get("city", "")).strip() or None),
                            source="flow", status="new",
                        ))
                        await db.flush()
                        logger.info("flow_create_record_applied", phone=phone)
            except Exception as e:
                logger.error("flow_create_record_failed", error=str(e))
        return [], "default", False, None

    # PAYMENT
    if t == "create_payment_link":
        amount = _interpolate(d.get("amount", ""), variables)
        desc   = _interpolate(d.get("description", ""), variables)
        link   = f"pay.example.com/{uuid.uuid4().hex[:8]}"
        variables["_payment_link"] = link
        msg = f"Payment Link: {link}\nAmount: {amount}\n{desc}"
        return [msg], "pending", False, None

    # UTILITIES
    if t == "datetime":
        fmt = d.get("format", "%Y-%m-%d %H:%M")
        variables["_current_datetime"] = datetime.now(timezone.utc).strftime(fmt)
        return [], "default", False, None
    if t == "random_number":
        mn = int(d.get("min", 1) or 1)
        mx = int(d.get("max", 100) or 100)
        variables["_random_number"] = random.randint(mn, mx)
        return [], "default", False, None
    if t == "formatter":
        var_name = d.get("variable_name", "")
        fmt_type = d.get("format_type", "uppercase")
        val      = str(variables.get(var_name, ""))
        if fmt_type == "uppercase":    val = val.upper()
        elif fmt_type == "lowercase":  val = val.lower()
        elif fmt_type == "capitalize": val = val.title()
        if var_name:
            variables[var_name] = val
        return [], "default", False, None

    # ── Newer nodes ───────────────────────────────────────────────────
    handled = await _exec_extra_node(t, d, variables, ctx)
    if handled is not None:
        return handled

    # END / STOP / RESTART
    if t == "end_flow":
        msg = _interpolate(d.get("completion_message", ""), variables)
        return ([msg] if msg else []), "stop", False, None
    if t == "stop_flow":
        return [], "stop", False, None
    if t == "restart_flow":
        return [], "restart", False, None

    logger.debug("flow_unknown_node", type=t)
    return [], "default", False, None


# ── Helpers for the newer nodes ───────────────────────────────────────

CONTACT_STATUSES = ("new", "contacted", "qualified", "converted", "lost")
PRIORITIES = ("none", "low", "medium", "high", "urgent")
_DB_ACTION_TYPES = (
    "add_tag", "remove_tag", "update_contact", "create_contact", "assign_agent",
    "transfer_chat", "create_record", "set_contact_attribute", "update_conversation",
    "add_note", "notify_email", "subscription",
)


def _split_csv(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    return [x.strip() for x in str(raw or "").split(",") if x.strip()]


def _list_rows(sections: Any, variables: dict) -> list[str]:
    """Row titles of a list message, in order (blank rows skipped)."""
    titles: list[str] = []
    for sec in sections if isinstance(sections, list) else []:
        for row in (sec or {}).get("rows", []) or []:
            title = _interpolate(str((row or {}).get("title", "")), variables).strip()[:24]
            if title:
                titles.append(title)
    return titles


def _list_as_text(title: str, desc: str, sections: Any, variables: dict) -> str:
    rows = _list_rows(sections, variables)
    lines = [x for x in (title, desc) if x and x.strip()]
    if rows:
        lines.append("\n".join(f"{i}. {r}" for i, r in enumerate(rows, 1)))
    return "\n\n".join(lines)


def _utc_offset(raw: Any) -> timedelta:
    m = re.fullmatch(r"([+-])?(\d{1,2}):?(\d{2})?", str(raw or "+05:30").strip())
    if not m:
        return timedelta(hours=5, minutes=30)
    sign = -1 if m.group(1) == "-" else 1
    return sign * timedelta(hours=int(m.group(2)), minutes=int(m.group(3) or 0))


def _local_now(offset_raw: Any) -> datetime:
    return datetime.now(timezone.utc) + _utc_offset(offset_raw)


def _hhmm(raw: Any, default: int) -> int:
    m = re.fullmatch(r"(\d{1,2}):(\d{2})", str(raw or "").strip())
    if not m:
        return default
    return min(int(m.group(1)), 24) * 60 + min(int(m.group(2)), 59)


def _to_number(raw: Any) -> float | None:
    s = re.sub(r"[^\d.\-]", "", str(raw or "").replace(",", ""))
    try:
        return float(s) if s not in ("", "-", ".", "-.") else None
    except ValueError:
        return None


def _fmt_number(value: float, decimals: int) -> str:
    decimals = max(0, min(int(decimals), 6))
    text = f"{value:.{decimals}f}"
    return text


async def _graph_send(ctx: dict, payload: dict) -> str | None:
    """POST a message to the Cloud API. Returns the wamid, or None when
    there is no live WhatsApp context (test mode) or Meta rejects it."""
    if not (ctx.get("token") and ctx.get("phone_number_id") and ctx.get("to")):
        return None
    from app.core.config import settings
    body = {"messaging_product": "whatsapp", "to": ctx["to"], **payload}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(
                f"{settings.graph_api_base}/{ctx['phone_number_id']}/messages",
                json=body,
                headers={"Authorization": f"Bearer {ctx['token']}"},
            )
        resp.raise_for_status()
        return (resp.json().get("messages") or [{}])[0].get("id") or f"msg_{uuid.uuid4().hex}"
    except Exception as e:
        logger.error("flow_graph_send_failed", type=payload.get("type"), error=str(e)[:300])
        return None


async def _load_contact(ctx: dict) -> Contact | None:
    db, contact_id = ctx.get("db"), ctx.get("contact_id")
    if db is None or not contact_id:
        return None
    res = await db.execute(
        select(Contact).where(Contact.id == contact_id, Contact.workspace_id == ctx["workspace_id"])
    )
    return res.scalar_one_or_none()


async def _load_conversation(ctx: dict):
    db, conv_id = ctx.get("db"), ctx.get("conversation_id")
    if db is None or not conv_id:
        return None
    from app.models.messaging import Conversation
    res = await db.execute(
        select(Conversation).where(Conversation.id == conv_id, Conversation.workspace_id == ctx["workspace_id"])
    )
    return res.scalar_one_or_none()


async def _exec_extra_node(t: str, d: dict, variables: dict, ctx: dict):
    """Node types added with the flow-builder catalogue. Returns the usual
    (messages, handle, wait, save_as) tuple, or None for other types."""

    # SEND LINK BUTTON (interactive call-to-action URL)
    if t == "send_cta_url":
        body = _interpolate(d.get("message", ""), variables).strip()
        label = (_interpolate(d.get("button_text", ""), variables).strip() or "Open link")[:20]
        url = _interpolate(d.get("url", ""), variables).strip()
        footer = _interpolate(d.get("footer", ""), variables).strip()
        if not url.lower().startswith(("https://", "http://")):
            return ([body] if body else []), "default", False, None
        interactive: dict = {
            "type": "cta_url",
            "body": {"text": (body or label)[:1024]},
            "action": {"name": "cta_url", "parameters": {"display_text": label, "url": url}},
        }
        if footer:
            interactive["footer"] = {"text": footer[:60]}
        wamid = await _graph_send(ctx, {"type": "interactive", "interactive": interactive})
        if wamid:
            await _save_bot_message_to_db(ctx, wamid, f"{body}\n\n[{label}] {url}".strip(), "interactive")
            return [], "default", False, None
        return [f"{body}\n\n{label}: {url}".strip()], "default", False, None

    # SEND LOCATION
    if t == "send_location":
        lat = _to_number(_interpolate(str(d.get("latitude", "")), variables))
        lng = _to_number(_interpolate(str(d.get("longitude", "")), variables))
        name = _interpolate(d.get("name", ""), variables).strip()
        address = _interpolate(d.get("address", ""), variables).strip()
        if lat is None or lng is None or not (-90 <= lat <= 90) or not (-180 <= lng <= 180):
            return [], "default", False, None
        loc: dict = {"latitude": lat, "longitude": lng}
        if name:
            loc["name"] = name[:100]
        if address:
            loc["address"] = address[:300]
        wamid = await _graph_send(ctx, {"type": "location", "location": loc})
        text = f"📍 {name or 'Location'}{f' — {address}' if address else ''}\nhttps://maps.google.com/?q={lat},{lng}"
        if wamid:
            await _save_bot_message_to_db(ctx, wamid, text, "location")
            return [], "default", False, None
        return [text], "default", False, None

    # BUSINESS HOURS — branch open / closed
    if t == "business_hours":
        now = _local_now(d.get("utc_offset", "+05:30"))
        days = {x[:3].lower() for x in _split_csv(d.get("days_raw") or "Mon,Tue,Wed,Thu,Fri,Sat")}
        start, end = _hhmm(d.get("start_time"), 9 * 60), _hhmm(d.get("end_time"), 18 * 60)
        cur = now.hour * 60 + now.minute
        in_time = (start <= cur < end) if start < end else (cur >= start or cur < end)
        is_open = now.strftime("%a").lower()[:3] in days and in_time
        variables["_business_open"] = "yes" if is_open else "no"
        return [], ("open" if is_open else "closed"), False, None

    # RANDOM SPLIT (A/B test)
    if t == "random_split":
        try:
            pct = max(1, min(99, int(float(d.get("percent_a", 50) or 50))))
        except (TypeError, ValueError):
            pct = 50
        branch = "a" if random.randint(1, 100) <= pct else "b"
        variables["_split"] = branch.upper()
        return [], branch, False, None

    # CALCULATE
    if t == "calculate":
        a = _to_number(_interpolate(str(d.get("left", "")), variables))
        b = _to_number(_interpolate(str(d.get("right", "")), variables))
        op = d.get("operator", "*")
        save_as = str(d.get("variable_name") or "result").strip() or "result"
        if a is None or b is None or (op in ("/", "%") and b == 0):
            variables[save_as] = ""
            return [], "error", False, None
        res = {"+": a + b, "-": a - b, "*": a * b, "/": a / b if b else 0, "%": a * b / 100}.get(op, a * b)
        variables[save_as] = _fmt_number(res, d.get("decimals", 2) or 0)
        return [], "success", False, None

    # FORMAT TEXT
    if t == "format_text":
        text = _interpolate(str(d.get("text", "")), variables)
        op = d.get("operation", "trim")
        if op == "uppercase":
            text = text.upper()
        elif op == "lowercase":
            text = text.lower()
        elif op == "capitalize":
            text = text.strip().title()
        elif op == "digits_only":
            text = re.sub(r"\D", "", text)
        elif op == "first_word":
            text = (text.strip().split() or [""])[0]
        text = text.strip()
        save_as = str(d.get("variable_name") or "formatted").strip() or "formatted"
        variables[save_as] = text
        return [], "default", False, None

    # DATE & TIME
    if t == "get_datetime":
        fmt = d.get("format") or "%d/%m/%Y %H:%M"
        if fmt not in ("%d/%m/%Y", "%d/%m/%Y %H:%M", "%H:%M", "%A", "%Y-%m-%d", "%d %B %Y"):
            fmt = "%d/%m/%Y %H:%M"
        save_as = str(d.get("variable_name") or "current_datetime").strip() or "current_datetime"
        variables[save_as] = _local_now(d.get("utc_offset", "+05:30")).strftime(fmt)
        return [], "default", False, None

    # CONTACT CUSTOM FIELD
    if t == "set_contact_attribute":
        key = re.sub(r"[^\w]", "_", _interpolate(str(d.get("key", "")), variables).strip())[:64]
        value = _interpolate(str(d.get("value", "")), variables).strip()[:1000]
        if key:
            variables[key] = value
        contact = await _load_contact(ctx) if key else None
        if contact is not None:
            contact.attributes = {**(contact.attributes or {}), key: value}
            await ctx["db"].flush()
        return [], "default", False, None

    # OPT-IN / OPT-OUT
    if t == "subscription":
        contact = await _load_contact(ctx)
        if contact is not None:
            if d.get("action") == "opt_out":
                contact.opted_in = False
                contact.opted_out_at = datetime.now(timezone.utc)
            else:
                contact.opted_in = True
                contact.opted_out_at = None
            await ctx["db"].flush()
        return [], "default", False, None

    # CONVERSATION — priority / close
    if t == "update_conversation":
        conv = await _load_conversation(ctx)
        if conv is not None:
            priority = str(d.get("priority") or "")
            if priority in PRIORITIES:
                conv.priority = priority
            if d.get("status") == "resolved":
                conv.status = "resolved"
                conv.resolved_at = datetime.now(timezone.utc)
            await ctx["db"].flush()
        return [], "default", False, None

    # INTERNAL NOTE (only the team sees it in the Inbox)
    if t == "add_note":
        text = _interpolate(str(d.get("note", "")), variables).strip()
        conv = await _load_conversation(ctx) if text else None
        if conv is not None:
            from app.models.messaging import Message
            ctx["db"].add(Message(
                workspace_id=ctx["workspace_id"], conversation_id=conv.id, contact_id=conv.contact_id,
                direction="note", message_type="note", content=f"🤖 {text}"[:4000],
                payload={"mentions": [], "by_flow": True}, status="note", sent_by_id=None,
            ))
            await ctx["db"].flush()
        return [], "default", False, None

    # EMAIL ALERT to the team
    if t == "notify_email":
        to_list = [x for x in _split_csv(_interpolate(str(d.get("to", "")), variables)) if "@" in x][:5]
        subject = _interpolate(str(d.get("subject", "")), variables).strip()[:200] or "New WhatsApp lead"
        body = _interpolate(str(d.get("body", "")), variables).strip()[:5000]
        sent = False
        if to_list and ctx.get("db") is not None:
            import html as _html
            from app.services.email_service import send_email
            html_body = "<div style='font-family:Arial,sans-serif;font-size:14px;line-height:1.5'>" + \
                _html.escape(body).replace("\n", "<br>") + "</div>"
            for addr in to_list:
                sent = await send_email(addr, subject, html_body) or sent
        variables["_email_sent"] = "yes" if sent else "no"
        return [], "default", False, None

    return None


# ── Answer validation for "Ask …" steps ───────────────────────────────

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
_DATE_FORMATS = ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y-%m-%d", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d %B %Y")
_RETRY_DEFAULTS = {
    "ask_email": "That doesn't look like a valid email. Please send it again (example: name@gmail.com).",
    "ask_phone": "Please send a valid phone number with country code (example: +919876543210).",
    "ask_number": "Please reply with a number only.",
    "ask_date": "Please send the date as DD/MM/YYYY (example: 25/12/2026).",
    "ask_file": "Please send a photo or a document file.",
}
VALIDATED_ASK_TYPES = tuple(_RETRY_DEFAULTS)


def _validate_answer(node: dict, reply: str, reply_type: str) -> tuple[bool, str]:
    t, d = node.get("type", ""), node.get("data", {})
    value = (reply or "").strip()
    if t == "ask_email":
        return bool(_EMAIL_RE.match(value)), value.lower()
    if t == "ask_phone":
        digits = re.sub(r"[\s\-().]", "", value)
        return bool(re.fullmatch(r"\+?\d{7,15}", digits)), digits
    if t == "ask_number":
        num = _to_number(value) if re.search(r"\d", value) else None
        if num is None or re.search(r"[A-Za-z]", value):
            return False, value
        mn, mx = _to_number(d.get("min")), _to_number(d.get("max"))
        if (mn is not None and num < mn) or (mx is not None and num > mx):
            return False, value
        return True, _fmt_number(num, 0 if num == int(num) else 2)
    if t == "ask_date":
        for fmt in _DATE_FORMATS:
            try:
                return True, datetime.strptime(value, fmt).strftime("%d/%m/%Y")
            except ValueError:
                continue
        return False, value
    if t == "ask_file":
        return reply_type in ("image", "video", "audio", "document"), value
    return True, value


def _answer_step(node: dict, variables: dict, reply: str, reply_type: str) -> tuple[str, str | None, str]:
    """Check a reply to a waiting "Ask …" step.
    Returns (action, retry_message, value): action is "ok", "retry"
    (ask again, stay on the step) or "invalid" (retries used up)."""
    t, d = node.get("type", ""), node.get("data", {})
    if t not in VALIDATED_ASK_TYPES or d.get("validate") == "off":
        variables.pop("__attempts__", None)
        return "ok", None, reply
    ok, value = _validate_answer(node, reply, reply_type)
    if ok:
        variables.pop("__attempts__", None)
        return "ok", None, value
    try:
        max_retries = max(0, min(5, int(d.get("max_retries", 2))))
    except (TypeError, ValueError):
        max_retries = 2
    attempts = int(variables.get("__attempts__", 0) or 0) + 1
    if attempts <= max_retries:
        variables["__attempts__"] = attempts
        msg = _interpolate(str(d.get("retry_message") or ""), variables).strip() or _RETRY_DEFAULTS[t]
        if t == "ask_number" and not str(d.get("retry_message") or "").strip():
            mn, mx = _to_number(d.get("min")), _to_number(d.get("max"))
            fmt = lambda x: _fmt_number(x, 0 if x == int(x) else 2)  # noqa: E731
            if mn is not None and mx is not None:
                msg = f"Please reply with a number from {fmt(mn)} to {fmt(mx)}."
            elif mn is not None:
                msg = f"Please reply with a number of at least {fmt(mn)}."
            elif mx is not None:
                msg = f"Please reply with a number up to {fmt(mx)}."
        return "retry", msg, reply
    variables.pop("__attempts__", None)
    return "invalid", None, reply


# ── Walk graph until wait/stop ─────────────────────────────────────────

async def _walk_until_wait(
    nodes: list[dict],
    edges: list[dict],
    start_node: dict,
    variables: dict,
    ctx: dict,
) -> tuple[list[str], str | None, str | None]:
    all_messages: list[str] = []
    current = start_node
    steps   = 0

    while current and steps < MAX_STEPS:
        steps    += 1
        node_id   = current.get("id", "")
        node_type = current.get("type", "")

        try:
            msgs, handle, wait, save_as = await _exec_node(
                current, variables, ctx
            )
        except Exception as e:
            logger.error("node_exec_error", node_type=node_type, error=str(e))
            break

        all_messages.extend(m for m in msgs if m and m.strip())

        if node_type == "go_to_flow":
            target = await _load_target_flow(ctx, variables.pop("_goto_flow", ""))
            if target is None or not (target.nodes or []):
                logger.warning("flow_goto_target_missing")
                return all_messages, None, None
            ctx["_active_flow"] = target
            nodes, edges = list(target.nodes or []), list(target.edges or [])
            current = _first_runnable_node(nodes, edges)
            continue

        if handle == "stop" or node_type in ("end_flow", "stop_flow"):
            return all_messages, None, None

        if wait:
            return all_messages, node_id, save_as

        next_id = _next_node_id(edges, node_id, handle)
        if next_id is None:
            return all_messages, None, None

        current = _find_node(nodes, next_id)

    return all_messages, None, None


def _first_runnable_node(nodes: list[dict], edges: list[dict]) -> dict | None:
    """Start node, skipping over the trigger to the first real step."""
    start = _find_start_node(nodes, edges)
    if start is not None and start.get("type", "") in TRIGGER_TYPES:
        next_id = _next_node_id(edges, start.get("id", ""))
        return _find_node(nodes, next_id) if next_id else None
    return start


async def _load_target_flow(ctx: dict, target: str) -> ChatbotFlow | None:
    """Resolve a Go To Flow target (flow id, or exact flow name) inside
    the same workspace."""
    target = (target or "").strip()
    db = ctx.get("db") or ctx.get("lookup_db")
    workspace_id = ctx.get("workspace_id")
    if not target or db is None or workspace_id is None:
        return None
    stmt = select(ChatbotFlow).where(ChatbotFlow.workspace_id == workspace_id)
    try:
        stmt = stmt.where(ChatbotFlow.id == uuid.UUID(target))
    except ValueError:
        stmt = stmt.where(ChatbotFlow.name == target)
    res = await db.execute(stmt.limit(1))
    return res.scalar_one_or_none()


def _reply_handle(node: dict, variables: dict, save_as: str | None, user_reply: str) -> str:
    """Store a user's reply on the waiting node and pick the branch to
    continue on. Shared by live sessions and the simulator."""
    node_type = node.get("type", "")
    variables["last_reply"] = user_reply
    if node_type == "send_buttons":
        node_data = node.get("data", {})
        user_input = user_reply.strip().lower()
        for i in range(1, 4):
            btn_label = _interpolate(node_data.get(f"button_{i}", ""), variables)
            if btn_label and user_input == btn_label.strip().lower():
                variables["_button_choice"] = btn_label
                return f"button_{i}"
        try:
            idx = int(user_reply.strip())
        except ValueError:
            idx = 0
        if 1 <= idx <= 3 and node_data.get(f"button_{idx}"):
            variables["_button_choice"] = _interpolate(node_data.get(f"button_{idx}", ""), variables)
            return f"button_{idx}"
        return "default"
    if node_type == "send_list":
        variables["_list_choice"] = user_reply
        rows = _list_rows(node.get("data", {}).get("sections"), variables)
        choice = user_reply.strip().lower()
        for k, title in enumerate(rows, 1):
            if choice == title.lower() or choice == str(k):
                variables["_list_choice"] = title
                return f"row_{k}"
        return "default"
    if save_as and save_as not in ("_button_choice", "_list_choice", "_wait_reply"):
        variables[save_as] = user_reply
    return "default"


async def simulate_flow(
    nodes: list[dict],
    edges: list[dict],
    *,
    variables: dict | None = None,
    waiting_node_id: str | None = None,
    save_as: str | None = None,
    reply: str | None = None,
    lookup_db: AsyncSession | None = None,
    workspace_id: uuid.UUID | None = None,
) -> dict:
    """Dry-run a flow for the builder's Test panel.

    Nothing is sent to WhatsApp and nothing is written to the database —
    contact/tag/agent steps are reported but skipped. The caller keeps
    the returned state and posts it back with the tester's reply to
    continue, so the panel can behave like a real chat."""
    variables = {"contact_name": "Test Customer", "contact_phone": "+910000000000", **(variables or {})}
    ctx: dict = {"simulate": True, "lookup_db": lookup_db, "workspace_id": workspace_id}
    steps: list[dict] = []
    out: list[dict] = []

    def done(status: str, error: str | None = None, wait_id: str | None = None, wait_as: str | None = None) -> dict:
        return {
            "status": status, "error": error, "messages": out, "steps": steps,
            "variables": variables, "waiting_node_id": wait_id, "save_as": wait_as,
            "active_flow_id": str(ctx["_active_flow"].id) if ctx.get("_active_flow") is not None else None,
        }

    if not nodes:
        return done("error", "This flow is empty. Add a trigger and at least one step.")

    if waiting_node_id:
        node = _find_node(nodes, waiting_node_id)
        if node is None:
            return done("error", "The step this test was waiting on no longer exists. Restart the test.")
        reply_type = "document" if node.get("type") == "ask_file" else "text"
        action, retry_msg, value = _answer_step(node, variables, reply or "", reply_type)
        if action == "retry":
            out.append({"node_id": waiting_node_id, "text": retry_msg, "buttons": []})
            steps.append({"node_id": waiting_node_id, "type": node.get("type", ""), "status": "ok",
                          "handle": "retry", "note": "Answer was not valid — asked again."})
            return done("waiting", wait_id=waiting_node_id, wait_as=save_as)
        if action == "invalid":
            if save_as:
                variables[save_as] = reply or ""
            handle = "invalid"
        else:
            handle = _reply_handle(node, variables, save_as, value)
        next_id = _next_node_id(edges, waiting_node_id, handle)
        current = _find_node(nodes, next_id) if next_id else None
        if current is None:
            return done("completed")
    else:
        current = _find_start_node(nodes, edges)

    count = 0
    while current is not None and count < MAX_STEPS:
        count += 1
        node_id, node_type = current.get("id", ""), current.get("type", "")
        started = datetime.now(timezone.utc)
        try:
            msgs, handle, wait, wait_as = await _exec_node(current, variables, ctx)
        except Exception as e:  # pragma: no cover - defensive
            steps.append({"node_id": node_id, "type": node_type, "status": "error", "error": str(e)})
            return done("error", f"Step '{node_type}' failed: {e}")
        ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        step = {"node_id": node_id, "type": node_type, "status": "ok", "handle": handle, "duration_ms": ms}
        if node_type in _DB_ACTION_TYPES:
            step["note"] = "Skipped in test mode — runs for real on live chats."
        steps.append(step)

        buttons: list[str] = []
        if node_type == "send_buttons":
            data = current.get("data", {})
            buttons = [b for b in (_interpolate(data.get(f"button_{i}", ""), variables).strip() for i in range(1, 4)) if b]
            text = _interpolate(data.get("message", ""), variables) or "Please choose:"
            out.append({"node_id": node_id, "text": text, "buttons": buttons})
        else:
            for m in msgs:
                if m and m.strip():
                    out.append({"node_id": node_id, "text": m, "buttons": []})
        if node_type in ("send_image", "send_video", "send_audio", "send_document"):
            data = current.get("data", {})
            url = data.get("image_url") or data.get("video_url") or data.get("audio_url") or data.get("file_url") or ""
            label = node_type.replace("send_", "").title()
            caption = _interpolate(data.get("caption", "") or data.get("file_name", ""), variables)
            out.append({"node_id": node_id, "text": f"[{label}] {caption or url}".strip(), "buttons": [], "media": url or None})

        if node_type == "go_to_flow":
            target = await _load_target_flow(ctx, variables.pop("_goto_flow", ""))
            if target is None or not (target.nodes or []):
                return done("error", "Go To Flow: the target flow was not found or is empty.")
            ctx["_active_flow"] = target
            nodes, edges = list(target.nodes or []), list(target.edges or [])
            current = _first_runnable_node(nodes, edges)
            continue

        if handle == "stop" or node_type in ("end_flow", "stop_flow"):
            return done("completed")
        if wait:
            return done("waiting", wait_id=node_id, wait_as=wait_as)
        next_id = _next_node_id(edges, node_id, handle)
        current = _find_node(nodes, next_id) if next_id else None

    if count >= MAX_STEPS:
        return done("error", f"Stopped after {MAX_STEPS} steps — the flow probably loops back on itself.")
    return done("completed")


# ── PUBLIC API ─────────────────────────────────────────────────────────

async def start_flow_session(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    flow: ChatbotFlow,
    contact: Contact,
    trigger_data: dict | None = None,
    ctx: dict | None = None,
) -> list[str]:
    """
    Start a new flow for a contact.
    Returns list[str] of plain text messages to send via WhatsApp.
    Interactive messages (buttons/images/lists) are sent directly
    from node handlers and saved to DB — NOT returned here.
    Uses FlowSession.status (NOT is_active field).
    """
    ctx   = ctx or {}
    nodes: list[dict] = flow.nodes or []
    edges: list[dict] = flow.edges or []

    if not nodes:
        logger.warning("flow_no_nodes", flow_id=str(flow.id))
        return []

    # Close existing active sessions (use status, not is_active)
    existing = await db.execute(
        select(FlowSession)
        .where(FlowSession.workspace_id == workspace_id)
        .where(FlowSession.contact_id == contact.id)
        .where(FlowSession.status.in_(["active", "waiting"]))
    )
    for s in existing.scalars().all():
        s.status = "completed"
    await db.flush()

    start_node = _find_start_node(nodes, edges)
    if start_node is None:
        return []

    variables = {
        "contact_name": contact.name or "",
        "contact_phone": contact.phone or "",
        **(trigger_data or {}),
    }

    # Skip trigger node → go to first real node
    first_node = _first_runnable_node(nodes, edges)

    if first_node is None:
        logger.warning("flow_no_node_after_trigger", flow_id=str(flow.id))
        return []

    logger.info("flow_starting",
        flow_id=str(flow.id),
        flow_name=flow.name,
        first_node=first_node.get("type"),
        node_count=len(nodes),
    )

    messages, stopped_at_id, save_as = await _walk_until_wait(
        nodes, edges, first_node, variables, ctx
    )

    logger.info("flow_walk_done",
        messages=len(messages),
        stopped_at=stopped_at_id,
        save_as=save_as,
    )

    if stopped_at_id:
        session = FlowSession(
            workspace_id=workspace_id,
            flow_id=ctx.get("_active_flow", flow).id,
            contact_id=contact.id,
            current_node_id=stopped_at_id,
            # __root_flow__: the flow the customer started in (a Go To Flow
            # can move the session to another flow). Turning that flow off
            # stops the session too.
            variables={**variables, "__save_as__": save_as or "", "__root_flow__": str(flow.id)},
            status="waiting",
        )
        db.add(session)
        await db.flush()
        logger.info("flow_session_saved",
            flow_id=str(flow.id),
            node=stopped_at_id,
            save_as=save_as,
        )
    else:
        session = FlowSession(
            workspace_id=workspace_id,
            flow_id=flow.id,
            contact_id=contact.id,
            current_node_id=None,
            variables=variables,
            status="completed",
        )
        db.add(session)
        await db.flush()
        logger.info("flow_completed", flow_id=str(flow.id))

    return messages


async def resume_flow_session(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    flow: ChatbotFlow,
    session: FlowSession,
    contact: Contact,
    user_reply: str,
    ctx: dict | None = None,
) -> list[str]:
    """
    Resume a waiting flow with user's reply.
    Returns list[str] of next plain text messages.
    """
    ctx   = ctx or {}
    nodes: list[dict] = flow.nodes or []
    edges: list[dict] = flow.edges or []

    variables       = dict(session.variables or {})
    save_as         = variables.pop("__save_as__", None)
    current_node_id = session.current_node_id

    current_node = _find_node(nodes, current_node_id or "")
    if current_node is None:
        session.status = "completed"
        await db.flush()
        return []

    action, retry_msg, value = _answer_step(
        current_node, variables, user_reply, str(ctx.get("reply_type") or "text")
    )
    if action == "retry":
        # Ask again and keep waiting on the same step.
        session.variables = {**variables, "__save_as__": save_as or ""}
        await db.flush()
        return [retry_msg] if retry_msg else []
    if action == "invalid":
        if save_as:
            variables[save_as] = user_reply
        chosen_handle = "invalid"
    else:
        chosen_handle = _reply_handle(current_node, variables, save_as, value)

    # Move to next node
    next_id = _next_node_id(edges, current_node_id or "", chosen_handle)
    if next_id is None:
        session.status = "completed"
        await db.flush()
        logger.info("flow_session_completed_no_next", flow_id=str(flow.id))
        return []

    next_node = _find_node(nodes, next_id)
    if next_node is None:
        session.status = "completed"
        await db.flush()
        return []

    messages, stopped_at_id, new_save_as = await _walk_until_wait(
        nodes, edges, next_node, variables, ctx
    )

    if stopped_at_id:
        if ctx.get("_active_flow") is not None:
            session.flow_id = ctx["_active_flow"].id
        session.current_node_id = stopped_at_id
        session.variables       = {**variables, "__save_as__": new_save_as or ""}
        session.status          = "waiting"
        await db.flush()
        logger.info("flow_session_updated",
            flow_id=str(flow.id), node=stopped_at_id)
    else:
        session.status    = "completed"
        session.variables = variables
        await db.flush()
        logger.info("flow_session_completed_after_resume",
            flow_id=str(flow.id))

    return messages


# ── Media send helper ──────────────────────────────────────────────────

async def _send_media(
    ctx: dict, media_type: str, url: str, caption: str | None
) -> None:
    if not ctx.get("token") or not url:
        return
    from app.core.config import settings
    payload = {
        "messaging_product": "whatsapp",
        "to": ctx["to"],
        "type": media_type,
        media_type: {"link": url},
    }
    if caption:
        payload[media_type]["caption"] = caption
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            await client.post(
                f"{settings.graph_api_base}/{ctx['phone_number_id']}/messages",
                json=payload,
                headers={"Authorization": f"Bearer {ctx['token']}"},
            )
    except Exception as e:
        logger.error("flow_media_send_failed", error=str(e))


# ── Legacy compatibility wrappers ──────────────────────────────────────

async def start_flow(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    flow: ChatbotFlow,
    contact: Contact,
    trigger_data: dict | None = None,
    ctx: dict | None = None,
    is_test: bool = False,
) -> tuple[Any, list]:
    msgs = await start_flow_session(
        db, workspace_id, flow, contact, trigger_data, ctx
    )
    return None, [{"output_data": {"message": m}} for m in msgs]


async def resume_flow(
    db: AsyncSession,
    workspace_id: uuid.UUID,
    flow: ChatbotFlow,
    execution: Any,
    contact: Contact,
    user_reply: str,
    ctx: dict | None = None,
) -> tuple[Any, list]:
    from app.repositories.chatbot_repository import FlowSessionRepository
    repo    = FlowSessionRepository(db)
    session = await repo.get_active(workspace_id, contact.id)
    if session is None:
        return None, []
    msgs = await resume_flow_session(
        db, workspace_id, flow, session, contact, user_reply, ctx
    )
    return None, [{"output_data": {"message": m}} for m in msgs]