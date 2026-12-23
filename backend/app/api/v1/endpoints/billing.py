"""
Billing & Usage endpoints — Mounted at /api/v1/billing.
Read-only for workspace users; plan assignment/renewal/edits happen
through the Superadmin panel only (see /admin/workspaces/{id}/subscription*).

  GET  /billing/subscription   current plan + period (read-only)
  GET  /billing/invoices       invoice history
  GET  /billing/usage          messages/seats used vs quota
  GET  /billing/plans          PUBLIC plan catalogue + prices (homepage)
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.dependencies.workspace import WorkspaceContext, require_permission
from app.core.database import get_db
from app.schemas.billing import (
    InvoiceListResponse,
    InvoiceResponse,
    PublicAddon,
    PublicPlan,
    PublicPlanPrice,
    PublicPricingResponse,
    SubscriptionResponse,
    UsageResponse,
)
from app.services import billing_service

router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("/plans", response_model=PublicPricingResponse)
async def public_plans() -> PublicPricingResponse:
    """Public (no login) — the sellable plans and their prices, computed
    with the same compute_price() used for invoices, so the marketing
    site can never show a price that differs from what is billed."""
    plans: list[PublicPlan] = []
    for key, entry in billing_service.PLAN_CATALOG.items():
        is_custom = entry["monthly_price_paise"] is None
        prices: list[PublicPlanPrice] = []
        if key != "trial" and not is_custom:
            for cycle, discount in billing_service.BILLING_CYCLE_DISCOUNT.items():
                p = billing_service.compute_price(key, cycle, {})
                prices.append(PublicPlanPrice(
                    billing_cycle=cycle,
                    months=p["months"],
                    discount_percent=round(discount * 100),
                    per_month_paise=p["subtotal_paise"] // max(p["months"], 1),
                    total_paise=p["subtotal_paise"],
                ))
        plans.append(PublicPlan(
            plan=key,
            label=entry["label"],
            is_custom=is_custom,
            trial_days=entry.get("duration_days"),
            messages=entry["messages"],
            contacts=entry["contacts"],
            seats=entry["seats"],
            whatsapp_numbers=entry["whatsapp_numbers"],
            ai_chatbot=entry["ai_chatbot"],
            prices=prices,
        ))
    return PublicPricingResponse(
        currency="INR",
        gst_percent=billing_service.GST_PERCENT,
        plans=plans,
        addons=[PublicAddon(key=k, monthly_paise=v) for k, v in billing_service.ADDON_PRICES_PAISE.items()],
    )


@router.get("/subscription", response_model=SubscriptionResponse)
async def get_subscription(
    ctx: WorkspaceContext = Depends(require_permission("billing.manage")),
    db: AsyncSession = Depends(get_db),
):
    sub = await billing_service.get_or_create_subscription(db, ctx.workspace.id)
    return SubscriptionResponse.model_validate(sub)


@router.get("/invoices", response_model=InvoiceListResponse)
async def list_invoices(
    ctx: WorkspaceContext = Depends(require_permission("billing.manage")),
    db: AsyncSession = Depends(get_db),
):
    invoices = await billing_service.list_invoices(db, ctx.workspace.id)
    return InvoiceListResponse(items=[InvoiceResponse.model_validate(i) for i in invoices], total=len(invoices))


@router.get("/usage", response_model=UsageResponse)
async def get_usage(
    ctx: WorkspaceContext = Depends(require_permission("billing.manage")),
    db: AsyncSession = Depends(get_db),
):
    usage = await billing_service.get_usage(db, ctx.workspace.id)
    return UsageResponse(**usage)