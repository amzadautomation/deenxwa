"""
"Create flow with AI": the customer describes a flow in plain words and
their own AI provider (AI Hub key) drafts it, using what DeenX knows about
the business: AI settings (category, instructions, language, tone), the
knowledge base and the product catalogue.

The model returns flow JSON; everything here is checked and cleaned before
it reaches the builder:
  - only step types the engine runs and that need no IDs from the customer,
  - only known fields per step, with length caps,
  - exactly one trigger, unique ids, and connections only from outputs
    that step really has (one connection per output).
Positions are left at 0 so the frontend lays the flow out itself.
"""
from __future__ import annotations

import json
import re
import uuid

import structlog
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = structlog.get_logger()

MAX_NODES = 40
PROMPT_MAX = 2000

# type -> allowed data keys
ALLOWED: dict[str, tuple[str, ...]] = {
    "keyword_trigger": ("keywords_raw", "match_type"),
    "new_message_trigger": (),
    "send_text": ("message", "footer"),
    "send_buttons": ("message", "button_1", "button_2", "button_3"),
    "send_list": ("title", "description", "sections"),
    "send_cta_url": ("message", "button_text", "url", "footer"),
    "send_image": ("image_url", "caption"),
    "send_location": ("name", "address", "latitude", "longitude"),
    "ask_question": ("question", "variable_name"),
    "ask_name": ("question", "variable_name"),
    "ask_phone": ("question", "variable_name", "validate", "retry_message", "max_retries"),
    "ask_email": ("question", "variable_name", "validate", "retry_message", "max_retries"),
    "ask_date": ("question", "variable_name", "validate", "retry_message", "max_retries"),
    "ask_number": ("question", "variable_name", "validate", "retry_message", "max_retries", "min", "max"),
    "if_else": ("variable", "operator", "value"),
    "switch": ("variable", "cases_raw", "match"),
    "business_hours": ("days_raw", "start_time", "end_time", "utc_offset"),
    "delay": ("seconds",),
    "save_variable": ("variable_name", "value"),
    "update_contact": ("name", "email", "city", "status"),
    "add_tag": ("tag_name",),
    "set_contact_attribute": ("key", "value"),
    "assign_agent": ("strategy",),
    "transfer_chat": ("team",),
    "add_note": ("note",),
    "update_conversation": ("priority", "status"),
    "end_flow": ("completion_message",),
}
TRIGGERS = {"keyword_trigger", "new_message_trigger"}
VALIDATED_ASK = {"ask_phone", "ask_email", "ask_date", "ask_number"}

STEP_GUIDE = """Step types you may use (type: data fields -> outputs):
TRIGGER (exactly one, first):
- keyword_trigger: keywords_raw (comma-separated words, e.g. "hi,hello,menu"), match_type ("contains"|"exact"|"starts_with") -> default
- new_message_trigger: {} -> default   (runs on EVERY incoming message; use only if asked)
MESSAGES:
- send_text: message (<=4096), footer? (<=60) -> default
- send_buttons: message (<=1024), button_1, button_2?, button_3? (each <=20 chars) -> button_1, button_2, button_3 (one per filled button)
- send_list: title (<=60), description, sections [{"title": "...", "rows": [{"title": "<=24 chars", "description": "<=72"}]}] (max 10 rows total) -> row_1..row_N (in order), default (any other reply)
- send_cta_url: message, button_text (<=20), url (https, ONLY a real URL from the business info) -> default
- send_image: image_url (ONLY a real https image URL from the business info), caption -> default
- send_location: name, address, latitude, longitude (ONLY if real coordinates are given) -> default
ASK THE USER (the reply is saved in variable_name):
- ask_question: question, variable_name -> default
- ask_name: question, variable_name ("contact_name") -> default
- ask_phone / ask_email / ask_date: question, variable_name, validate ("on") -> default, invalid
- ask_number: question, variable_name, validate ("on"), min?, max? -> default, invalid
LOGIC:
- if_else: variable, operator ("equals"|"not_equals"|"contains"|"starts_with"|"greater_than"|"less_than"|"is_empty"|"is_not_empty"), value -> true, false
- switch: variable, cases_raw (comma-separated values), match ("equals"|"contains") -> case_1..case_N, other
- business_hours: days_raw ("Mon,Tue,Wed,Thu,Fri,Sat"), start_time ("09:00"), end_time ("18:00"), utc_offset ("+05:30") -> open, closed
- delay: seconds (1-30) -> default
- save_variable: variable_name, value -> default
CONTACTS & TEAM:
- update_contact: name?, email?, city?, status? ("new"|"contacted"|"qualified"|"converted"|"lost") -> default
- add_tag: tag_name -> default
- set_contact_attribute: key (snake_case), value -> default
- assign_agent: strategy ("least_busy") -> default
- transfer_chat: team (short note for the team) -> default   (bot stops, a person replies from the Inbox)
- add_note: note (internal, only the team sees it) -> default
- update_conversation: priority? ("urgent"|"high"|"medium"|"low"), status? ("resolved") -> default
FINISH:
- end_flow: completion_message? -> (no outputs)

Variables usable in any text as {{name}}: contact_name, contact_phone, last_reply, _button_choice, _list_choice, and every variable_name saved earlier."""

RULES = """Rules:
- Reply with ONE JSON object only, no markdown, no comments:
  {"name": "...", "description": "...", "nodes": [{"id": "n1", "type": "...", "data": {...}}], "edges": [{"source": "n1", "sourceHandle": "default", "target": "n2"}]}
- Exactly one trigger step. Every other step must be reachable from it.
- Connect every output that matters (each button / list row gets its own path). One edge per output.
- End every path with end_flow, transfer_chat, or a step that clearly finishes the chat.
- Use only facts from the business information below. NEVER invent prices, offers, addresses, timings, phone numbers, links or stock. If a fact is missing, ask the customer, say the team will share it, or hand over with transfer_chat.
- WhatsApp style: short friendly messages, *bold* with single asterisks, 0-1 emoji per message.
- Collect leads properly: save answers with ask_* steps, tag the contact (add_tag), set the lead stage (update_contact status), and add an internal note with the collected details when useful.
- Keep it focused: usually 6-25 steps, never more than 40."""


def _clip(v, n: int) -> str:
    return str(v if v is not None else "").strip()[:n]


def _var(v) -> str:
    s = re.sub(r"[^A-Za-z0-9_]", "_", str(v or "").replace("{", "").replace("}", "").strip())[:40]
    return s.strip("_") or "answer"


async def _business_context(db: AsyncSession, workspace_id: uuid.UUID, prompt: str) -> tuple[str, str]:
    """(business info text, reply language rule)."""
    from app.models.ai_config import AiSettings
    from app.models.catalogue import Product
    from app.models.identity import Workspace
    from app.services.ai_categories import CATEGORY_CATALOG
    from app.services.llm_service import knowledge_context

    ws = await db.get(Workspace, workspace_id)
    s = (await db.execute(select(AiSettings).where(AiSettings.workspace_id == workspace_id))).scalar_one_or_none()
    lines = [f"Business name: {ws.name if ws else 'this business'}"]
    if ws is not None and getattr(ws, "description", None):
        lines.append(f"About: {ws.description}")
    language = "Hinglish"
    if s is not None:
        cat = CATEGORY_CATALOG.get(s.business_category or "")
        if cat:
            lines.append(f"Business category: {cat['label']}. {cat['persona']}")
        if (s.system_prompt or "").strip():
            lines.append("Owner's instructions for the assistant:\n" + s.system_prompt.strip()[:3000])
        lines.append(f"Assistant name: {s.assistant_name}. Tone: {s.tone}.")
        language = s.language or "Hinglish"

    products = (await db.execute(
        select(Product).where(Product.workspace_id == workspace_id, Product.is_active.is_(True))
        .order_by(Product.updated_at.desc()).limit(25)
    )).scalars().all()
    if products:
        lines.append("Products / services (price in " + (products[0].currency or "INR") + "):")
        for p in products:
            price = f"{p.price / 100:g}" if p.price and p.price > 0 else "price on request"
            desc = f" — {_clip(p.description, 100)}" if p.description else ""
            lines.append(f"- {_clip(p.name, 80)}: {price}{desc}")

    kb = await knowledge_context(db, workspace_id, prompt)
    if kb:
        lines.append(kb.strip()[:6000])
    else:
        lines.append("(No knowledge base yet: do not state business facts that are not listed above.)")

    lang_rule = {
        "Hinglish": "Write the customer-facing messages in natural Hinglish (Hindi in Latin letters) unless the request asks for another language.",
        "Hindi": "Write the customer-facing messages in Hindi (Devanagari) unless the request asks for another language.",
        "English": "Write the customer-facing messages in English unless the request asks for another language.",
    }.get(language, "Write the customer-facing messages in the language of the request.")
    return "\n".join(lines), lang_rule


def _extract_json(text: str) -> dict:
    t = text.strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t, flags=re.I)
    start, end = t.find("{"), t.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("no JSON object")
    obj = json.loads(t[start:end + 1])
    if not isinstance(obj, dict):
        raise ValueError("not an object")
    return obj


def _clean_data(ntype: str, raw: dict) -> dict:
    d: dict = {}
    for k in ALLOWED[ntype]:
        if k not in raw or raw[k] is None:
            continue
        v = raw[k]
        if k == "sections":
            rows = []
            for sec in v if isinstance(v, list) else []:
                for r in (sec.get("rows") if isinstance(sec, dict) else None) or []:
                    if isinstance(r, dict) and _clip(r.get("title"), 24):
                        rows.append({"title": _clip(r.get("title"), 24), "description": _clip(r.get("description"), 72)})
            sec_title = _clip((v[0] or {}).get("title") if isinstance(v, list) and v and isinstance(v[0], dict) else "", 24) or "Options"
            d[k] = [{"title": sec_title, "rows": rows[:10]}]
        elif k in ("variable_name", "variable", "key"):
            d[k] = _var(v)
        elif k in ("seconds", "max_retries", "min", "max"):
            try:
                num = int(float(v))
            except (TypeError, ValueError):
                continue
            d[k] = max(1, min(30, num)) if k == "seconds" else max(0, min(5, num)) if k == "max_retries" else num
        elif k.startswith("button_") or k == "button_text":
            d[k] = _clip(v, 20)
        elif k in ("keywords_raw", "cases_raw", "days_raw"):
            items = v if isinstance(v, list) else str(v).split(",")
            d[k] = ", ".join(x for x in (_clip(i, 40) for i in items) if x)[:400]
        elif k in ("title", "footer"):
            d[k] = _clip(v, 60)
        elif k in ("message", "completion_message", "note"):
            d[k] = _clip(v, 4096)
        else:
            d[k] = _clip(v, 1024)
    if ntype == "keyword_trigger":
        d.setdefault("match_type", "contains")
        if d["match_type"] not in ("contains", "exact", "starts_with"):
            d["match_type"] = "contains"
    if ntype in VALIDATED_ASK:
        d["validate"] = "off" if d.get("validate") == "off" else "on"
    if ntype.startswith("ask_") and not d.get("variable_name"):
        d["variable_name"] = "contact_name" if ntype == "ask_name" else ntype.replace("ask_", "")
    if ntype == "assign_agent":
        d["strategy"] = "least_busy"  # a specific agent needs an id the AI doesn't have
    if ntype in ("send_cta_url", "send_image") and not re.match(r"^https://", d.get("url") or d.get("image_url") or ""):
        d["_invalid"] = True
    return d


def _outputs(ntype: str, d: dict) -> list[str]:
    if ntype == "end_flow":
        return []
    if ntype == "send_buttons":
        return [f"button_{i}" for i in (1, 2, 3) if d.get(f"button_{i}") or i == 1]
    if ntype == "send_list":
        n = len((d.get("sections") or [{}])[0].get("rows") or [])
        return [f"row_{i}" for i in range(1, n + 1)] + ["default"]
    if ntype in VALIDATED_ASK:
        return ["default"] if d.get("validate") == "off" else ["default", "invalid"]
    if ntype == "if_else":
        return ["true", "false"]
    if ntype == "switch":
        n = len([c for c in (d.get("cases_raw") or "").split(",") if c.strip()][:10])
        return [f"case_{i}" for i in range(1, n + 1)] + ["other"]
    if ntype == "business_hours":
        return ["open", "closed"]
    return ["default"]


def _sanitize(obj: dict) -> dict:
    raw_nodes = obj.get("nodes") if isinstance(obj.get("nodes"), list) else []
    nodes: list[dict] = []
    id_map: dict[str, str] = {}
    trigger_seen = False
    for i, n in enumerate(raw_nodes[:MAX_NODES]):
        if not isinstance(n, dict):
            continue
        ntype = str(n.get("type") or "").strip()
        if ntype not in ALLOWED:
            continue
        if ntype in TRIGGERS:
            if trigger_seen:
                continue
            trigger_seen = True
        data = _clean_data(ntype, n.get("data") if isinstance(n.get("data"), dict) else {})
        if data.pop("_invalid", False):
            # A link/image step without a real https URL: turn it into plain text.
            text = data.get("message") or data.get("caption") or ""
            if not text:
                continue
            ntype, data = "send_text", {"message": text}
        new_id = f"n{len(nodes) + 1}"
        id_map[str(n.get("id") or f"_{i}")] = new_id
        nodes.append({"id": new_id, "type": ntype, "position": {"x": 0, "y": 0}, "data": data})

    if not nodes:
        raise ValueError("no usable steps")
    if not trigger_seen:
        nodes.insert(0, {"id": "n0", "type": "keyword_trigger", "position": {"x": 0, "y": 0},
                         "data": {"keywords_raw": "hi, hello", "match_type": "contains"}})
    else:
        # The trigger goes first so the builder shows it at the top.
        nodes.sort(key=lambda x: x["type"] not in TRIGGERS)

    by_id = {n["id"]: n for n in nodes}
    edges: list[dict] = []
    used: set[tuple[str, str]] = set()
    for e in obj.get("edges") if isinstance(obj.get("edges"), list) else []:
        if not isinstance(e, dict):
            continue
        src, tgt = id_map.get(str(e.get("source"))), id_map.get(str(e.get("target")))
        handle = str(e.get("sourceHandle") or "default")
        if not src or not tgt or src == tgt or tgt not in by_id:
            continue
        node = by_id[src]
        outs = _outputs(node["type"], node["data"])
        if handle not in outs:
            if outs == ["default"]:
                handle = "default"
            else:
                continue
        if (src, handle) in used or by_id[tgt]["type"] in TRIGGERS:
            continue
        used.add((src, handle))
        edges.append({"id": f"e{len(edges) + 1}", "source": src, "sourceHandle": handle, "target": tgt})

    # A trigger we added (or one the model left unconnected) starts the first step.
    trig = nodes[0]
    if not any(e["source"] == trig["id"] for e in edges) and len(nodes) > 1:
        incoming = {e["target"] for e in edges}
        first = next((n for n in nodes[1:] if n["id"] not in incoming), nodes[1])
        edges.insert(0, {"id": "e0", "source": trig["id"], "sourceHandle": "default", "target": first["id"]})

    return {
        "name": _clip(obj.get("name"), 120) or "AI flow",
        "description": _clip(obj.get("description"), 500),
        "nodes": nodes,
        "edges": edges,
    }


async def generate_flow(db: AsyncSession, workspace_id: uuid.UUID, prompt: str) -> dict:
    from app.services.llm_service import assist_complete

    prompt = (prompt or "").strip()[:PROMPT_MAX]
    if len(prompt) < 10:
        raise HTTPException(status_code=400, detail="Describe the flow in a sentence or two.")
    business, lang_rule = await _business_context(db, workspace_id, prompt)
    system = (
        "You design WhatsApp chatbot flows for the DeenX flow builder. "
        "You turn the owner's request into a complete, working flow for THEIR business.\n\n"
        f"{STEP_GUIDE}\n\n{RULES}\n- {lang_rule}\n\n"
        f"Business information (the only source of facts):\n{business}"
    )
    user = f"Build this flow:\n{prompt}"

    last_err = ""
    for attempt in range(2):
        text = await assist_complete(
            db, workspace_id, system,
            user if attempt == 0 else f"{user}\n\nYour last answer could not be used ({last_err}). Reply with the JSON object only.",
            max_tokens=8000, temperature=0.3, timeout=90, source="flow_ai",
        )
        try:
            flow = _sanitize(_extract_json(text))
            logger.info("flow_ai_generated", steps=len(flow["nodes"]), edges=len(flow["edges"]))
            return flow
        except (ValueError, json.JSONDecodeError) as e:
            last_err = str(e)[:80]
            logger.warning("flow_ai_bad_output", attempt=attempt, error=last_err)
    raise HTTPException(
        status_code=502,
        detail="The AI couldn't produce a usable flow. Try again, or describe it more simply.",
    )
