"""
Lead sources.

Owner (logged in):
  GET    /lead-sources/platforms        every platform that can be connected
  GET    /lead-sources                  connected sources (with their inbound URL)
  POST   /lead-sources                  connect a source
  PUT    /lead-sources/{id}             edit name / tags / keys / on-off
  DELETE /lead-sources/{id}             remove (its leads stay)
  POST   /lead-sources/{id}/sync        fetch now (IndiaMART / TradeIndia)
  POST   /lead-sources/{id}/check       show what DeenX reads from a sample payload (nothing saved)
  GET    /lead-sources/stats            leads per day per platform + totals
  GET    /lead-sources/leads            received leads, newest first

  GET    /lead-sources/meta/config      Facebook login settings for Lead Ads
  POST   /lead-sources/meta/connect     Facebook login token -> the user's Pages
  POST   /lead-sources/meta/pages       connect the chosen Pages (leadgen subscription)

Public (called by the platforms):
  GET|POST /lead-hooks/{token}          receive leads
  GET|POST /webhooks/meta-leads         Meta Page "leadgen" events (Facebook + Instagram Lead Ads)
"""
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import cast, func, select, Date
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.dependencies.workspace import WorkspaceContext, require_permission
from app.core.config import settings
from app.core.database import get_db
from app.core.encryption import decrypt_value
from app.core.redis import redis_client
from app.models.lead_source import LeadEvent, LeadSource
from app.services import lead_source_service as svc
from app.services import meta_leads_service as meta

router = APIRouter(prefix="/lead-sources", tags=["lead-sources"])
hook_router = APIRouter(prefix="/lead-hooks", tags=["lead-hooks"])
meta_webhook_router = APIRouter(tags=["webhooks"])

MAX_BODY = 256 * 1024


def _hook_url(token: str) -> str:
    base = (settings.BACKEND_URL or "https://api.deenxconsultancy.com").rstrip("/")
    if base.endswith("/api/v1"):
        base = base[: -len("/api/v1")]
    return f"{base}/api/v1/lead-hooks/{token}"


def _view(s: LeadSource) -> dict:
    cfg = s.config or {}
    label, method = svc.PLATFORMS.get(s.platform, (s.platform, "webhook"))
    out = {
        "id": str(s.id), "platform": s.platform, "platform_label": label, "method": method,
        "name": s.name, "url": _hook_url(s.token), "is_active": s.is_active,
        "lead_count": s.lead_count, "last_lead_at": s.last_lead_at, "last_error": s.last_error,
        "last_polled_at": s.last_polled_at, "created_at": s.created_at,
        "tags": cfg.get("tags") or [], "tag_campaign": cfg.get("tag_campaign", True),
        "country_code": cfg.get("country_code") or "91",
        "userid": cfg.get("userid") or "", "profile_id": cfg.get("profile_id") or "",
        "has_secret": bool(s.secret_encrypted), "google_key": None,
        "page_id": cfg.get("page_id"), "page_name": cfg.get("page_name"),
        "instagram": cfg.get("instagram"), "subscribed": cfg.get("subscribed"),
    }
    if s.platform == "google_ads" and s.secret_encrypted:
        try:
            out["google_key"] = decrypt_value(s.secret_encrypted)  # must be pasted into Google Ads
        except Exception:
            pass
    return out


class SourceIn(BaseModel):
    platform: str = Field(max_length=32)
    name: str = Field(min_length=1, max_length=120)
    tags: list[str] = Field(default_factory=list, max_length=5)
    tag_campaign: bool = True
    country_code: str = Field(default="91", max_length=4)
    secret: str | None = Field(default=None, max_length=500)  # signing secret / API key; "" clears, null keeps
    userid: str | None = Field(default=None, max_length=64)
    profile_id: str | None = Field(default=None, max_length=64)
    is_active: bool = True


def _apply(s: LeadSource, p: SourceIn) -> None:
    s.name = p.name.strip()
    s.is_active = p.is_active
    cfg = dict(s.config or {})
    cfg["tags"] = [t.strip()[:64] for t in p.tags if t.strip()][:5]
    cfg["tag_campaign"] = p.tag_campaign
    cfg["country_code"] = "".join(ch for ch in p.country_code if ch.isdigit()) or "91"
    if p.userid is not None:
        cfg["userid"] = p.userid.strip()
    if p.profile_id is not None:
        cfg["profile_id"] = p.profile_id.strip()
    s.config = cfg
    svc.set_secret(s, p.secret)


async def _get(db: AsyncSession, ws: uuid.UUID, source_id: uuid.UUID) -> LeadSource:
    s = (await db.execute(select(LeadSource).where(
        LeadSource.id == source_id, LeadSource.workspace_id == ws))).scalar_one_or_none()
    if s is None:
        raise HTTPException(status_code=404, detail="Lead source not found.")
    return s


@router.get("/platforms")
async def platforms(ctx: WorkspaceContext = Depends(require_permission("contacts.read"))):
    return [{"key": k, "label": v[0], "method": v[1]} for k, v in svc.PLATFORMS.items()]


@router.get("")
async def list_sources(
    ctx: WorkspaceContext = Depends(require_permission("contacts.read")),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(select(LeadSource).where(LeadSource.workspace_id == ctx.workspace.id)
                             .order_by(LeadSource.created_at.desc()))).scalars().all()
    return [_view(s) for s in rows]


@router.post("", status_code=201)
async def create_source(
    payload: SourceIn,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
    db: AsyncSession = Depends(get_db),
):
    if payload.platform not in svc.PLATFORMS:
        raise HTTPException(status_code=400, detail="Unknown platform.")
    method = svc.PLATFORMS[payload.platform][1]
    if method == "meta":
        raise HTTPException(status_code=400, detail="Connect Facebook / Instagram Lead Ads with the Connect with Facebook button.")
    if method == "soon":
        raise HTTPException(status_code=400, detail="Direct connection for this platform is coming soon.")
    count = (await db.execute(select(func.count()).select_from(LeadSource).where(
        LeadSource.workspace_id == ctx.workspace.id))).scalar_one()
    if count >= svc.MAX_SOURCES:
        raise HTTPException(status_code=400, detail=f"You can connect up to {svc.MAX_SOURCES} lead sources.")
    s = LeadSource(workspace_id=ctx.workspace.id, platform=payload.platform, name=payload.name,
                   token=svc.new_token(), config={})
    _apply(s, payload)
    if s.platform == "google_ads" and not s.secret_encrypted:
        svc.set_secret(s, svc.new_token()[:20])  # the "Key" Google Ads sends back with every lead
    db.add(s)
    await db.flush()
    if s.platform in svc.PULL_PLATFORMS and s.secret_encrypted:
        await svc.poll_source(db, s)
    return _view(s)


@router.put("/{source_id}")
async def update_source(
    source_id: uuid.UUID, payload: SourceIn,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
    db: AsyncSession = Depends(get_db),
):
    s = await _get(db, ctx.workspace.id, source_id)
    if s.platform == "google_ads" and not (payload.secret or "").strip():
        payload.secret = None  # the Google key can't be removed, only replaced
    _apply(s, payload)
    await db.flush()
    return _view(s)


@router.delete("/{source_id}", status_code=204)
async def delete_source(
    source_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
    db: AsyncSession = Depends(get_db),
):
    s = await _get(db, ctx.workspace.id, source_id)
    if s.platform == "facebook_leads":
        await meta.unsubscribe(db, s)
    await db.delete(s)
    await db.flush()


@router.post("/{source_id}/sync")
async def sync_source(
    source_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
    db: AsyncSession = Depends(get_db),
):
    s = await _get(db, ctx.workspace.id, source_id)
    if s.platform not in svc.PULL_PLATFORMS:
        raise HTTPException(status_code=400, detail="This source sends leads by itself; there is nothing to fetch.")
    if s.last_polled_at and datetime.now(timezone.utc) - s.last_polled_at < timedelta(minutes=5):
        raise HTTPException(status_code=429, detail="Fetched less than 5 minutes ago. IndiaMART and TradeIndia allow one fetch every 5 minutes.")
    new = await svc.poll_source(db, s)
    return {"new_leads": new, "source": _view(s)}


@router.get("/meta/config")
async def meta_config(ctx: WorkspaceContext = Depends(require_permission("contacts.read"))):
    return {"app_id": settings.META_APP_ID, "config_id": settings.META_LEADS_CONFIG_ID, "configured": meta.configured()}


class MetaConnectIn(BaseModel):
    access_token: str = Field(min_length=10, max_length=2000)


@router.post("/meta/connect")
async def meta_connect(
    body: MetaConnectIn,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
):
    return {"pages": await meta.connect(ctx.workspace.id, body.access_token)}


class MetaPagesIn(BaseModel):
    page_ids: list[str] = Field(min_length=1, max_length=25)
    tags: list[str] = Field(default_factory=list, max_length=5)
    tag_campaign: bool = True
    country_code: str = Field(default="91", max_length=4)


@router.post("/meta/pages")
async def meta_pages(
    body: MetaPagesIn,
    ctx: WorkspaceContext = Depends(require_permission("contacts.write")),
    db: AsyncSession = Depends(get_db),
):
    sources = await meta.add_pages(db, ctx.workspace.id, body.page_ids, {
        "tags": [t.strip()[:64] for t in body.tags if t.strip()][:5], "tag_campaign": body.tag_campaign,
        "country_code": "".join(ch for ch in body.country_code if ch.isdigit()) or "91",
    })
    return [_view(s) for s in sources]


class CheckIn(BaseModel):
    payload: dict


@router.post("/{source_id}/check")
async def check_payload(
    source_id: uuid.UUID, body: CheckIn,
    ctx: WorkspaceContext = Depends(require_permission("contacts.read")),
    db: AsyncSession = Depends(get_db),
):
    s = await _get(db, ctx.workspace.id, source_id)
    leads = [svc.extract(s.platform, x) for x in svc.leads_in(body.payload)]
    cc = (s.config or {}).get("country_code") or "91"
    return [{**{k: v for k, v in x.items() if k != "fields"}, "phone_normalized": svc.normalize_phone(x["phone"], cc)} for x in leads]


@router.get("/stats")
async def stats(
    days: int = Query(30, ge=1, le=180),
    ctx: WorkspaceContext = Depends(require_permission("contacts.read")),
    db: AsyncSession = Depends(get_db),
):
    ws = ctx.workspace.id
    now = datetime.now(timezone.utc)
    since = now - timedelta(days=days)
    # Days are counted in India time, like the rest of the dashboard.
    local_day = cast(func.timezone("Asia/Kolkata", LeadEvent.created_at), Date)
    rows = (await db.execute(
        select(local_day.label("day"), LeadEvent.platform, func.count())
        .where(LeadEvent.workspace_id == ws, LeadEvent.created_at >= since)
        .group_by("day", LeadEvent.platform).order_by("day")
    )).all()

    async def count_since(delta: timedelta) -> int:
        return (await db.execute(select(func.count()).select_from(LeadEvent).where(
            LeadEvent.workspace_id == ws, LeadEvent.created_at >= now - delta))).scalar_one()

    by_source = (await db.execute(
        select(LeadEvent.source_id, func.count())
        .where(LeadEvent.workspace_id == ws, LeadEvent.created_at >= since)
        .group_by(LeadEvent.source_id)
    )).all()
    today_start = datetime.now(timezone(timedelta(hours=5, minutes=30))).replace(hour=0, minute=0, second=0, microsecond=0)
    today = (await db.execute(select(func.count()).select_from(LeadEvent).where(
        LeadEvent.workspace_id == ws, LeadEvent.created_at >= today_start))).scalar_one()
    return {
        "daily": [{"day": d.isoformat(), "platform": p, "count": c} for d, p, c in rows],
        "today": today,
        "week": await count_since(timedelta(days=7)),
        "period": await count_since(timedelta(days=days)),
        "by_source": {str(sid) if sid else "": c for sid, c in by_source},
    }


@router.get("/leads")
async def list_leads(
    source_id: uuid.UUID | None = None,
    platform: str | None = Query(None, max_length=32),
    day: str | None = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    ctx: WorkspaceContext = Depends(require_permission("contacts.read")),
    db: AsyncSession = Depends(get_db),
):
    q = select(LeadEvent).where(LeadEvent.workspace_id == ctx.workspace.id)
    if source_id:
        q = q.where(LeadEvent.source_id == source_id)
    if platform:
        q = q.where(LeadEvent.platform == platform)
    if day:
        q = q.where(cast(func.timezone("Asia/Kolkata", LeadEvent.created_at), Date) == datetime.fromisoformat(day).date())
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    rows = (await db.execute(q.order_by(LeadEvent.created_at.desc())
                             .offset((page - 1) * page_size).limit(page_size))).scalars().all()
    names = {str(s.id): s.name for s in (await db.execute(select(LeadSource).where(
        LeadSource.workspace_id == ctx.workspace.id))).scalars().all()}
    return {
        "total": total, "page": page, "page_size": page_size,
        "items": [{
            "id": str(e.id), "created_at": e.created_at, "platform": e.platform,
            "platform_label": svc.label_of(e.platform),
            "source_id": str(e.source_id) if e.source_id else None,
            "source_name": names.get(str(e.source_id), "Removed source"),
            "contact_id": str(e.contact_id) if e.contact_id else None,
            "name": e.name, "phone": e.phone, "email": e.email, "city": e.city,
            "campaign": e.campaign, "form_name": e.form_name, "ad_name": e.ad_name,
            "message": e.message, "status": e.status, "fields": e.fields,
        } for e in rows],
    }


# ─── Public inbound URL ─────────────────────────────────────────────────

@hook_router.api_route("/{token}", methods=["GET", "POST"])
async def receive(token: str, request: Request, db: AsyncSession = Depends(get_db)):
    if len(token) > 64:
        raise HTTPException(status_code=404, detail="Not found")
    src = (await db.execute(select(LeadSource).where(LeadSource.token == token))).scalar_one_or_none()
    if src is None:
        raise HTTPException(status_code=404, detail="Not found")

    key = f"leadhook:{token}"
    hits = await redis_client.incr(key)
    if hits == 1:
        await redis_client.expire(key, 60)
    if hits > 300:
        raise HTTPException(status_code=429, detail="Too many requests")

    raw = await request.body()
    if len(raw) > MAX_BODY:
        raise HTTPException(status_code=413, detail="Payload too large")
    query = dict(request.query_params)
    payload = svc.parse_body(raw, request.headers.get("content-type", ""), query)
    redirect = str(payload.pop("redirect", "") or "")

    # Platform checks that ping the URL without a lead (GET with no data,
    # WooCommerce's webhook ping) just get a 200.
    meaningful = {k: v for k, v in payload.items() if k not in ("webhook_id",)}
    if request.method == "GET" and not meaningful:
        return {"ok": True, "source": src.name}
    if not src.is_active:
        return JSONResponse({"ok": False, "detail": "This lead source is turned off."}, status_code=200)
    if not svc.verify(src, raw, payload, dict(request.headers)):
        raise HTTPException(status_code=401, detail="Signature or key does not match")
    if not meaningful:
        return {"ok": True}
    # Honeypot fields from our website snippet: bots fill them, people don't.
    if any(str(payload.get(h) or "").strip() for h in ("_gotcha", "_hp")):
        return {"ok": True, "received": 0}

    received = 0
    for item in svc.leads_in(payload):
        if await svc.ingest(db, src, svc.extract(src.platform, item, dict(request.headers))):
            received += 1
    if redirect.startswith("https://"):
        return RedirectResponse(redirect, status_code=303)
    return {"ok": True, "received": received}


# ─── Meta Lead Ads webhook (object "page", field "leadgen") ─────────────

@meta_webhook_router.get("/webhooks/meta-leads")
async def meta_leads_verify(request: Request):
    p = request.query_params
    if p.get("hub.mode") == "subscribe" and settings.META_VERIFY_TOKEN and p.get("hub.verify_token") == settings.META_VERIFY_TOKEN:
        return PlainTextResponse(p.get("hub.challenge") or "")
    return PlainTextResponse("Forbidden", status_code=403)


async def _process_meta_leads(payload: dict) -> None:
    from app.core.database import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        try:
            await meta.handle_webhook(db, payload)
            await db.commit()
        except Exception as e:
            await db.rollback()
            import structlog
            structlog.get_logger().error("meta_leads_webhook_error", error=str(e)[:300])


@meta_webhook_router.post("/webhooks/meta-leads")
async def meta_leads_receive(request: Request, background_tasks: BackgroundTasks):
    """Answer Meta at once; read and store the leads right after."""
    from app.services.webhook_service import verify_webhook_signature
    import json
    body = await request.body()
    if not verify_webhook_signature(body, request.headers.get("X-Hub-Signature-256", "")):
        return PlainTextResponse("Forbidden", status_code=403)
    try:
        payload = json.loads(body)
    except ValueError:
        return {"status": "ignored"}
    background_tasks.add_task(_process_meta_leads, payload)
    return {"status": "ok"}
