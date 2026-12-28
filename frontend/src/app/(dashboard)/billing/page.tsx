"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  Check,
  Crown,
  FileText,
  Info,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Users,
  X,
} from "lucide-react";

import { Topbar } from "@/components/layout/topbar";
import { useAuth } from "@/context/auth-context";
import { api, getErrorMessage } from "@/lib/api";
import { LEGAL } from "@/lib/legal";
import { cn } from "@/lib/utils";
import type {
  BillingCycle,
  InvoiceResponse,
  PublicPlan,
  PublicPricingResponse,
  SubscriptionResponse,
  UsageResponse,
} from "@/types/billing";

const CYCLES: { id: BillingCycle; label: string }[] = [
  { id: "monthly", label: "Monthly" },
  { id: "quarterly", label: "Quarterly" },
  { id: "yearly", label: "Yearly" },
];
const CYCLE_LABEL: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly", trial: "Trial" };
const PERIOD: Record<string, string> = { monthly: "month", quarterly: "quarter", yearly: "year" };
const PLAN_ORDER = ["trial", "starter", "growth", "pro", "enterprise"];
const ADDON_LABEL: Record<string, (v: number | boolean) => string> = {
  extra_seats: (v) => `+${v} extra seat${v === 1 ? "" : "s"}`,
  extra_numbers: (v) => `+${v} WhatsApp number${v === 1 ? "" : "s"}`,
  extra_contacts_blocks: (v) => `+${Number(v) * 5000} contacts`,
  ai_chatbot: () => "AI chatbot add-on",
  priority_support: () => "Priority support",
};

const inr = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const num = (n: number | null | undefined, unlimited = "Unlimited") => (n === null || n === undefined ? unlimited : n.toLocaleString("en-IN"));
const planLabel = (key: string, catalog: PublicPlan[]) =>
  catalog.find((p) => p.plan === key)?.label ?? key.charAt(0).toUpperCase() + key.slice(1);

export default function BillingPage() {
  const { activeWorkspace, user } = useAuth();
  const [subscription, setSubscription] = useState<SubscriptionResponse | null>(null);
  const [usage, setUsage] = useState<UsageResponse | null>(null);
  const [invoices, setInvoices] = useState<InvoiceResponse[]>([]);
  const [catalog, setCatalog] = useState<PublicPlan[]>([]);
  const [gst, setGst] = useState(18);
  const [cycle, setCycle] = useState<BillingCycle>("yearly");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestPlan, setRequestPlan] = useState<PublicPlan | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sub, use, inv, plans] = await Promise.all([
        api.get<SubscriptionResponse>("/billing/subscription"),
        api.get<UsageResponse>("/billing/usage"),
        api.get<{ items: InvoiceResponse[] }>("/billing/invoices"),
        api.get<PublicPricingResponse>("/billing/plans"),
      ]);
      setSubscription(sub.data);
      setUsage(use.data);
      setInvoices(inv.data.items);
      setCatalog(plans.data.plans);
      setGst(plans.data.gst_percent);
      if (sub.data.billing_cycle in { monthly: 1, quarterly: 1, yearly: 1 }) setCycle(sub.data.billing_cycle as BillingCycle);
    } catch (e) {
      setError(getErrorMessage(e, "Could not load billing details"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sellable = useMemo(
    () => catalog.filter((p) => p.plan !== "trial").sort((a, b) => PLAN_ORDER.indexOf(a.plan) - PLAN_ORDER.indexOf(b.plan)),
    [catalog]
  );

  // sidebar "Upgrade" links to #plans; the section only exists once data has loaded
  useEffect(() => {
    if (sellable.length && typeof window !== "undefined" && window.location.hash === "#plans") {
      requestAnimationFrame(() => document.getElementById("plans")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }, [sellable.length]);

  const end = subscription?.current_period_end ? new Date(subscription.current_period_end) : null;
  const daysLeft = end ? Math.ceil((end.getTime() - Date.now()) / 86400000) : null;
  const active = subscription?.status === "active" && (daysLeft === null || daysLeft >= 0);
  const currentRank = subscription ? PLAN_ORDER.indexOf(subscription.plan) : -1;
  const addons = Object.entries(subscription?.addons ?? {}).filter(([, v]) => v);

  return (
    <>
      <Topbar title="Billing & Usage" />
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        {error && (
          <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span className="flex-1">{error}</span>
            <button onClick={load} className="inline-flex items-center gap-1 font-semibold hover:underline"><RefreshCw className="h-3.5 w-3.5" /> Retry</button>
          </div>
        )}

        {loading && !subscription ? (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="h-56 animate-pulse rounded-2xl bg-slate-100" />
            <div className="h-56 animate-pulse rounded-2xl bg-slate-100" />
          </div>
        ) : subscription ? (
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            {/* Current plan */}
            <section className="relative overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
              <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-brand/10 blur-2xl" aria-hidden="true" />
              <div className="relative flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Your plan</p>
                  <h2 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
                    <Crown className="h-6 w-6 text-amber-500" aria-hidden="true" />
                    {planLabel(subscription.plan, catalog)}
                  </h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {CYCLE_LABEL[subscription.billing_cycle] ?? subscription.billing_cycle} billing
                    {subscription.base_price_paise > 0 && ` · ${inr(subscription.base_price_paise)} + ${subscription.gst_percent}% GST per ${PERIOD[subscription.billing_cycle] ?? "period"}`}
                  </p>
                </div>
                <span className={cn("rounded-full px-3 py-1 text-xs font-semibold", active ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100" : "bg-red-50 text-red-700 ring-1 ring-red-100")}>
                  {active ? "Active" : subscription.status === "active" ? "Expired" : subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1)}
                </span>
              </div>

              {end && (
                <div className={cn("relative mt-4 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm", !active ? "bg-red-50 text-red-800" : daysLeft !== null && daysLeft <= 7 ? "bg-amber-50 text-amber-800" : "bg-slate-50 text-slate-700")}>
                  <CalendarClock className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                  <span>
                    {active ? "Valid until" : "Ended on"} <strong>{format(end, "d MMM yyyy")}</strong>
                    {active && daysLeft !== null && <> · {daysLeft === 0 ? "ends today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`}</>}
                  </span>
                </div>
              )}

              <dl className="relative mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Limit icon={MessageSquare} label="Messages / month" value={num(subscription.monthly_message_quota, "Unlimited*")} />
                <Limit icon={Users} label="Team seats" value={num(subscription.seats)} />
                <Limit icon={Phone} label="WhatsApp numbers" value={num(subscription.whatsapp_number_limit)} />
                <Limit icon={Bot} label="AI chatbot" value={subscription.ai_chatbot_enabled ? "Included" : "Not included"} muted={!subscription.ai_chatbot_enabled} />
              </dl>
              {subscription.contact_limit !== null && (
                <p className="relative mt-2.5 text-xs text-muted-foreground">Contacts limit: {num(subscription.contact_limit)}</p>
              )}
              {addons.length > 0 && (
                <div className="relative mt-3 flex flex-wrap gap-1.5">
                  {addons.map(([k, v]) => (
                    <span key={k} className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-dark ring-1 ring-brand-100">
                      {ADDON_LABEL[k]?.(v) ?? k.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              )}
              {subscription.monthly_message_quota === null && (
                <p className="relative mt-3 text-[11px] text-muted-foreground">* Unlimited under fair use. WhatsApp&apos;s own conversation charges are billed by Meta to your Meta account.</p>
              )}
            </section>

            {/* Usage */}
            <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
              <h3 className="font-semibold">Usage this period</h3>
              <p className="text-xs text-muted-foreground">
                {subscription.current_period_start ? `Since ${format(new Date(subscription.current_period_start), "d MMM yyyy")}` : "Last 30 days"}
              </p>
              {usage && (
                <div className="mt-4 space-y-4">
                  <UsageBar label="Messages sent" used={usage.messages_used_this_period} quota={usage.messages_quota} />
                  <UsageBar label="Seats used" used={usage.seats_used} quota={usage.seats_quota} />
                </div>
              )}
              <div className="mt-5 flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-xs leading-relaxed text-sky-900">
                <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                <span>
                  Plans are activated by the DeenX team after payment. To upgrade, renew or add seats, send a request below. Nothing is charged automatically.
                </span>
              </div>
            </section>
          </div>
        ) : null}

        {/* Plans */}
        {sellable.length > 0 && (
          <section id="plans" className="scroll-mt-20">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">Plans</h3>
                <p className="text-sm text-muted-foreground">Prices exclude {gst}% GST.</p>
              </div>
              <div className="flex rounded-full bg-slate-100 p-1" role="tablist" aria-label="Billing cycle">
                {CYCLES.map((c) => {
                  const off = sellable.find((p) => !p.is_custom)?.prices.find((x) => x.billing_cycle === c.id)?.discount_percent ?? 0;
                  return (
                    <button
                      key={c.id}
                      role="tab"
                      aria-selected={cycle === c.id}
                      onClick={() => setCycle(c.id)}
                      className={cn("flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition sm:text-sm", cycle === c.id ? "bg-white text-foreground shadow-sm" : "text-slate-500 hover:text-foreground")}
                    >
                      {c.label}
                      {off > 0 && <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-700">-{off}%</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {sellable.map((p) => {
                const price = p.prices.find((x) => x.billing_cycle === cycle);
                const isCurrent = subscription?.plan === p.plan;
                const rank = PLAN_ORDER.indexOf(p.plan);
                const verb = isCurrent ? "Request renewal" : rank > currentRank ? "Request upgrade" : "Request change";
                return (
                  <div
                    key={p.plan}
                    className={cn(
                      "relative flex flex-col rounded-2xl border bg-card p-5 shadow-card transition hover:shadow-card-hover",
                      isCurrent ? "border-brand ring-2 ring-brand/30" : "border-border"
                    )}
                  >
                    {isCurrent && (
                      <span className="absolute -top-2.5 left-5 rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">Current plan</span>
                    )}
                    <p className="font-semibold">{p.label}</p>
                    {p.is_custom || !price ? (
                      <p className="mt-2 text-2xl font-bold tracking-tight">Custom</p>
                    ) : (
                      <>
                        <p className="mt-2 text-2xl font-bold tracking-tight">
                          {inr(price.per_month_paise)}
                          <span className="text-sm font-medium text-muted-foreground">/mo</span>
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {price.months > 1 ? `${inr(price.total_paise)} billed every ${price.months} months` : "Billed monthly"}
                        </p>
                      </>
                    )}
                    <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">
                      <Feature>{p.messages === null ? (p.is_custom ? "Custom message volume" : "Unlimited messages (fair use)") : `${num(p.messages)} messages/mo`}</Feature>
                      <Feature>{p.contacts === null ? (p.is_custom ? "Custom contacts" : "Unlimited contacts") : `${num(p.contacts)} contacts`}</Feature>
                      <Feature>{p.seats === null ? "Custom team size" : `${p.seats} team seats`}</Feature>
                      <Feature>{p.whatsapp_numbers === null ? "Custom WhatsApp numbers" : `${p.whatsapp_numbers} WhatsApp number${p.whatsapp_numbers === 1 ? "" : "s"}`}</Feature>
                      <Feature off={!p.ai_chatbot}>AI chatbot{p.ai_chatbot ? "" : " (add-on)"}</Feature>
                    </ul>
                    <button
                      onClick={() => setRequestPlan(p)}
                      className={cn(
                        "mt-5 flex h-10 w-full items-center justify-center rounded-xl text-sm font-semibold transition",
                        isCurrent || rank < currentRank ? "border border-border bg-white text-slate-700 hover:bg-muted" : "bg-brand text-white shadow-sm shadow-brand/30 hover:bg-brand-dark"
                      )}
                    >
                      {p.is_custom && !isCurrent ? "Contact sales" : verb}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Invoices */}
        <section>
          <h3 className="mb-3 text-lg font-semibold">Invoice history</h3>
          {invoices.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-card px-6 py-10 text-center">
              <FileText className="h-6 w-6 text-slate-400" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">No invoices yet</p>
              <p className="text-xs text-muted-foreground">Invoices appear here once a paid plan is activated.</p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              {/* table on wider screens */}
              <table className="hidden w-full text-left text-sm md:table">
                <thead className="border-b border-border bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Invoice</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 text-right font-semibold">Subtotal</th>
                    <th className="px-4 py-3 text-right font-semibold">GST</th>
                    <th className="px-4 py-3 text-right font-semibold">Total</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-medium">{inv.number}</p>
                        {inv.line_items?.[0]?.description && <p className="max-w-[340px] truncate text-xs text-muted-foreground" title={inv.line_items[0].description}>{inv.line_items[0].description}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{format(new Date(inv.created_at), "d MMM yyyy")}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{inr(inv.subtotal)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">{inr(inv.gst_amount)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{inr(inv.amount)}</td>
                      <td className="px-4 py-3"><StatusPill status={inv.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {/* cards on phones */}
              <ul className="divide-y divide-border md:hidden">
                {invoices.map((inv) => (
                  <li key={inv.id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{inv.number}</p>
                        <p className="text-xs text-muted-foreground">{format(new Date(inv.created_at), "d MMM yyyy")}</p>
                      </div>
                      <StatusPill status={inv.status} />
                    </div>
                    {inv.line_items?.[0]?.description && <p className="mt-1.5 text-xs text-muted-foreground">{inv.line_items[0].description}</p>}
                    <p className="mt-2 text-sm">
                      <span className="font-semibold tabular-nums">{inr(inv.amount)}</span>
                      <span className="text-xs text-muted-foreground"> · incl. {inr(inv.gst_amount)} GST</span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {requestPlan && (
        <RequestDialog
          plan={requestPlan}
          cycle={cycle}
          currentPlan={subscription ? planLabel(subscription.plan, catalog) : "—"}
          workspace={activeWorkspace?.name ?? ""}
          requester={user?.full_name ?? ""}
          email={user?.email ?? ""}
          onClose={() => setRequestPlan(null)}
        />
      )}
    </>
  );
}

function Limit({ icon: Icon, label, value, muted }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; muted?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-white/70 p-3">
      <dt className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
      </dt>
      <dd className={cn("mt-1 text-base font-semibold tabular-nums", muted && "text-slate-400")}>{value}</dd>
    </div>
  );
}

function UsageBar({ label, used, quota }: { label: string; used: number; quota: number | null }) {
  const pct = quota ? Math.min(100, Math.round((used / quota) * 100)) : 0;
  const tone = pct >= 90 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-brand";
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">
          <span className="font-semibold">{used.toLocaleString("en-IN")}</span>
          <span className="text-muted-foreground"> / {quota === null ? "Unlimited" : quota.toLocaleString("en-IN")}</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuenow={quota ? pct : undefined} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn("h-full rounded-full transition-all", quota ? tone : "bg-brand/30")} style={{ width: quota ? `${Math.max(pct, used > 0 ? 2 : 0)}%` : "100%" }} />
      </div>
      {quota !== null && pct >= 90 && <p className="mt-1 text-xs text-red-600">Almost at your limit. Request an upgrade to keep sending.</p>}
    </div>
  );
}

function Feature({ children, off }: { children: React.ReactNode; off?: boolean }) {
  return (
    <li className={cn("flex gap-2", off && "text-slate-400")}>
      {off ? <X className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" /> : <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand" aria-hidden="true" />}
      <span>{children}</span>
    </li>
  );
}

function StatusPill({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls = s === "paid" ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : s === "n/a" ? "bg-slate-100 text-slate-500 ring-slate-200" : "bg-amber-50 text-amber-700 ring-amber-100";
  return <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1", cls)}>{s === "n/a" ? "No charge" : status}</span>;
}

function RequestDialog({ plan, cycle, currentPlan, workspace, requester, email, onClose }: {
  plan: PublicPlan;
  cycle: BillingCycle;
  currentPlan: string;
  workspace: string;
  requester: string;
  email: string;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const price = plan.prices.find((x) => x.billing_cycle === cycle);
  const cycleLabel = CYCLE_LABEL[cycle];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const body = [
    `Workspace: ${workspace}`,
    `Requested by: ${requester}${email ? ` (${email})` : ""}`,
    `Current plan: ${currentPlan}`,
    `Requested plan: ${plan.label}${plan.is_custom ? "" : ` · ${cycleLabel}`}${price ? ` · ${inr(price.total_paise)} + GST` : ""}`,
    note.trim() && `Notes: ${note.trim()}`,
  ].filter(Boolean).join("\n");
  const subject = `Plan request: ${plan.label} for ${workspace}`;
  const mailto = `mailto:${LEGAL.supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="req-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="req-title" className="text-lg font-semibold">Request {plan.label}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {plan.is_custom ? "Custom pricing for your volume." : price ? `${inr(price.total_paise)} + GST · ${cycleLabel}` : cycleLabel}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>

        <ol className="mt-4 space-y-2 text-sm text-slate-600">
          <li className="flex gap-2"><span className="font-semibold text-brand">1.</span> Send this request to our team.</li>
          <li className="flex gap-2"><span className="font-semibold text-brand">2.</span> We share the invoice and payment details.</li>
          <li className="flex gap-2"><span className="font-semibold text-brand">3.</span> After payment, the plan is switched on for this workspace.</li>
        </ol>

        <label htmlFor="req-note" className="mt-4 block text-sm font-medium">Anything to add? (optional)</label>
        <textarea
          id="req-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={800}
          placeholder="e.g. need 3 extra seats, prefer UPI"
          className="mt-1 w-full resize-none rounded-xl border border-border px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
        />

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <a href={mailto} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-brand text-sm font-semibold text-white shadow-sm shadow-brand/30 hover:bg-brand-dark">
            <Mail className="h-4 w-4" aria-hidden="true" /> Email request
          </a>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`${subject}\n\n${body}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch { /* clipboard blocked */ }
            }}
            className="flex h-10 items-center justify-center gap-2 rounded-xl border border-border text-sm font-semibold text-slate-700 hover:bg-muted"
          >
            {copied ? <Check className="h-4 w-4 text-brand" /> : <FileText className="h-4 w-4" />} {copied ? "Copied" : "Copy details"}
          </button>
        </div>
        <p className="mt-3 text-center text-xs text-muted-foreground">Or write to {LEGAL.supportEmail}</p>
      </div>
    </div>
  );
}

