"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { addDays, addHours, format, nextMonday, setHours, setMinutes, startOfTomorrow } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Bot,
  CheckCircle2,
  ChevronDown,
  Clock,
  Flag,
  Hand,
  Loader2,
  MoreVertical,
  PanelRight,
  RotateCcw,
  Search,
  Star,
  UserCheck,
  UserMinus,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ConversationEvent, ConversationResponse, InboxAgent, MessageResponse, Priority, QuickReply } from "@/types/inbox";

import { Composer } from "./composer";
import type { SendPayload } from "./composer-dialogs";
import { agentName, dayLabel, describeEvent, displayName, formatPhone, PRIORITIES, priorityMeta, windowState } from "./inbox-utils";
import { MessageItem } from "./message-item";
import { Avatar, Field, inputCls, MenuItem, Modal, Popover } from "./primitives";

type Item = { kind: "msg"; at: string; m: MessageResponse } | { kind: "event"; at: string; e: ConversationEvent };

export function ChatPanel({
  conv,
  messages,
  events,
  loading,
  hasMore,
  loadingOlder,
  onLoadOlder,
  agents,
  meId,
  canWrite,
  quickReplies,
  categories,
  translations,
  onBack,
  onToggleContact,
  contactOpen,
  onUpdate,
  onSend,
  onNote,
  onReact,
  onRetry,
  onTranslate,
  onTranscribe,
  onBlock,
  onToast,
  onEditQuickReplies,
}: {
  conv: ConversationResponse;
  messages: MessageResponse[];
  events: ConversationEvent[];
  loading: boolean;
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  agents: InboxAgent[];
  meId?: string;
  canWrite: boolean;
  quickReplies: QuickReply[];
  categories: string[];
  translations: Record<string, string>;
  onBack: () => void;
  onToggleContact: () => void;
  contactOpen: boolean;
  onUpdate: (patch: Record<string, unknown>, okText?: string) => Promise<boolean>;
  onSend: (p: SendPayload & { reply_to_message_id?: string }) => Promise<boolean>;
  onNote: (text: string, mentions: string[]) => Promise<boolean>;
  onReact: (m: MessageResponse, emoji: string) => void;
  onRetry: (m: MessageResponse) => void;
  onTranslate: (m: MessageResponse) => void;
  onTranscribe: (m: MessageResponse) => void;
  onBlock: (blocked: boolean) => void;
  onToast: (t: string, tone?: "success" | "error" | "info") => void;
  onEditQuickReplies: () => void;
}) {
  const [menu, setMenu] = useState<null | "assign" | "priority" | "snooze" | "more">(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [snoozeCustom, setSnoozeCustom] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageResponse | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width < 540));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [msgSearch, setMsgSearch] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const prevHeight = useRef(0);
  const win = windowState(conv);
  const pr = priorityMeta(conv.priority);
  const closed = conv.status === "resolved";
  const snoozed = conv.snoozed_until && new Date(conv.snoozed_until) > new Date();
  const name = displayName(conv.contact);

  useEffect(() => {
    setReplyTo(null);
    setSearchOpen(false);
    setMsgSearch("");
    stickToBottom.current = true;
  }, [conv.id]);

  const byWamid = useMemo(() => {
    const m = new Map<string, MessageResponse>();
    messages.forEach((x) => x.wamid && m.set(x.wamid, x));
    return m;
  }, [messages]);

  const items: Item[] = useMemo(() => {
    const oldest = messages[0]?.created_at;
    const evs = events.filter((e) => !hasMore || !oldest || e.created_at >= oldest);
    return [
      ...messages.map((m) => ({ kind: "msg" as const, at: m.created_at, m })),
      ...evs.map((e) => ({ kind: "event" as const, at: e.created_at, e })),
    ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }, [messages, events, hasMore]);

  // keep scrolled to bottom on new messages, keep position when older load
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevHeight.current && el.scrollTop < 50 && !stickToBottom.current) {
      el.scrollTop = el.scrollHeight - prevHeight.current;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevHeight.current = el.scrollHeight;
  }, [items.length, loading]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 40 && hasMore && !loadingOlder) {
      prevHeight.current = el.scrollHeight;
      onLoadOlder();
    }
  };

  const snoozeOptions = useMemo(() => {
    const now = new Date();
    const at9 = (d: Date) => setMinutes(setHours(d, 9), 0);
    return [
      { label: "In 1 hour", at: addHours(now, 1) },
      { label: "In 3 hours", at: addHours(now, 3) },
      { label: "Tomorrow, 9:00", at: at9(startOfTomorrow()) },
      { label: "In 3 days, 9:00", at: at9(addDays(now, 3)) },
      { label: "Next Monday, 9:00", at: at9(nextMonday(now)) },
    ];
  }, [menu]); // eslint-disable-line react-hooks/exhaustive-deps

  const assignee = conv.assigned_agent_id;
  const searchCount = msgSearch ? messages.filter((m) => (m.content || "").toLowerCase().includes(msgSearch.toLowerCase())).length : 0;

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-[#f2f4f1]">
      {/* Header */}
      <header ref={headerRef} className="flex flex-shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-2.5 sm:px-4">
        <button onClick={onBack} className="rounded-lg p-2 text-slate-500 hover:bg-muted lg:hidden" aria-label="Back to conversations">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button onClick={onToggleContact} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <Avatar name={conv.contact.name} phone={conv.contact.phone} />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[15px] font-semibold">{name}</span>
              {conv.is_starred && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-amber-400 text-amber-400" />}
            </span>
            <span className="flex min-w-0 items-center gap-x-2 overflow-hidden whitespace-nowrap text-xs text-muted-foreground">
              <span className={cn("hidden min-w-0 truncate", !compact && "sm:inline")}>{formatPhone(conv.contact.phone)}</span>
              <span className={cn("inline-flex flex-shrink-0 items-center gap-1 font-medium", win.open ? "text-emerald-700" : "text-amber-700")} title="WhatsApp 24-hour customer-service window">
                <span className={cn("h-1.5 w-1.5 rounded-full", win.open ? "bg-emerald-500" : "bg-amber-500")} />
                {win.open ? (compact ? win.label : `Reply window · ${win.label}`) : "Window closed"}
              </span>
            </span>
          </span>
        </button>

        <div className="flex flex-shrink-0 items-center gap-1">
          <button onClick={() => setSearchOpen((v) => !v)} className={cn("hidden rounded-lg p-2 text-slate-500 hover:bg-muted", !compact && "sm:block", searchOpen && "bg-muted")} aria-label="Search in conversation" title="Search in conversation">
            <Search className="h-[18px] w-[18px]" />
          </button>
          {canWrite && (
            <>
              {/* Assign */}
              <div className="relative">
                <button
                  onClick={() => setMenu(menu === "assign" ? null : "assign")}
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition",
                    assignee ? "border border-border text-slate-700 hover:bg-muted" : "bg-brand text-white shadow-sm shadow-brand/30 hover:bg-brand-dark"
                  )}
                  title={assignee ? `Assigned to ${agentName(agents, assignee, meId)}` : "Assign this conversation"}
                >
                  {assignee ? <Avatar name={agentName(agents, assignee)} size="xs" /> : <UserCheck className="h-4 w-4" />}
                  <span className={cn("hidden max-w-[110px] truncate", !compact && "sm:inline")}>{assignee ? agentName(agents, assignee, meId) : "Assign"}</span>
                  <ChevronDown className={cn("h-3.5 w-3.5", assignee ? "text-slate-400" : "text-white/80")} />
                </button>
                <Popover open={menu === "assign"} onClose={() => setMenu(null)} align="right" className="max-h-80 w-64 overflow-y-auto">
                  {meId && assignee !== meId && (
                    <MenuItem icon={UserCheck} onClick={() => { setMenu(null); onUpdate({ assigned_agent_id: meId, handling: "intervened" }, "Assigned to you"); }}>
                      Assign to me
                    </MenuItem>
                  )}
                  {assignee && (
                    <MenuItem icon={UserMinus} onClick={() => { setMenu(null); onUpdate({ assigned_agent_id: null }, "Unassigned"); }}>Unassign</MenuItem>
                  )}
                  <p className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Team</p>
                  {agents.map((a) => (
                    <button
                      key={a.user_id}
                      onClick={() => { setMenu(null); onUpdate({ assigned_agent_id: a.user_id, handling: "intervened" }, `Assigned to ${a.full_name}`); }}
                      className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted", assignee === a.user_id && "bg-brand-50")}
                    >
                      <Avatar name={a.full_name} size="xs" online={a.is_online} />
                      <span className="min-w-0 flex-1 truncate">{a.full_name}{a.user_id === meId ? " (you)" : ""}</span>
                      <span className="text-xs text-muted-foreground" title="Open conversations assigned">{a.open_conversations_assigned}</span>
                    </button>
                  ))}
                </Popover>
              </div>

              {/* Priority */}
              <div className={cn("relative hidden", !compact && "sm:block")}>
                <button onClick={() => setMenu(menu === "priority" ? null : "priority")} className="rounded-lg p-2 hover:bg-muted" title={`Priority: ${pr.label}`} aria-label="Priority">
                  <Flag className={cn("h-[18px] w-[18px]", conv.priority && conv.priority !== "none" ? pr.text : "text-slate-500")} />
                </button>
                <Popover open={menu === "priority"} onClose={() => setMenu(null)} align="right" className="w-48">
                  {PRIORITIES.map((p) => (
                    <button key={p.id} onClick={() => { setMenu(null); onUpdate({ priority: p.id as Priority }); }} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-muted", conv.priority === p.id && "bg-brand-50 font-medium")}>
                      <span className={cn("h-2.5 w-2.5 rounded-full", p.dot)} /> {p.label}
                    </button>
                  ))}
                </Popover>
              </div>

              {/* Snooze */}
              {!closed && (
                <div className={cn("relative hidden", !compact && "sm:block")}>
                  <button onClick={() => setMenu(menu === "snooze" ? null : "snooze")} className={cn("rounded-lg p-2 hover:bg-muted", snoozed ? "text-violet-600" : "text-slate-500")} title="Snooze / follow-up" aria-label="Snooze">
                    <Clock className="h-[18px] w-[18px]" />
                  </button>
                  <Popover open={menu === "snooze"} onClose={() => setMenu(null)} align="right" className="w-60">
                    <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Snooze until — it returns automatically</p>
                    {snoozeOptions.map((o) => (
                      <MenuItem key={o.label} onClick={() => { setMenu(null); onUpdate({ snoozed_until: o.at.toISOString() }, `Snoozed until ${format(o.at, "d MMM, HH:mm")}`); }} hint={format(o.at, "EEE HH:mm")}>
                        {o.label}
                      </MenuItem>
                    ))}
                    <MenuItem onClick={() => { setMenu(null); setSnoozeCustom(true); }}>Pick date &amp; time / follow-up note…</MenuItem>
                    {snoozed && <MenuItem danger onClick={() => { setMenu(null); onUpdate({ snoozed_until: null }, "Snooze cancelled"); }}>Cancel snooze</MenuItem>}
                  </Popover>
                </div>
              )}

              {closed ? (
                <Button size="sm" variant="outline" onClick={() => onUpdate({ status: "open" }, "Conversation reopened")} className="h-9" aria-label="Reopen" title="Reopen conversation">
                  <RotateCcw className="h-4 w-4" /> <span className={cn("hidden", !compact && "sm:inline")}>Reopen</span>
                </Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setCloseOpen(true)} className="h-9 rounded-full border-brand/40 text-brand-dark hover:bg-brand-50" aria-label="Close" title="Close conversation">
                  <CheckCircle2 className="h-4 w-4" /> <span className={cn("hidden", !compact && "sm:inline")}>Close</span>
                </Button>
              )}

              <div className="relative">
                <button onClick={() => setMenu(menu === "more" ? null : "more")} className="rounded-lg p-2 text-slate-500 hover:bg-muted" aria-label="More actions">
                  <MoreVertical className="h-[18px] w-[18px]" />
                </button>
                <Popover open={menu === "more"} onClose={() => setMenu(null)} align="right" className="w-60">
                  <MenuItem icon={Star} onClick={() => { setMenu(null); onUpdate({ is_starred: !conv.is_starred }); }}>{conv.is_starred ? "Remove star" : "Star conversation"}</MenuItem>
                  <div className={compact ? "" : "sm:hidden"}>
                    <MenuItem icon={Flag} onClick={() => setMenu("priority")}>Priority…</MenuItem>
                    {!closed && <MenuItem icon={Clock} onClick={() => { setMenu(null); setSnoozeCustom(true); }}>Snooze…</MenuItem>}
                  </div>
                  <div className={compact ? "" : "sm:hidden"}>
                    <MenuItem icon={Search} onClick={() => { setMenu(null); setSearchOpen(true); }}>Search messages</MenuItem>
                  </div>
                  {conv.handling === "bot" ? (
                    <MenuItem icon={Hand} onClick={() => { setMenu(null); onUpdate({ handling: "intervened", ...(assignee ? {} : { assigned_agent_id: meId }) }, "You took over — the bot will stay quiet"); }}>Take over from bot</MenuItem>
                  ) : (
                    <MenuItem icon={Bot} onClick={() => { setMenu(null); onUpdate({ handling: "bot" }, "Handed back to the bot / AI"); }}>Hand back to bot / AI</MenuItem>
                  )}
                  <MenuItem icon={conv.is_archived ? ArchiveRestore : Archive} onClick={() => { setMenu(null); onUpdate({ is_archived: !conv.is_archived }, conv.is_archived ? "Moved back to inbox" : "Archived"); }}>
                    {conv.is_archived ? "Unarchive" : "Archive"}
                  </MenuItem>
                  <MenuItem icon={Ban} danger={!conv.contact.is_blocked} onClick={() => { setMenu(null); onBlock(!conv.contact.is_blocked); }}>
                    {conv.contact.is_blocked ? "Unblock contact" : "Block / mark as spam"}
                  </MenuItem>
                </Popover>
              </div>
            </>
          )}
          <button onClick={onToggleContact} className={cn("hidden rounded-lg p-2 text-slate-500 hover:bg-muted md:block", contactOpen && "bg-muted text-slate-800")} aria-label="Contact details" title="Contact details">
            <PanelRight className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-border bg-card px-4 py-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input autoFocus value={msgSearch} onChange={(e) => setMsgSearch(e.target.value)} placeholder="Search in this conversation" className="h-8 flex-1 bg-transparent text-sm outline-none" />
          {msgSearch && <span className="text-xs text-muted-foreground">{searchCount} match{searchCount === 1 ? "" : "es"}{hasMore ? " (loaded messages)" : ""}</span>}
          <button onClick={() => { setSearchOpen(false); setMsgSearch(""); }} className="rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Close search"><X className="h-4 w-4" /></button>
        </div>
      )}

      {/* Status banners */}
      {conv.handling === "bot" && !closed && canWrite && (
        <Banner tone="sky" icon={Bot} text="The bot / AI is replying to this customer." action={{ label: "Take over", onClick: () => onUpdate({ handling: "intervened", ...(assignee ? {} : { assigned_agent_id: meId }) }, "You took over — the bot will stay quiet") }} />
      )}
      {conv.handling === "requested" && !closed && canWrite && (
        <Banner tone="orange" icon={Hand} text="The bot handed this customer to a human." action={{ label: "Assign to me", onClick: () => onUpdate({ assigned_agent_id: meId, handling: "intervened" }, "Assigned to you") }} />
      )}
      {assignee && meId && assignee !== meId && !closed && canWrite && (
        <Banner tone="slate" icon={UserCheck} text={`${agentName(agents, assignee)} owns this conversation — coordinate before replying.`} />
      )}
      {snoozed && <Banner tone="violet" icon={Clock} text={`Snoozed until ${format(new Date(conv.snoozed_until!), "EEE d MMM, HH:mm")}${conv.snooze_note ? ` — ${conv.snooze_note}` : ""}. A customer reply wakes it up.`} />}
      {closed && (
        <Banner tone="emerald" icon={CheckCircle2} text={`Closed${conv.resolved_at ? ` ${format(new Date(conv.resolved_at), "d MMM, HH:mm")}` : ""}${conv.resolution_category ? ` · ${conv.resolution_category}` : ""}${conv.closing_note ? ` — “${conv.closing_note}”` : ""}`} />
      )}

      {/* Thread */}
      <div ref={scrollRef} onScroll={onScroll} className="chat-wallpaper min-h-0 flex-1 overflow-y-auto py-3">
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading messages…</div>
        ) : (
          <>
            {hasMore && (
              <div className="flex justify-center py-2">
                <button onClick={onLoadOlder} disabled={loadingOlder} className="flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm ring-1 ring-border hover:bg-slate-50">
                  {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />} Load earlier messages
                </button>
              </div>
            )}
            {items.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No messages yet.</p>}
            {items.map((it, i) => {
              const prev = items[i - 1];
              const newDay = !prev || new Date(prev.at).toDateString() !== new Date(it.at).toDateString();
              return (
                <Fragment key={it.kind === "msg" ? it.m.id : it.e.id}>
                  {newDay && (
                    <div className="my-3 flex justify-center">
                      <span className="rounded-full bg-brand-50 px-3 py-1 text-[11px] font-semibold text-brand-dark shadow-sm ring-1 ring-brand-100">{dayLabel(it.at)}</span>
                    </div>
                  )}
                  {it.kind === "event" ? (
                    <div className="my-1.5 flex justify-center px-4">
                      <span className="rounded-full bg-slate-200/60 px-3 py-0.5 text-center text-[11px] text-slate-600">
                        {describeEvent(it.e, agents, meId)} · {format(new Date(it.at), "HH:mm")}
                      </span>
                    </div>
                  ) : (
                    <div className={cn(it.m.payload && (it.m.payload as { reactions?: object }).reactions ? "mb-3" : "")}>
                      <MessageItem
                        msg={it.m}
                        conversationId={conv.id}
                        agents={agents}
                        meId={meId}
                        quoted={it.m.replied_to_wamid ? byWamid.get(it.m.replied_to_wamid) ?? null : undefined}
                        translation={translations[it.m.id]}
                        highlight={msgSearch || undefined}
                        onReply={setReplyTo}
                        onReact={onReact}
                        onRetry={onRetry}
                        onTranslate={onTranslate}
                        onTranscribe={onTranscribe}
                        onCopy={(t) => { navigator.clipboard?.writeText(t); onToast("Copied", "info"); }}
                        canWrite={canWrite}
                      />
                    </div>
                  )}
                </Fragment>
              );
            })}
          </>
        )}
      </div>

      {canWrite ? (
        <Composer
          conversationId={conv.id}
          contactName={name}
          windowOpen={win.open}
          blocked={!!conv.contact.is_blocked}
          agents={agents}
          meId={meId}
          quickReplies={quickReplies}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSend={async (p) => {
            stickToBottom.current = true;
            return onSend(p);
          }}
          onNote={async (t, m) => {
            stickToBottom.current = true;
            return onNote(t, m);
          }}
          onToast={onToast}
          onEditQuickReplies={onEditQuickReplies}
        />
      ) : (
        <div className="border-t border-border bg-card p-3 text-center text-sm text-muted-foreground">You have read-only access to conversations.</div>
      )}

      <CloseDialog open={closeOpen} onClose={() => setCloseOpen(false)} categories={categories} onConfirm={async (category, note) => {
        const ok = await onUpdate({ status: "resolved", resolution_category: category || null, closing_note: note || null }, "Conversation closed");
        if (ok) setCloseOpen(false);
      }} />
      <SnoozeDialog open={snoozeCustom} onClose={() => setSnoozeCustom(false)} onConfirm={async (at, note) => {
        const ok = await onUpdate({ snoozed_until: at.toISOString(), snooze_note: note || null }, `Snoozed until ${format(at, "d MMM, HH:mm")}`);
        if (ok) setSnoozeCustom(false);
      }} />
    </section>
  );
}

function Banner({ tone, icon: Icon, text, action }: { tone: "sky" | "orange" | "slate" | "violet" | "emerald"; icon: React.ComponentType<{ className?: string }>; text: string; action?: { label: string; onClick: () => void } }) {
  const t = {
    sky: "bg-sky-50 text-sky-800 border-sky-100",
    orange: "bg-orange-50 text-orange-800 border-orange-100",
    slate: "bg-slate-50 text-slate-700 border-slate-200",
    violet: "bg-violet-50 text-violet-800 border-violet-100",
    emerald: "bg-emerald-50 text-emerald-800 border-emerald-100",
  }[tone];
  return (
    <div className={cn("flex flex-shrink-0 items-center gap-2 border-b px-4 py-2 text-sm", t)}>
      <Icon className="h-4 w-4 flex-shrink-0" />
      <span className="min-w-0 flex-1">{text}</span>
      {action && (
        <button onClick={action.onClick} className="flex-shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold shadow-sm ring-1 ring-black/5 hover:bg-white/80">
          {action.label}
        </button>
      )}
    </div>
  );
}

function CloseDialog({ open, onClose, categories, onConfirm }: { open: boolean; onClose: () => void; categories: string[]; onConfirm: (category: string, note: string) => Promise<void> }) {
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setCategory("");
      setNote("");
    }
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Close conversation"
      description="It moves to Closed. A new customer message starts a fresh conversation."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={async () => { setBusy(true); await onConfirm(category, note.trim()); setBusy(false); }}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Close conversation
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Resolution">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button key={c} onClick={() => setCategory(category === c ? "" : c)} className={cn("rounded-full border px-3 py-1 text-sm transition", category === c ? "border-brand bg-brand-50 font-medium text-brand-dark" : "border-border hover:bg-muted")}>
                {c}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Closing summary (optional)">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={3} className={cn(inputCls, "h-auto py-2")} placeholder="What was resolved?" />
        </Field>
      </div>
    </Modal>
  );
}

function SnoozeDialog({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: (at: Date, note: string) => Promise<void> }) {
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setValue(format(addHours(new Date(), 2), "yyyy-MM-dd'T'HH:mm"));
      setNote("");
    }
  }, [open]);
  const at = value ? new Date(value) : null;
  const valid = at && at.getTime() > Date.now();
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Snooze / follow-up"
      description="The conversation is hidden until then, and comes back to the inbox automatically — or earlier if the customer replies."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || busy} onClick={async () => { if (!at) return; setBusy(true); await onConfirm(at, note.trim()); setBusy(false); }}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Snooze
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Until"><input type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} className={inputCls} /></Field>
        {!valid && value && <p className="text-xs text-red-600">Pick a time in the future.</p>}
        <Field label="Follow-up reminder (optional)"><input value={note} maxLength={255} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="e.g. Send the revised quotation" /></Field>
      </div>
    </Modal>
  );
}
