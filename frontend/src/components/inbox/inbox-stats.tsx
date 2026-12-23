"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { InboxSettings, InboxStats, QuickReply } from "@/types/inbox";

import { shortDuration } from "./inbox-utils";
import { Avatar, Field, inputCls, Modal } from "./primitives";

export function InboxStatsPanel({ onBack }: { onBack: () => void }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<InboxStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (d = days) => {
    setLoading(true);
    setErr(null);
    try {
      const { data } = await api.get<InboxStats>(`/conversations/stats?days=${d}`);
      setData(data);
    } catch (e) {
      setErr(getErrorMessage(e, "Could not load inbox insights"));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load(days);
  }, [days]); // eslint-disable-line react-hooks/exhaustive-deps

  const kpis = data
    ? [
        { label: "Open now", value: data.open_conversations, hint: "Open, not snoozed" },
        { label: "Unassigned", value: data.unassigned_conversations, hint: "Open with no owner" },
        { label: "Waiting for reply", value: data.unreplied_conversations, hint: "Customer wrote last" },
        { label: "Over response target", value: data.overdue_conversations, hint: `Waiting more than ${data.sla_target_minutes} min`, alert: data.overdue_conversations > 0 },
        { label: "New conversations", value: data.total_conversations, hint: `Last ${data.days} days` },
        { label: "Closed", value: data.resolved_conversations, hint: `Last ${data.days} days` },
        { label: "Avg first response", value: shortDuration(data.avg_first_response_seconds), hint: "Human reply, from conversation start" },
        { label: "Avg time to close", value: shortDuration(data.avg_resolution_seconds), hint: "From start to closed" },
        { label: "Response target met", value: data.sla_compliance_percent == null ? "—" : `${data.sla_compliance_percent}%`, hint: `First reply within ${data.sla_target_minutes} min` },
        { label: "Closed without a human", value: data.bot_resolved_percent == null ? "—" : `${data.bot_resolved_percent}%`, hint: "Bot / AI handled it end-to-end" },
      ]
    : [];

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-slate-50/60">
      <header className="flex flex-shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-3">
        <button onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-muted lg:hidden" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Inbox insights</h2>
          <p className="text-xs text-muted-foreground">Live numbers from your conversations. CSAT isn’t collected yet, so it isn’t shown.</p>
        </div>
        <select value={days} onChange={(e) => setDays(+e.target.value)} className={cn(inputCls, "w-auto")} aria-label="Period">
          <option value={1}>Today (24h)</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>
        <button onClick={() => load()} className="rounded-lg p-2 text-slate-500 hover:bg-muted" aria-label="Refresh"><RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {err && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
        {!data && loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : data ? (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-5">
              {kpis.map((k) => (
                <div key={k.label} className={cn("rounded-2xl border bg-card p-4", k.alert ? "border-red-200" : "border-border")}>
                  <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
                  <p className={cn("mt-1 text-2xl font-bold tabular-nums", k.alert ? "text-red-600" : "text-slate-900")}>{k.value}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{k.hint}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card">
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold">Agent performance</h3>
                <p className="text-xs text-muted-foreground">Last {data.days} days · open assignments are live</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Agent</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Open assigned</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Replies sent</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Closed</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Avg first response</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.agents.map((a) => (
                      <tr key={a.user_id}>
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-2.5"><Avatar name={a.full_name} size="sm" online={a.is_online} /><span className="font-medium">{a.full_name}</span></span>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{a.open_assigned}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{a.replies}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{a.resolved}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{shortDuration(a.avg_first_response_seconds)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}

export function InboxSettingsDialog({
  open,
  onClose,
  settings,
  canManage,
  focusQuickReplies,
  onSaved,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  settings: InboxSettings;
  canManage: boolean;
  focusQuickReplies: boolean;
  onSaved: (s: InboxSettings) => void;
  onToast: (t: string, tone?: "success" | "error" | "info") => void;
}) {
  const [s, setS] = useState<InboxSettings>(settings);
  const [cat, setCat] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setS(settings);
  }, [open, settings]);

  const qr = s.quick_replies;
  const setQr = (list: QuickReply[]) => setS((x) => ({ ...x, quick_replies: list }));
  const qrValid = qr.every((q) => q.shortcut.trim() && q.text.trim());

  const save = async () => {
    setBusy(true);
    try {
      const body = { ...s, quick_replies: qr.map((q) => ({ shortcut: q.shortcut.trim().replace(/^\//, "").replace(/\s+/g, "-"), text: q.text.trim() })) };
      const url = canManage ? "/conversations/settings" : "/conversations/settings/quick-replies";
      const { data } = await api.put<InboxSettings>(url, body);
      onSaved(data);
      onToast("Inbox settings saved");
      onClose();
    } catch (e) {
      onToast(getErrorMessage(e, "Could not save settings"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={focusQuickReplies && !canManage ? "Quick replies" : "Inbox settings"}
      description="Shared by everyone in this workspace."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy || !qrValid}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
        </>
      }
    >
      <div className="space-y-6">
        {canManage && (
          <>
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">Assignment</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {([
                  ["off", "Manual", "Agents pick or are assigned by a manager"],
                  ["round_robin", "Round-robin", "New chats go to agents in turn"],
                  ["least_busy", "Least busy", "New chats go to whoever has the fewest open"],
                ] as const).map(([id, label, hint]) => (
                  <button key={id} onClick={() => setS((x) => ({ ...x, auto_assign: id }))} className={cn("rounded-xl border p-3 text-left transition", s.auto_assign === id ? "border-brand bg-brand-50 ring-1 ring-brand" : "border-border hover:bg-muted/50")}>
                    <p className="text-sm font-semibold">{label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
                  </button>
                ))}
              </div>
              {s.auto_assign !== "off" && (
                <label className="flex items-center justify-between rounded-xl border border-border px-3 py-2.5">
                  <span><span className="block text-sm font-medium">Only available agents</span><span className="block text-xs text-muted-foreground">Skip agents who set themselves to Away</span></span>
                  <Switch size="sm" checked={s.only_online} onCheckedChange={(v) => setS((x) => ({ ...x, only_online: v }))} />
                </label>
              )}
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Response target (SLA)</h3>
              <Field label="First reply within (minutes)" hint="Conversations waiting longer are flagged red in the list and counted as overdue.">
                <input type="number" min={1} max={10080} value={s.sla_first_response_minutes} onChange={(e) => setS((x) => ({ ...x, sla_first_response_minutes: Math.max(1, Math.min(10080, +e.target.value || 1)) }))} className={cn(inputCls, "w-32")} />
              </Field>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Resolution categories</h3>
              <div className="flex flex-wrap gap-1.5">
                {s.resolution_categories.map((c) => (
                  <span key={c} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-sm">
                    {c}
                    <button onClick={() => setS((x) => ({ ...x, resolution_categories: x.resolution_categories.filter((y) => y !== c) }))} className="rounded-full p-0.5 text-slate-400 hover:text-red-600" aria-label={`Remove ${c}`}><Trash2 className="h-3 w-3" /></button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={cat} maxLength={64} onChange={(e) => setCat(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && cat.trim() && !s.resolution_categories.includes(cat.trim())) { setS((x) => ({ ...x, resolution_categories: [...x.resolution_categories, cat.trim()] })); setCat(""); } }} className={cn(inputCls, "max-w-xs")} placeholder="New category" />
                <Button variant="outline" size="sm" disabled={!cat.trim() || s.resolution_categories.includes(cat.trim())} onClick={() => { setS((x) => ({ ...x, resolution_categories: [...x.resolution_categories, cat.trim()] })); setCat(""); }}>Add</Button>
              </div>
            </div>
          </>
        )}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Quick replies</h3>
          <p className="text-xs text-muted-foreground">Type <b>/</b> and the shortcut in the reply box to insert one.</p>
          {qr.map((q, i) => (
            <div key={i} className="flex items-start gap-2">
              <div className="relative w-32 flex-shrink-0">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">/</span>
                <input value={q.shortcut} maxLength={32} onChange={(e) => setQr(qr.map((x, j) => (j === i ? { ...x, shortcut: e.target.value } : x)))} className={cn(inputCls, "pl-5")} placeholder="price" />
              </div>
              <textarea value={q.text} maxLength={1024} rows={2} onChange={(e) => setQr(qr.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className={cn(inputCls, "h-auto py-2")} placeholder="Reply text" />
              <button onClick={() => setQr(qr.filter((_, j) => j !== i))} className="mt-1.5 rounded-lg p-1.5 text-slate-400 hover:bg-muted hover:text-red-600" aria-label="Delete quick reply"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          {!qrValid && <p className="text-xs text-red-600">Every quick reply needs a shortcut and text.</p>}
          <button onClick={() => setQr([...qr, { shortcut: "", text: "" }])} className="flex items-center gap-1 text-sm font-semibold text-brand-dark hover:underline"><Plus className="h-4 w-4" /> Add quick reply</button>
        </div>
      </div>
    </Modal>
  );
}
