"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft, CheckCircle2, Clock, ExternalLink, Loader2, MessagesSquare, Search, X } from "lucide-react";

import { dayLabel, displayName, formatPhone, listTime } from "@/components/inbox/inbox-utils";
import { Avatar } from "@/components/inbox/primitives";
import { Topbar } from "@/components/layout/topbar";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { ConversationListResponse, ConversationResponse, MessageListResponse, MessageResponse } from "@/types/inbox";

const PAGE = 50;

/** Text shown for a message in the read-only history view. */
function messageText(m: MessageResponse): string {
  if (m.content) return m.content;
  const kind = m.message_type || "message";
  return kind === "text" ? "" : `[${kind.charAt(0).toUpperCase()}${kind.slice(1)}]`;
}

export default function HistoryPage() {
  const [items, setItems] = useState<ConversationResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const [selected, setSelected] = useState<ConversationResponse | null>(null);
  const [messages, setMessages] = useState<MessageResponse[]>([]);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(async (pg: number) => {
    if (pg === 1) setLoading(true);
    else setLoadingMore(true);
    try {
      const { data } = await api.get<ConversationListResponse>(`/conversations/history?page=${pg}&page_size=${PAGE}`);
      setItems((prev) => (pg === 1 ? data.items : [...prev, ...data.items.filter((x) => !prev.some((p) => p.id === x.id))]));
      setTotal(data.total);
      setPage(pg);
      setListError(null);
    } catch (e) {
      setListError(getErrorMessage(e, "Could not load history"));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadPage(1);
  }, [loadPage]);

  const open = useCallback(async (c: ConversationResponse) => {
    selectedRef.current = c.id;
    setSelected(c);
    setMessages([]);
    setMsgError(null);
    setMsgLoading(true);
    try {
      const { data } = await api.get<MessageListResponse>(`/conversations/${c.id}/messages?page_size=100`);
      if (selectedRef.current === c.id) setMessages(data.items);
    } catch (e) {
      if (selectedRef.current === c.id) setMsgError(getErrorMessage(e, "Could not load messages"));
    } finally {
      if (selectedRef.current === c.id) setMsgLoading(false);
    }
  }, []);

  // newest message in view after loading
  useEffect(() => {
    const el = threadRef.current;
    if (el && !msgLoading) el.scrollTop = el.scrollHeight;
  }, [msgLoading, messages.length]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (c) =>
        (c.contact.name ?? "").toLowerCase().includes(q) ||
        c.contact.phone.includes(q.replace(/\D/g, "") || q) ||
        (c.last_message_preview ?? "").toLowerCase().includes(q) ||
        (c.resolution_category ?? "").toLowerCase().includes(q)
    );
  }, [items, search]);

  const visibleMessages = messages.filter((m) => m.direction !== "note");

  return (
    <>
      <Topbar title="History" />
      <div className="flex h-[calc(100dvh-56px)] overflow-hidden bg-card sm:h-[calc(100dvh-64px)]">
        {/* List */}
        <section className={cn("min-w-0 flex-col border-r border-border lg:flex lg:w-[340px] lg:flex-shrink-0", selected ? "hidden" : "flex w-full")}>
          <div className="flex-shrink-0 space-y-2.5 border-b border-border px-3 pb-3 pt-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Closed conversations</h2>
              <span className="text-xs tabular-nums text-muted-foreground">{loading ? "" : `${total} total`}</span>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, phone or message"
                aria-label="Search closed conversations"
                className="h-9 w-full rounded-full border border-border bg-slate-50 pl-9 pr-8 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/15"
              />
              {search && (
                <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto" role="list">
            {loading ? (
              <div className="space-y-1 p-2" aria-busy="true" aria-label="Loading history">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-2 py-3">
                    <div className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                      <div className="h-3 w-4/5 animate-pulse rounded bg-slate-100" />
                    </div>
                  </div>
                ))}
              </div>
            ) : listError ? (
              <div className="p-6 text-center">
                <p className="text-sm text-red-600">{listError}</p>
                <button onClick={() => loadPage(1)} className="mt-2 text-sm font-semibold text-brand-dark hover:underline">Try again</button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand">
                  {search ? <Search className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
                </span>
                <p className="mt-3 text-sm font-semibold">{search ? "No matching conversations" : "No closed conversations yet"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {search ? "Try another name or number." : "When you close a chat in the Inbox it moves here."}
                </p>
              </div>
            ) : (
              <>
                {filtered.map((c) => {
                  const on = selected?.id === c.id;
                  return (
                    <button
                      key={c.id}
                      role="listitem"
                      onClick={() => open(c)}
                      className={cn("relative flex w-full gap-3 border-b border-border/70 px-3 py-3 text-left transition-colors", on ? "bg-brand-50/70" : "hover:bg-slate-50")}
                    >
                      {on && <span className="absolute inset-y-0 left-0 w-[3px] rounded-r bg-brand" />}
                      <Avatar name={c.contact.name} phone={c.contact.phone} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{displayName(c.contact)}</span>
                          <span className="flex-shrink-0 text-[11px] text-muted-foreground">{listTime(c.resolved_at || c.last_message_at)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{c.last_message_preview || formatPhone(c.contact.phone)}</span>
                        {c.resolution_category && (
                          <span className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-100">
                            <CheckCircle2 className="h-3 w-3" /> {c.resolution_category}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
                {items.length < total && !search && (
                  <button onClick={() => loadPage(page + 1)} disabled={loadingMore} className="flex w-full items-center justify-center gap-2 py-3 text-sm font-medium text-brand-dark hover:bg-muted/60">
                    {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />} Load more
                  </button>
                )}
              </>
            )}
          </div>
        </section>

        {/* Thread */}
        {selected ? (
          <section className="flex min-w-0 flex-1 flex-col">
            <header className="flex flex-shrink-0 items-center gap-3 border-b border-border bg-card px-2 py-2.5 sm:px-4">
              <button onClick={() => { selectedRef.current = null; setSelected(null); }} className="rounded-lg p-2 text-slate-500 hover:bg-muted lg:hidden" aria-label="Back to list">
                <ArrowLeft className="h-5 w-5" />
              </button>
              <Avatar name={selected.contact.name} phone={selected.contact.phone} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{displayName(selected.contact)}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {formatPhone(selected.contact.phone)}
                  {selected.resolved_at && ` · Closed ${format(new Date(selected.resolved_at), "d MMM yyyy, HH:mm")}`}
                </p>
              </div>
              <Link
                href={`/inbox?c=${selected.id}`}
                className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-muted"
                title="Open in Inbox"
              >
                <ExternalLink className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Open in Inbox</span>
              </Link>
            </header>

            {(selected.resolution_category || selected.closing_note) && (
              <div className="flex flex-shrink-0 items-start gap-2 border-b border-emerald-100 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span>
                  {selected.resolution_category && <span className="font-semibold">{selected.resolution_category}</span>}
                  {selected.closing_note && <span>{selected.resolution_category ? " — " : ""}“{selected.closing_note}”</span>}
                </span>
              </div>
            )}

            <div ref={threadRef} className="chat-wallpaper min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-6">
              {msgLoading ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading messages…</div>
              ) : msgError ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-sm text-red-600">{msgError}</p>
                  <button onClick={() => open(selected)} className="mt-2 text-sm font-semibold text-brand-dark hover:underline">Try again</button>
                </div>
              ) : visibleMessages.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No messages in this conversation.</p>
              ) : (
                visibleMessages.map((m, i) => {
                  const prev = visibleMessages[i - 1];
                  const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
                  const out = m.direction === "outbound";
                  return (
                    <Fragment key={m.id}>
                      {newDay && (
                        <div className="my-3 flex justify-center">
                          <span className="rounded-full bg-brand-50 px-3 py-1 text-[11px] font-semibold text-brand-dark shadow-sm ring-1 ring-brand-100">{dayLabel(m.created_at)}</span>
                        </div>
                      )}
                      <div className={cn("my-1 flex", out ? "justify-end" : "justify-start")}>
                        <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-[14px] leading-relaxed shadow-sm sm:max-w-[70%]", out ? "rounded-br-md bg-[#d9fdd3] ring-1 ring-[#c6efc0]" : "rounded-bl-md bg-white ring-1 ring-slate-100")}>
                          <p className="whitespace-pre-wrap break-words">{messageText(m)}</p>
                          <p className="mt-0.5 text-right text-[11px] text-slate-500">{format(new Date(m.created_at), "HH:mm")}</p>
                        </div>
                      </div>
                    </Fragment>
                  );
                })
              )}
            </div>

            <div className="flex flex-shrink-0 items-center justify-center gap-2 border-t border-border bg-card px-4 py-3 text-center text-xs text-muted-foreground sm:text-sm">
              <Clock className="h-4 w-4 flex-shrink-0" /> This chat is closed. Open it in the Inbox to reply; after 24 hours WhatsApp needs a template.
            </div>
          </section>
        ) : (
          <div className="hidden flex-1 flex-col items-center justify-center bg-[#f4f6f5] px-6 text-center lg:flex">
            <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-brand shadow-sm ring-1 ring-border">
              <MessagesSquare className="h-7 w-7" />
            </span>
            <h2 className="mt-4 text-lg font-semibold">Select a conversation</h2>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">Pick a closed conversation to read its full message history.</p>
          </div>
        )}
      </div>
    </>
  );
}
