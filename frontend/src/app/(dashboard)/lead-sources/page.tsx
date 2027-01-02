"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow, format, subDays } from "date-fns";
import {
  AlertTriangle, Check, Copy, ExternalLink, Loader2, Megaphone, Plus, RefreshCw, Search, Settings2, Trash2, X,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { Topbar } from "@/components/layout/topbar";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  GROUP_TONE, LEAD_GROUPS, LEAD_PLATFORMS, METHOD_LABEL, PLATFORM_MAP, fill, platformLabel, type LeadPlatform,
} from "@/components/leads/lead-platforms";

interface Source {
  id: string; platform: string; platform_label: string; method: string; name: string; url: string;
  is_active: boolean; lead_count: number; last_lead_at: string | null; last_error: string | null;
  last_polled_at: string | null; tags: string[]; tag_campaign: boolean; country_code: string;
  userid: string; profile_id: string; has_secret: boolean; google_key: string | null;
  page_id: string | null; page_name: string | null; instagram: string | null; subscribed: boolean | null;
}
interface Stats { daily: { day: string; platform: string; count: number }[]; today: number; week: number; period: number; by_source: Record<string, number> }
interface LeadRow {
  id: string; created_at: string; platform: string; platform_label: string; source_id: string | null; source_name: string;
  contact_id: string | null; name: string | null; phone: string | null; email: string | null; city: string | null;
  campaign: string | null; form_name: string | null; ad_name: string | null; message: string | null; status: string;
  fields: Record<string, string>;
}
interface Tag { id: string; name: string }

// Categorical slots in fixed order (validated default palette); the rest fold into "Other".
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const OTHER = "#9ca3af";
const DAYS = 30;

const initials = (label: string) => label.replace(/[^A-Za-z0-9 ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

function PlatformBadge({ platform, size = "md" }: { platform: string; size?: "sm" | "md" }) {
  const p = PLATFORM_MAP[platform];
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-xl font-bold",
      size === "sm" ? "h-7 w-7 text-[10px]" : "h-10 w-10 text-xs", p ? GROUP_TONE[p.group] : "bg-slate-100 text-slate-700")}>
      {initials(p?.label || platform)}
    </span>
  );
}

export default function LeadSourcesPage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [connect, setConnect] = useState<{ platform: LeadPlatform; source?: Source } | null>(null);
  const [metaOpen, setMetaOpen] = useState<LeadPlatform | null>(null);
  const [soon, setSoon] = useState<LeadPlatform | null>(null);
  const [setup, setSetup] = useState<Source | null>(null);
  const [filter, setFilter] = useState<{ source_id?: string; day?: string }>({});
  const [catalogQ, setCatalogQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadLeads, setReloadLeads] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, st, t] = await Promise.all([
        api.get<Source[]>("/lead-sources"),
        api.get<Stats>(`/lead-sources/stats?days=${DAYS}`),
        api.get<Tag[]>("/tags").catch(() => ({ data: [] as Tag[] })),
      ]);
      setSources(s.data); setStats(st.data); setTags(t.data);
    } catch (e) {
      setError(getErrorMessage(e, "Couldn't load lead sources."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Refresh every minute so new leads show up without reloading the page.
  useEffect(() => {
    const t = setInterval(() => { void load(); setReloadLeads((n) => n + 1); }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const chart = useMemo(() => {
    const totals: Record<string, number> = {};
    (stats?.daily || []).forEach((r) => { totals[r.platform] = (totals[r.platform] || 0) + r.count; });
    const top = Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([p]) => p);
    const hasOther = Object.keys(totals).some((p) => !top.includes(p));
    const byDay: Record<string, Record<string, number | string>> = {};
    for (let i = DAYS - 1; i >= 0; i--) {
      const d = format(subDays(new Date(), i), "yyyy-MM-dd");
      byDay[d] = { day: d };
    }
    (stats?.daily || []).forEach((r) => {
      const row = byDay[r.day];
      if (!row) return;
      const k = top.includes(r.platform) ? r.platform : "other";
      row[k] = ((row[k] as number) || 0) + r.count;
    });
    return { rows: Object.values(byDay), series: [...top, ...(hasOther ? ["other"] : [])] };
  }, [stats]);

  const toggle = async (s: Source) => {
    setBusy(s.id);
    try {
      const { data } = await api.put<Source>(`/lead-sources/${s.id}`, {
        platform: s.platform, name: s.name, tags: s.tags, tag_campaign: s.tag_campaign,
        country_code: s.country_code, is_active: !s.is_active,
      });
      setSources((list) => list.map((x) => (x.id === s.id ? data : x)));
    } catch (e) { setError(getErrorMessage(e, "Couldn't update the source.")); }
    finally { setBusy(null); }
  };

  const remove = async (s: Source) => {
    if (!confirm(`Remove "${s.name}"? Leads already received stay in Contacts and in the list below.`)) return;
    setBusy(s.id);
    try { await api.delete(`/lead-sources/${s.id}`); setSources((l) => l.filter((x) => x.id !== s.id)); }
    catch (e) { setError(getErrorMessage(e, "Couldn't remove the source.")); }
    finally { setBusy(null); }
  };

  const sync = async (s: Source) => {
    setBusy(s.id); setNotice(null); setError(null);
    try {
      const { data } = await api.post<{ new_leads: number; source: Source }>(`/lead-sources/${s.id}/sync`);
      setSources((l) => l.map((x) => (x.id === s.id ? data.source : x)));
      if (data.source.last_error) setError(`${s.name}: ${data.source.last_error}`);
      else setNotice(data.new_leads ? `${data.new_leads} new lead${data.new_leads === 1 ? "" : "s"} from ${s.name}.` : `No new leads from ${s.name}.`);
      void load(); setReloadLeads((n) => n + 1);
    } catch (e) { setError(getErrorMessage(e, "Couldn't fetch leads.")); }
    finally { setBusy(null); }
  };

  const tagFor = (s: Source) => tags.find((t) => t.name.toLowerCase() === platformLabel(s.platform).toLowerCase());
  const q = catalogQ.trim().toLowerCase();

  return (
    <>
      <Topbar title="Lead Sources" />
      <div className="space-y-6 p-4 md:p-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold">Lead Sources</h2>
            <p className="text-sm text-muted-foreground">Connect your ads, website, store and portals. Every lead lands in Contacts automatically, tagged with where it came from.</p>
          </div>
        </div>

        {error && <Alert variant="destructive">{error}</Alert>}
        {notice && <Alert variant="success">{notice}</Alert>}

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Leads today", value: stats?.today ?? 0 },
            { label: "Last 7 days", value: stats?.week ?? 0 },
            { label: `Last ${DAYS} days`, value: stats?.period ?? 0 },
            { label: "Connected sources", value: sources.filter((s) => s.is_active).length },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-border bg-card p-4 shadow-card">
              <p className="text-xs text-muted-foreground">{k.label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{loading ? "—" : k.value.toLocaleString("en-IN")}</p>
            </div>
          ))}
        </div>

        {/* Leads per day */}
        <div className="rounded-xl border border-border bg-card p-4 shadow-card">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="font-semibold">Leads per day</h3>
              <p className="text-xs text-muted-foreground">Last {DAYS} days, by platform. Click a day to see its leads.</p>
            </div>
            {filter.day && (
              <button onClick={() => setFilter((f) => ({ ...f, day: undefined }))} className="flex items-center gap-1 rounded-lg bg-muted px-2 py-1 text-xs">
                {format(new Date(filter.day), "d MMM")} <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {chart.series.length === 0 ? (
            <div className="grid h-56 place-items-center text-sm text-muted-foreground">No leads yet. Connect a source below.</div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart.rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  onClick={(e) => { const d = (e as { activeLabel?: string } | null)?.activeLabel; if (d) setFilter((f) => ({ ...f, day: d })); }}>
                  <CartesianGrid vertical={false} stroke="#e5e7eb" />
                  <XAxis dataKey="day" tickFormatter={(d: string) => format(new Date(d), "d MMM")} tick={{ fontSize: 11, fill: "#666666" }} axisLine={false} tickLine={false} minTickGap={16} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#666666" }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} labelFormatter={(d) => format(new Date(String(d)), "EEE, d MMM")}
                    formatter={(v, n) => [v, n === "other" ? "Other" : platformLabel(String(n))]} />
                  <Legend formatter={(n: string) => <span className="text-xs text-foreground">{n === "other" ? "Other" : platformLabel(n)}</span>} iconType="circle" iconSize={8} />
                  {chart.series.map((k, i) => (
                    <Bar key={k} dataKey={k} stackId="a" fill={k === "other" ? OTHER : SERIES[i]} stroke="#ffffff" strokeWidth={1}
                      radius={i === chart.series.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={28} className="cursor-pointer" />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Connected */}
        <section>
          <h3 className="mb-3 font-semibold">Connected sources {sources.length > 0 && <span className="text-muted-foreground">({sources.length})</span>}</h3>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : sources.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nothing connected yet — pick a platform below.</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {sources.map((s) => {
                const tag = tagFor(s);
                const p = PLATFORM_MAP[s.platform];
                return (
                  <div key={s.id} className={cn("flex flex-col rounded-xl border bg-card p-4 shadow-card", s.is_active ? "border-border" : "border-dashed border-border opacity-75")}>
                    <div className="flex items-start gap-3">
                      <PlatformBadge platform={s.platform} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{s.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {s.platform === "facebook_leads" ? `Facebook${s.instagram ? ` + Instagram @${s.instagram}` : ""} Lead Ads` : s.platform_label}
                        </p>
                      </div>
                      <Switch size="sm" checked={s.is_active} disabled={busy === s.id} onCheckedChange={() => void toggle(s)} aria-label={s.is_active ? "Turn off" : "Turn on"} />
                    </div>
                    <div className="mt-3 flex items-baseline gap-4 text-sm">
                      <span><b className="tabular-nums">{s.lead_count.toLocaleString("en-IN")}</b> <span className="text-muted-foreground">leads</span></span>
                      <span className="text-xs text-muted-foreground">
                        {s.last_lead_at ? `Last ${formatDistanceToNow(new Date(s.last_lead_at), { addSuffix: true })}` : "Waiting for the first lead"}
                      </span>
                    </div>
                    {s.platform === "facebook_leads" && s.subscribed === false && !s.last_error && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Meta didn&apos;t confirm the lead subscription. Connect the Page again.
                      </p>
                    )}
                    {s.last_error && (
                      <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {s.last_error}
                      </p>
                    )}
                    <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                      <Button size="sm" variant="outline" onClick={() => setSetup(s)}><Settings2 className="h-3.5 w-3.5" /> Setup</Button>
                      <Button size="sm" variant="outline" onClick={() => setFilter({ source_id: s.id })}>Leads</Button>
                      {s.method === "pull" && (
                        <Button size="sm" variant="outline" disabled={busy === s.id} onClick={() => void sync(s)}>
                          {busy === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Fetch now
                        </Button>
                      )}
                      {tag ? (
                        <Link href={`/campaigns?tag=${tag.id}`} className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-muted">
                          <Megaphone className="h-3.5 w-3.5" /> Campaign
                        </Link>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => p && setConnect({ platform: p, source: s })} aria-label="Edit">Edit</Button>
                      <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" disabled={busy === s.id} onClick={() => void remove(s)} aria-label="Remove">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Catalogue */}
        <section>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h3 className="font-semibold">Connect a new source</h3>
            <div className="relative sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input value={catalogQ} onChange={(e) => setCatalogQ(e.target.value)} placeholder="Search platforms" className="pl-8" />
            </div>
          </div>
          <div className="space-y-5">
            {LEAD_GROUPS.map((g) => {
              const items = LEAD_PLATFORMS.filter((p) => p.group === g && (!q || p.label.toLowerCase().includes(q) || p.blurb.toLowerCase().includes(q)));
              if (!items.length) return null;
              return (
                <div key={g}>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</p>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {items.map((p) => {
                      const count = sources.filter((s) => s.platform === p.key).length;
                      return (
                        <button key={p.key} type="button"
                          onClick={() => (p.method === "soon" ? setSoon(p) : p.method === "meta" ? setMetaOpen(p) : setConnect({ platform: p }))}
                          className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-brand/40 hover:bg-muted/40">
                          <PlatformBadge platform={p.key} />
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                              {p.label} {count > 0 && <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Connected" />}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{METHOD_LABEL[p.method]}</p>
                          </div>
                          {p.method === "soon"
                            ? <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Soon</span>
                            : <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <LeadsTable sources={sources} filter={filter} setFilter={setFilter} reload={reloadLeads} />
      </div>

      {connect && (
        <ConnectModal platform={connect.platform} source={connect.source} onClose={() => setConnect(null)}
          onSaved={(s, created) => {
            setSources((l) => (created ? [s, ...l] : l.map((x) => (x.id === s.id ? s : x))));
            setConnect(null);
            if (created) setSetup(s);
            void load();
          }} />
      )}
      {setup && <SetupModal source={setup} onClose={() => setSetup(null)} />}
      {metaOpen && (
        <MetaConnectModal platform={metaOpen} onClose={() => setMetaOpen(null)}
          onDone={(list) => {
            setMetaOpen(null);
            setNotice(`Connected ${list.length} Page${list.length === 1 ? "" : "s"}. New Facebook and Instagram leads will appear here automatically.`);
            void load();
          }} />
      )}
      {soon && (
        <Modal title={soon.label} subtitle="Direct connection — coming soon" badge={soon.key} onClose={() => setSoon(null)}
          footer={<Button onClick={() => setSoon(null)}>OK</Button>}>
          <p className="text-sm text-muted-foreground">{soon.label} only lets approved partners read leads through its API. This is what has to happen first:</p>
          <ol className="mt-3 space-y-2">
            {(soon.process || []).map((st, i) => (
              <li key={i} className="flex gap-2.5 text-sm">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand/10 text-[11px] font-bold text-brand-dark">{i + 1}</span>
                <span className="leading-relaxed">{st}</span>
              </li>
            ))}
          </ol>
        </Modal>
      )}
    </>
  );
}

/* ── Connect / edit ─────────────────────────────────────────────── */

function ConnectModal({ platform, source, onClose, onSaved }: {
  platform: LeadPlatform; source?: Source; onClose: () => void; onSaved: (s: Source, created: boolean) => void;
}) {
  const [name, setName] = useState(source?.name || platform.label);
  const [tags, setTags] = useState((source?.tags || []).join(", "));
  const [tagCampaign, setTagCampaign] = useState(source?.tag_campaign ?? true);
  const [cc, setCc] = useState(source?.country_code || "91");
  const [secret, setSecret] = useState("");
  const [userid, setUserid] = useState(source?.userid || "");
  const [profileId, setProfileId] = useState(source?.profile_id || "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (platform.secret?.required && !source?.has_secret && !secret.trim()) { setErr(`${platform.secret.label} is required.`); return; }
    if (platform.tradeindia && (!userid.trim() || !profileId.trim())) { setErr("User ID and Profile ID are required."); return; }
    setSaving(true); setErr(null);
    const body = {
      platform: platform.key, name: name.trim() || platform.label,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 5),
      tag_campaign: tagCampaign, country_code: cc, is_active: source?.is_active ?? true,
      secret: secret.trim() ? secret.trim() : null,
      ...(platform.tradeindia ? { userid, profile_id: profileId } : {}),
    };
    try {
      const { data } = source ? await api.put<Source>(`/lead-sources/${source.id}`, body) : await api.post<Source>("/lead-sources", body);
      onSaved(data, !source);
    } catch (e) { setErr(getErrorMessage(e, "Couldn't save.")); }
    finally { setSaving(false); }
  };

  return (
    <Modal title={source ? `Edit ${source.name}` : `Connect ${platform.label}`} subtitle={METHOD_LABEL[platform.method]} onClose={onClose} badge={platform.key}
      footer={<>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}{source ? "Save" : "Connect"}</Button>
      </>}>
      <div className="space-y-4">
        {platform.note && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{platform.note}</p>}
        <div className="space-y-1.5">
          <Label>Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={platform.label} />
          <p className="text-[11px] text-muted-foreground">Helps you tell sources apart, e.g. &quot;Google Ads — Goa packages&quot;.</p>
        </div>
        {platform.secret && (
          <div className="space-y-1.5">
            <Label>{platform.secret.label}{platform.secret.required ? " *" : ""}</Label>
            <Input value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false}
              placeholder={source?.has_secret ? "Saved — leave empty to keep it" : ""} />
            <p className="text-[11px] text-muted-foreground">{platform.secret.help} Stored encrypted.</p>
          </div>
        )}
        {platform.tradeindia && (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>User ID *</Label><Input value={userid} onChange={(e) => setUserid(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Profile ID *</Label><Input value={profileId} onChange={(e) => setProfileId(e.target.value)} /></div>
          </div>
        )}
        <div className="space-y-1.5">
          <Label>Extra tags (optional)</Label>
          <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. Goa, Hot lead" />
          <p className="text-[11px] text-muted-foreground">Every lead is tagged &quot;{platform.label}&quot; automatically. Add up to 5 more, separated by commas.</p>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-border p-3">
          <Switch size="sm" checked={tagCampaign} onCheckedChange={setTagCampaign} />
          <span className="text-sm">
            Tag by ad campaign
            <span className="block text-[11px] text-muted-foreground">Adds a &quot;Campaign: name&quot; tag when the lead carries a campaign, so you can message each campaign&apos;s leads separately.</span>
          </span>
        </label>
        <div className="space-y-1.5">
          <Label>Default country code</Label>
          <Input value={cc} onChange={(e) => setCc(e.target.value.replace(/\D/g, "").slice(0, 4))} className="w-28" />
          <p className="text-[11px] text-muted-foreground">Used when a number comes without one (e.g. 98765 43210 → +91 98765 43210).</p>
        </div>
        {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      </div>
    </Modal>
  );
}

/* ── Facebook / Instagram Lead Ads ──────────────────────────────── */

// The WhatsApp settings page declares window.FB with its own shape; read it
// through a local type here instead of re-declaring the global.
type FbSdk = {
  init: (opts: Record<string, unknown>) => void;
  login: (cb: (r: { authResponse?: { accessToken?: string } }) => void, opts: Record<string, unknown>) => void;
};
const fbWin = () => window as unknown as { FB?: FbSdk; fbAsyncInit?: () => void };

function loadFacebookSdk(appId: string): Promise<void> {
  return new Promise((resolve) => {
    const w = fbWin();
    if (w.FB) { resolve(); return; }
    const prev = w.fbAsyncInit;
    w.fbAsyncInit = () => {
      fbWin().FB?.init({ appId, cookie: true, xfbml: false, version: "v27.0" });
      prev?.();
      resolve();
    };
    if (!document.getElementById("facebook-jssdk")) {
      const sc = document.createElement("script");
      sc.id = "facebook-jssdk"; sc.src = "https://connect.facebook.net/en_US/sdk.js"; sc.async = true; sc.defer = true;
      document.head.appendChild(sc);
    }
  });
}

interface MetaPage { id: string; name: string; instagram: string | null; can_manage: boolean }

function MetaConnectModal({ platform, onClose, onDone }: { platform: LeadPlatform; onClose: () => void; onDone: (s: Source[]) => void }) {
  const [cfg, setCfg] = useState<{ app_id: string; config_id: string; configured: boolean } | null>(null);
  const [pages, setPages] = useState<MetaPage[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [tags, setTags] = useState("");
  const [tagCampaign, setTagCampaign] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.get("/lead-sources/meta/config").then(({ data }) => {
      setCfg(data);
      if (data.configured) void loadFacebookSdk(data.app_id);
    }).catch((e) => setErr(getErrorMessage(e, "Couldn't load the Facebook settings.")));
  }, []);

  // Facebook's SDK only accepts a plain function as the login callback
  // (an async one is rejected: "Expression is of type asyncfunction").
  const afterLogin = async (token: string | undefined) => {
    if (!token) { setBusy(false); setErr("Facebook login was cancelled."); return; }
    try {
      const { data } = await api.post<{ pages: MetaPage[] }>("/lead-sources/meta/connect", { access_token: token });
      setPages(data.pages);
      setPicked(new Set(data.pages.filter((p) => p.can_manage).map((p) => p.id)));
    } catch (e) { setErr(getErrorMessage(e, "Couldn't read your Pages.")); }
    finally { setBusy(false); }
  };

  const login = async () => {
    if (!cfg?.configured) return;
    setErr(null); setBusy(true);
    await loadFacebookSdk(cfg.app_id);
    const fb = fbWin().FB;
    if (!fb) { setBusy(false); setErr("Facebook couldn't load. Allow connect.facebook.net (ad blockers can block it) and try again."); return; }
    try {
      fb.login(function (r) { void afterLogin(r.authResponse?.accessToken); }, { config_id: cfg.config_id });
    } catch (e) {
      setBusy(false);
      setErr(e instanceof Error ? e.message : "Facebook login couldn't start.");
    }
  };

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const { data } = await api.post<Source[]>("/lead-sources/meta/pages", {
        page_ids: [...picked], tags: tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 5), tag_campaign: tagCampaign,
      });
      onDone(data);
    } catch (e) { setErr(getErrorMessage(e, "Couldn't connect the Pages.")); }
    finally { setBusy(false); }
  };

  return (
    <Modal title={`Connect ${platform.label}`} subtitle="Direct with Meta — no third-party tools" badge={platform.key} onClose={onClose}
      footer={pages ? <>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={() => void save()} disabled={busy || picked.size === 0}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Connect {picked.size || ""} Page{picked.size === 1 ? "" : "s"}</Button>
      </> : <Button variant="outline" onClick={onClose}>Cancel</Button>}>
      {!cfg ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !cfg.configured ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Facebook Lead Ads isn&apos;t switched on for this server yet.</p>
          <p className="mt-1 text-xs">The platform admin needs to add <code className="rounded bg-amber-100 px-1">META_LEADS_CONFIG_ID</code> (a Facebook Login for Business configuration with Pages and leads permissions) and restart.</p>
        </div>
      ) : !pages ? (
        <div className="space-y-4">
          {platform.note && <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900">{platform.note}</p>}
          <ol className="space-y-2">
            {platform.steps.map((st, i) => (
              <li key={i} className="flex gap-2.5 text-sm">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand/10 text-[11px] font-bold text-brand-dark">{i + 1}</span>
                <span className="leading-relaxed">{st}</span>
              </li>
            ))}
          </ol>
          <button onClick={() => void login()} disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1877F2] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1864d9] disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Connect with Facebook
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium">Choose the Pages that run your lead ads</p>
            <div className="max-h-64 space-y-1.5 overflow-y-auto">
              {pages.map((pg) => (
                <label key={pg.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-border p-2.5 hover:bg-muted/40">
                  <input type="checkbox" checked={picked.has(pg.id)} className="h-4 w-4 accent-[#1877F2]"
                    onChange={(e) => setPicked((prev) => { const n = new Set(prev); if (e.target.checked) n.add(pg.id); else n.delete(pg.id); return n; })} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{pg.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {pg.instagram ? `Instagram @${pg.instagram}` : "No Instagram account linked"}{!pg.can_manage && " · you may not have full control of this Page"}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Extra tags (optional)</Label>
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. Goa, Hot lead" />
            <p className="text-[11px] text-muted-foreground">Leads are tagged &quot;Facebook Lead Ads&quot; or &quot;Instagram Lead Ads&quot; automatically.</p>
          </div>
          <label className="flex items-start gap-3 rounded-lg border border-border p-3">
            <Switch size="sm" checked={tagCampaign} onCheckedChange={setTagCampaign} />
            <span className="text-sm">Tag by ad campaign<span className="block text-[11px] text-muted-foreground">Adds &quot;Campaign: name&quot; so you can message each campaign&apos;s leads.</span></span>
          </label>
        </div>
      )}
      {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </Modal>
  );
}

/* ── Setup instructions ─────────────────────────────────────────── */

function CopyField({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-3 py-2 text-xs">{value}</code>
        <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
          {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}

function SetupModal({ source, onClose }: { source: Source; onClose: () => void }) {
  const p = PLATFORM_MAP[source.platform];
  const [sample, setSample] = useState("");
  const [checked, setChecked] = useState<Record<string, string | null>[] | null>(null);
  const [checkErr, setCheckErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  if (!p) return null;
  const code = p.code ? fill(p.code, source.url, source.google_key) : null;

  const check = async () => {
    setCheckErr(null); setChecked(null);
    let payload: unknown;
    try { payload = JSON.parse(sample); } catch { setCheckErr("Paste valid JSON."); return; }
    try {
      const { data } = await api.post(`/lead-sources/${source.id}/check`, { payload });
      setChecked(data);
    } catch (e) { setCheckErr(getErrorMessage(e, "Couldn't check.")); }
  };

  return (
    <Modal title={`Set up ${source.name}`} subtitle={source.platform_label} onClose={onClose} badge={source.platform}
      footer={<Button onClick={onClose}>Done</Button>}>
      <div className="space-y-4">
        {p.note && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{p.note}</p>}
        {p.method === "meta" ? (
          <div className="rounded-lg bg-muted/60 p-3 text-sm">
            <p><span className="text-muted-foreground">Page:</span> <b>{source.page_name || source.name}</b></p>
            {source.instagram && <p><span className="text-muted-foreground">Instagram:</span> @{source.instagram}</p>}
            <p><span className="text-muted-foreground">Lead events:</span> {source.subscribed ? "Subscribed ✓" : "Not confirmed — connect the Page again"}</p>
          </div>
        ) : p.method !== "pull" || p.key === "indiamart" ? <CopyField label="Your lead URL (keep it private)" value={source.url} /> : null}
        {source.google_key && <CopyField label="Key (paste into Google Ads)" value={source.google_key} />}
        <ol className="space-y-2">
          {p.steps.map((st, i) => (
            <li key={i} className="flex gap-2.5 text-sm">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand/10 text-[11px] font-bold text-brand-dark">{i + 1}</span>
              <span className="leading-relaxed">{fill(st, source.url, source.google_key)}</span>
            </li>
          ))}
        </ol>
        {code && (
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Code</p>
              <button className="flex items-center gap-1 text-xs font-medium text-brand-dark" onClick={() => { void navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="max-h-64 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{code}</pre>
          </div>
        )}
        {p.method !== "meta" && <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">Check a sample lead</summary>
          <p className="mt-2 text-xs text-muted-foreground">Paste the JSON your platform sends to see which name, phone and email DeenX reads. Nothing is saved.</p>
          <textarea value={sample} onChange={(e) => setSample(e.target.value)} rows={5} spellCheck={false}
            placeholder='{"full_name": "Test", "phone_number": "9876543210", "email": "t@example.com"}'
            className="mt-2 w-full rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-xs outline-none focus:border-brand" />
          <Button size="sm" variant="outline" className="mt-2" onClick={() => void check()} disabled={!sample.trim()}>Check</Button>
          {checkErr && <p className="mt-2 text-xs text-red-600">{checkErr}</p>}
          {checked && checked.map((c, i) => (
            <div key={i} className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 rounded-lg bg-muted/50 p-2 text-xs">
              {["name", "phone_normalized", "email", "city", "campaign", "form_name", "message"].map((k) => (
                <div key={k} className="contents">
                  <span className="text-muted-foreground">{k === "phone_normalized" ? "phone" : k.replace("_", " ")}</span>
                  <span className={cn(!c[k] && "text-muted-foreground")}>{c[k] || (k === "phone_normalized" ? "⚠ not found — the lead is kept, but no contact is created" : "—")}</span>
                </div>
              ))}
            </div>
          ))}
        </details>}
      </div>
    </Modal>
  );
}

/* ── Leads table ────────────────────────────────────────────────── */

function LeadsTable({ sources, filter, setFilter, reload }: {
  sources: Source[]; filter: { source_id?: string; day?: string };
  setFilter: (f: { source_id?: string; day?: string }) => void; reload: number;
}) {
  const [rows, setRows] = useState<LeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<LeadRow | null>(null);
  const pageSize = 25;

  useEffect(() => { setPage(1); }, [filter.source_id, filter.day]);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (filter.source_id) params.set("source_id", filter.source_id);
    if (filter.day) params.set("day", filter.day);
    setLoading(true);
    api.get<{ items: LeadRow[]; total: number }>(`/lead-sources/leads?${params}`)
      .then(({ data }) => { setRows(data.items); setTotal(data.total); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [filter.source_id, filter.day, page, reload]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="rounded-xl border border-border bg-card shadow-card">
      <div className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-semibold">Leads</h3>
          <p className="text-xs text-muted-foreground">{total.toLocaleString("en-IN")} lead{total === 1 ? "" : "s"}{filter.day ? ` on ${format(new Date(filter.day), "d MMM yyyy")}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={filter.source_id || ""} onChange={(e) => setFilter({ ...filter, source_id: e.target.value || undefined })}
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm">
            <option value="">All sources</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="date" value={filter.day || ""} onChange={(e) => setFilter({ ...filter, day: e.target.value || undefined })}
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm" aria-label="Day" />
          {(filter.source_id || filter.day) && <Button size="sm" variant="ghost" onClick={() => setFilter({})}>Clear</Button>}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">When</th>
              <th className="px-4 py-2.5 font-medium">Source</th>
              <th className="px-4 py-2.5 font-medium">Name</th>
              <th className="px-4 py-2.5 font-medium">Phone</th>
              <th className="px-4 py-2.5 font-medium">Email</th>
              <th className="px-4 py-2.5 font-medium">Campaign / form</th>
              <th className="px-4 py-2.5 font-medium">Contact</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && rows.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No leads here yet.</td></tr>
            ) : rows.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpen(r)}>
                <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted-foreground" title={format(new Date(r.created_at), "d MMM yyyy, h:mm a")}>
                  {format(new Date(r.created_at), "d MMM, h:mm a")}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <PlatformBadge platform={r.platform} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{r.source_name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{r.platform_label}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-2.5">{r.name || <span className="text-muted-foreground">—</span>}</td>
                <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">{r.phone ? `+${r.phone.replace(/^\+/, "")}` : <span className="text-muted-foreground">—</span>}</td>
                <td className="max-w-[180px] truncate px-4 py-2.5">{r.email || <span className="text-muted-foreground">—</span>}</td>
                <td className="max-w-[200px] truncate px-4 py-2.5 text-xs">{r.campaign || r.form_name || <span className="text-muted-foreground">—</span>}</td>
                <td className="px-4 py-2.5 text-xs">
                  {r.status === "new" && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">New contact</span>}
                  {r.status === "updated" && <span className="rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-700">Existing</span>}
                  {r.status === "no_phone" && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">No phone</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 border-t border-border p-3 text-xs">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      )}

      {open && (
        <Modal title={open.name || "Lead"} subtitle={`${open.source_name} · ${format(new Date(open.created_at), "d MMM yyyy, h:mm a")}`} onClose={() => setOpen(null)} badge={open.platform}
          footer={<>
            {open.contact_id && <Link href="/contacts" className="inline-flex h-9 items-center gap-1 rounded-md border border-border px-3 text-sm font-medium hover:bg-muted"><ExternalLink className="h-4 w-4" /> Contacts</Link>}
            {open.phone && <Link href="/inbox" className="inline-flex h-9 items-center rounded-md border border-border px-3 text-sm font-medium hover:bg-muted">Inbox</Link>}
            <Button onClick={() => setOpen(null)}>Close</Button>
          </>}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5 text-sm">
            {([["Phone", open.phone ? `+${open.phone}` : null], ["Email", open.email], ["City", open.city], ["Campaign", open.campaign],
               ["Form", open.form_name], ["Ad", open.ad_name], ["Message", open.message]] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>
            ))}
          </dl>
          {Object.keys(open.fields || {}).length > 0 && (
            <details className="mt-4 rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium">All fields received</summary>
              <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-xs">
                {Object.entries(open.fields).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="break-all text-muted-foreground">{k}</dt><dd className="break-words">{String(v)}</dd></div>
                ))}
              </dl>
            </details>
          )}
        </Modal>
      )}
    </section>
  );
}

/* ── Modal shell (wider than the shared Dialog) ─────────────────── */

function Modal({ title, subtitle, badge, children, footer, onClose }: {
  title: string; subtitle?: string; badge?: string; children: React.ReactNode; footer: React.ReactNode; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-card shadow-2xl sm:rounded-2xl">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          {badge && <PlatformBadge platform={badge} />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold">{title}</h2>
            {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}
