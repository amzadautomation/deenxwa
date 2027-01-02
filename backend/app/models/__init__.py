"""
Import every model so Base.metadata reflects the full schema —
required for Alembic autogenerate and for relationship resolution.
"""
from app.models.base import Base
from app.models.identity import (
    Permission,
    Role,
    RolePermission,
    User,
    Workspace,
    WorkspaceMember,
)
from app.models.whatsapp import WhatsAppAccount
from app.models.contact import Contact, ContactTag, Tag
from app.models.messaging import Conversation, ConversationEvent, Message
from app.models.template import Template
from app.models.campaign import Campaign, CampaignRecipient
from app.models.automation import Automation, ChatbotFlow, ChatbotRule, FlowSession
from app.models.crm import CRMLead, CRMTask, Ticket
from app.models.catalogue import Product, ProductCategory
from app.models.billing import Invoice, Subscription
from app.models.ai_config import AiAuditLog, AiSettings, AiUsageLog
from app.models.lead import DemoRequest
from app.models.photo_library import BusinessPhoto
from app.models.platform import AuditLog, KnowledgeDocument, OutboundWebhook, PlatformAuditLog
from app.models.api_key import ApiKey
from app.models.flow_builder import ExecutionLog, FlowExecution, FlowVersion
from app.models.lead_source import LeadEvent, LeadSource

__all__ = [
    "Base",
    "LeadSource",
    "LeadEvent",
    "User",
    "Workspace",
    "WorkspaceMember",
    "Role",
    "Permission",
    "RolePermission",
    "WhatsAppAccount",
    "Contact",
    "Tag",
    "ContactTag",
    "Conversation",
    "Message",
    "ConversationEvent",
    "Template",
    "Campaign",
    "CampaignRecipient",
    "ChatbotRule",
    "ChatbotFlow",
    "FlowSession",
    "Automation",
    "CRMLead",
    "Product",
    "ProductCategory",
    "CRMTask",
    "Ticket",
    "Subscription",
    "Invoice",
    "AuditLog",
    "DemoRequest",
    "BusinessPhoto",
    "PlatformAuditLog",
    "OutboundWebhook",
    "KnowledgeDocument",
    "AiSettings",
    "AiAuditLog",
    "AiUsageLog",
    "ApiKey",
    "FlowVersion",
    "FlowExecution",
    "ExecutionLog",
]