"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCheck,
  Download,
  Eye,
  Loader2,
  Megaphone,
  Pause,
  Play,
  Plus,
  Search,
  Send as SendIcon,
  Users,
  X,
  XCircle,
} from "lucide-react";

import { Field, inputCls, Modal, Toasts, type ToastItem } from "@/components/inbox/primitives";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";
import { useWorkspaceWebSocket } from "@/hooks/shared/use-workspace-ws";
import { friendlyMetaError } from "@/lib/meta-errors";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { CampaignListResponse, CampaignResponse } from "@/types/campaigns";
import type { ContactListResponse, ContactResponse, TagResponse } from "@/types/contacts";
import type { TemplateListResponse, TemplateResponse } from "@/types/templates";

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "bg-slate-100 text-slate-700" },
  scheduled: { label: "Scheduled", cls: "bg-sky-50 text-sky-700 ring-1 ring-sky-100" },
  queued: { label: "Queued", cls: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100" },
  running: { label: "Sending", cls: "bg-brand-50 text-brand-dark ring-1 ring-brand-100" },
  sending: { label: "Sending", cls: "bg-brand-50 text-brand-dark ring-1 ring-brand-100" },
  paused: { label: "Paused", cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-100" },
  completed: { label: "Completed", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100" },
  failed: { label: "Stopped", cls: "bg-red-50 text-red-700 ring-1 ring-red-100" },
};

const TABS = [
  { id: "all", label: "All" },
  { id: "draft", label: "Drafts" },
  { id: "scheduled", label: "Scheduled" },
  { id: "running", label: "Sending" },
  { id: "paused", label: "Paused" },
  { id: "completed", label: "Completed" },
  { id: "failed", label: "Stopped" },
];

const RECIPIENT: Record<string, string> = {
  read: "bg-emerald-50 text-emerald-700",
  delivered: "bg-brand-50 text-brand-dark",
  sent: "bg-sky-50 text-sky-700",
  failed: "bg-red-50 text-red-700",
  skipped: "bg-slate-100 text-slate-600",
  retry_scheduled: "bg-indigo-50 text-indigo-700",
  pending: "bg-amber-50 text-amber-700",
};

interface Detail {
  id: string;
  name: string;
  status: string;
  pause_reason?: string | null;
  scheduled_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  total_count: number;
  sent_count: number;
  delivered_count: number;
  read_count: number;
  failed_count: number;
  recipients: { id: string; status: string; error_message: string | null; contact_name: string | null; contact_phone: string | null }[];
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<CampaignResponse[]>([]);
  const [templates, setTemplates] = useState<TemplateResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const [wizard, setWizard] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<CampaignResponse | null>(null);
  // /campaigns?tag=<id> (e.g. from Lead Sources) opens the wizard with that group picked.
  const [presetTag, setPresetTag] = useState<string | undefined>(undefined);
  useEffect(() => {
    const tag = new URLSearchParams(window.location.search).get("tag");
    if (tag) { setPresetTag(tag); setWizard(true); }
  }, []);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((text: string, tone: ToastItem["tone"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([
        api.get<CampaignListResponse>("/campaigns?page_size=100"),
        api.get<TemplateListResponse>("/templates").catch(() => ({ data: { items: [] as TemplateResponse[], total: 0 } })),
      ]);
      setCampaigns(c.data.items);
      setTemplates(t.data.items);
      setError(null);
    } catch (e) {
      setError(getErrorMessage(e, "Could not load campaigns"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live counters pushed by the backend (no polling)
  const onWs = useCallback((msg: { event: string; data: unknown }) => {
    if (msg.event === "campaign_update") {
      const d = msg.data as { campaign_id: string; status: string };
      setCampaigns((prev) => prev.map((c) => (c.id === d.campaign_id ? { ...c, status: d.status } : c)));
      setDetail((prev) => (prev && prev.id === d.campaign_id ? { ...prev, status: d.status } : prev));
    }
    if (msg.event === "campaign_recipient_update") {
      const d = msg.data as {
        campaign_id: string; recipient_id: string; status: string; error_message: string | null;
        total_count: number; sent_count: number; delivered_count: number; read_count: number; failed_count: number;
      };
      const counts = { total_count: d.total_count, sent_count: d.sent_count, delivered_count: d.delivered_count, read_count: d.read_count, failed_count: d.failed_count };
      setCampaigns((prev) => prev.map((c) => (c.id === d.campaign_id ? { ...c, ...counts } : c)));
      setDetail((prev) =>
        !prev || prev.id !== d.campaign_id
          ? prev
          : { ...prev, ...counts, recipients: prev.recipients.map((r) => (r.id === d.recipient_id ? { ...r, status: d.status, error_message: d.error_message } : r)) }
      );
    }
  }, []);
  useWorkspaceWebSocket(onWs);

  useEffect(() => {
    if (!detailId) {
      setDetail(null);
      return;
    }
    api.get<Detail>(`/campaigns/${detailId}`).then(({ data }) => setDetail(data)).catch((e) => toast(getErrorMessage(e, "Could not load report"), "error"));
  }, [detailId, toast]);

  const action = async (c: CampaignResponse, act: "launch" | "pause" | "cancel") => {
    setBusyId(c.id);
    try {
      const { data } = await api.post<CampaignResponse>(`/campaigns/${c.id}/${act}`);
      setCampaigns((prev) => prev.map((x) => (x.id === c.id ? data : x)));
      toast(act === "launch" ? "Campaign is sending" : act === "pause" ? "Campaign paused" : "Campaign stopped");
    } catch (e) {
      toast(getErrorMessage(e, `Could not ${act} the campaign`), "error");
    } finally {
      setBusyId(null);
    }
  };

  const tplName = useMemo(() => new Map(templates.map((t) => [t.id, t.name])), [templates]);
  const filtered = campaigns.filter(
    (c) =>
      (tab === "all" || c.status === tab || (tab === "running" && c.status === "sending") || (tab === "scheduled" && c.status === "queued")) &&
      (!q || c.name.toLowerCase().includes(q.toLowerCase()))
  );

  const totals = useMemo(() => {
    const sent = campaigns.reduce((s, c) => s + c.sent_count, 0);
    const delivered = campaigns.reduce((s, c) => s + c.delivered_count, 0);
    const read = campaigns.reduce((s, c) => s + c.read_count, 0);
    const failed = campaigns.reduce((s, c) => s + c.failed_count, 0);
    const active = campaigns.filter((c) => ["running", "sending", "scheduled", "queued"].includes(c.status)).length;
    return { sent, delivered, read, failed, active };
  }, [campaigns]);

  const tabCount = (id: string) => (id === "all" ? campaigns.length : campaigns.filter((c) => c.status === id || (id === "running" && c.status === "sending") || (id === "scheduled" && c.status === "queued")).length);

  return (
    <>
      <Topbar title="Campaigns" />
      <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Broadcast campaigns</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">Send approved WhatsApp templates to a group of contacts and track delivery live.</p>
          </div>
          <Button onClick={() => setWizard(true)} className="self-start sm:self-auto">
            <Plus className="h-4 w-4" /> New campaign
          </Button>
        </div>

        {error && (
          <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
            <button onClick={load} className="font-semibold underline">Retry</button>
          </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi icon={Megaphone} label="Campaigns" value={campaigns.length} sub={`${totals.active} active or scheduled`} />
          <Kpi icon={SendIcon} label="Messages sent" value={totals.sent.toLocaleString("en-IN")} sub="Accepted by WhatsApp" />
          <Kpi icon={Check} label="Delivered" value={`${pct(totals.delivered, totals.sent)}%`} sub={`${totals.delivered.toLocaleString("en-IN")} messages`} />
          <Kpi icon={CheckCheck} label="Read" value={`${pct(totals.read, totals.sent)}%`} sub={`${totals.read.toLocaleString("en-IN")} messages`} />
          <Kpi icon={XCircle} label="Failed" value={totals.failed.toLocaleString("en-IN")} sub={`${pct(totals.failed, totals.sent + totals.failed)}% of attempts`} tone={totals.failed ? "red" : undefined} />
        </div>

        {/* Tabs + search */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn("flex flex-shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition", tab === t.id ? "bg-brand text-white shadow-sm" : "text-slate-600 hover:bg-muted")}
              >
                {t.label}
                <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", tab === t.id ? "bg-white/20" : "bg-slate-100 text-slate-500")}>{tabCount(t.id)}</span>
              </button>
            ))}
          </div>
          <div className="relative md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search campaigns" className={cn(inputCls, "pl-9")} />
          </div>
        </div>

        {/* List */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          {loading ? (
            <div className="divide-y divide-border">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-4 p-4">
                  <div className="h-10 w-10 animate-pulse rounded-xl bg-slate-100" />
                  <div className="flex-1 space-y-2"><div className="h-3 w-1/3 animate-pulse rounded bg-slate-100" /><div className="h-2 w-2/3 animate-pulse rounded bg-slate-100" /></div>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand"><Megaphone className="h-6 w-6" /></span>
              <p className="mt-3 font-semibold">{campaigns.length === 0 ? "No campaigns yet" : "No campaigns match"}</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                {campaigns.length === 0 ? "Create your first broadcast: pick an approved template, choose who gets it, and send now or schedule it." : "Try another tab or search."}
              </p>
              {campaigns.length === 0 && <Button className="mt-4" onClick={() => setWizard(true)}><Plus className="h-4 w-4" /> New campaign</Button>}
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filtered.map((c) => {
                const st = STATUS[c.status] ?? { label: c.status, cls: "bg-slate-100 text-slate-700" };
                const done = c.sent_count + c.failed_count;
                return (
                  <div key={c.id} className="flex flex-col gap-3 p-4 transition hover:bg-slate-50/70 lg:flex-row lg:items-center">
                    <button onClick={() => setDetailId(c.id)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                      <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-dark"><Megaphone className="h-5 w-5" /></span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold hover:text-brand-dark">{c.name}</span>
                          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {tplName.get(c.template_id) ?? "Template"} · {c.total_count.toLocaleString("en-IN")} recipients ·{" "}
                          {c.status === "scheduled" && c.scheduled_at ? (
                            <span className="text-sky-700">Sends {format(new Date(c.scheduled_at), "d MMM, HH:mm")}</span>
                          ) : (
                            `Created ${format(new Date(c.created_at), "d MMM yyyy")}`
                          )}
                        </span>
                        {c.pause_reason && ["paused", "failed"].includes(c.status) && <span className="mt-1 block text-xs text-amber-700">{c.pause_reason}</span>}
                      </span>
                    </button>

                    <div className="w-full lg:w-[340px]">
                      <Funnel c={c} />
                      {["running", "sending", "paused"].includes(c.status) && c.total_count > 0 && (
                        <p className="mt-1 text-[11px] text-muted-foreground">{pct(done, c.total_count)}% processed · {(c.total_count - done).toLocaleString("en-IN")} left</p>
                      )}
                    </div>

                    <div className="flex flex-shrink-0 items-center gap-1.5 lg:w-[210px] lg:justify-end">
                      {(c.status === "draft" || c.status === "scheduled") && (
                        <Button size="sm" onClick={() => action(c, "launch")} disabled={busyId === c.id}>
                          {busyId === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Send now
                        </Button>
                      )}
                      {["running", "sending"].includes(c.status) && (
                        <Button size="sm" variant="outline" onClick={() => action(c, "pause")} disabled={busyId === c.id}>
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </Button>
                      )}
                      {(c.status === "paused" || c.status === "queued") && (
                        <Button size="sm" variant="outline" onClick={() => action(c, "launch")} disabled={busyId === c.id}>
                          <Play className="h-3.5 w-3.5" /> Resume
                        </Button>
                      )}
                      {!["completed", "failed"].includes(c.status) && (
                        <button onClick={() => setConfirmCancel(c)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Stop campaign" aria-label="Stop campaign">
                          <X className="h-4 w-4" />
                        </button>
                      )}
                      <button onClick={() => setDetailId(c.id)} className="rounded-lg p-2 text-slate-500 hover:bg-muted" title="View report" aria-label="View report">
                        <Eye className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {detailId && <ReportDrawer detail={detail} onClose={() => setDetailId(null)} />}

      <Modal
        open={!!confirmCancel}
        onClose={() => setConfirmCancel(null)}
        size="sm"
        title="Stop this campaign?"
        description="Messages already sent stay sent. Remaining recipients won't receive it, and the campaign can't be restarted."
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmCancel(null)}>Keep it</Button>
            <Button variant="destructive" onClick={async () => { if (confirmCancel) await action(confirmCancel, "cancel"); setConfirmCancel(null); }}>Stop campaign</Button>
          </>
        }
      >
        <p className="text-sm font-medium">{confirmCancel?.name}</p>
      </Modal>

      <CampaignWizard
        open={wizard}
        onClose={() => { setWizard(false); setPresetTag(undefined); }}
        presetTag={presetTag}
        templates={templates}
        onCreated={(c, launched) => {
          setCampaigns((prev) => [c, ...prev.filter((x) => x.id !== c.id)]);
          toast(launched ? "Campaign created and sending" : c.status === "scheduled" ? "Campaign scheduled" : "Draft saved — press Send now when ready");
        }}
        onToast={toast}
      />
      <Toasts items={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </>
  );
}

function Kpi({ icon: Icon, label, value, sub, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string | number; sub: string; tone?: "red" }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", tone === "red" ? "bg-red-50 text-red-600" : "bg-brand-50 text-brand-dark")}><Icon className="h-4 w-4" /></span>
        {label}
      </div>
      <p className={cn("mt-2 text-2xl font-bold tabular-nums", tone === "red" ? "text-red-600" : "text-slate-900")}>{value}</p>
      <p className="text-[11px] text-muted-foreground">{sub}</p>
    </div>
  );
}

function Funnel({ c }: { c: { total_count: number; sent_count: number; delivered_count: number; read_count: number; failed_count: number } }) {
  const t = Math.max(c.total_count, 1);
  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-slate-100" title="Read · Delivered · Sent · Failed">
        <span className="bg-emerald-600" style={{ width: `${(c.read_count / t) * 100}%` }} />
        <span className="bg-brand" style={{ width: `${(Math.max(c.delivered_count - c.read_count, 0) / t) * 100}%` }} />
        <span className="bg-sky-400" style={{ width: `${(Math.max(c.sent_count - c.delivered_count, 0) / t) * 100}%` }} />
        <span className="bg-red-400" style={{ width: `${(c.failed_count / t) * 100}%` }} />
      </div>
      <div className="mt-1.5 grid grid-cols-4 text-[11px] text-muted-foreground">
        <span><b className="text-slate-700">{c.sent_count}</b> sent</span>
        <span><b className="text-slate-700">{c.delivered_count}</b> deliv.</span>
        <span><b className="text-slate-700">{c.read_count}</b> read</span>
        <span><b className={c.failed_count ? "text-red-600" : "text-slate-700"}>{c.failed_count}</b> failed</span>
      </div>
    </div>
  );
}

function ReportDrawer({ detail, onClose }: { detail: Detail | null; onClose: () => void }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const rows = (detail?.recipients ?? []).filter(
    (r) => (filter === "all" || r.status === filter) && (!q || (r.contact_name || "").toLowerCase().includes(q.toLowerCase()) || (r.contact_phone || "").includes(q))
  );
  const exportCsv = () => {
    if (!detail) return;
    const esc = (v: string | null) => `"${(v ?? "").replaceAll('"', '""')}"`;
    const csv = ["Name,Phone,Status,Reason", ...detail.recipients.map((r) => [esc(r.contact_name), esc(r.contact_phone), esc(r.status), esc(r.error_message)].join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `${detail.name.replace(/[^\w-]+/g, "_")}_report.csv`;
    a.click();
  };
  const st = detail ? STATUS[detail.status] ?? { label: detail.status, cls: "bg-slate-100" } : null;
  const statuses = Array.from(new Set((detail?.recipients ?? []).map((r) => r.status)));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} aria-hidden="true" />
      <aside className="relative flex h-full w-full max-w-2xl flex-col bg-card shadow-2xl animate-slide-up sm:animate-none" role="dialog" aria-label="Campaign report">
        <div className="flex flex-shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-semibold">{detail?.name ?? "Campaign"}</h2>
              {st && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {detail?.started_at ? `Started ${format(new Date(detail.started_at), "d MMM yyyy, HH:mm")}` : detail?.scheduled_at ? `Scheduled for ${format(new Date(detail.scheduled_at), "d MMM yyyy, HH:mm")}` : "Not sent yet"}
              {detail?.completed_at ? ` · Finished ${format(new Date(detail.completed_at), "d MMM, HH:mm")}` : ""} · updates live
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {!detail ? (
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading report…</div>
        ) : (
          <>
            <div className="grid flex-shrink-0 grid-cols-5 gap-2 border-b border-border px-5 py-4 text-center">
              {[
                ["Recipients", detail.total_count, "text-slate-900", ""],
                ["Sent", detail.sent_count, "text-sky-700", `${pct(detail.sent_count, detail.total_count)}%`],
                ["Delivered", detail.delivered_count, "text-brand-dark", `${pct(detail.delivered_count, detail.sent_count)}%`],
                ["Read", detail.read_count, "text-emerald-700", `${pct(detail.read_count, detail.sent_count)}%`],
                ["Failed", detail.failed_count, "text-red-600", `${pct(detail.failed_count, detail.total_count)}%`],
              ].map(([l, v, cls, p]) => (
                <div key={l as string} className="rounded-xl bg-slate-50 px-1 py-2.5">
                  <p className={cn("text-xl font-bold tabular-nums", cls as string)}>{v as number}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{l as string}</p>
                  {p && <p className="text-[11px] text-muted-foreground">{p as string}</p>}
                </div>
              ))}
            </div>
            {detail.pause_reason && <p className="border-b border-border bg-amber-50 px-5 py-2 text-sm text-amber-800">{detail.pause_reason}</p>}
            <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-border px-5 py-3">
              <div className="relative min-w-[160px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipient" className={cn(inputCls, "pl-9")} />
              </div>
              <select value={filter} onChange={(e) => setFilter(e.target.value)} className={cn(inputCls, "w-auto")} aria-label="Filter by status">
                <option value="all">All statuses</option>
                {statuses.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
              </select>
              <Button size="sm" variant="outline" onClick={exportCsv}><Download className="h-4 w-4" /> CSV</Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-card text-xs uppercase tracking-wide text-muted-foreground shadow-[0_1px_0_hsl(var(--border))]">
                  <tr><th className="px-5 py-2.5 font-semibold">Contact</th><th className="px-5 py-2.5 font-semibold">Status</th><th className="px-5 py-2.5 font-semibold">Reason</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-2.5"><p className="font-medium">{r.contact_name || "—"}</p><p className="text-xs text-muted-foreground">{r.contact_phone || ""}</p></td>
                      <td className="px-5 py-2.5"><span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold capitalize", RECIPIENT[r.status] ?? "bg-slate-100")}>{r.status.replace("_", " ")}</span></td>
                      <td className="max-w-[260px] px-5 py-2.5 text-xs">
                        {r.error_message ? (() => { const fe = friendlyMetaError(null, r.error_message); return <span className="text-red-600" title={fe.raw ?? undefined}><span className="font-medium">{fe.title}</span>{fe.action && <> · {fe.action.external ? <a href={fe.action.href} target="_blank" rel="noopener noreferrer" className="underline">{fe.action.label}</a> : <a href={fe.action.href} className="underline">{fe.action.label}</a>}</>}</span>; })() : r.status === "skipped" ? <span className="text-muted-foreground">Opted out or blocked</span> : <span className="text-muted-foreground">—</span>}
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={3} className="px-5 py-10 text-center text-sm text-muted-foreground">No recipients match.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

function CampaignWizard({
  open,
  onClose,
  templates,
  onCreated,
  onToast,
  presetTag,
}: {
  presetTag?: string;
  open: boolean;
  onClose: () => void;
  templates: TemplateResponse[];
  onCreated: (c: CampaignResponse, launched: boolean) => void;
  onToast: (t: string, tone?: ToastItem["tone"]) => void;
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [vars, setVars] = useState<Record<string, string>>({});
  const [contacts, setContacts] = useState<ContactResponse[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [tags, setTags] = useState<TagResponse[]>([]);
  const [tagCounts, setTagCounts] = useState<Record<string, number>>({});
  const [groupBusy, setGroupBusy] = useState<string | null>(null);
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [when, setWhen] = useState<"now" | "later" | "draft">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [saving, setSaving] = useState(false);

  const approved = templates.filter((t) => t.status === "approved");
  const tpl = approved.find((t) => t.id === templateId);
  const needed = useMemo(() => (tpl ? Array.from(new Set((tpl.body_text || "").match(/\{\{(\d+)\}\}/g)?.map((m) => m.replace(/\D/g, "")) ?? [])).sort((a, b) => +a - +b) : []), [tpl]);
  const preview = useMemo(() => {
    let t = tpl?.body_text || "";
    needed.forEach((n) => (t = t.replaceAll(`{{${n}}}`, vars[n] || `{{${n}}}`)));
    return t;
  }, [tpl, vars, needed]);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setName("");
    setTemplateId("");
    setVars({});
    setSelected(new Set());
    setGroups(new Set());
    setSearch("");
    setWhen("now");
    setScheduledAt(format(new Date(Date.now() + 3600e3), "yyyy-MM-dd'T'HH:mm"));
    setContactsLoading(true);
    Promise.all([api.get<ContactListResponse>("/contacts?page_size=500"), api.get<TagResponse[]>("/tags")])
      .then(async ([c, t]) => {
        setContacts(c.data.items);
        setTags(t.data);
        const counts: Record<string, number> = {};
        await Promise.all(
          t.data.map(async (tag) => {
            try {
              const { data } = await api.get<ContactListResponse>(`/contacts?tag_id=${tag.id}&page_size=1`);
              counts[tag.id] = data.total;
            } catch { /* skip */ }
          })
        );
        setTagCounts(counts);
        if (presetTag && t.data.some((tag) => tag.id === presetTag)) {
          try {
            const { data } = await api.get<ContactListResponse>(`/contacts?tag_id=${presetTag}&page_size=5000`);
            setSelected(new Set(data.items.map((c) => c.id)));
            setGroups(new Set([presetTag]));
          } catch { /* the group can still be picked by hand */ }
        }
      })
      .catch((e) => onToast(getErrorMessage(e, "Could not load contacts"), "error"))
      .finally(() => setContactsLoading(false));
  }, [open, onToast, presetTag]);

  const toggleGroup = async (tagId: string) => {
    const on = groups.has(tagId);
    setGroupBusy(tagId);
    try {
      const { data } = await api.get<ContactListResponse>(`/contacts?tag_id=${tagId}&page_size=5000`);
      setSelected((prev) => {
        const n = new Set(prev);
        data.items.forEach((c) => (on ? n.delete(c.id) : n.add(c.id)));
        return n;
      });
      setGroups((prev) => {
        const n = new Set(prev);
        if (on) n.delete(tagId);
        else n.add(tagId);
        return n;
      });
    } catch (e) {
      onToast(getErrorMessage(e, "Could not load that group"), "error");
    } finally {
      setGroupBusy(null);
    }
  };

  const visible = contacts.filter((c) => (c.name || "").toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search));
  const allVisible = visible.length > 0 && visible.every((c) => selected.has(c.id));
  const optedOutSelected = contacts.filter((c) => selected.has(c.id) && (!c.opted_in || c.is_blocked)).length;

  const step1Valid = name.trim() && tpl && needed.every((n) => vars[n]?.trim());
  const step2Valid = selected.size > 0;
  const scheduleValid = when !== "later" || (scheduledAt && new Date(scheduledAt).getTime() > Date.now() + 60000);

  const create = async () => {
    setSaving(true);
    try {
      const { data } = await api.post<CampaignResponse>("/campaigns", {
        name: name.trim(),
        campaign_type: "broadcast",
        template_id: templateId,
        contact_ids: Array.from(selected),
        variable_mapping: Object.fromEntries(needed.map((n) => [n, vars[n].trim()])),
        ...(when === "later" ? { scheduled_at: new Date(scheduledAt).toISOString() } : {}),
      });
      let result = data;
      let launched = false;
      if (when === "now") {
        try {
          const r = await api.post<CampaignResponse>(`/campaigns/${data.id}/launch`);
          result = r.data;
          launched = true;
        } catch (e) {
          onToast(getErrorMessage(e, "Saved as draft, but sending could not start"), "error");
        }
      }
      onCreated(result, launched);
      onClose();
    } catch (e) {
      onToast(getErrorMessage(e, "Could not create the campaign"), "error");
    } finally {
      setSaving(false);
    }
  };

  const steps = ["Message", "Audience", "Review & send"];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="New campaign"
      footer={
        <div className="flex w-full items-center justify-between">
          <Button variant="ghost" onClick={() => (step === 1 ? onClose() : setStep(step - 1))}>
            {step === 1 ? "Cancel" : <><ArrowLeft className="h-4 w-4" /> Back</>}
          </Button>
          {step < 3 ? (
            <Button disabled={step === 1 ? !step1Valid : !step2Valid} onClick={() => setStep(step + 1)}>
              Continue <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button disabled={saving || !scheduleValid} onClick={create}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {when === "now" ? `Send to ${selected.size.toLocaleString("en-IN")}` : when === "later" ? "Schedule campaign" : "Save draft"}
            </Button>
          )}
        </div>
      }
    >
      <ol className="mb-5 flex items-center gap-2">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={cn("flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold", step > i + 1 ? "bg-brand text-white" : step === i + 1 ? "bg-brand-50 text-brand-dark ring-2 ring-brand" : "bg-slate-100 text-slate-500")}>
              {step > i + 1 ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <span className={cn("hidden text-sm font-medium sm:inline", step === i + 1 ? "text-foreground" : "text-muted-foreground")}>{s}</span>
            {i < steps.length - 1 && <span className="h-px flex-1 bg-border" />}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-4">
            <Field label="Campaign name"><input value={name} maxLength={255} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Eid offer — returning customers" autoFocus /></Field>
            <Field label="Approved template" hint={approved.length === 0 ? "No approved templates yet — create one in Templates and wait for Meta's approval." : undefined}>
              <select value={templateId} onChange={(e) => { setTemplateId(e.target.value); setVars({}); }} className={inputCls}>
                <option value="">Choose a template…</option>
                {approved.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.language} · {t.category}</option>)}
              </select>
            </Field>
            {needed.length > 0 && (
              <div className="space-y-2 rounded-xl border border-border p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Template variables (same for every recipient)</p>
                {needed.map((n) => (
                  <Field key={n} label={`{{${n}}}`}><input value={vars[n] ?? ""} onChange={(e) => setVars((v) => ({ ...v, [n]: e.target.value }))} className={inputCls} placeholder="Value" /></Field>
                ))}
              </div>
            )}
          </div>
          <div className="rounded-2xl bg-[#efeae2] p-4">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">WhatsApp preview</p>
            {tpl ? (
              <div className="ml-auto max-w-[92%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#dcf8e8] px-3 py-2 text-sm text-slate-800 shadow-sm">
                {tpl.header_type === "text" && tpl.header_content && <p className="mb-1 font-semibold">{tpl.header_content}</p>}
                {tpl.header_type && tpl.header_type !== "text" && <p className="mb-1.5 rounded-md bg-white/60 py-6 text-center text-xs text-slate-500">{tpl.header_type} header</p>}
                {preview}
                {tpl.footer_text && <p className="mt-1 text-xs text-slate-500">{tpl.footer_text}</p>}
                {tpl.buttons?.length > 0 && (
                  <div className="mt-2 space-y-1 border-t border-black/5 pt-1.5">
                    {tpl.buttons.map((b, i) => <p key={i} className="text-center text-xs font-semibold text-sky-700">{b.text}</p>)}
                  </div>
                )}
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">Choose a template to preview it.</p>
            )}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {tags.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Add a whole group (tag)</p>
              <div className="flex flex-wrap gap-1.5">
                {tags.filter((t) => (tagCounts[t.id] ?? 0) > 0).map((t) => (
                  <button key={t.id} disabled={groupBusy === t.id} onClick={() => toggleGroup(t.id)} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition disabled:opacity-60", groups.has(t.id) ? "border-brand bg-brand text-white" : "border-border hover:border-brand hover:text-brand-dark")}>
                    {groupBusy === t.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : groups.has(t.id) ? <Check className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
                    {t.name} <span className="opacity-70">{tagCounts[t.id]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contacts by name or phone" className={cn(inputCls, "pl-9")} />
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!visible.length}
              onClick={() => setSelected((prev) => {
                const n = new Set(prev);
                visible.forEach((c) => (allVisible ? n.delete(c.id) : n.add(c.id)));
                return n;
              })}
            >
              {allVisible ? "Unselect shown" : "Select shown"}
            </Button>
          </div>
          <div className="max-h-[42vh] overflow-y-auto rounded-xl border border-border">
            {contactsLoading ? (
              <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading contacts…</p>
            ) : visible.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">No contacts found.</p>
            ) : (
              visible.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-3 border-b border-border/60 px-3 py-2 text-sm last:border-0 hover:bg-slate-50">
                  <input type="checkbox" checked={selected.has(c.id)} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} className="h-4 w-4 accent-[#08A66A]" />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name || c.phone}</span>
                  {(!c.opted_in || c.is_blocked) && <span className="rounded bg-amber-50 px-1.5 text-[11px] font-medium text-amber-700">{c.is_blocked ? "Blocked" : "Opted out"}</span>}
                  <span className="text-xs text-muted-foreground">{c.phone}</span>
                </label>
              ))
            )}
          </div>
          {contacts.length >= 500 && <p className="text-xs text-muted-foreground">Showing the first 500 contacts — use groups (tags) to include everyone in a large audience.</p>}
          <p className="text-sm"><b>{selected.size.toLocaleString("en-IN")}</b> recipient{selected.size === 1 ? "" : "s"} selected</p>
        </div>
      )}

      {step === 3 && tpl && (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <div className="rounded-xl border border-border p-4 text-sm">
              <dl className="space-y-2">
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Campaign</dt><dd className="truncate font-medium">{name}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Template</dt><dd className="truncate font-medium">{tpl.name} ({tpl.language})</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Recipients</dt><dd className="font-medium">{selected.size.toLocaleString("en-IN")}</dd></div>
              </dl>
              {optedOutSelected > 0 && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{optedOutSelected} selected contact{optedOutSelected === 1 ? " is" : "s are"} opted out or blocked and will be skipped automatically.</p>}
              {tpl.category === "MARKETING" && <p className="mt-2 text-xs text-muted-foreground">Marketing templates are billed by Meta per delivered message and may be limited per customer by Meta.</p>}
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">When</p>
            {([
              ["now", SendIcon, "Send now", "Starts sending immediately"],
              ["later", CalendarClock, "Schedule", "Pick a date and time"],
              ["draft", Megaphone, "Save as draft", "Send it later from the list"],
            ] as const).map(([id, Icon, label, hint]) => (
              <button key={id} onClick={() => setWhen(id)} className={cn("flex w-full items-center gap-3 rounded-xl border p-3 text-left transition", when === id ? "border-brand bg-brand-50 ring-1 ring-brand" : "border-border hover:bg-muted/40")}>
                <Icon className="h-4 w-4 text-brand-dark" />
                <span><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
              </button>
            ))}
            {when === "later" && (
              <Field label="Send at"><input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className={inputCls} /></Field>
            )}
            {!scheduleValid && <p className="text-xs text-red-600">Pick a time at least a minute from now.</p>}
          </div>
          <div className="rounded-2xl bg-[#efeae2] p-4">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">What customers receive</p>
            <div className="ml-auto max-w-[92%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#dcf8e8] px-3 py-2 text-sm text-slate-800 shadow-sm">
              {preview}
              {tpl.footer_text && <p className="mt-1 text-xs text-slate-500">{tpl.footer_text}</p>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
