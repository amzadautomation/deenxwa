"""
WhatsApp account + webhook endpoints.

  POST /whatsapp/embedded-signup/complete   real Meta Embedded Signup (recommended)
  GET  /whatsapp/embedded-signup/config     app_id + config_id for the frontend SDK
  POST /whatsapp/connect           connect with credentials (manual fallback, support use only)
  DELETE /whatsapp/disconnect      disconnect
  GET  /whatsapp/account           get connected account info
  GET  /webhooks/whatsapp          Meta webhook verification
  POST /webhooks/whatsapp          inbound message events
"""
from fastapi import APIRouter, BackgroundTasks, Body, Depends, Header, Request, status
from fastapi.responses import PlainTextResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.dependencies.auth import get_current_user
from app.api.v1.dependencies.workspace import WorkspaceContext, get_workspace_context, require_permission
from app.core.config import settings
from app.core.database import get_db
from app.models.identity import User
from app.schemas.whatsapp import ConnectWhatsAppRequest, EmbeddedSignupCompleteRequest, WhatsAppAccountResponse
from app.services import whatsapp_service, webhook_service

router = APIRouter(tags=["whatsapp"])
webhook_router = APIRouter(tags=["webhooks"])


@router.get("/whatsapp/embedded-signup/config")
async def embedded_signup_config(
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
):
    """Public (non-secret) values the frontend needs to init the
    Facebook SDK and launch the Embedded Signup popup. The App
    Secret is never sent to the browser — only used server-side
    during the code exchange."""
    missing = [
        name for name, value in (
            ("META_APP_ID", settings.META_APP_ID),
            ("META_APP_SECRET", settings.META_APP_SECRET),
            ("META_EMBEDDED_SIGNUP_CONFIG_ID", settings.META_EMBEDDED_SIGNUP_CONFIG_ID),
        )
        if not (value or "").strip()
    ]
    return {
        "app_id": settings.META_APP_ID,
        "config_id": settings.META_EMBEDDED_SIGNUP_CONFIG_ID,
        "configured": not missing,
        "missing": missing,
    }


@router.post("/whatsapp/embedded-signup/complete", response_model=WhatsAppAccountResponse, status_code=201)
async def complete_embedded_signup(
    payload: EmbeddedSignupCompleteRequest,
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
    db: AsyncSession = Depends(get_db),
):
    """One-click finish: exchanges the code, registers the phone
    number, subscribes webhooks, and stores everything — see
    whatsapp_service.complete_embedded_signup for the full flow."""
    account = await whatsapp_service.complete_embedded_signup(db, ctx.workspace.id, payload)
    return WhatsAppAccountResponse.model_validate(account)


@router.post("/whatsapp/connect", response_model=WhatsAppAccountResponse, status_code=201)
async def connect(
    payload: ConnectWhatsAppRequest,
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
    db: AsyncSession = Depends(get_db),
):
    """Manual credentials fallback — not used by the normal onboarding
    UI, kept for support/recovery scenarios only."""
    account = await whatsapp_service.connect_account(db, ctx.workspace.id, payload)
    return WhatsAppAccountResponse.model_validate(account)



@router.post("/whatsapp/coexistence/sync", response_model=WhatsAppAccountResponse)
async def coexistence_sync(
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
    db: AsyncSession = Depends(get_db),
):
    """Re-request the phone app's contacts and chat history."""
    account = await whatsapp_service.retry_coexistence_sync(db, ctx.workspace.id)
    return WhatsAppAccountResponse.model_validate(account)


@router.delete("/whatsapp/disconnect", status_code=204)
async def disconnect(
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
    db: AsyncSession = Depends(get_db),
):
    await whatsapp_service.disconnect_account(db, ctx.workspace.id)


@router.get("/whatsapp/account", response_model=WhatsAppAccountResponse | None)
async def get_account(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
):
    account = await whatsapp_service.get_account(db, ctx.workspace.id)
    if account is None:
        return None
    return WhatsAppAccountResponse.model_validate(account)


# ---- Webhook endpoints (no auth — verified by Meta signature) ----

@webhook_router.get("/webhooks/whatsapp")
async def webhook_verify(request: Request):
    """Meta calls this GET to verify the webhook URL."""
    params = dict(request.query_params)
    mode = params.get("hub.mode")
    token = params.get("hub.verify_token")
    challenge = params.get("hub.challenge")

    if mode == "subscribe" and token == settings.META_VERIFY_TOKEN:
        return PlainTextResponse(challenge or "")
    return PlainTextResponse("Forbidden", status_code=403)


async def _process_webhook(payload: dict) -> None:
    """Runs after Meta already got its 200: AI replies can take several
    seconds, and Meta re-sends webhooks that answer slowly."""
    from app.core.database import AsyncSessionLocal
    from app.core.logging import get_logger

    async with AsyncSessionLocal() as db:
        try:
            await webhook_service.handle_inbound(db, payload)
            await db.commit()
        except Exception as e:
            get_logger(__name__).error("webhook_processing_error", error=str(e))
            await db.rollback()


@webhook_router.post("/webhooks/whatsapp", status_code=200)
async def webhook_receive(request: Request, background_tasks: BackgroundTasks):
    """Meta posts all inbound events here. Answer 200 at once, then process."""
    body = await request.body()
    signature = request.headers.get("X-Hub-Signature-256", "")

    if not webhook_service.verify_webhook_signature(body, signature):
        return PlainTextResponse("Forbidden", status_code=403)

    import json
    try:
        payload = json.loads(body)
    except ValueError:
        return {"status": "ignored"}
    background_tasks.add_task(_process_webhook, payload)
    return {"status": "ok"}