"""
Shared Inbox endpoints.

  GET    /conversations                       list with view + filters + search
  GET    /conversations/counts                badge counts for every view
  GET    /conversations/history               resolved conversations (History page)
  GET    /conversations/agents                members for assign / mention pickers
  GET    /conversations/stats                 inbox analytics (SLA, agents)
  GET/PUT /conversations/settings             auto-assign, SLA, categories, quick replies
  GET/PUT /conversations/views                the current user's saved views
  PUT    /conversations/me/availability       online / away
  POST   /conversations/bulk                  bulk assign / close / archive …
  GET    /conversations/{id}                  one conversation
  PATCH  /conversations/{id}                  assign, status, priority, snooze, star …
  GET    /conversations/{id}/events           timeline / assignment history
  GET    /conversations/{id}/messages         newest messages (cursor: before)
  POST   /conversations/{id}/messages         send any supported message type
  POST   /conversations/{id}/notes            internal note with @mentions
  POST   /conversations/{id}/media            upload a file to WhatsApp → media_id
  GET    /conversations/{id}/messages/{mid}/media   download media (proxied)
  POST   /conversations/{id}/messages/{mid}/retry   resend a failed message
  POST   /conversations/{id}/messages/{mid}/react   react with an emoji
  POST   /conversations/{id}/ai/{suggest|rewrite|translate|insights|transcribe}
  WS     /ws/{workspace_id}?token=…           real-time updates (authenticated)
"""
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.dependencies.workspace import WorkspaceContext, require_permission
from app.core.database import AsyncSessionLocal, get_db
from app.schemas.conversation import (
    AiInsightsResponse,
    AiSuggestResponse,
    AiTextRequest,
    AiTextResponse,
    AvailabilityRequest,
    BulkUpdateRequest,
    BulkUpdateResponse,
    ConversationEventResponse,
    ConversationListResponse,
    ConversationResponse,
    InboxSettings,
    InboxStatsResponse,
    MediaUploadResponse,
    MessageListResponse,
    MessageResponse,
    NoteRequest,
    ReactRequest,
    SavedView,
    SendMessageRequest,
    TranscribeRequest,
    UpdateConversationRequest,
    WorkspaceMemberBrief,
)
from app.services import conversation_service, inbox_ai_service, workspace_service
from app.websocket.manager import manager

router = APIRouter(prefix="/conversations", tags=["conversations"])
ws_router = APIRouter(tags=["websocket"])

READ = require_permission("conversations.read")
WRITE = require_permission("conversations.write")


def _page(items, total, page, page_size) -> ConversationListResponse:
    return ConversationListResponse(
        items=[ConversationResponse.model_validate(c) for c in items],
        total=total, page=page, page_size=page_size,
    )


@router.get("", response_model=ConversationListResponse)
async def list_conversations(
    view: str = Query("all"),
    q: str | None = Query(None, max_length=120),
    handling: str | None = Query(None),
    agent_id: uuid.UUID | None = Query(None),
    unassigned: bool = Query(False),
    priority: str | None = Query(None),
    tag_id: uuid.UUID | None = Query(None),
    lifecycle: str | None = Query(None),
    contact_id: uuid.UUID | None = Query(None),
    date_from: datetime | None = Query(None),
    date_to: datetime | None = Query(None),
    sort: str = Query("recent"),
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    items, total = await conversation_service.search_conversations(
        db, ctx.workspace.id, user_id=ctx.user.id, view=view, q=q or None, handling=handling,
        agent_id=agent_id, unassigned=unassigned, priority=priority, tag_id=tag_id,
        lifecycle=lifecycle, contact_id=contact_id, date_from=date_from, date_to=date_to,
        sort=sort, page=page, page_size=page_size,
    )
    return _page(items, total, page, page_size)


@router.get("/counts", response_model=dict[str, int])
async def view_counts(ctx: WorkspaceContext = Depends(READ), db: AsyncSession = Depends(get_db)):
    return await conversation_service.view_counts(db, ctx.workspace.id, ctx.user.id)


@router.get("/history", response_model=ConversationListResponse)
async def list_history(
    page: int = Query(1, ge=1),
    page_size: int = Query(30, ge=1, le=100),
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    items, total = await conversation_service.list_conversations(
        db, ctx.workspace.id, status_filter="resolved", page=page, page_size=page_size,
    )
    return _page(items, total, page, page_size)


@router.get("/agents", response_model=list[WorkspaceMemberBrief])
async def list_agents_for_assign(ctx: WorkspaceContext = Depends(READ), db: AsyncSession = Depends(get_db)):
    agents = await workspace_service.list_agents(db, ctx.workspace.id)
    return [WorkspaceMemberBrief(**a) for a in agents]


@router.get("/stats", response_model=InboxStatsResponse)
async def inbox_stats(
    days: int = Query(7, ge=1, le=90),
    ctx: WorkspaceContext = Depends(require_permission("analytics.read")),
    db: AsyncSession = Depends(get_db),
):
    return await conversation_service.stats(db, ctx.workspace, days, ctx.user.id)


@router.get("/settings", response_model=InboxSettings)
async def get_settings(ctx: WorkspaceContext = Depends(READ)):
    return conversation_service.get_inbox_settings(ctx.workspace)


@router.put("/settings", response_model=InboxSettings)
async def put_settings(
    payload: InboxSettings,
    ctx: WorkspaceContext = Depends(require_permission("workspace.manage")),
    db: AsyncSession = Depends(get_db),
):
    return await conversation_service.save_inbox_settings(db, ctx.workspace, payload)


@router.put("/settings/quick-replies", response_model=InboxSettings)
async def put_quick_replies(
    payload: InboxSettings,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    """Agents can manage the shared quick replies (only that field is saved)."""
    current = conversation_service.get_inbox_settings(ctx.workspace)
    current.quick_replies = payload.quick_replies
    return await conversation_service.save_inbox_settings(db, ctx.workspace, current)


@router.get("/views", response_model=list[SavedView])
async def get_views(ctx: WorkspaceContext = Depends(READ)):
    return conversation_service.get_saved_views(ctx.workspace, ctx.user.id)


@router.put("/views", response_model=list[SavedView])
async def put_views(
    payload: list[SavedView],
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    views = [v.model_dump() for v in payload[:20]]
    return await conversation_service.save_views(db, ctx.workspace, ctx.user.id, views)


@router.put("/me/availability", response_model=AvailabilityRequest)
async def set_availability(
    payload: AvailabilityRequest,
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    online = await conversation_service.set_availability(db, ctx.workspace.id, ctx.user.id, payload.online)
    return AvailabilityRequest(online=online)


@router.post("/bulk", response_model=BulkUpdateResponse)
async def bulk_update(
    payload: BulkUpdateRequest,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    n = await conversation_service.bulk_update(db, ctx.workspace.id, payload.conversation_ids,
                                               payload.update, ctx.user.id)
    return BulkUpdateResponse(updated=n)


@router.get("/{conversation_id}", response_model=ConversationResponse)
async def get_conversation(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    conv = await conversation_service.get_conversation(db, ctx.workspace.id, conversation_id)
    return ConversationResponse.model_validate(conv)


@router.patch("/{conversation_id}", response_model=ConversationResponse)
async def update_conversation(
    conversation_id: uuid.UUID,
    payload: UpdateConversationRequest,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    conv = await conversation_service.update_conversation(
        db, ctx.workspace.id, conversation_id, payload, ctx.user.id
    )
    return ConversationResponse.model_validate(conv)


@router.get("/{conversation_id}/events", response_model=list[ConversationEventResponse])
async def list_events(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    events = await conversation_service.list_events(db, ctx.workspace.id, conversation_id)
    return [ConversationEventResponse.model_validate(e) for e in events]


@router.get("/{conversation_id}/messages", response_model=MessageListResponse)
async def get_messages(
    conversation_id: uuid.UUID,
    page_size: int = Query(50, ge=1, le=200),
    before: datetime | None = Query(None),
    page: int = Query(1, ge=1),  # kept for older clients; newest page is always returned
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    _, messages, has_more, total = await conversation_service.get_messages(
        db, ctx.workspace.id, conversation_id, limit=page_size, before=before,
    )
    return MessageListResponse(
        items=[MessageResponse.model_validate(m) for m in messages], total=total, has_more=has_more,
    )


@router.post("/{conversation_id}/messages", response_model=MessageResponse, status_code=201)
async def send_message(
    conversation_id: uuid.UUID,
    payload: SendMessageRequest,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    msg = await conversation_service.send_message(db, ctx.workspace.id, conversation_id, payload, ctx.user.id)
    return MessageResponse.model_validate(msg)


@router.post("/{conversation_id}/typing", status_code=204)
async def agent_typing(
    conversation_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    """The agent is typing: show blue ticks + "typing…" to the customer."""
    conv = await conversation_service._get_conv(db, ctx.workspace.id, conversation_id)
    await conversation_service.notify_customer(db, conv, typing=True)


@router.post("/{conversation_id}/notes", response_model=MessageResponse, status_code=201)
async def add_note(
    conversation_id: uuid.UUID,
    payload: NoteRequest,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    note = await conversation_service.add_note(
        db, ctx.workspace.id, conversation_id, payload.content, payload.mentions, ctx.user.id)
    return MessageResponse.model_validate(note)


@router.post("/{conversation_id}/media", response_model=MediaUploadResponse)
async def upload_media(
    conversation_id: uuid.UUID,
    file: UploadFile = File(...),
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    return await conversation_service.upload_media(db, ctx.workspace.id, conversation_id, file)


@router.get("/{conversation_id}/messages/{message_id}/media")
async def download_media(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(READ),
    db: AsyncSession = Depends(get_db),
):
    data, mime = await conversation_service.fetch_media(db, ctx.workspace.id, conversation_id, message_id)
    return Response(content=data, media_type=mime, headers={"Cache-Control": "private, max-age=3600"})


@router.post("/{conversation_id}/messages/{message_id}/retry", response_model=MessageResponse)
async def retry_message(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    msg = await conversation_service.retry_message(db, ctx.workspace.id, conversation_id, message_id, ctx.user.id)
    return MessageResponse.model_validate(msg)


@router.post("/{conversation_id}/messages/{message_id}/react", response_model=MessageResponse)
async def react(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    payload: ReactRequest,
    ctx: WorkspaceContext = Depends(WRITE),
    db: AsyncSession = Depends(get_db),
):
    msg = await conversation_service.react(db, ctx.workspace.id, conversation_id, message_id,
                                           payload.emoji, ctx.user.id)
    return MessageResponse.model_validate(msg)


# ── AI agent assist ────────────────────────────────────────────────────

@router.post("/{conversation_id}/ai/suggest", response_model=AiSuggestResponse)
async def ai_suggest(conversation_id: uuid.UUID, ctx: WorkspaceContext = Depends(WRITE),
                     db: AsyncSession = Depends(get_db)):
    return await inbox_ai_service.suggest(db, ctx.workspace.id, conversation_id)


@router.post("/{conversation_id}/ai/rewrite", response_model=AiTextResponse)
async def ai_rewrite(conversation_id: uuid.UUID, payload: AiTextRequest,
                     ctx: WorkspaceContext = Depends(WRITE), db: AsyncSession = Depends(get_db)):
    await conversation_service.get_conversation(db, ctx.workspace.id, conversation_id)
    text = await inbox_ai_service.rewrite(db, ctx.workspace.id, payload.text, payload.style or "professional")
    return AiTextResponse(text=text)


@router.post("/{conversation_id}/ai/translate", response_model=AiTextResponse)
async def ai_translate(conversation_id: uuid.UUID, payload: AiTextRequest,
                       ctx: WorkspaceContext = Depends(READ), db: AsyncSession = Depends(get_db)):
    await conversation_service.get_conversation(db, ctx.workspace.id, conversation_id)
    text = await inbox_ai_service.translate(db, ctx.workspace.id, payload.text, payload.target_language or "English")
    return AiTextResponse(text=text)


@router.post("/{conversation_id}/ai/insights", response_model=AiInsightsResponse)
async def ai_insights(conversation_id: uuid.UUID, ctx: WorkspaceContext = Depends(READ),
                      db: AsyncSession = Depends(get_db)):
    return await inbox_ai_service.insights(db, ctx.workspace.id, conversation_id)


@router.post("/{conversation_id}/ai/transcribe", response_model=AiTextResponse)
async def ai_transcribe(conversation_id: uuid.UUID, payload: TranscribeRequest,
                        ctx: WorkspaceContext = Depends(READ), db: AsyncSession = Depends(get_db)):
    text = await inbox_ai_service.transcribe(db, ctx.workspace.id, conversation_id, payload.message_id)
    return AiTextResponse(text=text)


# ── WebSocket ──────────────────────────────────────────────────────────

async def _ws_authorized(workspace_id: str, token: str | None) -> bool:
    """Only signed-in members of the workspace may subscribe to its events."""
    from app.core.security import JWTError, decode_token
    from app.models.identity import User
    from app.repositories.workspace_repository import WorkspaceMemberRepository

    if not token:
        return False
    try:
        payload = decode_token(token, "access")
        user_id = uuid.UUID(payload["sub"])
        ws_uuid = uuid.UUID(workspace_id)
    except (JWTError, KeyError, ValueError):
        return False
    async with AsyncSessionLocal() as db:
        user = await db.get(User, user_id)
        if user is None or not user.is_active:
            return False
        if user.is_superuser:
            return True
        membership = await WorkspaceMemberRepository(db).get_context_membership(ws_uuid, user_id)
        return membership is not None and membership.workspace.is_active


@ws_router.websocket("/ws/{workspace_id}")
async def websocket_endpoint(websocket: WebSocket, workspace_id: str, token: str | None = Query(None)):
    """Real-time inbox / campaign updates for one workspace."""
    if not await _ws_authorized(workspace_id, token):
        await websocket.close(code=4401)
        return
    await manager.connect(workspace_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(workspace_id, websocket)
