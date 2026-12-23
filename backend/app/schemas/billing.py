"""Pydantic schemas for Billing & Usage + Superadmin plan management."""
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SubscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    plan: str
    billing_cycle: str
    status: str
    monthly_message_quota: int | None
    contact_limit: int | None
    seats: int
    whatsapp_number_limit: int | None
    ai_chatbot_enabled: bool
    addons: dict
    base_price_paise: int
    gst_percent: int
    current_period_start: datetime | None
    current_period_end: datetime | None
    trial_used: bool


class InvoiceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    number: str
    subtotal: int
    gst_amount: int
    amount: int
    currency: str
    status: str
    line_items: list
    paid_at: datetime | None
    created_at: datetime


class InvoiceListResponse(BaseModel):
    items: list[InvoiceResponse]
    total: int


class UsageResponse(BaseModel):
    messages_used_this_period: int
    messages_quota: int | None
    seats_used: int
    seats_quota: int


class ChangePlanRequest(BaseModel):
    plan: str  # legacy self-serve — kept for backward compatibility


# ── Superadmin plan management ──

class PlanCatalogEntry(BaseModel):
    plan: str
    label: str
    monthly_price_paise: int | None
    messages: int | None
    contacts: int | None
    seats: int | None
    whatsapp_numbers: int | None
    ai_chatbot: bool


class PricePreviewRequest(BaseModel):
    plan: str
    billing_cycle: str  # monthly | quarterly | yearly
    addons: dict = Field(default_factory=dict)
    custom_monthly_paise: int | None = None  # Enterprise only


class PricePreviewResponse(BaseModel):
    base_price_paise: int
    addons_price_paise: int
    subtotal_paise: int
    gst_paise: int
    total_paise: int
    months: int


class AssignPlanRequest(BaseModel):
    plan: str
    billing_cycle: str
    addons: dict = Field(default_factory=dict)
    custom_monthly_paise: int | None = None


class EditSubscriptionRequest(BaseModel):
    seats: int | None = None
    contact_limit: int | None = None
    whatsapp_number_limit: int | None = None
    monthly_message_quota: int | None = None
    ai_chatbot_enabled: bool | None = None
    current_period_end: datetime | None = None
    status: str | None = None


class PublicPlanPrice(BaseModel):
    """Price of one plan for one billing cycle, before GST."""
    billing_cycle: str           # monthly | quarterly | yearly
    months: int
    discount_percent: int
    per_month_paise: int         # effective monthly price after discount
    total_paise: int             # charged per billing period (excl. GST)


class PublicPlan(BaseModel):
    plan: str
    label: str
    is_custom: bool              # Enterprise — priced per customer
    trial_days: int | None
    messages: int | None         # None = unlimited / fair use (or custom)
    contacts: int | None
    seats: int | None
    whatsapp_numbers: int | None
    ai_chatbot: bool
    prices: list[PublicPlanPrice]


class PublicAddon(BaseModel):
    key: str
    monthly_paise: int


class PublicPricingResponse(BaseModel):
    currency: str
    gst_percent: int
    plans: list[PublicPlan]
    addons: list[PublicAddon]

