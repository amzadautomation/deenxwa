"""
Real, action-taking AI tools — the part that turns the AI Chatbot from
"answers questions" into "does things." Each tool has:
  - an OpenAI-format function schema (also used, reshaped, for Anthropic)
  - an async executor that does the real work (DB writes, PDF
    generation, WhatsApp sends) and returns a short text result the
    model uses to compose its final reply to the customer.

Everything a tool does is made visible to the team in the Inbox: files
it sends appear as bot messages, and its other actions (lead updates,
appointment requests, handoffs) appear as internal notes from
"AI Assistant".

IMPLEMENTED_TOOLS is the source of truth for what's actually wired —
AiSettings.tools may have OTHER keys toggled on (placeholders like
"create_order", "refund") that simply won't appear in a model's tool
list because they're not here yet. Adding a new real tool = write the
executor, add its schema, register it below.
"""
import re
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger

logger = get_logger(__name__)

LEAD_ORDER = ["new", "contacted", "qualified", "converted"]
LEAD_LABEL = {"new": "New lead", "contacted": "Contacted", "qualified": "Qualified", "converted": "Customer"}


# ─── Tool schemas (OpenAI function-calling format) ──────────────────

TOOL_SCHEMAS: dict[str, dict] = {
    "generate_itinerary_pdf": {
        "type": "function",
        "function": {
            "name": "generate_itinerary_pdf",
            "description": (
                "Generate and send a professionally formatted day-by-day travel "
                "itinerary PDF to the customer on WhatsApp. Use this once you have "
                "enough detail (destination, trip length, and preferences/budget) "
                "to plan a real itinerary — plan it yourself, then call this tool "
                "with the full day-by-day plan."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "destination": {"type": "string", "description": "Trip destination, e.g. 'Manali, Himachal Pradesh'"},
                    "duration_label": {"type": "string", "description": "e.g. '4 Days / 3 Nights'"},
                    "days": {
                        "type": "array",
                        "description": "One entry per day of the trip, in order.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "day_number": {"type": "integer"},
                                "title": {"type": "string", "description": "Short theme for the day, e.g. 'Arrival & City Tour'"},
                                "activities": {"type": "array", "items": {"type": "string"}},
                                "notes": {"type": "string", "description": "Optional tip or caveat for the day"},
                            },
                            "required": ["day_number", "title", "activities"],
                        },
                    },
                    "budget_note": {
                        "type": "string",
                        "description": (
                            "Per-person price ONLY if it comes from the business's knowledge "
                            "base or catalogue; otherwise omit it (never invent prices)."
                        ),
                    },
                },
                "required": ["destination", "duration_label", "days"],
            },
        },
    },
    "generate_quotation_pdf": {
        "type": "function",
        "function": {
            "name": "generate_quotation_pdf",
            "description": (
                "Generate and send a price quotation PDF to the customer on WhatsApp. "
                "Every unit_price MUST come from the catalogue (search_product) or the "
                "business's knowledge base. Never invent or estimate prices: if a price "
                "is unknown, do not call this tool — tell the customer the team will "
                "share the exact price."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "subject": {"type": "string", "description": "Short title for the quotation, e.g. '2BHK Interior Design'"},
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "description": {"type": "string"},
                                "qty": {"type": "integer"},
                                "unit_price": {"type": "number", "description": "Price per unit in INR (whole rupees), from the catalogue or knowledge base"},
                            },
                            "required": ["description", "qty", "unit_price"],
                        },
                    },
                    "notes": {"type": "string", "description": "Payment terms, validity, or other fine print (only what the business stated)"},
                    "valid_until": {"type": "string", "description": "e.g. '15 Aug 2026' — optional"},
                },
                "required": ["subject", "items"],
            },
        },
    },
    "search_product": {
        "type": "function",
        "function": {
            "name": "search_product",
            "description": (
                "Search this business's product catalogue by name, keyword or SKU to "
                "check availability and the real price before recommending or quoting "
                "anything. Always use this before telling a customer a product's price."
            ),
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string", "description": "Product name, keyword or SKU, e.g. 'red cotton saree'"}},
                "required": ["query"],
            },
        },
    },
    "send_whatsapp": {
        "type": "function",
        "function": {
            "name": "send_whatsapp",
            "description": (
                "Send one catalogue product to the customer as a WhatsApp product card "
                "(photo + name + price + description). Use when the customer wants to see "
                "a product. Get the product_id from search_product first."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "product_id": {"type": "string", "description": "The id returned by search_product"},
                    "message": {"type": "string", "description": "Optional short line shown above the product, e.g. 'Here it is 👇'"},
                },
                "required": ["product_id"],
            },
        },
    },
    "search_customer": {
        "type": "function",
        "function": {
            "name": "search_customer",
            "description": (
                "Look up the profile of the customer you are chatting with right now "
                "(name, email, city, lead stage, tags, customer since). Only this customer — "
                "never anyone else. Use it to personalise replies or to avoid asking for "
                "details the business already has."
            ),
            "parameters": {"type": "object", "properties": {}},
        },
    },
    "book_appointment": {
        "type": "function",
        "function": {
            "name": "book_appointment",
            "description": (
                "Record an appointment/booking REQUEST once the customer has given a purpose "
                "and a preferred date/time. A team member confirms the exact slot — never tell "
                "the customer it is confirmed."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "purpose": {"type": "string", "description": "What the appointment is for, e.g. 'Property site visit', 'Dental checkup'"},
                    "preferred_time": {"type": "string", "description": "Customer's preferred date/time, in their own words"},
                    "customer_name": {"type": "string", "description": "Name the customer gave, if any"},
                },
                "required": ["purpose", "preferred_time"],
            },
        },
    },
    "crm_update": {
        "type": "function",
        "function": {
            "name": "crm_update",
            "description": (
                "Update this customer's lead record when you learn something important: what "
                "they want, how serious they are, a deal size. Call it when buying intent is "
                "clear or changes — not on every message."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "interest_summary": {"type": "string", "description": "One line: what they are interested in"},
                    "lead_stage": {
                        "type": "string",
                        "enum": ["contacted", "qualified", "converted"],
                        "description": "contacted = asked something; qualified = clear need and budget/timeline; converted = confirmed a purchase/booking",
                    },
                    "tags": {
                        "type": "array", "items": {"type": "string"},
                        "description": "Up to 3 short labels, e.g. 'Manali trip', 'Hot lead', 'Wholesale'",
                    },
                    "estimated_value_inr": {"type": "integer", "description": "Deal size in INR if the customer stated it, else omit"},
                },
                "required": ["interest_summary"],
            },
        },
    },
    "human_handoff": {
        "type": "function",
        "function": {
            "name": "human_handoff",
            "description": (
                "Hand this conversation over to a human team member — when the customer asks "
                "for a human, is upset, or asks something you cannot answer from the "
                "knowledge base. After this the bot stops replying in this chat."
            ),
            "parameters": {
                "type": "object",
                "properties": {"reason": {"type": "string", "description": "Why you're handing off, for the team's context"}},
                "required": ["reason"],
            },
        },
    },
}


# ─── Shared helpers ───────────────────────────────────────────────

async def _broadcast_message(workspace_id, conversation_id, msg, direction: str) -> None:
    from app.services.conversation_service import msg_json
    from app.websocket.manager import manager
    await manager.broadcast(str(workspace_id), "new_message", {
        "conversation_id": str(conversation_id), "direction": direction,
        "message": msg_json(msg), **({"bot": True} if direction == "outbound" else {}),
    })


async def _note(db: AsyncSession, workspace_id, conversation_id, contact_id, text: str) -> None:
    """Internal note from "AI Assistant": the team sees what the AI did."""
    from app.models.messaging import Message
    note = Message(
        workspace_id=workspace_id, conversation_id=conversation_id, contact_id=contact_id,
        direction="note", message_type="note", content=text.strip()[:4000],
        payload={"mentions": [], "source": "ai"}, status="note", sent_by_id=None,
    )
    db.add(note)
    await db.flush()
    await db.commit()
    await _broadcast_message(workspace_id, conversation_id, note, "note")


async def _record_outbound(db: AsyncSession, ctx: dict, *, wamid: str, message_type: str,
                           content: str, media_url: str | None = None,
                           mime: str | None = None, payload: dict | None = None) -> None:
    """Save something a tool sent so it shows in the Inbox as a bot message."""
    from app.models.messaging import Conversation, Message
    now = datetime.now(timezone.utc)
    msg = Message(
        workspace_id=ctx["workspace_id"], conversation_id=ctx["conversation_id"],
        contact_id=ctx["contact_id"], wamid=wamid or f"bot_{uuid.uuid4().hex}",
        direction="outbound", message_type=message_type, content=content[:4000],
        media_url=media_url, media_mime_type=mime, payload=payload or {},
        status="sent", sent_by_id=None,
    )
    db.add(msg)
    conv = await db.get(Conversation, ctx["conversation_id"])
    if conv is not None:
        conv.last_message_at = now
        conv.last_outbound_at = now
        conv.last_message_preview = content[:255]
    await db.flush()
    await db.commit()
    await _broadcast_message(ctx["workspace_id"], ctx["conversation_id"], msg, "outbound")


async def _add_tags(db: AsyncSession, workspace_id, contact_id, names: list[str]) -> list[str]:
    """Attach tags (created if missing) to the contact; returns the ones newly added."""
    from app.models.contact import ContactTag, Tag
    added: list[str] = []
    for raw in names[:3]:
        name = re.sub(r"\s+", " ", str(raw)).strip()[:64]
        if not name:
            continue
        tag = (await db.execute(select(Tag).where(
            Tag.workspace_id == workspace_id, func.lower(Tag.name) == name.lower()))).scalar_one_or_none()
        if tag is None:
            tag = Tag(workspace_id=workspace_id, name=name)
            db.add(tag)
            await db.flush()
        linked = (await db.execute(select(ContactTag).where(
            ContactTag.contact_id == contact_id, ContactTag.tag_id == tag.id))).scalar_one_or_none()
        if linked is None:
            db.add(ContactTag(contact_id=contact_id, tag_id=tag.id))
            added.append(tag.name)
    await db.flush()
    return added


async def _business_name(db, workspace_id) -> str:
    from app.models.whatsapp import WhatsAppAccount
    account = (await db.execute(
        select(WhatsAppAccount).where(WhatsAppAccount.workspace_id == workspace_id).limit(1)
    )).scalar_one_or_none()
    return account.verified_business_name if account and account.verified_business_name else "Us"


async def _send_pdf(db, ctx: dict, pdf_bytes: bytes, filename: str, caption: str) -> None:
    from app.services.conversation_service import send_whatsapp_document
    wamid, media_id = await send_whatsapp_document(
        token=ctx["token"], phone_number_id=ctx["phone_number_id"], to=ctx["to"],
        file_bytes=pdf_bytes, filename=filename, caption=caption,
    )
    await _record_outbound(
        db, ctx, wamid=wamid, message_type="document", content=caption,
        media_url=media_id, mime="application/pdf", payload={"filename": filename},
    )


# ─── Executors ────────────────────────────────────────────────────
# Every executor has the same signature: (db, workspace_id, conversation_id,
# contact_id, ctx, **args) -> str (short result text fed back to the model).
# ctx carries {"token", "phone_number_id", "to", "workspace_id",
# "conversation_id", "contact_id"} for tools that send on WhatsApp.

async def _find_day_photo(db, workspace_id, query: str) -> dict | None:
    """Photo for one itinerary day: the business's own photo library
    (matched by tag) first, then Unsplash, then none (text-only day)."""
    from app.models.photo_library import BusinessPhoto

    words = [w for w in query.lower().split() if len(w) > 2]
    if words:
        rows = (await db.execute(
            select(BusinessPhoto).where(BusinessPhoto.workspace_id == workspace_id)
        )).scalars().all()
        for photo in rows:
            tag_lower = photo.tag.lower()
            if any(w in tag_lower for w in words):
                return {"photo_bytes": photo.image_bytes, "attribution_text": None, "photographer_url": None}

    from app.services.unsplash_service import search_destination_photo
    return await search_destination_photo(query)


async def _exec_generate_itinerary_pdf(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.services.pdf_documents_premium import build_itinerary_pdf_premium

    business_name = await _business_name(db, workspace_id)
    day_photos: dict[int, dict] = {}
    photo_sources = {"library": 0, "unsplash": 0}
    for day in args["days"]:
        query = f"{args['destination']} {day.get('title', '')}".strip()
        result = await _find_day_photo(db, workspace_id, query)
        if result:
            day_photos[day["day_number"]] = result
            photo_sources["library" if result.get("attribution_text") is None else "unsplash"] += 1

    pdf_bytes = build_itinerary_pdf_premium(
        business_name=business_name,
        destination=args["destination"],
        duration_label=args["duration_label"],
        days=args["days"],
        budget_note=args.get("budget_note"),
        day_photos=day_photos or None,
    )
    filename = f"Itinerary_{args['destination'].split(',')[0].strip().replace(' ', '_')}.pdf"
    await _send_pdf(db, ctx, pdf_bytes, filename, f"Your {args['duration_label']} {args['destination']} itinerary 🧳")
    if day_photos:
        parts = []
        if photo_sources["library"]:
            parts.append(f"{photo_sources['library']} from your own photo library")
        if photo_sources["unsplash"]:
            parts.append(f"{photo_sources['unsplash']} from Unsplash")
        photo_note = f" with {len(day_photos)} real photo(s) ({', '.join(parts)})"
    else:
        photo_note = " (text-only, no matching photo found)"
    return (f"Itinerary PDF for {args['destination']} ({args['duration_label']}) was generated{photo_note} "
            "and sent to the customer on WhatsApp. Tell them briefly; do not repeat the whole plan.")


async def _exec_generate_quotation_pdf(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.contact import Contact
    from app.services.pdf_documents import build_quotation_pdf

    items = [i for i in args.get("items") or [] if float(i.get("unit_price") or 0) > 0]
    if not items:
        return ("Not sent: no real prices. Do not make up prices — tell the customer the team will "
                "share the exact quotation shortly.")
    business_name = await _business_name(db, workspace_id)
    contact = await db.get(Contact, contact_id)
    client_name = contact.name if contact and contact.name else "Customer"

    pdf_bytes = build_quotation_pdf(
        business_name=business_name, client_name=client_name, subject=args["subject"],
        items=items, notes=args.get("notes"), valid_until=args.get("valid_until"),
    )
    filename = f"Quotation_{args['subject'][:30].replace(' ', '_')}.pdf"
    await _send_pdf(db, ctx, pdf_bytes, filename, f"Your quotation — {args['subject']} 📄")
    total = sum(i.get("qty", 1) * i.get("unit_price", 0) for i in items)
    return f"Quotation PDF for '{args['subject']}' (total ₹{total:,.0f}) was generated and sent to the customer on WhatsApp."


_SEARCH_STOP = {"the", "and", "for", "with", "price", "rate", "kya", "hai", "ka", "ki", "ke", "me", "mein", "please", "show", "chahiye"}


async def _exec_search_product(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.catalogue import Product
    from app.services.conversation_service import _fmt_price

    query = str(args.get("query") or "").strip()
    words = [w for w in re.findall(r"\w+", query.lower()) if len(w) > 1 and w not in _SEARCH_STOP][:6]
    if not words:
        return "Ask the customer which product they mean."

    conds = []
    for w in words:
        like = f"%{w}%"
        conds += [Product.name.ilike(like), Product.description.ilike(like), Product.sku.ilike(like)]
    rows = (await db.execute(
        select(Product)
        .where(Product.workspace_id == workspace_id, Product.is_active.is_(True), or_(*conds))
        .limit(40)
    )).scalars().all()

    def score(p) -> int:
        name = p.name.lower()
        desc = (p.description or "").lower()
        return sum(3 if w in name else (1 if w in desc or w in (p.sku or "").lower() else 0) for w in words)

    rows = sorted(rows, key=score, reverse=True)[:6]
    if not rows:
        return (f"No product matching '{query}' in the catalogue. Tell the customer it isn't available "
                "right now and offer something similar or a team member's help. Do not invent products.")

    lines = []
    for p in rows:
        stock = "" if p.stock is None else (" · out of stock" if p.stock <= 0 else f" · {p.stock} in stock")
        desc = f" — {p.description[:120]}" if p.description else ""
        lines.append(f"- {p.name} · {_fmt_price(p.price, p.currency)}{stock}{desc} [product_id: {p.id}]")
    return ("Catalogue results (use only these prices; never show product_id to the customer):\n"
            + "\n".join(lines))


async def _exec_send_whatsapp(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.catalogue import Product
    from app.services.conversation_service import _fmt_price, graph_send

    try:
        pid = uuid.UUID(str(args.get("product_id", "")).strip())
    except ValueError:
        return "Invalid product_id. Call search_product first and use the product_id it returns."
    p = await db.get(Product, pid)
    if p is None or p.workspace_id != workspace_id or not p.is_active:
        return "That product is not in the catalogue. Call search_product first."

    caption = f"*{p.name}*\n{_fmt_price(p.price, p.currency)}"
    if p.description:
        caption += f"\n\n{p.description[:700]}"
    if args.get("message"):
        caption = f"{str(args['message']).strip()[:300]}\n\n{caption}"
    if p.image_url and p.image_url.startswith("https://"):
        body = {"type": "image", "image": {"link": p.image_url, "caption": caption[:1024]}}
    else:
        body = {"type": "text", "text": {"body": caption}}
    wamid = await graph_send(ctx["token"], ctx["phone_number_id"], ctx["to"], body)
    await _record_outbound(
        db, ctx, wamid=wamid, message_type="product", content=caption,
        payload={"product_id": str(p.id), "product_name": p.name, "image_url": p.image_url},
    )
    return (f"Product card for '{p.name}' was sent to the customer. Reply with one short line "
            "(e.g. ask if they want to order); do not repeat the product details.")


async def _exec_search_customer(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from sqlalchemy.orm import selectinload
    from app.models.contact import Contact
    from app.models.messaging import Conversation

    contact = (await db.execute(
        select(Contact).options(selectinload(Contact.tags))
        .where(Contact.id == contact_id, Contact.workspace_id == workspace_id)
    )).scalar_one_or_none()
    if contact is None:
        return "No saved profile for this customer yet."
    chats = (await db.execute(select(func.count()).where(
        Conversation.contact_id == contact_id, Conversation.workspace_id == workspace_id))).scalar_one()
    attrs = {k: v for k, v in (contact.attributes or {}).items()
             if not str(k).startswith(("_", "ai_")) and isinstance(v, (str, int, float))}
    parts = [
        f"Name: {contact.name or 'not saved'}",
        f"Email: {contact.email or 'not saved'}",
        f"City: {contact.city or 'not saved'}",
        f"Lead stage: {LEAD_LABEL.get(contact.status, contact.status)}",
        f"Tags: {', '.join(t.name for t in contact.tags) or 'none'}",
        f"Customer since: {contact.created_at:%d %b %Y}" if contact.created_at else "",
        f"Conversations so far: {chats}",
    ]
    if attrs:
        parts.append("Other details: " + "; ".join(f"{k}: {v}" for k, v in list(attrs.items())[:10]))
    return "Profile of the customer in this chat (use it naturally; don't read it out as a list):\n" + \
        "\n".join(x for x in parts if x)


async def _exec_book_appointment(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.contact import Contact
    from app.models.crm import CRMTask

    purpose = str(args.get("purpose") or "").strip()[:200]
    when = str(args.get("preferred_time") or "").strip()[:120]
    db.add(CRMTask(
        workspace_id=workspace_id,
        title=f"Appointment request: {purpose}"[:255],
        description=f"Customer requested: {purpose}\nPreferred time: {when}\n(Booked via AI Chatbot — confirm the exact slot with the customer.)",
        status="open",
    ))
    name = str(args.get("customer_name") or "").strip()[:255]
    if name:
        contact = await db.get(Contact, contact_id)
        if contact is not None and not contact.name:
            contact.name = name
    await _add_tags(db, workspace_id, contact_id, ["Appointment request"])
    await _note(db, workspace_id, conversation_id, contact_id,
                f"📅 Appointment request\nFor: {purpose}\nPreferred time: {when}"
                + (f"\nName: {name}" if name else "")
                + "\n\nPlease confirm the exact slot with the customer.")
    return ("Appointment request saved and the team was notified in the Inbox. Tell the customer their "
            "request is noted and the team will confirm the exact time shortly — do NOT say it is confirmed.")


async def _exec_crm_update(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.contact import Contact
    from app.models.crm import CRMLead

    contact = await db.get(Contact, contact_id)
    if contact is None:
        return "Customer not found."
    summary = str(args.get("interest_summary") or "").strip()[:500]
    value = args.get("estimated_value_inr")
    changes: list[str] = []

    # Lead stage only moves forward (never undoes a human's "Customer"/"Lost").
    stage = args.get("lead_stage")
    if stage in LEAD_ORDER and contact.status in LEAD_ORDER and \
            LEAD_ORDER.index(stage) > LEAD_ORDER.index(contact.status):
        contact.status = stage
        changes.append(f"Stage → {LEAD_LABEL[stage]}")

    added = await _add_tags(db, workspace_id, contact_id, list(args.get("tags") or []))
    if added:
        changes.append("Tags: " + ", ".join(added))

    attrs = dict(contact.attributes or {})
    if summary and attrs.get("ai_interest") != summary:
        attrs["ai_interest"] = summary
        contact.attributes = attrs
        changes.insert(0, f"Interest: {summary}")
    if value:
        changes.append(f"Deal size: ₹{int(value):,}")

    lead = (await db.execute(
        select(CRMLead).where(CRMLead.workspace_id == workspace_id, CRMLead.contact_id == contact_id)
    )).scalar_one_or_none()
    if lead:
        lead.notes = summary or lead.notes
        if value:
            lead.value = int(value)
    else:
        db.add(CRMLead(workspace_id=workspace_id, contact_id=contact_id, title=(summary or "Lead")[:255],
                       stage="new", value=int(value) if value else None, notes=summary))
    await db.flush()

    if changes:
        await _note(db, workspace_id, conversation_id, contact_id, "🎯 Lead updated by AI\n" + "\n".join(changes))
    else:
        await db.commit()
    return "Lead record updated. Do not mention this to the customer; just continue the conversation."


async def _exec_human_handoff(db, workspace_id, conversation_id, contact_id, ctx, **args) -> str:
    from app.models.messaging import Conversation
    from app.services.conversation_service import _broadcast_conv, _event

    reason = str(args.get("reason") or "not specified").strip()[:300]
    conv = await db.get(Conversation, conversation_id)
    if conv is not None and conv.handling != "requested":
        _event(db, conv, None, "handling", **{"from": conv.handling, "to": "requested", "reason": reason})
        conv.handling = "requested"
        await db.flush()
        await _note(db, workspace_id, conversation_id, contact_id, f"🙋 AI handed this chat to the team\nReason: {reason}")
        await _broadcast_conv(db, conv)
    return ("Chat handed to the team; the bot will stop replying here. Tell the customer a team member "
            "will reply shortly — keep it brief and reassuring.")


IMPLEMENTED_TOOLS = {
    "api_request": None,  # placeholder key: real tools come from AiSettings.custom_apis
    "generate_itinerary_pdf": _exec_generate_itinerary_pdf,
    "generate_quotation_pdf": _exec_generate_quotation_pdf,
    "search_product": _exec_search_product,
    "send_whatsapp": _exec_send_whatsapp,
    "search_customer": _exec_search_customer,
    "book_appointment": _exec_book_appointment,
    "crm_update": _exec_crm_update,
    "human_handoff": _exec_human_handoff,
}


def build_active_tool_schemas(enabled_tool_keys: set[str], custom_apis: list[dict] | None = None) -> list[dict]:
    """Only tools that are BOTH toggled on in settings AND actually
    implemented get offered to the model — an enabled-but-unimplemented
    toggle (e.g. "create_order") is silently a no-op rather than
    confusing the model into promising something that won't happen.
    With "api_request" on, each enabled custom API is one more tool."""
    schemas = [TOOL_SCHEMAS[k] for k in sorted(enabled_tool_keys) if k in TOOL_SCHEMAS and k in IMPLEMENTED_TOOLS]
    if "api_request" in enabled_tool_keys and custom_apis:
        from app.services.custom_api_service import build_schema
        schemas += [build_schema(d) for d in custom_apis if d.get("enabled", True) and d.get("tool_name")]
    return schemas


async def _exec_custom_api(tool_name: str, args: dict, db, workspace_id, contact_id) -> str:
    from app.models.ai_config import AiSettings
    from app.models.contact import Contact
    from app.services.custom_api_service import run_for_ai

    s = (await db.execute(select(AiSettings).where(AiSettings.workspace_id == workspace_id))).scalar_one_or_none()
    d = next((x for x in (s.custom_apis or []) if x.get("tool_name") == tool_name and x.get("enabled", True)), None) if s else None
    if d is None or not (s.tools or {}).get("api_request"):
        return f"Tool '{tool_name}' is not available."
    contact = await db.get(Contact, contact_id) if contact_id else None
    customer = {"phone": contact.phone if contact else "", "name": (contact.name if contact else "") or ""}
    return await run_for_ai(d, args or {}, customer)


async def execute_tool(
    tool_name: str, args: dict,
    db: AsyncSession, workspace_id: uuid.UUID, conversation_id: uuid.UUID,
    contact_id: uuid.UUID, ctx: dict,
) -> str:
    if tool_name.startswith("api_"):
        try:
            return await _exec_custom_api(tool_name, args, db, workspace_id, contact_id)
        except Exception as e:
            logger.error("custom_api_tool_failed", tool=tool_name, error=str(e)[:300])
            return "That API could not be used right now. Tell the customer the team will follow up."
    executor = IMPLEMENTED_TOOLS.get(tool_name)
    if executor is None:
        return f"Tool '{tool_name}' is not available."
    try:
        return await executor(db, workspace_id, conversation_id, contact_id, ctx, **(args or {}))
    except Exception as e:
        logger.error("ai_tool_execution_failed", tool=tool_name, error=str(e)[:300])
        from sqlalchemy.exc import SQLAlchemyError
        if isinstance(e, SQLAlchemyError):
            # A failed flush leaves the session unusable until rolled back.
            try:
                await db.rollback()
            except Exception:
                pass
        return (f"Could not {tool_name.replace('_', ' ')} right now. Tell the customer you'll follow up, "
                "and that a team member can help.")
