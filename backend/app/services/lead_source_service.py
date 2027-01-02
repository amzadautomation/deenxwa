"""
Lead sources: receive leads from any platform and turn them into contacts.

How leads arrive
  - Webhook (push): every source has a private URL
        POST|GET /api/v1/lead-hooks/{token}
    Google Ads lead forms, Shopify, WooCommerce, Elementor, Webflow, Wix,
    WordPress form plugins, JustDial, IndiaMART Push API, property portals
    (on request from their account manager), Google Forms / Sheets (Apps
    Script), landing pages and custom systems.
  - Facebook / Instagram Lead Ads: Facebook login + Page subscription
    (meta_leads_service.py).
  - Pull: IndiaMART (CRM key) and TradeIndia (user id + profile id + key)
    are polled every 10 minutes by Celery beat.

What happens to a lead
  - Name / phone / email / city / campaign / form / ad / message are read
    from whatever shape the platform sends (known formats first, then
    common field names).
  - The phone is normalised to digits with country code (default 91), the
    same format WhatsApp uses for contacts.
  - Contact created or updated (empty fields filled, nothing overwritten),
    tagged with the platform name, the source's own tags and optionally
    "Campaign: <name>" — campaigns can then target those tags.
  - A CRM lead is opened, and the raw lead is kept as a LeadEvent for the
    per-day / per-source report.
  - The same lead delivered twice (retries, re-polls) is stored once.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import structlog
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.encryption import decrypt_value, encrypt_value
from app.models.contact import Contact, ContactTag, Tag
from app.models.crm import CRMLead
from app.models.lead_source import LeadEvent, LeadSource

logger = structlog.get_logger()

# key -> (label, how it connects)
#   meta      Facebook login: the owner's Pages are subscribed to lead events
#   webhook   the platform itself can call our URL
#   pull      we fetch leads with the customer's API key
#   portal    the portal pushes leads to our URL on request
#   soon      direct API needs the platform's partner approval first (not connectable yet)
PLATFORMS: dict[str, tuple[str, str]] = {
    "facebook_leads": ("Facebook Lead Ads", "meta"),
    "instagram_leads": ("Instagram Lead Ads", "meta"),
    "google_ads": ("Google Ads", "webhook"),
    "linkedin": ("LinkedIn Lead Gen", "soon"),
    "pinterest": ("Pinterest Lead Ads", "soon"),
    "snapchat": ("Snapchat Lead Ads", "soon"),
    "microsoft_ads": ("Microsoft Ads", "soon"),
    "shopify": ("Shopify", "webhook"),
    "woocommerce": ("WooCommerce", "webhook"),
    "wordpress": ("WordPress", "webhook"),
    "elementor": ("Elementor", "webhook"),
    "wix": ("Wix", "webhook"),
    "webflow": ("Webflow", "webhook"),
    "landing_page": ("Website / Landing page", "webhook"),
    "google_forms": ("Google Forms", "webhook"),
    "google_sheets": ("Google Sheets", "webhook"),
    "indiamart": ("IndiaMART", "pull"),
    "tradeindia": ("TradeIndia", "pull"),
    "justdial": ("JustDial", "portal"),
    "sulekha": ("Sulekha", "portal"),
    "acres99": ("99acres", "portal"),
    "magicbricks": ("MagicBricks", "portal"),
    "housing": ("Housing.com", "portal"),
    "custom": ("Other / Custom API", "webhook"),
}
PULL_PLATFORMS = {"indiamart", "tradeindia"}
POLL_EVERY = timedelta(minutes=10)
MAX_SOURCES = 50


def label_of(platform: str) -> str:
    return PLATFORMS.get(platform, (platform, ""))[0]


def new_token() -> str:
    return secrets.token_urlsafe(24)


# ─── Reading a lead from any payload ─────────────────────────────────────

def _flatten(obj, prefix: str = "", out: dict | None = None) -> dict[str, str]:
    out = {} if out is None else out
    if len(out) >= 200:
        return out
    if isinstance(obj, dict):
        for k, v in obj.items():
            _flatten(v, f"{prefix}.{k}" if prefix else str(k), out)
    elif isinstance(obj, list):
        for i, v in enumerate(obj[:30]):
            _flatten(v, f"{prefix}.{i}", out)
    elif obj is not None and str(obj).strip() != "":
        # Form posts send keys like fields[name][value]: use dots instead.
        key = re.sub(r"\[([^\]]*)\]", r".\1", prefix).strip(".")
        out[key] = str(obj).strip()[:2000]
    return out


def _norm(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", key.lower())


# normalised key (last segment, or whole path) -> field
FIELD_KEYS: dict[str, tuple[str, ...]] = {
    "phone": ("phone", "phonenumber", "mobile", "mobilenumber", "mobileno", "whatsapp", "whatsappnumber",
              "contactnumber", "contactno", "tel", "telephone", "cell", "cellphone", "sendermobile",
              "mobilephone", "phoneno", "yourphone", "yourmobile"),
    "name": ("fullname", "name", "yourname", "customername", "contactname", "sendername", "leadname", "username"),
    "first_name": ("firstname", "fname", "givenname"),
    "last_name": ("lastname", "lname", "surname", "familyname"),
    "email": ("email", "emailaddress", "youremail", "senderemail", "mail", "emailid"),
    "city": ("city", "town", "sendercity", "location", "yourcity"),
    "campaign": ("campaignname", "campaign", "utmcampaign", "campaignid"),
    "form_name": ("formname", "form", "formtitle", "formid"),
    "ad_name": ("adname", "adsetname", "adgroupname", "adid", "adgroupid"),
    "message": ("message", "comments", "comment", "query", "querymessage", "enquiry", "inquiry",
                "requirement", "requirements", "description", "notes", "note", "subject",
                "queryproductname", "productname", "yourmessage"),
    "external_id": ("leadid", "uniquequeryid", "rfiid", "inquiryid", "enquiryid", "queryid", "submissionid",
                    "responseid"),
}
# Google Ads lead form column ids
GOOGLE_COLUMNS = {
    "FULL_NAME": "name", "FIRST_NAME": "first_name", "LAST_NAME": "last_name",
    "PHONE_NUMBER": "phone", "EMAIL": "email", "CITY": "city",
}
# Keys that look like fields but are platform plumbing
SKIP_KEYS = {"googlekey", "apiversion", "token", "secret", "redirect", "isteset", "istest", "formid_internal"}


def extract(platform: str, payload: dict, headers: dict | None = None) -> dict:
    headers = {k.lower(): v for k, v in (headers or {}).items()}
    flat = _flatten(payload)
    got: dict[str, str] = {}

    # Google Ads: user_column_data [{column_id, string_value}]
    cols = payload.get("user_column_data") if isinstance(payload, dict) else None
    if isinstance(cols, list):
        for c in cols:
            if isinstance(c, dict) and c.get("string_value"):
                f = GOOGLE_COLUMNS.get(str(c.get("column_id") or "").upper())
                if f:
                    got.setdefault(f, str(c["string_value"]))
                elif c.get("column_name"):
                    flat[str(c["column_name"])] = str(c["string_value"])
        for k in ("campaign_id", "form_id", "adgroup_id"):
            if payload.get(k):
                got.setdefault({"campaign_id": "campaign", "form_id": "form_name", "adgroup_id": "ad_name"}[k],
                               str(payload[k]))

    # Shopify / WooCommerce: order or customer objects
    if platform in ("shopify", "woocommerce") and isinstance(payload, dict):
        cust = payload.get("customer") if isinstance(payload.get("customer"), dict) else {}
        bill = payload.get("billing") or payload.get("billing_address") or payload.get("default_address") or {}
        ship = payload.get("shipping_address") or payload.get("shipping") or {}
        bill = bill if isinstance(bill, dict) else {}
        ship = ship if isinstance(ship, dict) else {}
        for f, vals in {
            "phone": (payload.get("phone"), cust.get("phone"), bill.get("phone"), ship.get("phone"),
                      (cust.get("default_address") or {}).get("phone") if isinstance(cust.get("default_address"), dict) else None),
            "email": (payload.get("email"), cust.get("email"), bill.get("email"), payload.get("contact_email")),
            "first_name": (payload.get("first_name"), cust.get("first_name"), bill.get("first_name")),
            "last_name": (payload.get("last_name"), cust.get("last_name"), bill.get("last_name")),
            "city": (bill.get("city"), ship.get("city")),
        }.items():
            v = next((str(x) for x in vals if x), None)
            if v:
                got.setdefault(f, v)
        if got.get("first_name") or got.get("last_name"):
            got.setdefault("name", f"{got.get('first_name', '')} {got.get('last_name', '')}".strip())
        total = payload.get("total_price") or payload.get("total")
        if total and (payload.get("line_items") or payload.get("order_number") or payload.get("number")):
            order_no = payload.get("name") or payload.get("order_number") or payload.get("number")
            got.setdefault("message", f"Order {order_no}: {total} {payload.get('currency') or ''}".strip())

    # Webflow wraps the form values in payload.data (v2) or data (v1)
    if platform == "webflow" and isinstance(payload, dict):
        inner = payload.get("payload") if isinstance(payload.get("payload"), dict) else payload
        if isinstance(inner.get("data"), dict):
            got.setdefault("form_name", str(inner.get("name") or ""))
            flat = {**_flatten(inner["data"]), **flat}

    # Generic: match by field name, shortest path first (top-level wins)
    for key in sorted(flat, key=lambda k: (k.count("."), len(k))):
        parts = key.split(".")
        last = _norm(parts[-1])
        # Elementor / Gravity style: fields.<id>.value -> use the id
        if last in ("value", "raw_value", "rawvalue") and len(parts) >= 2:
            last = _norm(parts[-2])
        if last in SKIP_KEYS:
            continue
        for field, names in FIELD_KEYS.items():
            if last in names or _norm(key) in names:
                if field == "name" and (
                    (last == "name" and len(parts) > 1 and _norm(parts[-2]) in ("form", "campaign", "ad", "adset", "page", "payload", "site"))
                    or flat[key].startswith("#")  # Shopify order "name": "#1001"
                ):
                    continue
                got.setdefault(field, flat[key])
                break
        else:
            if "phone" not in got and re.search(r"phone|mobile|whats|contact|tel", last):
                if len(re.sub(r"\D", "", flat[key])) >= 8:
                    got["phone"] = flat[key]

    if "name" not in got and (got.get("first_name") or got.get("last_name")):
        got["name"] = f"{got.get('first_name', '')} {got.get('last_name', '')}".strip()
    if platform in ("shopify", "woocommerce"):
        got.setdefault("external_id", headers.get("x-shopify-webhook-id") or headers.get("x-wc-webhook-delivery-id")
                       or str(payload.get("id") or "") or "")
    elif "external_id" not in got and isinstance(payload, dict) and payload.get("id") and not isinstance(payload.get("id"), (dict, list)):
        got["external_id"] = str(payload["id"])

    fields = {k: v for k, v in list(flat.items())[:60] if _norm(k.split(".")[-1]) not in SKIP_KEYS}
    return {
        "name": (got.get("name") or "")[:255] or None,
        "phone": got.get("phone"),
        "email": (got.get("email") or "").strip().lower()[:320] or None,
        "city": (got.get("city") or "")[:128] or None,
        "campaign": (got.get("campaign") or "")[:255] or None,
        "form_name": (got.get("form_name") or "")[:255] or None,
        "ad_name": (got.get("ad_name") or "")[:255] or None,
        "message": (got.get("message") or "")[:4000] or None,
        "external_id": (got.get("external_id") or "")[:128] or None,
        "fields": fields,
    }


def normalize_phone(raw: str | None, country_code: str = "91") -> str | None:
    if not raw:
        return None
    s = str(raw).strip()
    digits = re.sub(r"\D", "", s)
    if s.startswith("00"):
        digits = digits[2:]
    elif not s.startswith("+"):
        cc = re.sub(r"\D", "", country_code or "91")
        if len(digits) == 11 and digits.startswith("0"):
            digits = cc + digits[1:]
        elif len(digits) == 10:
            digits = cc + digits
    if not 8 <= len(digits) <= 15:
        return None
    return digits


# ─── Security checks for platforms that sign their webhooks ─────────────

def verify(source: LeadSource, raw: bytes, payload: dict, headers: dict) -> bool:
    """True when the request may be accepted. Signatures are checked only
    when the owner saved a signing secret / key for the source."""
    if not source.secret_encrypted or source.platform in PULL_PLATFORMS:
        return True
    try:
        secret = decrypt_value(source.secret_encrypted)
    except Exception:
        return False
    h = {k.lower(): v for k, v in headers.items()}
    if source.platform == "google_ads":
        return hmac.compare_digest(str(payload.get("google_key") or ""), secret)
    header = {"shopify": "x-shopify-hmac-sha256", "woocommerce": "x-wc-webhook-signature"}.get(source.platform)
    if header:
        if source.platform == "woocommerce" and not h.get(header) and "webhook_id" in payload:
            return True  # WooCommerce's unsigned "ping" when the webhook is saved
        expected = base64.b64encode(hmac.new(secret.encode(), raw, hashlib.sha256).digest()).decode()
        return hmac.compare_digest(h.get(header, ""), expected)
    return True


# ─── Saving a lead ───────────────────────────────────────────────────────

async def _tag(db: AsyncSession, workspace_id: uuid.UUID, contact_id: uuid.UUID, names: list[str]) -> None:
    for raw in names:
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
    await db.flush()


async def ingest(db: AsyncSession, source: LeadSource, lead: dict, platform: str | None = None) -> LeadEvent | None:
    """Store one lead. Returns None when it was already received.
    `platform` overrides the source's platform for this lead (a Facebook Page
    source also receives Instagram lead-form leads)."""
    ws = source.workspace_id
    plat = platform or source.platform
    if lead.get("external_id"):
        dup = (await db.execute(select(LeadEvent.id).where(
            LeadEvent.source_id == source.id, LeadEvent.external_id == lead["external_id"]))).first()
        if dup:
            return None

    cfg = source.config or {}
    phone = normalize_phone(lead.get("phone"), cfg.get("country_code") or "91")
    contact: Contact | None = None
    status = "no_phone"
    if phone:
        contact = (await db.execute(select(Contact).where(
            Contact.workspace_id == ws, Contact.phone == phone))).scalar_one_or_none()
        if contact is None:
            contact = Contact(workspace_id=ws, phone=phone, name=lead.get("name"), email=lead.get("email"),
                              city=lead.get("city"), source=plat[:32], status="new", attributes={})
            try:
                async with db.begin_nested():
                    db.add(contact)
                    await db.flush()
                status = "new"
            except IntegrityError:  # created by a parallel request a moment ago
                contact = (await db.execute(select(Contact).where(
                    Contact.workspace_id == ws, Contact.phone == phone))).scalar_one()
                status = "updated"
        else:
            status = "updated"
            contact.name = contact.name or lead.get("name")
            contact.email = contact.email or lead.get("email")
            contact.city = contact.city or lead.get("city")
        attrs = dict(contact.attributes or {})
        attrs.update({k: v for k, v in {
            "lead_source": label_of(plat),
            "lead_source_name": source.name,
            "lead_campaign": lead.get("campaign"),
            "lead_form": lead.get("form_name"),
            "last_lead_at": datetime.now(timezone.utc).isoformat(),
        }.items() if v})
        contact.attributes = attrs

        tags = [label_of(plat), *(cfg.get("tags") or [])]
        if cfg.get("tag_campaign", True) and lead.get("campaign"):
            tags.append(f"Campaign: {lead['campaign']}")
        await _tag(db, ws, contact.id, tags[:8])

        title = f"{label_of(plat)} lead" + (f" — {lead['campaign']}" if lead.get("campaign") else "")
        db.add(CRMLead(workspace_id=ws, contact_id=contact.id, title=title[:255], stage="new",
                       notes=lead.get("message"),
                       extra={"source_id": str(source.id), "platform": plat,
                              "campaign": lead.get("campaign"), "form": lead.get("form_name")}))

    event = LeadEvent(
        workspace_id=ws, source_id=source.id, platform=plat,
        contact_id=contact.id if contact else None, external_id=lead.get("external_id"),
        name=lead.get("name"), phone=phone or (str(lead.get("phone") or "")[:32] or None),
        email=lead.get("email"), city=lead.get("city"), campaign=lead.get("campaign"),
        form_name=lead.get("form_name"), ad_name=lead.get("ad_name"), message=lead.get("message"),
        fields=lead.get("fields") or {}, status=status,
    )
    try:
        async with db.begin_nested():
            db.add(event)
            await db.flush()
    except IntegrityError:  # same external id stored by a parallel delivery
        return None
    source.lead_count = (source.lead_count or 0) + 1
    source.last_lead_at = datetime.now(timezone.utc)
    source.last_error = None
    await db.flush()

    try:
        from app.websocket.manager import manager
        await manager.broadcast(str(ws), "lead_received", {
            "source_id": str(source.id), "platform": plat, "name": event.name,
        })
    except Exception:  # the live update is optional
        pass
    logger.info("lead_received", platform=plat, status=status)
    return event


def parse_body(raw: bytes, content_type: str, query: dict) -> dict:
    """JSON, form or query string — whatever the platform sends."""
    payload: dict = {}
    ct = (content_type or "").lower()
    text_ = raw.decode("utf-8", "replace").strip() if raw else ""
    if text_ and ("json" in ct or text_[:1] in "{["):
        try:
            data = json.loads(text_)
            payload = data if isinstance(data, dict) else {"items": data}
        except ValueError:
            payload = {}
    elif text_:
        from urllib.parse import parse_qsl
        payload = dict(parse_qsl(text_, keep_blank_values=False))
    for k, v in query.items():
        payload.setdefault(k, v)
    return payload


def leads_in(payload: dict) -> list[dict]:
    """Some senders batch leads (IndiaMART RESPONSE list, a JSON array)."""
    for key in ("RESPONSE", "items", "leads", "data"):
        v = payload.get(key)
        if isinstance(v, list) and v and all(isinstance(x, dict) for x in v):
            return v[:100]
        if key == "RESPONSE" and isinstance(v, dict):
            return [v]
    return [payload]


# ─── Pull: IndiaMART / TradeIndia ────────────────────────────────────────

async def _poll_indiamart(key: str) -> list[dict]:
    # Without a time range the CRM Listing API returns the last 24 hours.
    async with httpx.AsyncClient(timeout=25) as client:
        r = await client.get("https://mapi.indiamart.com/wservce/crm/crmListing/v2/",
                             params={"glusr_crm_key": key})
    data = r.json() if r.headers.get("content-type", "").startswith("application/json") or r.text.strip().startswith("{") else {}
    code = int(data.get("CODE") or r.status_code)
    if code == 204 or data.get("TOTAL_RECORDS") == 0:
        return []
    if code != 200:
        raise RuntimeError(str(data.get("MESSAGE") or f"IndiaMART returned {r.status_code}")[:300])
    return [x for x in data.get("RESPONSE") or [] if isinstance(x, dict)]


async def _poll_tradeindia(userid: str, profile_id: str, key: str) -> list[dict]:
    today = datetime.now(timezone.utc).date()
    async with httpx.AsyncClient(timeout=25) as client:
        r = await client.get("https://www.tradeindia.com/utils/my_inquiry.html", params={
            "userid": userid, "profile_id": profile_id, "key": key,
            "from_date": (today - timedelta(days=1)).isoformat(), "to_date": today.isoformat(),
            "limit": 100, "page_no": 1,
        })
    if r.status_code != 200:
        raise RuntimeError(f"TradeIndia returned {r.status_code}")
    try:
        data = r.json()
    except ValueError:
        raise RuntimeError("TradeIndia did not return JSON — check the user id, profile id and key")
    if isinstance(data, dict):
        data = data.get("data") or data.get("inquiries") or []
    return [x for x in data if isinstance(x, dict)]


async def poll_source(db: AsyncSession, source: LeadSource) -> int:
    """Fetch new leads for one pull source. Returns how many were new."""
    source.last_polled_at = datetime.now(timezone.utc)
    try:
        key = decrypt_value(source.secret_encrypted) if source.secret_encrypted else ""
        if not key:
            raise RuntimeError("API key missing")
        cfg = source.config or {}
        if source.platform == "indiamart":
            rows = await _poll_indiamart(key)
        else:
            rows = await _poll_tradeindia(str(cfg.get("userid") or ""), str(cfg.get("profile_id") or ""), key)
    except (httpx.HTTPError, RuntimeError, ValueError) as e:
        source.last_error = str(e)[:500]
        await db.flush()
        logger.warning("lead_poll_failed", platform=source.platform, error=str(e)[:200])
        return 0
    new = 0
    for row in rows:
        if await ingest(db, source, extract(source.platform, row)):
            new += 1
    source.last_error = None
    await db.flush()
    return new


async def poll_due(db: AsyncSession) -> int:
    cutoff = datetime.now(timezone.utc) - POLL_EVERY + timedelta(seconds=30)
    due = (await db.execute(select(LeadSource).where(
        LeadSource.platform.in_(PULL_PLATFORMS), LeadSource.is_active.is_(True),
        LeadSource.secret_encrypted.is_not(None),
        (LeadSource.last_polled_at.is_(None)) | (LeadSource.last_polled_at < cutoff),
    ).limit(200))).scalars().all()
    total = 0
    for s in due:
        total += await poll_source(db, s)
        await db.commit()
    return total


def set_secret(source: LeadSource, value: str | None) -> None:
    if value is None:
        return
    source.secret_encrypted = encrypt_value(value.strip()) if value.strip() else None
