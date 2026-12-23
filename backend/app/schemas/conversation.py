"""Pydantic schemas for the shared Inbox / Conversations."""
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class TagBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    color: str | None = None


class ContactBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str | None
    phone: str
    email: str | None = None
    status: str | None = None
    opted_in: bool = True
    is_blocked: bool = False
    tags: list[TagBrief] = Field(default_factory=list)


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    contact: ContactBrief
    whatsapp_account_id: uuid.UUID | None = None
    status: str
    handling: str
    unread_count: int
    last_message_at: datetime | None
    last_message_preview: str | None
    session_expires_at: datetime | None
    assigned_agent_id: uuid.UUID | None
    created_at: datetime
    priority: str = "none"
    is_starred: bool = False
    is_archived: bool = False
    snoozed_until: datetime | None = None
    snooze_note: str | None = None
    last_inbound_at: datetime | None = None
    last_outbound_at: datetime | None = None
    first_response_at: datetime | None = None
    resolved_at: datetime | None = None
    resolved_by_id: uuid.UUID | None = None
    closing_note: str | None = None
    resolution_category: str | None = None
    collaborator_ids: list[str] = Field(default_factory=list)


class MessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    conversation_id: uuid.UUID | None = None
    wamid: str | None
    direction: str
    message_type: str
    content: str | None
    media_url: str | None
    media_mime_type: str | None = None
    payload: dict = Field(default_factory=dict)
    status: str
    error_code: str | None = None
    error_message: str | None = None
    sent_by_id: uuid.UUID | None
    replied_to_wamid: str | None = None
    client_message_id: str | None = None
    delivered_at: datetime | None = None
    read_at: datetime | None = None
    created_at: datetime


class LocationPayload(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    name: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=200)


class ContactCardPayload(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    phone: str = Field(min_length=5, max_length=32)


class ListRowPayload(BaseModel):
    title: str = Field(min_length=1, max_length=24)
    description: str | None = Field(default=None, max_length=72)


class ListPayload(BaseModel):
    button: str = Field(default="View options", min_length=1, max_length=20)
    rows: list[ListRowPayload] = Field(min_length=1, max_length=10)


SendType = Literal[
    "text", "image", "video", "audio", "document",
    "template", "buttons", "list", "location", "contact", "product",
]


class SendMessageRequest(BaseModel):
    """One endpoint for everything the composer can send.

    Media types need `media_id` from POST /conversations/{id}/media.
    """
    message_type: SendType = "text"
    content: str | None = Field(default=None, max_length=4096)   # text body / caption
    media_id: str | None = None
    media_mime_type: str | None = None
    filename: str | None = Field(default=None, max_length=240)
    template_id: uuid.UUID | None = None
    template_variables: dict[str, str] = Field(default_factory=dict)
    buttons: list[str] = Field(default_factory=list, max_length=3)
    list_message: ListPayload | None = None
    location: LocationPayload | None = None
    contact_card: ContactCardPayload | None = None
    product_id: uuid.UUID | None = None
    reply_to_message_id: uuid.UUID | None = None
    client_message_id: str | None = Field(default=None, max_length=64)


class ReactRequest(BaseModel):
    emoji: str = Field(default="", max_length=16)   # "" removes the reaction


class NoteRequest(BaseModel):
    content: str = Field(min_length=1, max_length=4000)
    mentions: list[uuid.UUID] = Field(default_factory=list)


class ConversationListResponse(BaseModel):
    items: list[ConversationResponse]
    total: int
    page: int
    page_size: int


class MessageListResponse(BaseModel):
    items: list[MessageResponse]
    total: int
    has_more: bool = False


Priority = Literal["none", "low", "medium", "high", "urgent"]


class UpdateConversationRequest(BaseModel):
    """Only the fields actually sent are applied (so `null` can clear
    snooze / assignment)."""
    status: Literal["open", "resolved"] | None = None
    handling: Literal["bot", "requested", "intervened"] | None = None
    assigned_agent_id: uuid.UUID | None = None
    clear_agent: bool = False         # legacy: True unassigns
    priority: Priority | None = None
    is_starred: bool | None = None
    is_archived: bool | None = None
    snoozed_until: datetime | None = None
    snooze_note: str | None = Field(default=None, max_length=255)
    closing_note: str | None = Field(default=None, max_length=2000)
    resolution_category: str | None = Field(default=None, max_length=64)
    collaborator_ids: list[uuid.UUID] | None = None


class BulkUpdateRequest(BaseModel):
    conversation_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    update: UpdateConversationRequest


class BulkUpdateResponse(BaseModel):
    updated: int


class ConversationEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    actor_id: uuid.UUID | None
    event_type: str
    data: dict
    created_at: datetime


class WorkspaceMemberBrief(BaseModel):
    """Used by the Inbox assign / mention pickers."""
    member_id: uuid.UUID
    user_id: uuid.UUID
    full_name: str
    email: str
    role: str
    is_online: bool
    open_conversations_assigned: int = 0


class MediaUploadResponse(BaseModel):
    media_id: str
    mime_type: str
    filename: str
    kind: Literal["image", "video", "audio", "document"]
    size: int


class QuickReply(BaseModel):
    shortcut: str = Field(min_length=1, max_length=32)
    text: str = Field(min_length=1, max_length=1024)


class InboxSettings(BaseModel):
    auto_assign: Literal["off", "round_robin", "least_busy"] = "off"
    only_online: bool = True
    sla_first_response_minutes: int = Field(default=15, ge=1, le=10080)
    resolution_categories: list[str] = Field(
        default_factory=lambda: ["Resolved", "Sale closed", "Information given", "No response", "Spam"],
        max_length=30,
    )
    quick_replies: list[QuickReply] = Field(default_factory=list, max_length=200)


class SavedView(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=40)
    filters: dict = Field(default_factory=dict)


class AvailabilityRequest(BaseModel):
    online: bool


class AgentStat(BaseModel):
    user_id: uuid.UUID
    full_name: str
    is_online: bool
    open_assigned: int
    resolved: int
    replies: int
    avg_first_response_seconds: float | None


class InboxStatsResponse(BaseModel):
    days: int
    total_conversations: int
    open_conversations: int
    unassigned_conversations: int
    unreplied_conversations: int
    overdue_conversations: int
    resolved_conversations: int
    avg_first_response_seconds: float | None
    avg_resolution_seconds: float | None
    sla_target_minutes: int
    sla_compliance_percent: float | None
    bot_resolved_percent: float | None
    agents: list[AgentStat]


class AiTextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    style: Literal["professional", "friendly", "shorter", "longer", "grammar"] | None = None
    target_language: str | None = Field(default=None, max_length=40)


class AiTextResponse(BaseModel):
    text: str


class AiSuggestResponse(BaseModel):
    suggestion: str
    used_knowledge: bool


class AiInsightsResponse(BaseModel):
    summary: str
    sentiment: str
    intent: str
    lead_score: int
    lead_stage: str
    key_points: list[str]
    next_action: str


class TranscribeRequest(BaseModel):
    message_id: uuid.UUID
