"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import {
  Ban,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  Users,
  X,
} from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ContactResponse, TagResponse } from "@/types/contacts";
import type { AiInsights, ConversationEvent, ConversationListResponse, ConversationResponse, InboxAgent } from "@/types/inbox";

import { agentName, describeEvent, formatPhone, LIFECYCLE, listTime, shortDuration } from "./inbox-utils";
import { Avatar, inputCls } from "./primitives";

export function ContactPanel({
  conv,
  agents,
  meId,
  events,
  canWrite,
  onClose,
  onOpenConversation,
  onContactChanged,
  onUpdate,
  onToast,
  className,
}: {
  conv: ConversationResponse;
  agents: InboxAgent[];
  meId?: string;
  events: ConversationEvent[];
  canWrite: boolean;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
  onContactChanged: (c: ContactResponse) => void;
  onUpdate: (patch: Record<string, unknown>, okText?: string) => Promise<boolean>;
  onToast: (t: string, tone?: "success" | "error" | "info") => void;
  className?: string;
}) {
  const [tab, setTab] = useState<"details" | "ai" | "activity">("details");
  const [contact, setContact] = useState<ContactResponse | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const contactId = conv.contact.id;

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      const { data } = await api.get<ContactResponse>(`/contacts/${contactId}`);
      setContact(data);
    } catch (e) {
      setLoadErr(getErrorMessage(e, "Could not load contact"));
    }
  }, [contactId]);

  useEffect(() => {
    setContact(null);
    load();
  }, [load]);

  const patch = async (body: Record<string, unknown>, okText = "Contact updated") => {
    try {
      const { data } = await api.patch<ContactResponse>(`/contacts/${contactId}`, body);
      setContact(data);
      onContactChanged(data);
      onToast(okText);
      return true;
    } catch (e) {
      onToast(getErrorMessage(e, "Update failed"), "error");
      return false;
    }
  };

  return (
    <aside className={cn("flex w-full flex-col border-l border-border bg-card sm:w-[340px]", className)}>
      <div className="flex flex-shrink-0 items-center border-b border-border pl-2 pr-1.5">
        {(["details", "ai", "activity"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-2.5 py-3 text-[13px] font-semibold transition",
              tab === t ? "border-brand text-brand-dark" : "border-transparent text-slate-500 hover:text-foreground"
            )}
          >
            {t === "details" ? "Contact Details" : t === "ai" ? "AI" : "Activity"}
          </button>
        ))}
        <button onClick={onClose} className="ml-auto rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close contact panel"><X className="h-4 w-4" /></button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "details" &&
          (loadErr ? (
            <div className="p-4 text-sm text-red-600">{loadErr} <button onClick={load} className="font-semibold underline">Retry</button></div>
          ) : !contact ? (
            <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
          ) : (
            <Details contact={contact} conv={conv} phone={conv.contact.phone} agents={agents} meId={meId} canWrite={canWrite} onPatch={patch} onUpdate={onUpdate} onContactChanged={(c) => { setContact(c); onContactChanged(c); }} onToast={onToast} />
          ))}
        {tab === "ai" && <Insights conversationId={conv.id} onToast={onToast} onApplyStage={canWrite ? (stage) => patch({ status: stage }, "Lead stage updated") : undefined} />}
        {tab === "activity" && <Activity conv={conv} agents={agents} meId={meId} events={events} onOpenConversation={onOpenConversation} />}
      </div>
    </aside>
  );
}

function EditableRow({ icon: Icon, label, value, placeholder, onSave, canWrite, type = "text" }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string | null | undefined; placeholder: string; onSave: (v: string) => Promise<boolean>; canWrite: boolean; type?: string }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(value ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(value ?? ""), [value]);
  const save = async () => {
    if (v.trim() === (value ?? "")) return setEditing(false);
    setBusy(true);
    const ok = await onSave(v.trim());
    setBusy(false);
    if (ok) setEditing(false);
  };
  return (
    <div className="group flex items-start gap-3 py-2">
      <Icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
        {editing ? (
          <div className="mt-1 flex gap-1">
            <input autoFocus type={type} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }} className={cn(inputCls, "h-8")} placeholder={placeholder} />
            <button onClick={save} disabled={busy} className="rounded-lg bg-brand px-2 text-white hover:bg-brand-dark" aria-label="Save">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}</button>
          </div>
        ) : (
          <button disabled={!canWrite} onClick={() => setEditing(true)} className="flex w-full items-center gap-1 text-left text-sm disabled:cursor-default">
            <span className={cn("truncate", !value && "text-muted-foreground")}>{value || placeholder}</span>
            {canWrite && <Pencil className="h-3 w-3 flex-shrink-0 text-slate-300 opacity-0 group-hover:opacity-100" />}
          </button>
        )}
      </div>
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="border-b border-border px-4 py-3">
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</p>
        {action}
      </div>
      {children}
    </div>
  );
}

function Details({ contact, conv, phone, agents, meId, canWrite, onPatch, onUpdate, onContactChanged, onToast }: {
  contact: ContactResponse;
  phone: string;
  conv: ConversationResponse;
  agents: InboxAgent[];
  meId?: string;
  canWrite: boolean;
  onPatch: (b: Record<string, unknown>, ok?: string) => Promise<boolean>;
  onUpdate: (patch: Record<string, unknown>, okText?: string) => Promise<boolean>;
  onContactChanged: (c: ContactResponse) => void;
  onToast: (t: string, tone?: "success" | "error" | "info") => void;
}) {
  const [allTags, setAllTags] = useState<TagResponse[] | null>(null);
  const [tagOpen, setTagOpen] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [fieldVal, setFieldVal] = useState("");
  const attrs = contact.attributes ?? {};
  const stage = LIFECYCLE.find((l) => l.id === contact.status);
  const collaborators = conv.collaborator_ids ?? [];

  const openTags = async () => {
    setTagOpen((v) => !v);
    if (!allTags) {
      try {
        const { data } = await api.get<TagResponse[]>("/tags");
        setAllTags(data);
      } catch { setAllTags([]); }
    }
  };
  const addTag = async (id: string) => {
    try {
      const { data } = await api.post<ContactResponse>(`/contacts/${contact.id}/tags`, { tag_ids: [id] });
      onContactChanged(data);
    } catch (e) { onToast(getErrorMessage(e, "Could not add tag"), "error"); }
  };
  const removeTag = async (id: string) => {
    try {
      const { data } = await api.delete<ContactResponse>(`/contacts/${contact.id}/tags/${id}`);
      onContactChanged(data);
    } catch (e) { onToast(getErrorMessage(e, "Could not remove tag"), "error"); }
  };
  const createTag = async () => {
    const name = newTag.trim();
    if (!name) return;
    try {
      const { data } = await api.post<TagResponse>("/tags", { name, color: null });
      setAllTags((t) => [...(t ?? []), data]);
      setNewTag("");
      await addTag(data.id);
    } catch (e) { onToast(getErrorMessage(e, "Could not create tag"), "error"); }
  };

  return (
    <>
      <div className="flex flex-col items-center border-b border-border px-4 pb-4 pt-5 text-center">
        <Avatar name={contact.name} phone={phone} size="lg" className="ring-4 ring-brand-50 rounded-full" />
        <p className="mt-2.5 max-w-full truncate text-base font-semibold">{contact.name || formatPhone(phone)}</p>
        <p className="text-sm text-muted-foreground">{formatPhone(phone)}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-1.5">
          {stage && <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-dark ring-1 ring-brand-100">{stage.label}</span>}
          {!contact.opted_in && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-100">Opted out</span>}
          {contact.is_blocked && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-100">Blocked</span>}
        </div>
        <button
          onClick={() => { navigator.clipboard?.writeText(phone.startsWith("+") ? phone : `+${phone}`); onToast("Number copied", "info"); }}
          className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-muted"
        >
          <Copy className="h-3.5 w-3.5" /> Copy number
        </button>
      </div>

      <Section title="Tags" action={canWrite && <button onClick={openTags} className="flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold text-brand-dark hover:bg-brand-50"><Plus className="h-3 w-3" /> Add Tag</button>}>
        <div className="flex flex-wrap gap-1.5">
          {contact.tags.length === 0 && <span className="text-xs text-muted-foreground">No tags</span>}
          {contact.tags.map((t) => (
            <span key={t.id} className="group inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium" style={{ backgroundColor: (t.color || "#08A66A") + "1a", color: t.color || "#047857" }}>
              {t.name}
              {canWrite && <button onClick={() => removeTag(t.id)} className="opacity-50 hover:opacity-100" aria-label={`Remove ${t.name}`}><X className="h-3 w-3" /></button>}
            </span>
          ))}
        </div>
        {tagOpen && (
          <div className="mt-2 rounded-lg border border-border bg-slate-50 p-2">
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {allTags === null ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : allTags.filter((t) => !contact.tags.some((x) => x.id === t.id)).map((t) => (
                <button key={t.id} onClick={() => addTag(t.id)} className="rounded-full border border-border bg-card px-2 py-0.5 text-xs hover:border-brand hover:text-brand-dark">+ {t.name}</button>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input value={newTag} onChange={(e) => setNewTag(e.target.value)} onKeyDown={(e) => e.key === "Enter" && createTag()} className={cn(inputCls, "h-8")} placeholder="New tag" />
              <button onClick={createTag} disabled={!newTag.trim()} className="rounded-lg bg-brand px-2.5 text-xs font-semibold text-white disabled:opacity-40">Add</button>
            </div>
          </div>
        )}
      </Section>

      <Section title="Lead stage">
        <div className="relative">
          <select
            value={contact.status ?? ""}
            disabled={!canWrite}
            onChange={(e) => e.target.value && e.target.value !== contact.status && onPatch({ status: e.target.value }, "Lead stage updated")}
            className={cn(inputCls, "appearance-none pr-8 font-semibold text-brand-dark")}
            aria-label="Lead stage"
          >
            {!stage && <option value="">Choose a stage</option>}
            {LIFECYCLE.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        </div>
      </Section>

      <Section title="Contact info">
        <EditableRow icon={Users} label="Name" value={contact.name} placeholder="Add name" canWrite={canWrite} onSave={(v) => onPatch({ name: v })} />
        <div className="flex items-start gap-3 py-2">
          <Phone className="mt-0.5 h-4 w-4 flex-shrink-0 text-slate-400" />
          <div><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><p className="text-sm">{formatPhone(contact.phone)}</p></div>
        </div>
        <EditableRow icon={Mail} label="Email" type="email" value={contact.email} placeholder="Add email" canWrite={canWrite} onSave={(v) => onPatch({ email: v })} />
        <EditableRow icon={MapPin} label="City" value={contact.city} placeholder="Add city" canWrite={canWrite} onSave={(v) => onPatch({ city: v })} />
        <EditableRow icon={Building2} label="Company" value={attrs.Company} placeholder="Add company" canWrite={canWrite} onSave={(v) => onPatch({ attributes: { Company: v || null } })} />
      </Section>

      <FollowUp conv={conv} canWrite={canWrite} onUpdate={onUpdate} />

      <Section title="Custom fields">
        {Object.entries(attrs).filter(([k]) => k !== "Company").length === 0 && <p className="text-xs text-muted-foreground">No custom fields yet.</p>}
        <div className="space-y-1">
          {Object.entries(attrs).filter(([k]) => k !== "Company").map(([k, v]) => (
            <div key={k} className="group flex items-center gap-2 text-sm">
              <span className="w-28 flex-shrink-0 truncate text-muted-foreground" title={k}>{k}</span>
              <span className="min-w-0 flex-1 truncate" title={v}>{v}</span>
              {canWrite && <button onClick={() => onPatch({ attributes: { [k]: null } }, "Field removed")} className="text-slate-300 opacity-0 hover:text-red-600 group-hover:opacity-100" aria-label={`Remove ${k}`}><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
        {canWrite && (
          <div className="mt-2 flex gap-1.5">
            <input value={fieldKey} onChange={(e) => setFieldKey(e.target.value)} className={cn(inputCls, "h-8 w-28")} placeholder="Field" maxLength={64} />
            <input value={fieldVal} onChange={(e) => setFieldVal(e.target.value)} onKeyDown={async (e) => { if (e.key === "Enter" && fieldKey.trim() && fieldVal.trim() && (await onPatch({ attributes: { [fieldKey.trim()]: fieldVal.trim() } }, "Field saved"))) { setFieldKey(""); setFieldVal(""); } }} className={cn(inputCls, "h-8")} placeholder="Value" maxLength={500} />
            <button disabled={!fieldKey.trim() || !fieldVal.trim()} onClick={async () => { if (await onPatch({ attributes: { [fieldKey.trim()]: fieldVal.trim() } }, "Field saved")) { setFieldKey(""); setFieldVal(""); } }} className="rounded-lg bg-brand px-2 text-white disabled:opacity-40" aria-label="Add field"><Plus className="h-4 w-4" /></button>
          </div>
        )}
      </Section>

      <Section title="Collaborators">
        <p className="mb-1.5 text-xs text-muted-foreground">Teammates who follow this chat (it shows in their “Mine”).</p>
        <div className="flex flex-wrap gap-1.5">
          {agents.filter((a) => a.user_id !== conv.assigned_agent_id).map((a) => {
            const on = collaborators.includes(a.user_id);
            return (
              <button key={a.user_id} disabled={!canWrite} onClick={() => onUpdate({ collaborator_ids: on ? collaborators.filter((x) => x !== a.user_id) : [...collaborators, a.user_id] }, on ? "Collaborator removed" : "Collaborator added")} className={cn("inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs transition", on ? "border-brand bg-brand-50 font-medium text-brand-dark" : "border-border text-slate-600 hover:bg-muted")}>
                <Avatar name={a.full_name} size="xs" /> {a.user_id === meId ? "You" : a.full_name.split(" ")[0]}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Messaging consent">
        <div className="flex items-center justify-between py-1">
          <div><p className="text-sm">Receives marketing / templates</p><p className="text-xs text-muted-foreground">{contact.opted_in ? "Opted in" : `Opted out${contact.opted_out_at ? ` ${format(new Date(contact.opted_out_at), "d MMM yyyy")}` : ""} — replied STOP or was opted out`}</p></div>
          <Switch size="sm" checked={contact.opted_in} disabled={!canWrite} onCheckedChange={(v) => onPatch({ opted_in: v }, v ? "Opted in" : "Opted out")} aria-label="Opt-in" />
        </div>
        <button disabled={!canWrite} onClick={() => onPatch({ is_blocked: !contact.is_blocked }, contact.is_blocked ? "Contact unblocked" : "Contact blocked")} className={cn("mt-2 flex items-center gap-1.5 text-sm font-medium", contact.is_blocked ? "text-brand-dark" : "text-red-600")}>
          <Ban className="h-4 w-4" /> {contact.is_blocked ? "Unblock contact" : "Block contact / spam"}
        </button>
      </Section>

      <Section title="Conversation">
        <dl className="space-y-1.5 text-sm">
          <Row k="Assigned to" v={agentName(agents, conv.assigned_agent_id, meId)} />
          <Row k="Started" v={format(new Date(conv.created_at), "d MMM yyyy, HH:mm")} />
          <Row k="First response" v={conv.first_response_at ? shortDuration((new Date(conv.first_response_at).getTime() - new Date(conv.created_at).getTime()) / 1000) : "No human reply yet"} />
          <Row k="Customer since" v={format(new Date(contact.created_at), "d MMM yyyy")} />
        </dl>
      </Section>
    </>
  );
}

function FollowUp({ conv, canWrite, onUpdate }: { conv: ConversationResponse; canWrite: boolean; onUpdate: (patch: Record<string, unknown>, okText?: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const at = conv.snoozed_until ? new Date(conv.snoozed_until) : null;
  const upcoming = at && at.getTime() > Date.now();
  const closed = conv.status === "resolved";

  const start = () => {
    const base = upcoming && at ? at : new Date(Date.now() + 24 * 3600 * 1000);
    setWhen(format(base, "yyyy-MM-dd'T'HH:mm"));
    setNote(conv.snooze_note ?? "");
    setEditing(true);
  };
  const save = async () => {
    const d = new Date(when);
    if (!when || d.getTime() <= Date.now()) return;
    setBusy(true);
    const ok = await onUpdate({ snoozed_until: d.toISOString(), snooze_note: note.trim() || null }, `Follow-up set for ${format(d, "d MMM, HH:mm")}`);
    setBusy(false);
    if (ok) setEditing(false);
  };
  const valid = !!when && new Date(when).getTime() > Date.now();

  return (
    <div className="border-b border-border px-4 py-3">
      <div className={cn("rounded-xl p-3", upcoming ? "bg-violet-50 ring-1 ring-violet-100" : "bg-slate-50 ring-1 ring-border")}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-slate-800">Next Follow-up</p>
          {canWrite && !closed && !editing && (
            <button onClick={start} className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700" aria-label="Edit follow-up"><Pencil className="h-3.5 w-3.5" /></button>
          )}
        </div>
        {editing ? (
          <div className="mt-2 space-y-2">
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={cn(inputCls, "h-8 bg-white")} aria-label="Follow-up time" />
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} className={cn(inputCls, "h-8 bg-white")} placeholder="Reminder note (optional)" />
            {!valid && when && <p className="text-xs text-red-600">Pick a time in the future.</p>}
            <div className="flex justify-end gap-1.5">
              <button onClick={() => setEditing(false)} className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-white">Cancel</button>
              <button onClick={save} disabled={!valid || busy} className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-40">
                {busy && <Loader2 className="h-3 w-3 animate-spin" />} Save
              </button>
            </div>
          </div>
        ) : upcoming && at ? (
          <>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-violet-800"><CalendarClock className="h-4 w-4" /> {format(at, "d MMM yyyy, h:mm a")}</p>
            {conv.snooze_note && <p className="mt-1 text-xs text-slate-600">{conv.snooze_note}</p>}
            {canWrite && (
              <button onClick={() => onUpdate({ snoozed_until: null, snooze_note: null }, "Follow-up cleared")} className="mt-1.5 text-xs font-semibold text-slate-500 hover:text-red-600">Clear</button>
            )}
          </>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">{closed ? "Reopen the chat to plan a follow-up." : "No follow-up planned. The chat hides until then and comes back on its own."}</p>
        )}
      </div>
      {canWrite && !closed && !editing && !upcoming && (
        <button onClick={start} className="mt-2.5 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-50 text-sm font-semibold text-brand-dark ring-1 ring-brand-100 transition hover:bg-brand-100">
          <CalendarClock className="h-4 w-4" /> Set follow-up
        </button>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="truncate text-right font-medium">{v}</dd>
    </div>
  );
}

const insightCache = new Map<string, AiInsights>();

function Insights({ conversationId, onToast, onApplyStage }: { conversationId: string; onToast: (t: string, tone?: "success" | "error" | "info") => void; onApplyStage?: (stage: string) => void }) {
  const [data, setData] = useState<AiInsights | null>(insightCache.get(conversationId) ?? null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setData(insightCache.get(conversationId) ?? null);
    setErr(null);
  }, [conversationId]);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      const { data } = await api.post<AiInsights>(`/conversations/${conversationId}/ai/insights`);
      insightCache.set(conversationId, data);
      setData(data);
    } catch (e) {
      const m = getErrorMessage(e, "AI analysis failed");
      setErr(m);
      onToast(m, "error");
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <div className="p-5 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand"><Sparkles className="h-5 w-5" /></span>
        <p className="mt-3 text-sm font-semibold">Summarise this conversation</p>
        <p className="mt-1 text-xs text-muted-foreground">DeenX AI reads the chat and gives a summary, intent, sentiment, a lead score and a suggested next step.</p>
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{err}</p>}
        <button onClick={run} disabled={busy} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Analyse with AI
        </button>
      </div>
    );
  const sentimentCls = data.sentiment === "positive" ? "bg-emerald-50 text-emerald-700" : data.sentiment === "negative" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600";
  const stage = LIFECYCLE.find((l) => l.id === data.lead_stage);
  return (
    <div className="space-y-4 p-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Summary</p>
        <p className="mt-1 text-sm leading-relaxed text-slate-700">{data.summary}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border p-2.5"><p className="text-[11px] text-muted-foreground">Intent</p><p className="text-sm font-semibold capitalize">{data.intent || "—"}</p></div>
        <div className="rounded-xl border border-border p-2.5"><p className="text-[11px] text-muted-foreground">Sentiment</p><span className={cn("mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-semibold capitalize", sentimentCls)}>{data.sentiment}</span></div>
      </div>
      <div className="rounded-xl border border-border p-3">
        <div className="flex items-center justify-between"><p className="text-[11px] text-muted-foreground">Lead score</p><p className="text-sm font-bold tabular-nums">{data.lead_score}/100</p></div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand transition-all" style={{ width: `${data.lead_score}%` }} /></div>
        {stage && onApplyStage && (
          <button onClick={() => onApplyStage(stage.id)} className="mt-2 text-xs font-semibold text-brand-dark hover:underline">Set lead stage to “{stage.label}”</button>
        )}
      </div>
      {data.key_points.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Key points</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-slate-700">{data.key_points.map((k, i) => <li key={i}>{k}</li>)}</ul>
        </div>
      )}
      {data.next_action && (
        <div className="rounded-xl bg-brand-50 p-3 text-sm text-brand-dark"><p className="text-[11px] font-semibold uppercase tracking-wider">Suggested next step</p><p className="mt-0.5">{data.next_action}</p></div>
      )}
      <button onClick={run} disabled={busy} className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-foreground">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh analysis
      </button>
      <p className="text-[11px] text-muted-foreground">AI output can be wrong — check before acting on it.</p>
    </div>
  );
}

function Activity({ conv, agents, meId, events, onOpenConversation }: { conv: ConversationResponse; agents: InboxAgent[]; meId?: string; events: ConversationEvent[]; onOpenConversation: (id: string) => void }) {
  const [prev, setPrev] = useState<ConversationResponse[] | null>(null);
  useEffect(() => {
    setPrev(null);
    api.get<ConversationListResponse>(`/conversations?contact_id=${conv.contact.id}&page_size=20`).then(({ data }) => setPrev(data.items)).catch(() => setPrev([]));
  }, [conv.contact.id]);
  return (
    <>
      <Section title="Conversations with this contact">
        {prev === null ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : (
          <div className="space-y-1">
            {prev.map((p) => (
              <button key={p.id} onClick={() => onOpenConversation(p.id)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted", p.id === conv.id && "bg-brand-50")}>
                <span className={cn("h-2 w-2 flex-shrink-0 rounded-full", p.status === "open" ? "bg-emerald-500" : "bg-slate-300")} />
                <span className="min-w-0 flex-1 truncate">{p.last_message_preview || "—"}</span>
                <span className="flex-shrink-0 text-xs text-muted-foreground">{listTime(p.last_message_at || p.created_at)}</span>
              </button>
            ))}
          </div>
        )}
      </Section>
      <Section title="Timeline & assignment history">
        {events.length === 0 ? <p className="text-xs text-muted-foreground">No activity recorded yet.</p> : (
          <ol className="relative space-y-3 border-l border-border pl-4">
            {[...events].reverse().map((e) => (
              <li key={e.id} className="text-sm">
                <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" />
                <p className="text-slate-700">{describeEvent(e, agents, meId)}</p>
                <p className="text-xs text-muted-foreground">{format(new Date(e.created_at), "d MMM yyyy, HH:mm")}</p>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}
