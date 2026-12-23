"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Minus, RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils";

import { CTA } from "./content";
import { btn } from "./primitives";

/** Mirrors backend PublicPricingResponse (GET /billing/plans). */
type Cycle = "monthly" | "quarterly" | "yearly";
type Price = { billing_cycle: Cycle; months: number; discount_percent: number; per_month_paise: number; total_paise: number };
type Plan = {
  plan: string;
  label: string;
  is_custom: boolean;
  trial_days: number | null;
  messages: number | null;
  contacts: number | null;
  seats: number | null;
  whatsapp_numbers: number | null;
  ai_chatbot: boolean;
  prices: Price[];
};
type Addon = { key: string; monthly_paise: number };
type Pricing = { currency: string; gst_percent: number; plans: Plan[]; addons: Addon[] };

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

const CYCLES: { key: Cycle; label: string }[] = [
  { key: "monthly", label: "Monthly" },
  { key: "quarterly", label: "Quarterly" },
  { key: "yearly", label: "Yearly" },
];

const ADDON_LABELS: Record<string, string> = {
  extra_seat: "Extra team seat",
  extra_number: "Extra WhatsApp number",
  extra_contacts_block: "Extra 5,000 contacts",
  ai_chatbot: "AI chatbot (for Starter)",
  priority_support: "Priority support",
};

const inr = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Math.round(paise / 100));

const num = (n: number) => new Intl.NumberFormat("en-IN").format(n);

/** The plan to highlight, if the backend offers it. */
const FEATURED = "growth";

export function PricingSection() {
  const [data, setData] = useState<Pricing | null>(null);
  const [error, setError] = useState(false);
  const [cycle, setCycle] = useState<Cycle>("monthly");

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`${API}/billing/plans`, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as Pricing);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div role="alert" className="mx-auto mt-12 max-w-xl rounded-2xl border border-line bg-white p-8 text-center">
        <p className="font-semibold text-ink">We couldn&apos;t load the latest prices.</p>
        <p className="mt-1 text-sm text-slate-muted">Please try again, or ask our team for a quote.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => void load()} className={btn.secondary}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /> Retry
          </button>
          <Link href={CTA.demo} className={btn.primary}>Talk to sales</Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Loading pricing">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[420px] animate-pulse rounded-2xl border border-line bg-white" />
        ))}
      </div>
    );
  }

  const trial = data.plans.find((p) => p.trial_days);
  const plans = data.plans.filter((p) => !p.trial_days);
  const maxDiscount = Math.max(0, ...plans.flatMap((p) => p.prices.filter((x) => x.billing_cycle === "yearly").map((x) => x.discount_percent)));

  return (
    <>
      <div className="mt-10 flex flex-col items-center gap-4">
        <div role="radiogroup" aria-label="Billing cycle" className="inline-flex rounded-xl border border-line bg-white p-1 shadow-sm">
          {CYCLES.map((c) => {
            const disc = plans.flatMap((p) => p.prices).find((p) => p.billing_cycle === c.key)?.discount_percent ?? 0;
            return (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={cycle === c.key}
                onClick={() => setCycle(c.key)}
                className={cn(
                  "rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:px-5",
                  cycle === c.key ? "bg-navy text-white" : "text-ink/70 hover:text-ink",
                )}
              >
                {c.label}
                {disc > 0 && (
                  <span className={cn("ml-1.5 rounded-full px-1.5 py-0.5 text-[11px]", cycle === c.key ? "bg-brand text-white" : "bg-brand-50 text-brand-dark")}>
                    −{disc}%
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {trial && (
          <p className="text-center text-sm text-slate-muted">
            Every new workspace starts with a <span className="font-semibold text-ink">{trial.trial_days}-day free trial</span> of all features
            {trial.messages ? ` (up to ${num(trial.messages)} messages)` : ""}.
          </p>
        )}
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => {
          const price = p.prices.find((x) => x.billing_cycle === cycle);
          const featured = p.plan === FEATURED;
          return (
            <article
              key={p.plan}
              className={cn(
                "relative flex flex-col rounded-2xl border bg-white p-6 transition",
                featured ? "border-brand shadow-[0_20px_50px_-20px_rgba(8,166,106,0.45)] ring-1 ring-brand" : "border-line hover:shadow-card-hover",
              )}
            >
              {featured && (
                <span className="absolute -top-3 left-6 rounded-full bg-brand px-3 py-1 text-xs font-semibold text-white">Recommended</span>
              )}
              <h3 className="text-lg font-bold text-ink">{p.label}</h3>
              <div className="mt-4 min-h-[88px]">
                {p.is_custom || !price ? (
                  <>
                    <p className="text-3xl font-bold tracking-tight text-ink">Custom</p>
                    <p className="mt-1 text-sm text-slate-muted">Pricing set for your volume and setup.</p>
                  </>
                ) : (
                  <>
                    <p className="flex items-end gap-1">
                      <span className="text-4xl font-bold tracking-tight text-ink">{inr(price.per_month_paise)}</span>
                      <span className="pb-1 text-sm text-slate-muted">/month</span>
                    </p>
                    <p className="mt-1 text-sm text-slate-muted">
                      {price.months > 1 ? `${inr(price.total_paise)} billed every ${price.months} months` : "Billed monthly"} · + {data.gst_percent}% GST
                    </p>
                  </>
                )}
              </div>
              <ul className="mt-5 space-y-2.5 text-sm text-ink/85">
                <Li>{p.messages ? `${num(p.messages)} messages / month` : p.is_custom ? "Custom message volume" : "Unlimited messages (fair use)"}</Li>
                <Li>{p.contacts ? `${num(p.contacts)} contacts` : "Custom contact limit"}</Li>
                <Li>{p.seats ? `${p.seats} team seats` : "Custom team seats"}</Li>
                <Li>{p.whatsapp_numbers ? `${p.whatsapp_numbers} WhatsApp number${p.whatsapp_numbers > 1 ? "s" : ""}` : "Custom WhatsApp numbers"}</Li>
                <Li off={!p.ai_chatbot}>{p.ai_chatbot ? "AI chatbot & agents included" : "AI chatbot available as add-on"}</Li>
              </ul>
              <div className="mt-auto pt-6">
                <Link href={CTA.trial} className={cn(featured ? btn.primary : btn.secondary, "w-full")}>
                  {p.is_custom ? "Talk to sales" : "Start Free Trial"}
                </Link>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-6 text-center text-xs text-slate-muted">
        Prices in {data.currency}, before {data.gst_percent}% GST. WhatsApp messaging charges are billed by Meta separately.
        {maxDiscount > 0 && ` Yearly billing saves ${maxDiscount}%.`}
      </p>

      <Comparison plans={plans} addons={data.addons} />
    </>
  );
}

function Li({ children, off = false }: { children: React.ReactNode; off?: boolean }) {
  return (
    <li className="flex items-start gap-2.5">
      {off ? (
        <Minus className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      ) : (
        <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
      )}
      <span className={cn(off && "text-slate-muted")}>{children}</span>
    </li>
  );
}

function Comparison({ plans, addons }: { plans: Plan[]; addons: Addon[] }) {
  const rows: { label: string; value: (p: Plan) => React.ReactNode }[] = [
    { label: "Messages per month", value: (p) => (p.messages ? num(p.messages) : p.is_custom ? "Custom" : "Unlimited*") },
    { label: "Contacts", value: (p) => (p.contacts ? num(p.contacts) : "Custom") },
    { label: "Team seats", value: (p) => (p.seats ?? "Custom") },
    { label: "WhatsApp numbers", value: (p) => (p.whatsapp_numbers ?? "Custom") },
    {
      label: "AI chatbot & agents",
      value: (p) =>
        p.ai_chatbot ? <Check className="mx-auto h-5 w-5 text-brand" aria-label="Included" /> : <span className="text-slate-muted">Add-on</span>,
    },
    { label: "Shared inbox, campaigns, flows, contacts, catalogue, analytics", value: () => <Check className="mx-auto h-5 w-5 text-brand" aria-label="Included" /> },
  ];

  return (
    <div className="mt-16">
      <h3 className="text-center text-xl font-bold text-ink">Compare plans</h3>
      <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="sr-only">Plan comparison</caption>
          <thead>
            <tr className="border-b border-line bg-surface">
              <th scope="col" className="px-5 py-4 text-left font-semibold text-ink">Feature</th>
              {plans.map((p) => (
                <th key={p.plan} scope="col" className="px-5 py-4 text-center font-semibold text-ink">{p.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line last:border-0">
                <th scope="row" className="px-5 py-3.5 text-left font-medium text-ink/85">{r.label}</th>
                {plans.map((p) => (
                  <td key={p.plan} className="px-5 py-3.5 text-center text-ink">{r.value(p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-muted">* Subject to fair use.</p>

      {addons.length > 0 && (
        <div className="mt-10">
          <h4 className="text-center text-base font-semibold text-ink">Add-ons</h4>
          <ul className="mx-auto mt-4 grid max-w-4xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {addons.map((a) => (
              <li key={a.key} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm">
                <span className="text-ink/85">{ADDON_LABELS[a.key] ?? a.key.replace(/_/g, " ")}</span>
                <span className="whitespace-nowrap font-semibold text-ink">{inr(a.monthly_paise)}/mo</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
