"""Pydantic schemas for WhatsApp account connect/manage."""
import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ConnectWhatsAppRequest(BaseModel):
    """Manual credentials connect (Settings → Auth & WhatsApp)."""
    waba_id: str = Field(min_length=1)
    phone_number_id: str = Field(min_length=1)
    display_phone_number: str = Field("", max_length=32)   # optional — read from Meta
    business_name: str = Field("", max_length=255)         # optional — read from Meta
    access_token: str = Field(min_length=1, max_length=1024)   # plain — encrypted before DB save


class EmbeddedSignupCompleteRequest(BaseModel):
    """What the frontend sends after Meta's Embedded Signup popup
    finishes — an exchangeable auth code (from FB.login's authResponse)
    plus the waba_id/phone_number_id Meta posts via window.postMessage
    (event type WA_EMBEDDED_SIGNUP). No token, WABA ID or phone number
    ID is ever typed by the user — Meta hands all three of these to
    the browser automatically when the popup completes."""
    code: str = Field(min_length=1)
    # Normally sent from Meta's postMessage. If the browser never got
    # that message, leave them out — the backend then reads the shared
    # WABA from the token (debug_token granular scopes) and its number.
    waba_id: str | None = None
    phone_number_id: str | None = None
    # FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING (number stays on the
    # WhatsApp Business app too) — such numbers must not be /register-ed.
    coexistence: bool = False


class WhatsAppAccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    waba_id: str
    phone_number_id: str
    display_phone_number: str | None
    verified_business_name: str | None
    quality_rating: str | None
    messaging_limit_tier: str | None
    status: str
    webhook_subscribed: bool
    connected_at: datetime | None
    created_at: datetime
    status_reason: str | None = None
    status_updated_at: datetime | None = None
    coexistence: bool = False
    coexistence_sync: dict = Field(default_factory=dict)


class WebhookVerifyParams(BaseModel):
    hub_mode: str = Field(alias="hub.mode")
    hub_verify_token: str = Field(alias="hub.verify_token")
    hub_challenge: str = Field(alias="hub.challenge")

    model_config = ConfigDict(populate_by_name=True)