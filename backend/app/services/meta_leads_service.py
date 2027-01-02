"""
Facebook + Instagram Lead Ads, connected directly through the DeenX Meta app
(no Zapier).

Flow
  1. The owner clicks "Connect with Facebook" and logs in with the Facebook
     Login for Business configuration META_LEADS_CONFIG_ID (permissions:
     pages_show_list, pages_read_engagement, pages_manage_metadata,
     leads_retrieval, business_management).
  2. connect(): the short-lived user token is exchanged for a long-lived one,
     and the Pages the user manages are listed. Page tokens made from a
     long-lived user token do not expire. They wait in Redis for 15 minutes
     while the owner picks Pages; they never go to the browser.
  3. add_pages(): one LeadSource per chosen Page (page token encrypted) and
     POST /{page_id}/subscribed_apps?subscribed_fields=leadgen.
  4. Meta calls /api/v1/webhooks/meta-leads for every new lead (object "page",
     field "leadgen"). handle_webhook() reads the lead with the page token
     (GET /{leadgen_id}) and stores it. Instagram lead forms arrive the same
     way, marked platform "ig", and are counted as Instagram Lead Ads.

Meta App Dashboard (one time): Webhooks → object "Page" → callback URL
https://<api>/api/v1/webhooks/meta-leads, verify token = META_VERIFY_TOKEN,
field "leadgen". The WhatsApp webhook is a different object and stays as it is.
"""
from __future__ import annotations

import json
import uuid

import httpx
import structlog
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.encryption import decrypt_value, encrypt_value
from app.core.redis import redis_client
from app.models.lead_source import LeadSource
from app.services import lead_source_service as svc

logger = structlog.get_logger()

PENDING_TTL = 900
LEAD_FIELDS = "created_time,field_data,ad_id,adset_id,campaign_id,form_id,platform,is_organic"
NAME_FIELDS = "ad_name,adset_name,campaign_name"


def configured() -> bool:
    return bool(settings.META_APP_ID and settings.META_APP_SECRET and settings.META_LEADS_CONFIG_ID)


def _graph(path: str) -> str:
    return f"{settings.graph_api_base}/{path.lstrip('/')}"


def _meta_error(r: httpx.Response, fallback: str) -> str:
    try:
        err = r.json().get("error") or {}
        return str(err.get("error_user_msg") or err.get("message") or fallback)[:300]
    except ValueError:
        return fallback


async def connect(workspace_id: uuid.UUID, user_token: str) -> list[dict]:
    """Exchange the login token and list the Pages the user can connect."""
    if not configured():
        raise HTTPException(status_code=400, detail="Facebook Lead Ads is not set up on the server yet (META_LEADS_CONFIG_ID).")
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(_graph("oauth/access_token"), params={
            "grant_type": "fb_exchange_token", "client_id": settings.META_APP_ID,
            "client_secret": settings.META_APP_SECRET, "fb_exchange_token": user_token,
        })
        if r.status_code != 200:
            raise HTTPException(status_code=400, detail="Facebook login didn't complete: " + _meta_error(r, "token exchange failed"))
        long_token = r.json().get("access_token")
        pages: list[dict] = []
        url, params = _graph("me/accounts"), {"fields": "id,name,access_token,tasks,instagram_business_account{username}", "limit": 100, "access_token": long_token}
        for _ in range(5):  # up to 500 Pages
            r = await client.get(url, params=params)
            if r.status_code != 200:
                raise HTTPException(status_code=400, detail="Couldn't read your Facebook Pages: " + _meta_error(r, "request failed"))
            data = r.json()
            pages += data.get("data") or []
            nxt = (data.get("paging") or {}).get("next")
            if not nxt:
                break
            url, params = nxt, None
    usable = [p for p in pages if p.get("access_token")]
    if not usable:
        raise HTTPException(status_code=400, detail="No Facebook Page was shared. Connect again and tick the Pages that run your lead ads.")
    await redis_client.set(f"metaleads:{workspace_id}", json.dumps({p["id"]: {
        "name": p.get("name"), "token": p["access_token"],
        "ig": ((p.get("instagram_business_account") or {}).get("username")),
    } for p in usable}), ex=PENDING_TTL)
    return [{
        "id": p["id"], "name": p.get("name"),
        "instagram": (p.get("instagram_business_account") or {}).get("username"),
        "can_manage": not p.get("tasks") or "MANAGE" in p.get("tasks") or "ADVERTISE" in p.get("tasks"),
    } for p in usable]


async def add_pages(db: AsyncSession, workspace_id: uuid.UUID, page_ids: list[str], extra: dict) -> list[LeadSource]:
    raw = await redis_client.get(f"metaleads:{workspace_id}")
    if not raw:
        raise HTTPException(status_code=400, detail="The Facebook login expired. Click Connect with Facebook again.")
    pending = json.loads(raw)
    existing = {(s.config or {}).get("page_id"): s for s in (await db.execute(select(LeadSource).where(
        LeadSource.workspace_id == workspace_id, LeadSource.platform == "facebook_leads"))).scalars().all()}
    out: list[LeadSource] = []
    async with httpx.AsyncClient(timeout=20) as client:
        for pid in page_ids[:25]:
            page = pending.get(pid)
            if not page:
                continue
            r = await client.post(_graph(f"{pid}/subscribed_apps"),
                                  params={"subscribed_fields": "leadgen", "access_token": page["token"]})
            ok = r.status_code == 200 and r.json().get("success") is True
            err = None if ok else _meta_error(r, "Meta refused the subscription")
            src = existing.get(pid)
            if src is None:
                src = LeadSource(workspace_id=workspace_id, platform="facebook_leads", name=(page.get("name") or "Facebook Page")[:120],
                                 token=svc.new_token(), config={})
                db.add(src)
            cfg = {**(src.config or {}), "page_id": pid, "page_name": page.get("name"), "instagram": page.get("ig"),
                   "subscribed": ok, "tags": extra.get("tags") or (src.config or {}).get("tags") or [],
                   "tag_campaign": extra.get("tag_campaign", True), "country_code": extra.get("country_code") or "91"}
            src.config = cfg
            src.secret_encrypted = encrypt_value(page["token"])
            src.is_active = True
            src.last_error = err
            out.append(src)
    await redis_client.delete(f"metaleads:{workspace_id}")
    await db.flush()
    return out


async def unsubscribe(db: AsyncSession, source: LeadSource) -> None:
    """Stop Meta sending this Page's leads, unless another source still uses it."""
    pid = (source.config or {}).get("page_id")
    if not pid or not source.secret_encrypted:
        return
    others = (await db.execute(select(LeadSource.id).where(
        LeadSource.platform == "facebook_leads", LeadSource.id != source.id,
        LeadSource.config["page_id"].astext == str(pid)))).first()
    if others:
        return
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            await client.delete(_graph(f"{pid}/subscribed_apps"),
                                params={"access_token": decrypt_value(source.secret_encrypted)})
    except Exception as e:  # removing the source must not fail because of Meta
        logger.warning("meta_leads_unsubscribe_failed", error=str(e)[:200])


async def _fetch_lead(client: httpx.AsyncClient, leadgen_id: str, token: str, source: LeadSource) -> dict | None:
    r = await client.get(_graph(leadgen_id), params={"fields": LEAD_FIELDS, "access_token": token})
    if r.status_code != 200:
        source.last_error = "Couldn't read a lead from Meta: " + _meta_error(r, f"HTTP {r.status_code}")
        logger.warning("meta_lead_fetch_failed", status=r.status_code, body=r.text[:300])
        return None
    lead = r.json()
    # Ad / campaign names need access to the ad account; a lead is kept without them.
    try:
        rn = await client.get(_graph(leadgen_id), params={"fields": NAME_FIELDS, "access_token": token})
        if rn.status_code == 200:
            lead.update({k: v for k, v in rn.json().items() if k != "id"})
    except httpx.HTTPError:
        pass
    # Form name, cached on the source
    forms = dict((source.config or {}).get("forms") or {})
    fid = str(lead.get("form_id") or "")
    if fid and fid not in forms:
        try:
            rf = await client.get(_graph(fid), params={"fields": "name", "access_token": token})
            if rf.status_code == 200:
                forms[fid] = rf.json().get("name") or ""
                source.config = {**(source.config or {}), "forms": dict(list(forms.items())[-50:])}
        except httpx.HTTPError:
            pass
    lead["form_name"] = forms.get(fid) or None
    return lead


def _to_lead(data: dict) -> dict:
    answers = {str(f.get("name")): ", ".join(str(v) for v in (f.get("values") or [])) for f in data.get("field_data") or []}
    lead = svc.extract("facebook_leads", {
        **answers,
        "campaign_name": data.get("campaign_name") or data.get("campaign_id"),
        "ad_name": data.get("ad_name") or data.get("ad_id"),
        "form_name": data.get("form_name") or data.get("form_id"),
    })
    lead["external_id"] = str(data.get("id") or "")[:128] or None
    lead["fields"] = {**answers, **{k: str(data[k]) for k in ("campaign_name", "adset_name", "ad_name", "form_name", "platform") if data.get(k)}}
    return lead


async def handle_webhook(db: AsyncSession, payload: dict) -> int:
    if payload.get("object") != "page":
        return 0
    stored = 0
    async with httpx.AsyncClient(timeout=15) as client:
        for entry in payload.get("entry") or []:
            for ch in entry.get("changes") or []:
                if ch.get("field") != "leadgen":
                    continue
                v = ch.get("value") or {}
                pid, lid = str(v.get("page_id") or entry.get("id") or ""), str(v.get("leadgen_id") or "")
                if not pid or not lid:
                    continue
                sources = (await db.execute(select(LeadSource).where(
                    LeadSource.platform == "facebook_leads", LeadSource.is_active.is_(True),
                    LeadSource.config["page_id"].astext == pid))).scalars().all()
                for src in sources:
                    try:
                        token = decrypt_value(src.secret_encrypted or "")
                    except Exception:
                        src.last_error = "Page access expired — connect the Page again."
                        continue
                    data = await _fetch_lead(client, lid, token, src)
                    if not data:
                        continue
                    platform = "instagram_leads" if str(data.get("platform") or "").lower() in ("ig", "instagram") else "facebook_leads"
                    if await svc.ingest(db, src, _to_lead(data), platform=platform):
                        stored += 1
    await db.flush()
    return stored
