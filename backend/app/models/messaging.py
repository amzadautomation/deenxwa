"""
Conversations & messages — the Inbox / History core.

Conversation.handling mirrors the reference tabs: bot (automated),
requested (waiting for a human), intervened (agent took over).
session_expires_at tracks WhatsApp's 24h customer-service window
(last inbound message + 24h); once it lapses only template messages
can be sent (History page: "Send Template").
"""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, false, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TenantMixin, TimestampMixin, UUIDMixin


class Conversation(Base, UUIDMixin, TimestampMixin, TenantMixin):
    __tablename__ = "conversations"
    __table_args__ = (
        Index("ix_conversations_ws_status", "workspace_id", "status"),
        Index("ix_conversations_ws_lastmsg", "workspace_id", "last_message_at"),
        Index("ix_conversations_ws_agent", "workspace_id", "assigned_agent_id"),
    )

    contact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="CASCADE"), index=True
    )
    whatsapp_account_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("whatsapp_accounts.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)  # open | resolved
    handling: Mapped[str] = mapped_column(String(32), default="bot", nullable=False)  # bot|requested|intervened
    assigned_agent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    unread_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_message_preview: Mapped[str | None] = mapped_column(String(255))
    session_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    # ── Shared-inbox state ──
    priority: Mapped[str] = mapped_column(
        String(16), default="none", server_default="none", nullable=False
    )  # none | low | medium | high | urgent
    is_starred: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)
    snoozed_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    snooze_note: Mapped[str | None] = mapped_column(String(255))
    # last customer message / last reply from us (bot or human) — drives
    # "Unreplied" and the waiting-time SLA clock.
    last_inbound_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_outbound_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # first reply written by a human agent (bots/campaigns don't count)
    first_response_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closing_note: Mapped[str | None] = mapped_column(Text)
    resolution_category: Mapped[str | None] = mapped_column(String(64))
    collaborator_ids: Mapped[list] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb"), nullable=False
    )

    contact: Mapped["Contact"] = relationship()  # noqa: F821
    messages: Mapped[list["Message"]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan"
    )


class Message(Base, UUIDMixin, TimestampMixin, TenantMixin):
    __tablename__ = "messages"
    __table_args__ = (
        Index("ix_messages_ws_created", "workspace_id", "created_at"),
        Index("ix_messages_conversation_created", "conversation_id", "created_at"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), index=True
    )
    contact_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="CASCADE"), index=True
    )
    wamid: Mapped[str | None] = mapped_column(String(128), unique=True, index=True)
    direction: Mapped[str] = mapped_column(String(16), nullable=False)  # inbound|outbound|note
    message_type: Mapped[str] = mapped_column(String(32), default="text", nullable=False)
    content: Mapped[str | None] = mapped_column(Text)
    media_url: Mapped[str | None] = mapped_column(Text)
    media_mime_type: Mapped[str | None] = mapped_column(String(128))
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="received", nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(32))
    error_message: Mapped[str | None] = mapped_column(Text)
    sent_by_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    replied_to_wamid: Mapped[str | None] = mapped_column(String(128))
    template_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("templates.id", ondelete="SET NULL")
    )
    campaign_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("campaigns.id", ondelete="SET NULL")
    )
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Idempotency key sent by the Inbox composer: the same click/retry
    # can never send the customer the same reply twice.
    client_message_id: Mapped[str | None] = mapped_column(String(64), index=True)

    conversation: Mapped["Conversation"] = relationship(back_populates="messages")


class ConversationEvent(Base, UUIDMixin, TimestampMixin, TenantMixin):
    """Timeline / audit trail of a conversation: assignments, status
    changes, priority, snooze, collaborators… (who did what, when)."""
    __tablename__ = "conversation_events"
    __table_args__ = (Index("ix_conversation_events_conv_created", "conversation_id", "created_at"),)

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    data: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
