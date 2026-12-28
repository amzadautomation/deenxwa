"use client";

import { memo, useState } from "react";
import {
  Archive,
  Ban,
  Bookmark,
  Bot,
  CheckCircle2,
  Clock,
  Filter,
  Flag,
  Hand,
  Loader2,
  MailOpen,
  MessageSquareReply,
  MoreHorizontal,
  Search,
  Smartphone,
  Star,
  UserPlus,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { ConversationResponse, InboxAgent, InboxFilters, SavedView, TagBrief } from "@/types/inbox";

import { displayName, LIFECYCLE, listTime, priorityMeta, PRIORITIES, VIEWS, waitingMinutes } from "./inbox-utils";
import { Avatar, inputCls, MenuItem, Popover } from "./primitives";

const SORTS = [
  { id: "recent", label: "Newest activity" },
  { id: "oldest", label: "Oldest activity" },
  { id: "waiting", label: "Longest waiting" },
  { id: "priority", label: "Priority" },
] as const;

export function activeFilterCount(f: InboxFilters): number {
  return ["agent", "priority", "tag_id", "lifecycle", "handling", "date_from", "date_to"].filter(
    (k) => !!f[k as keyof InboxFilters]
  ).length;
}

export interface NumberStatus {
  phone: string | null;
  name: string | null;
  status: string;
  quality: string | null;
}

const PRIMARY_VIEWS = [
  { id: "all", label: "All" },
  { id: "mine", label: "Mine" },
  { id: "unassigned", label: "Unassigned" },
];
const SECONDARY_VIEWS = [
  { id: "requested", label: "Needs human", icon: Hand },
  { id: "unread", label: "Unread", icon: MailOpen },
  { id: "unreplied", label: "Unreplied", icon: MessageSquareReply },
  { id: "bot", label: "Bot", icon: Bot },
  { id: "starred", label: "Starred", icon: Star },
  { id: "snoozed", label: "Snoozed", icon: Clock },
  { id: "closed", label: "Closed", icon: CheckCircle2 },
  { id: "archived", label: "Archived", icon: Archive },
  { id: "blocked", label: "Spam", icon: Ban },
];

export function ConversationList({
  view,
  onSelectView,
  counts,
  savedViews,
  activeSavedId,
  onSelectSaved,
  number,
  items,
  total,
  loading,
  loadingMore,
  hasMore,
  onLoadMore,
  selectedId,
  onSelect,
  filters,
  onFilters,
  search,
  onSearch,
  agents,
  tags,
  meId,
  slaMinutes,
  bulkIds,
  onToggleBulk,
  onClearBulk,
  onBulk,
  error,
  onRetry,
  menuExtra,
  className,
}: {
  view: string;
  onSelectView: (id: string) => void;
  counts: Record<string, number>;
  savedViews: SavedView[];
  activeSavedId: string | null;
  onSelectSaved: (v: SavedView) => void;
  number: NumberStatus | null | undefined;
  items: ConversationResponse[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  filters: InboxFilters;
  onFilters: (f: InboxFilters) => void;
  search: string;
  onSearch: (q: string) => void;
  agents: InboxAgent[];
  tags: TagBrief[];
  meId?: string;
  slaMinutes: number;
  bulkIds: Set<string>;
  onToggleBulk: (id: string) => void;
  onClearBulk: () => void;
  onBulk: (action: "close" | "archive" | "assign_me" | "star") => void;
  error: string | null;
  onRetry: () => void;
  menuExtra?: React.ReactNode;
  className?: string;
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const nFilters = activeFilterCount(filters);
  const set = (patch: Partial<InboxFilters>) => onFilters({ ...filters, ...patch });
  const count = (id: string) => {
    const n = counts[id];
    return n ? (n > 999 ? "999+" : String(n)) : "";
  };
  const live = number?.status === "live";
  const viewLabel = activeSavedId ? savedViews.find((v) => v.id === activeSavedId)?.name : VIEWS.find((v) => v.id === view)?.label;

  return (
    <section className={cn("flex min-w-0 flex-col border-r border-border bg-card", className)}>
      {/* Header */}
      <div className="flex-shrink-0 space-y-2.5 border-b border-border px-3 pb-2.5 pt-3">
        <div className="flex items-center">
        <div className="flex min-w-0 flex-1 gap-0.5 rounded-full bg-slate-100 p-1" role="tablist" aria-label="Conversation views">
          {PRIMARY_VIEWS.map((v) => {
            const on = view === v.id && !activeSavedId;
            const n = count(v.id);
            return (
              <button
                key={v.id}
                role="tab"
                aria-selected={on}
                onClick={() => onSelectView(v.id)}
                className={cn(
                  "flex min-w-0 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-1.5 text-[12.5px] font-semibold transition",
                  on ? "bg-brand text-white shadow-sm shadow-brand/30" : "text-slate-600 hover:bg-white/70"
                )}
              >
                <span className="truncate">{v.label}</span>
                {n && <span className={cn("flex-shrink-0 rounded-full px-1.5 text-[10.5px] tabular-nums", on ? "bg-white/25 text-white" : "bg-white text-slate-500")}>{n}</span>}
              </button>
            );
          })}
        </div>
        </div>

        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SECONDARY_VIEWS.map((v) => {
            const on = view === v.id && !activeSavedId;
            const n = count(v.id);
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                onClick={() => onSelectView(on ? "all" : v.id)}
                aria-pressed={on}
                className={cn(
                  "flex flex-shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                  on ? "border-brand bg-brand-50 text-brand-dark" : "border-border bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                )}
              >
                <Icon className={cn("h-3.5 w-3.5", on ? "text-brand" : "text-slate-400", v.id === "starred" && !on && "text-amber-400", v.id === "requested" && !on && n && "text-orange-500")} />
                {v.label}
                {n && <span className={cn("tabular-nums", on ? "text-brand-dark/70" : "text-slate-400")}>{n}</span>}
              </button>
            );
          })}
          {savedViews.map((sv) => {
            const on = activeSavedId === sv.id;
            return (
              <button
                key={sv.id}
                onClick={() => (on ? onSelectView("all") : onSelectSaved(sv))}
                aria-pressed={on}
                className={cn(
                  "flex flex-shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                  on ? "border-violet-400 bg-violet-50 text-violet-800" : "border-dashed border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                <Bookmark className="h-3.5 w-3.5 text-violet-500" /> {sv.name}
              </button>
            );
          })}
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Search name, phone, message…"
              className={cn(inputCls, "rounded-full bg-slate-50 pl-9 pr-8 focus:bg-white")}
              aria-label="Search conversations"
            />
            {search && (
              <button onClick={() => onSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="relative">
            <button
              onClick={() => setFilterOpen((v) => !v)}
              className={cn(
                "flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition",
                nFilters ? "border-brand bg-brand-50 text-brand-dark" : "border-border text-slate-600 hover:bg-muted"
              )}
              aria-label="Filters"
            >
              <Filter className="h-4 w-4" />
              {nFilters > 0 && <span className="text-xs">{nFilters}</span>}
            </button>
            <Popover open={filterOpen} onClose={() => setFilterOpen(false)} align="right" className="w-[300px] p-3">
              <div className="space-y-3">
                <FilterRow label="Assigned to">
                  <select className={inputCls} value={filters.agent ?? ""} onChange={(e) => set({ agent: e.target.value || undefined })}>
                    <option value="">Anyone</option>
                    <option value="unassigned">Unassigned</option>
                    {meId && <option value={meId}>Me</option>}
                    {agents.filter((a) => a.user_id !== meId).map((a) => (
                      <option key={a.user_id} value={a.user_id}>{a.full_name}</option>
                    ))}
                  </select>
                </FilterRow>
                <div className="grid grid-cols-2 gap-2">
                  <FilterRow label="Priority">
                    <select className={inputCls} value={filters.priority ?? ""} onChange={(e) => set({ priority: e.target.value || undefined })}>
                      <option value="">Any</option>
                      {PRIORITIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                  </FilterRow>
                  <FilterRow label="Handled by">
                    <select className={inputCls} value={filters.handling ?? ""} onChange={(e) => set({ handling: e.target.value || undefined })}>
                      <option value="">Anyone</option>
                      <option value="bot">Bot / AI</option>
                      <option value="requested">Waiting for human</option>
                      <option value="intervened">Human agent</option>
                    </select>
                  </FilterRow>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FilterRow label="Tag">
                    <select className={inputCls} value={filters.tag_id ?? ""} onChange={(e) => set({ tag_id: e.target.value || undefined })}>
                      <option value="">Any</option>
                      {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </FilterRow>
                  <FilterRow label="Lead stage">
                    <select className={inputCls} value={filters.lifecycle ?? ""} onChange={(e) => set({ lifecycle: e.target.value || undefined })}>
                      <option value="">Any</option>
                      {LIFECYCLE.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                    </select>
                  </FilterRow>
                </div>
                <FilterRow label="Last message between">
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" className={inputCls} value={filters.date_from ?? ""} onChange={(e) => set({ date_from: e.target.value || undefined })} aria-label="From date" />
                    <input type="date" className={inputCls} value={filters.date_to ?? ""} onChange={(e) => set({ date_to: e.target.value || undefined })} aria-label="To date" />
                  </div>
                </FilterRow>
                <FilterRow label="Sort by">
                  <select className={inputCls} value={filters.sort ?? "recent"} onChange={(e) => set({ sort: e.target.value as InboxFilters["sort"] })}>
                    {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </FilterRow>
                <div className="flex justify-between pt-1">
                  <button
                    onClick={() => onFilters({ sort: filters.sort })}
                    disabled={!nFilters}
                    className="text-sm font-medium text-slate-500 hover:text-foreground disabled:opacity-40"
                  >
                    Clear filters
                  </button>
                  <button onClick={() => setFilterOpen(false)} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-dark">
                    Done
                  </button>
                </div>
              </div>
            </Popover>
          </div>
          <div className="relative flex-shrink-0">
            <button
              onClick={() => setMoreOpen((v) => !v)}
              className={cn("flex h-9 w-9 items-center justify-center rounded-full border border-border text-slate-500 hover:bg-muted", moreOpen && "bg-muted")}
              aria-label="More views and inbox options"
              title="More"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            <Popover open={moreOpen} onClose={() => setMoreOpen(false)} align="right" className="max-h-[70vh] w-64 overflow-y-auto">
              {number !== undefined && (
                <div className="mb-1 flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
                  <Smartphone className="h-4 w-4 flex-shrink-0 text-slate-500" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{number ? number.phone || number.name || "WhatsApp number" : "No number connected"}</p>
                    <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500")} />
                      {number ? (live ? `Connected${number.quality ? ` · Quality ${number.quality.toLowerCase()}` : ""}` : number.status) : "Connect it in Settings"}
                    </p>
                  </div>
                </div>
              )}
              <div onClick={() => setMoreOpen(false)}>{menuExtra}</div>
            </Popover>
          </div>
        </div>
      </div>

      {/* Bulk bar */}
      {bulkIds.size > 0 && (
        <div className="flex flex-shrink-0 items-center gap-1 border-b border-border bg-brand-50 px-3 py-2 text-sm">
          <span className="mr-auto font-semibold text-brand-dark">{bulkIds.size} selected</span>
          <BulkBtn icon={UserPlus} label="Assign to me" onClick={() => onBulk("assign_me")} />
          <BulkBtn icon={Star} label="Star" onClick={() => onBulk("star")} />
          <BulkBtn icon={CheckCircle2} label="Close" onClick={() => onBulk("close")} />
          <BulkBtn icon={Archive} label="Archive" onClick={() => onBulk("archive")} />
          <button onClick={onClearBulk} className="rounded-md p-1.5 text-slate-500 hover:bg-white" aria-label="Clear selection">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* List */}
      <div className="min-h-0 flex-1 overflow-y-auto" role="list">
        {loading ? (
          <ListSkeleton />
        ) : error ? (
          <div className="p-6 text-center">
            <p className="text-sm text-red-600">{error}</p>
            <button onClick={onRetry} className="mt-2 text-sm font-semibold text-brand-dark hover:underline">Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand">
              <Search className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-semibold">{search || nFilters ? "No matching conversations" : "Nothing here"}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {search || nFilters ? "Try a different search or clear the filters." : "New WhatsApp conversations will appear here in real time."}
            </p>
          </div>
        ) : (
          <>
            {items.map((c) => (
              <ConversationRow
                key={c.id}
                c={c}
                active={selectedId === c.id}
                checked={bulkIds.has(c.id)}
                bulkMode={bulkIds.size > 0}
                agents={agents}
                meId={meId}
                slaMinutes={slaMinutes}
                onSelect={onSelect}
                onToggle={onToggleBulk}
              />
            ))}
            {hasMore && (
              <button onClick={onLoadMore} disabled={loadingMore} className="flex w-full items-center justify-center gap-2 py-3 text-sm font-medium text-brand-dark hover:bg-muted/60">
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Load more
              </button>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-shrink-0 items-center justify-between gap-2 border-t border-border bg-slate-50/70 px-3 py-2 text-[11.5px] text-muted-foreground">
        <span className="min-w-0 truncate">
          {loading ? "Loading…" : total === 0 ? `No conversations · ${viewLabel ?? ""}` : `Showing ${items.length} of ${total} · ${viewLabel ?? ""}`}
        </span>
        {number !== undefined && (
          <span className="flex flex-shrink-0 items-center gap-1" title={number ? `WhatsApp number ${live ? "connected" : number.status}` : "No WhatsApp number connected"}>
            <span className={cn("h-1.5 w-1.5 rounded-full", number && live ? "bg-emerald-500" : "bg-amber-500")} />
            {number ? (live ? "Live" : number.status) : "Not connected"}
          </span>
        )}
      </div>
    </section>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

function BulkBtn({ icon: Icon, label, onClick }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} className="flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold text-brand-dark hover:bg-white">
      <Icon className="h-4 w-4" />
      <span className="hidden 2xl:inline">{label}</span>
    </button>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-1 p-2" aria-busy="true" aria-label="Loading conversations">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl px-2 py-3">
          <div className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

const ConversationRow = memo(function ConversationRow({
  c,
  active,
  checked,
  bulkMode,
  agents,
  meId,
  slaMinutes,
  onSelect,
  onToggle,
}: {
  c: ConversationResponse;
  active: boolean;
  checked: boolean;
  bulkMode: boolean;
  agents: InboxAgent[];
  meId?: string;
  slaMinutes: number;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const wait = waitingMinutes(c);
  const overdue = wait !== null && wait > slaMinutes;
  const pr = priorityMeta(c.priority);
  const assignee = c.assigned_agent_id ? agents.find((a) => a.user_id === c.assigned_agent_id) : null;
  const unread = c.unread_count > 0;
  const snoozed = c.snoozed_until && new Date(c.snoozed_until) > new Date();

  return (
    <div
      role="listitem"
      className={cn(
        "group relative flex cursor-pointer gap-3 border-b border-border/70 px-3 py-3 transition-colors",
        active ? "bg-brand-50/70" : "hover:bg-slate-50"
      )}
      onClick={() => onSelect(c.id)}
    >
      {active && <span className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-brand" />}
      <div
        className="relative flex-shrink-0"
        onClick={(e) => {
          e.stopPropagation();
          onToggle(c.id);
        }}
      >
        <div className={cn(bulkMode || checked ? "hidden" : "group-hover:hidden")}>
          <Avatar name={c.contact.name} phone={c.contact.phone} />
        </div>
        <div className={cn("h-10 w-10 items-center justify-center", bulkMode || checked ? "flex" : "hidden group-hover:flex")}>
          <input type="checkbox" checked={checked} readOnly className="h-4 w-4 cursor-pointer accent-[#08A66A]" aria-label="Select conversation" />
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className={cn("min-w-0 flex-1 truncate text-sm", unread ? "font-semibold text-foreground" : "font-medium text-slate-800")}>
            {displayName(c.contact)}
          </p>
          {c.is_starred && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-amber-400 text-amber-400" />}
          <span className={cn("flex-shrink-0 text-[11px] tabular-nums", unread ? "font-semibold text-brand-dark" : "text-muted-foreground")}>
            {listTime(c.last_message_at)}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-2">
          <p className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "text-slate-700" : "text-muted-foreground")}>
            {c.last_message_preview || "No messages yet"}
          </p>
          {unread && (
            <span className="min-w-[20px] flex-shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-center text-[11px] font-semibold text-white">
              {c.unread_count > 99 ? "99+" : c.unread_count}
            </span>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {c.priority && c.priority !== "none" && (
            <span className={cn("inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-border", pr.text)}>
              <Flag className="h-3 w-3" /> {pr.label}
            </span>
          )}
          {wait !== null && wait >= 1440 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500" title="No reply within 24 hours — only a template can be sent now">
              <Clock className="h-3 w-3" /> No reply · window closed
            </span>
          )}
          {wait !== null && wait < 1440 && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium",
                overdue ? "bg-red-50 text-red-600 ring-1 ring-red-100" : "bg-amber-50 text-amber-700 ring-1 ring-amber-100"
              )}
              title={overdue ? `Over the ${slaMinutes}-minute response target` : "Customer is waiting for a reply"}
            >
              <Clock className="h-3 w-3" /> {wait < 60 ? `${Math.round(wait)}m` : `${Math.floor(wait / 60)}h`}
            </span>
          )}
          {snoozed && (
            <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-violet-100">
              <Clock className="h-3 w-3" /> Snoozed
            </span>
          )}
          {c.handling === "bot" && c.status === "open" && (
            <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-100">Bot</span>
          )}
          {c.handling === "requested" && (
            <span className="rounded-md bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-700 ring-1 ring-orange-100">Needs human</span>
          )}
          {(c.contact.tags ?? []).slice(0, 2).map((t) => (
            <span
              key={t.id}
              className="max-w-[90px] truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: (t.color || "#08A66A") + "18", color: t.color || "#047857" }}
            >
              {t.name}
            </span>
          ))}
          <span className="ml-auto flex-shrink-0">
            {assignee ? (
              <span title={`Assigned to ${assignee.user_id === meId ? "you" : assignee.full_name}`}>
                <Avatar name={assignee.full_name} size="xs" />
              </span>
            ) : c.status === "open" ? (
              <span className="text-[11px] text-muted-foreground">Unassigned</span>
            ) : null}
          </span>
        </div>
      </div>
    </div>
  );
});
