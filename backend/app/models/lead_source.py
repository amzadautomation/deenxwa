"""Lead sources: every place a workspace's leads come from (ad lead forms,
website forms, e-commerce stores, marketplaces, property portals, automation
tools). Each source gets a private inbound URL (webhook), or is polled with
the customer's API key (IndiaMART, TradeIndia). Every lead received is kept
as a LeadEvent, so the owner can see per day which platform sent which lead.
"""
import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TenantMixin, TimestampMixin, UUIDMixin


class LeadSource(Base, UUIDMixin, TimestampMixin, TenantMixin):
    __tablename__ = "lead_sources"

    platform: Mapped[str] = mapped_column(String(32), nullable=False)  # facebook_leads, google_ads, shopify, …
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    # Secret part of the inbound URL: /api/v1/lead-hooks/{token}
    token: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    # Signing secret / Google key / marketplace API key (encrypted)
    secret_encrypted: Mapped[str | None] = mapped_column(Text)
    # Non-secret settings: tags, tag_campaign, TradeIndia ids, poll cursor…
    config: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"), nullable=False)
    lead_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"), nullable=False)
    last_lead_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(500))
    last_polled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LeadEvent(Base, UUIDMixin, TimestampMixin, TenantMixin):
    __tablename__ = "lead_events"
    __table_args__ = (
        Index("ix_lead_events_ws_created", "workspace_id", "created_at"),
        Index("ix_lead_events_source_created", "source_id", "created_at"),
        # The same lead delivered twice (retries, re-polls) is stored once.
        Index("uq_lead_events_source_external", "source_id", "external_id", unique=True,
              postgresql_where=text("external_id IS NOT NULL")),
    )

    source_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("lead_sources.id", ondelete="SET NULL"))
    platform: Mapped[str] = mapped_column(String(32), nullable=False)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("contacts.id", ondelete="SET NULL"))
    external_id: Mapped[str | None] = mapped_column(String(128))
    name: Mapped[str | None] = mapped_column(String(255))
    phone: Mapped[str | None] = mapped_column(String(32))
    email: Mapped[str | None] = mapped_column(String(320))
    city: Mapped[str | None] = mapped_column(String(128))
    campaign: Mapped[str | None] = mapped_column(String(255))
    form_name: Mapped[str | None] = mapped_column(String(255))
    ad_name: Mapped[str | None] = mapped_column(String(255))
    message: Mapped[str | None] = mapped_column(Text)
    fields: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    # new = new contact, updated = existing contact, no_phone = kept but no
    # contact (no phone number in the lead)
    status: Mapped[str] = mapped_column(String(16), default="new", nullable=False)
