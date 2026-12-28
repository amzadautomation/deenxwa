"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Bookmark, MessagesSquare, Settings2, Trash2 } from "lucide-react";

import { ChatPanel } from "@/components/inbox/chat-panel";
import type { SendPayload } from "@/components/inbox/composer-dialogs";
import { ContactPanel } from "@/components/inbox/contact-panel";
import { activeFilterCount, ConversationList, type NumberStatus } from "@/components/inbox/conversation-list";
import { InboxSettingsDialog, InboxStatsPanel } from "@/components/inbox/inbox-stats";
import { formatPhone, newClientId, VIEWS } from "@/components/inbox/inbox-utils";
import { Field, inputCls, MenuItem, Modal, Toasts, type ToastItem } from "@/components/inbox/primitives";
import { Topbar } from "@/components/layout/topbar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useInboxWebSocket } from "@/hooks/inbox/use-inbox-ws";
import { api, getErrorMessage } from "@/lib/api";
import { friendlyMetaError } from "@/lib/meta-errors";
import { roleHasPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { ContactResponse } from "@/types/contacts";
import type {
  ConversationEvent,
  ConversationListResponse,
  ConversationResponse,
  InboxAgent,
  InboxFilters,
  InboxSettings,
  MessageListResponse,
  MessageResponse,
  SavedView,
  TagBrief,
} from "@/types/inbox";
import type { WhatsAppAccountResponse } from "@/types/whatsapp";

const PAGE = 30;
const DEFAULT_SETTINGS: InboxSettings = {
  auto_assign: "off",
  only_online: true,
  sla_first_response_minutes: 15,
  resolution_categories: ["Resolved", "Sale closed", "Information given", "No response", "Spam"],
  quick_replies: [],
};

function buildParams(view: string, f: InboxFilters, q: string, meId: string | undefined, page: number) {
  const p = new URLSearchParams({ view, page: String(page), page_size: String(PAGE) });
  if (q.trim()) p.set("q", q.trim());
  if (f.agent === "unassigned") p.set("unassigned", "true");
  else if (f.agent) p.set("agent_id", f.agent);
  if (f.priority) p.set("priority", f.priority);
  if (f.tag_id) p.set("tag_id", f.tag_id);
  if (f.lifecycle) p.set("lifecycle", f.lifecycle);
  if (f.handling) p.set("handling", f.handling);
  if (f.date_from) p.set("date_from", new Date(f.date_from + "T00:00:00").toISOString());
  if (f.date_to) p.set("date_to", new Date(f.date_to + "T23:59:59").toISOString());
  if (f.sort && f.sort !== "recent") p.set("sort", f.sort);
  void meId;
  return p;
}

export default function InboxPage() {
  const { user, activeWorkspace } = useAuth();
  const meId = user?.id;
  const role = activeWorkspace?.role;
  const canWrite = roleHasPermission(role, "conversations.write");
  const canStats = roleHasPermission(role, "analytics.read");
  const canManage = roleHasPermission(role, "workspace.manage");

  // ── list state ──
  const [view, setView] = useState("all");
  const [savedId, setSavedId] = useState<string | null>(null);
  const [filters, setFilters] = useState<InboxFilters>({});
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ConversationResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [bulk, setBulk] = useState<Set<string>>(new Set());

  // ── workspace data ──
  const [agents, setAgents] = useState<InboxAgent[]>([]);
  const [settings, setSettings] = useState<InboxSettings>(DEFAULT_SETTINGS);
  const [tags, setTags] = useState<TagBrief[]>([]);
  const [number, setNumber] = useState<NumberStatus | null | undefined>(undefined);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);

  // ── selection ──
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [current, setCurrent] = useState<ConversationResponse | null>(null);
  const [messages, setMessages] = useState<MessageResponse[]>([]);
  const [msgHasMore, setMsgHasMore] = useState(false);
  const [msgLoading, setMsgLoading] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [events, setEvents] = useState<ConversationEvent[]>([]);
  const [translations, setTranslations] = useState<Record<string, string>>({});

  // ── panels ──
  const [contactOpen, setContactOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<null | "all" | "qr">(null);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;
  const listReq = useRef(0);

  const toast = useCallback((text: string, tone: ToastItem["tone"] = "success", action?: ToastItem["action"]) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 3500);
  }, []);

  // contact panel sits beside the chat on wide screens, so open it there by default
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth >= 1280) setContactOpen(true);
  }, []);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  // ── loaders ──
  const loadList = useCallback(
    async (opts: { silent?: boolean; page?: number } = {}) => {
      const pg = opts.page ?? 1;
      const req = ++listReq.current;
      if (pg === 1 && !opts.silent) setListLoading(true);
      if (pg > 1) setLoadingMore(true);
      try {
        const { data } = await api.get<ConversationListResponse>(`/conversations?${buildParams(view, filters, q, meId, pg)}`);
        if (req !== listReq.current) return;
        setItems((prev) => (pg === 1 ? data.items : [...prev, ...data.items.filter((x) => !prev.some((p) => p.id === x.id))]));
        setTotal(data.total);
        setPage(pg);
        setListError(null);
      } catch (e) {
        if (req === listReq.current) setListError(getErrorMessage(e, "Could not load conversations"));
      } finally {
        if (req === listReq.current) {
          setListLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [view, filters, q, meId]
  );

  const loadCounts = useCallback(async () => {
    try {
      const { data } = await api.get<Record<string, number>>("/conversations/counts");
      setCounts(data);
    } catch { /* badges are best-effort */ }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    loadCounts();
    // snoozes expire by time → refresh the badges every minute
    const t = setInterval(loadCounts, 60000);
    return () => clearInterval(t);
  }, [loadCounts]);

  useEffect(() => {
    api.get<InboxAgent[]>("/conversations/agents").then(({ data }) => setAgents(data)).catch(() => {});
    api.get<InboxSettings>("/conversations/settings").then(({ data }) => setSettings(data)).catch(() => {});
    api.get<TagBrief[]>("/tags").then(({ data }) => setTags(data)).catch(() => {});
    api.get<SavedView[]>("/conversations/views").then(({ data }) => setSavedViews(data)).catch(() => {});
    api
      .get<WhatsAppAccountResponse | null>("/whatsapp/account")
      .then(({ data }) => setNumber(data ? { phone: data.display_phone_number ? formatPhone(data.display_phone_number) : null, name: data.verified_business_name, status: data.status, quality: data.quality_rating } : null))
      .catch(() => setNumber(null));
  }, []);

  // debounced refreshes triggered by real-time events
  const timers = useRef<{ list?: ReturnType<typeof setTimeout>; counts?: ReturnType<typeof setTimeout> }>({});
  const scheduleList = useCallback(() => {
    clearTimeout(timers.current.list);
    timers.current.list = setTimeout(() => loadList({ silent: true }), 400);
  }, [loadList]);
  const scheduleCounts = useCallback(() => {
    clearTimeout(timers.current.counts);
    timers.current.counts = setTimeout(loadCounts, 500);
  }, [loadCounts]);

  const loadMessages = useCallback(async (id: string, silent = false) => {
    if (!silent) {
      setMsgLoading(true);
      setMessages([]);
      setEvents([]);
    }
    try {
      const [m, ev] = await Promise.all([
        api.get<MessageListResponse>(`/conversations/${id}/messages?page_size=50`),
        api.get<ConversationEvent[]>(`/conversations/${id}/events`),
      ]);
      if (selectedRef.current !== id) return;
      setMessages((prev) => {
        // keep optimistic messages that haven't been confirmed yet
        const pending = prev.filter((x) => x.id.startsWith("tmp_"));
        return [...m.data.items, ...pending];
      });
      setMsgHasMore(!!m.data.has_more);
      setEvents(ev.data);
    } catch (e) {
      if (!silent) toast(getErrorMessage(e, "Could not load messages"), "error");
    } finally {
      if (selectedRef.current === id) setMsgLoading(false);
    }
  }, [toast]);

  const loadEvents = useCallback(async (id: string) => {
    try {
      const { data } = await api.get<ConversationEvent[]>(`/conversations/${id}/events`);
      if (selectedRef.current === id) setEvents(data);
    } catch { /* ignore */ }
  }, []);

  const loadOlder = useCallback(async () => {
    const id = selectedRef.current;
    const oldest = messages.find((m) => !m.id.startsWith("tmp_"));
    if (!id || !oldest || olderLoading) return;
    setOlderLoading(true);
    try {
      const { data } = await api.get<MessageListResponse>(`/conversations/${id}/messages?page_size=50&before=${encodeURIComponent(oldest.created_at)}`);
      if (selectedRef.current !== id) return;
      setMessages((prev) => [...data.items.filter((x) => !prev.some((p) => p.id === x.id)), ...prev]);
      setMsgHasMore(!!data.has_more);
    } catch (e) {
      toast(getErrorMessage(e, "Could not load earlier messages"), "error");
    } finally {
      setOlderLoading(false);
    }
  }, [messages, olderLoading, toast]);

  // open a conversation
  const select = useCallback(
    async (id: string | null) => {
      setSelectedId(id);
      setStatsOpen(false);
      setTranslations({});
      if (!id) {
        setCurrent(null);
        return;
      }
      const inList = items.find((c) => c.id === id);
      setCurrent(inList ? { ...inList, unread_count: 0 } : null);
      setItems((prev) => prev.map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
      if (!inList) {
        try {
          const { data } = await api.get<ConversationResponse>(`/conversations/${id}`);
          if (selectedRef.current === id) setCurrent(data);
        } catch (e) {
          toast(getErrorMessage(e, "Conversation not found"), "error");
        }
      }
      loadMessages(id);
      scheduleCounts();
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("c", id);
        window.history.replaceState(null, "", url.toString());
      }
    },
    [items, loadMessages, scheduleCounts, toast]
  );

  // deep link ?c=<id>
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || typeof window === "undefined") return;
    deepLinked.current = true;
    const id = new URLSearchParams(window.location.search).get("c");
    if (id) select(id);
  }, [select]);

  const upsertConv = useCallback((c: ConversationResponse) => {
    setItems((prev) => {
      const i = prev.findIndex((x) => x.id === c.id);
      if (i === -1) return prev;
      const next = [...prev];
      const merged = selectedRef.current === c.id ? { ...c, unread_count: 0 } : c;
      next[i] = merged;
      if ((filters.sort ?? "recent") === "recent" && i > 0 && (merged.last_message_at ?? "") > (prev[0].last_message_at ?? "")) {
        next.splice(i, 1);
        next.unshift(merged);
      }
      return next;
    });
    if (selectedRef.current === c.id) setCurrent((cur) => (cur ? { ...c, unread_count: 0 } : cur));
  }, [filters.sort]);

  // ── real-time ──
  const onWs = useCallback(
    (evt: { event: string; data: unknown }) => {
      const d = (evt.data ?? {}) as Record<string, unknown>;
      const convId = d.conversation_id as string | undefined;
      const conv = d.conversation as ConversationResponse | undefined;
      switch (evt.event) {
        case "new_message": {
          if (conv) upsertConv(conv);
          scheduleList();
          scheduleCounts();
          if (convId && convId === selectedRef.current) {
            const m = d.message as MessageResponse | undefined;
            if (m) {
              setMessages((prev) => {
                if (prev.some((x) => x.id === m.id)) return prev.map((x) => (x.id === m.id ? m : x));
                if (m.client_message_id) {
                  const j = prev.findIndex((x) => x.client_message_id === m.client_message_id);
                  if (j !== -1) {
                    const n = [...prev];
                    n[j] = m;
                    return n;
                  }
                }
                return [...prev, m];
              });
            } else {
              loadMessages(convId, true); // bot / campaign message without payload
            }
          }
          break;
        }
        case "conversation_updated":
          if (conv) upsertConv(conv);
          scheduleList();
          scheduleCounts();
          if (convId && convId === selectedRef.current) loadEvents(convId);
          break;
        case "conversations_bulk_updated":
          scheduleList();
          scheduleCounts();
          break;
        case "message_status_update":
          if (convId === selectedRef.current) {
            setMessages((prev) => prev.map((m) => (m.id === d.message_id ? { ...m, status: d.status as string, error_code: (d.error_code as string) ?? m.error_code, error_message: (d.error_message as string) ?? m.error_message } : m)));
          }
          break;
        case "message_updated": {
          const m = d.message as MessageResponse | undefined;
          if (m && convId === selectedRef.current) setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
          break;
        }
        case "message_deleted":
          if (convId === selectedRef.current) setMessages((prev) => prev.filter((x) => x.id !== d.message_id));
          break;
        case "mention":
          if (meId && (d.user_ids as string[] | undefined)?.includes(meId)) {
            toast(`${d.by} mentioned you in the chat with ${d.contact}`, "info", { label: "Open", onClick: () => select(convId!) });
          }
          break;
        case "agent_availability":
          setAgents((prev) => prev.map((a) => (a.user_id === d.user_id ? { ...a, is_online: !!d.online } : a)));
          break;
      }
    },
    [upsertConv, scheduleList, scheduleCounts, loadMessages, loadEvents, meId, toast, select]
  );
  useInboxWebSocket(onWs);

  // ── actions ──
  const updateConv = useCallback(
    async (id: string, patch: Record<string, unknown>, okText?: string) => {
      try {
        const { data } = await api.patch<ConversationResponse>(`/conversations/${id}`, patch);
        upsertConv(data);
        if (selectedRef.current === id) {
          setCurrent(data);
          loadEvents(id);
        }
        scheduleList();
        scheduleCounts();
        if (okText) toast(okText);
        return true;
      } catch (e) {
        toast(getErrorMessage(e, "Update failed"), "error");
        return false;
      }
    },
    [upsertConv, loadEvents, scheduleList, scheduleCounts, toast]
  );

  const send = useCallback(
    async (p: SendPayload & { reply_to_message_id?: string }) => {
      const id = selectedRef.current;
      if (!id || !meId) return false;
      const client_message_id = newClientId();
      const tmp: MessageResponse = {
        id: `tmp_${client_message_id}`,
        wamid: null,
        direction: "outbound",
        message_type: p.message_type,
        content: p.content ?? (p.message_type === "template" ? "Sending template…" : p.message_type === "text" ? "" : `Sending ${p.message_type}…`),
        media_url: null,
        status: "sending",
        sent_by_id: meId,
        client_message_id,
        payload: p.buttons ? { buttons: p.buttons } : {},
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tmp]);
      try {
        const { data } = await api.post<MessageResponse>(`/conversations/${id}/messages`, { ...p, client_message_id });
        setMessages((prev) => {
          const without = prev.filter((x) => x.id !== tmp.id && x.id !== data.id);
          return [...without, data].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
        });
        if (data.status === "failed") toast(friendlyMetaError(data.error_code, data.error_message).title, "error");
        return true;
      } catch (e) {
        setMessages((prev) => prev.filter((x) => x.id !== tmp.id));
        toast(getErrorMessage(e, "Message not sent"), "error");
        return false;
      }
    },
    [meId, toast]
  );

  const addNote = useCallback(
    async (text: string, mentions: string[]) => {
      const id = selectedRef.current;
      if (!id) return false;
      try {
        const { data } = await api.post<MessageResponse>(`/conversations/${id}/notes`, { content: text, mentions });
        setMessages((prev) => (prev.some((x) => x.id === data.id) ? prev : [...prev, data]));
        return true;
      } catch (e) {
        toast(getErrorMessage(e, "Note not saved"), "error");
        return false;
      }
    },
    [toast]
  );

  const react = useCallback(
    async (m: MessageResponse, emoji: string) => {
      const id = selectedRef.current;
      if (!id) return;
      try {
        const { data } = await api.post<MessageResponse>(`/conversations/${id}/messages/${m.id}/react`, { emoji });
        setMessages((prev) => prev.map((x) => (x.id === data.id ? data : x)));
      } catch (e) {
        toast(getErrorMessage(e, "Reaction failed"), "error");
      }
    },
    [toast]
  );

  const retry = useCallback(
    async (m: MessageResponse) => {
      const id = selectedRef.current;
      if (!id) return;
      try {
        const { data } = await api.post<MessageResponse>(`/conversations/${id}/messages/${m.id}/retry`);
        setMessages((prev) => {
          const keepOld = data.status === "failed";
          const base = keepOld ? prev.filter((x) => x.id !== data.id) : prev.filter((x) => x.id !== m.id && x.id !== data.id);
          return [...base, data];
        });
        toast(data.status === "failed" ? `Still not delivered: ${friendlyMetaError(data.error_code, data.error_message).title}` : "Message sent", data.status === "failed" ? "error" : "success");
      } catch (e) {
        toast(getErrorMessage(e, "Retry failed"), "error");
      }
    },
    [toast]
  );

  const translate = useCallback(
    async (m: MessageResponse) => {
      const id = selectedRef.current;
      if (!id || !m.content) return;
      if (translations[m.id] && translations[m.id] !== "loading") {
        setTranslations((t) => {
          const n = { ...t };
          delete n[m.id];
          return n;
        });
        return;
      }
      setTranslations((t) => ({ ...t, [m.id]: "loading" }));
      try {
        const { data } = await api.post<{ text: string }>(`/conversations/${id}/ai/translate`, { text: m.content, target_language: "English" });
        setTranslations((t) => ({ ...t, [m.id]: data.text }));
      } catch (e) {
        setTranslations((t) => {
          const n = { ...t };
          delete n[m.id];
          return n;
        });
        toast(getErrorMessage(e, "Translation failed"), "error");
      }
    },
    [translations, toast]
  );

  const transcribe = useCallback(
    async (m: MessageResponse) => {
      const id = selectedRef.current;
      if (!id) return;
      toast("Transcribing…", "info");
      try {
        const { data } = await api.post<{ text: string }>(`/conversations/${id}/ai/transcribe`, { message_id: m.id });
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, payload: { ...(x.payload ?? {}), transcript: data.text } } : x)));
      } catch (e) {
        toast(getErrorMessage(e, "Transcription failed"), "error");
      }
    },
    [toast]
  );

  const setBlocked = useCallback(
    async (blocked: boolean) => {
      if (!current) return;
      try {
        await api.patch(`/contacts/${current.contact.id}`, { is_blocked: blocked });
        const c = { ...current, contact: { ...current.contact, is_blocked: blocked } };
        setCurrent(c);
        upsertConv(c);
        scheduleList();
        scheduleCounts();
        toast(blocked ? "Contact blocked — moved to Spam / blocked" : "Contact unblocked");
      } catch (e) {
        toast(getErrorMessage(e, "Could not update contact"), "error");
      }
    },
    [current, upsertConv, scheduleList, scheduleCounts, toast]
  );

  const onContactChanged = useCallback((c: ContactResponse) => {
    const patchContact = (x: ConversationResponse) =>
      x.contact.id === c.id ? { ...x, contact: { ...x.contact, name: c.name, email: c.email, status: c.status, opted_in: c.opted_in, is_blocked: c.is_blocked, tags: c.tags } } : x;
    setItems((prev) => prev.map(patchContact));
    setCurrent((cur) => (cur ? patchContact(cur) : cur));
  }, []);

  const runBulk = useCallback(
    async (action: "close" | "archive" | "assign_me" | "star") => {
      const update =
        action === "close" ? { status: "resolved" } : action === "archive" ? { is_archived: true } : action === "star" ? { is_starred: true } : { assigned_agent_id: meId, handling: "intervened" };
      try {
        const { data } = await api.post<{ updated: number }>("/conversations/bulk", { conversation_ids: Array.from(bulk), update });
        setBulk(new Set());
        loadList({ silent: true });
        loadCounts();
        toast(`${data.updated} conversation${data.updated === 1 ? "" : "s"} updated`);
      } catch (e) {
        toast(getErrorMessage(e, "Bulk update failed"), "error");
      }
    },
    [bulk, meId, loadList, loadCounts, toast]
  );

  const toggleOnline = useCallback(
    async (online: boolean) => {
      try {
        await api.put("/conversations/me/availability", { online });
        setAgents((prev) => prev.map((a) => (a.user_id === meId ? { ...a, is_online: online } : a)));
        toast(online ? "You're available" : "You're away — no auto-assigned chats");
      } catch (e) {
        toast(getErrorMessage(e, "Could not change availability"), "error");
      }
    },
    [meId, toast]
  );

  const persistViews = useCallback(
    async (next: SavedView[]) => {
      try {
        const { data } = await api.put<SavedView[]>("/conversations/views", next);
        setSavedViews(data);
        return true;
      } catch (e) {
        toast(getErrorMessage(e, "Could not save views"), "error");
        return false;
      }
    },
    [toast]
  );

  const me = agents.find((a) => a.user_id === meId);
  const selectView = (id: string) => {
    setView(id);
    setSavedId(null);
    setFilters({});
    setStatsOpen(false);
    setBulk(new Set());
  };

  const showChatOnMobile = !!selectedId || statsOpen;

  return (
    <>
      <Topbar title="Inbox" />
      <div className="flex h-[calc(100dvh-56px)] overflow-hidden bg-card sm:h-[calc(100dvh-64px)]">
        <ConversationList
          className={cn("w-full lg:flex lg:w-[320px] lg:flex-shrink-0 2xl:w-[360px]", showChatOnMobile ? "hidden" : "flex")}
          view={view}
          onSelectView={selectView}
          counts={counts}
          savedViews={savedViews}
          activeSavedId={savedId}
          onSelectSaved={(sv) => {
            setSavedId(sv.id);
            setView(sv.filters.view || "all");
            const { view: _v, ...f } = sv.filters;
            void _v;
            setFilters(f);
            setSearch(f.q ?? "");
            setStatsOpen(false);
          }}
          number={number}
          items={items}
          total={total}
          loading={listLoading}
          loadingMore={loadingMore}
          hasMore={items.length < total}
          onLoadMore={() => loadList({ page: page + 1 })}
          selectedId={selectedId}
          onSelect={select}
          filters={filters}
          onFilters={(f) => {
            setFilters(f);
            setSavedId(null);
          }}
          search={search}
          onSearch={setSearch}
          agents={agents}
          tags={tags}
          meId={meId}
          slaMinutes={settings.sla_first_response_minutes}
          bulkIds={bulk}
          onToggleBulk={(id) =>
            setBulk((prev) => {
              const n = new Set(prev);
              if (n.has(id)) n.delete(id);
              else n.add(id);
              return n;
            })
          }
          onClearBulk={() => setBulk(new Set())}
          onBulk={runBulk}
          error={listError}
          onRetry={() => loadList()}
          menuExtra={
            <>
              {savedViews.length > 0 && <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Saved views</p>}
              {savedViews.map((sv) => (
                <div key={sv.id} className="group flex items-center">
                  <MenuItem icon={Bookmark} active={savedId === sv.id} onClick={() => { setSavedId(sv.id); setView(sv.filters.view || "all"); const { view: _v, ...f } = sv.filters; void _v; setFilters(f); setSearch(f.q ?? ""); }}>
                    {sv.name}
                  </MenuItem>
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (await persistViews(savedViews.filter((v) => v.id !== sv.id))) {
                        if (savedId === sv.id) setSavedId(null);
                        toast("View deleted");
                      }
                    }}
                    className="ml-auto rounded p-1.5 text-slate-300 hover:text-red-600"
                    aria-label={`Delete view ${sv.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <MenuItem onClick={() => setSaveViewOpen(true)}>Save current view…</MenuItem>
              <div className="my-1 border-t border-border" />
              {canStats && <MenuItem icon={BarChart3} onClick={() => { setStatsOpen(true); setSelectedId(null); }}>Inbox insights</MenuItem>}
              {canManage && <MenuItem icon={Settings2} onClick={() => setSettingsOpen("all")}>Inbox settings</MenuItem>}
              {me && <MenuItem onClick={() => toggleOnline(!me.is_online)}>{me.is_online ? "Set myself Away" : "Set myself Available"}</MenuItem>}
            </>
          }
        />

        {statsOpen ? (
          <InboxStatsPanel onBack={() => setStatsOpen(false)} />
        ) : current && selectedId ? (
          <>
            <div className={cn("min-w-0 flex-1", showChatOnMobile ? "flex" : "hidden lg:flex")}>
              <ChatPanel
                conv={current}
                messages={messages}
                events={events}
                loading={msgLoading}
                hasMore={msgHasMore}
                loadingOlder={olderLoading}
                onLoadOlder={loadOlder}
                agents={agents}
                meId={meId}
                canWrite={canWrite}
                quickReplies={settings.quick_replies}
                categories={settings.resolution_categories}
                translations={translations}
                onBack={() => select(null)}
                onToggleContact={() => setContactOpen((v) => !v)}
                contactOpen={contactOpen}
                onUpdate={(p, ok) => updateConv(current.id, p, ok)}
                onSend={send}
                onNote={addNote}
                onReact={react}
                onRetry={retry}
                onTranslate={translate}
                onTranscribe={transcribe}
                onBlock={setBlocked}
                onToast={toast}
                onEditQuickReplies={() => setSettingsOpen("qr")}
              />
            </div>
            {contactOpen && (
              <>
                {/* drawer on smaller screens, inline from xl */}
                <div className="fixed inset-0 z-40 bg-slate-900/30 xl:hidden" onClick={() => setContactOpen(false)} aria-hidden="true" />
                <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[360px] shadow-2xl xl:static xl:z-auto xl:w-[272px] xl:flex-shrink-0 xl:shadow-none 2xl:w-[304px]">
                  <ContactPanel
                    className="w-full"
                    conv={current}
                    agents={agents}
                    meId={meId}
                    events={events}
                    canWrite={canWrite}
                    onClose={() => setContactOpen(false)}
                    onOpenConversation={(id) => {
                      if (typeof window !== "undefined" && window.innerWidth < 1280) setContactOpen(false);
                      select(id);
                    }}
                    onContactChanged={onContactChanged}
                    onUpdate={(p, ok) => updateConv(current.id, p, ok)}
                    onToast={toast}
                  />
                </div>
              </>
            )}
          </>
        ) : (
          <div className="hidden flex-1 flex-col items-center justify-center bg-[#f4f6f5] px-6 text-center lg:flex">
            {selectedId ? (
              <p className="text-sm text-muted-foreground">Loading conversation…</p>
            ) : (
              <>
                <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-white text-brand shadow-sm ring-1 ring-border">
                  <MessagesSquare className="h-7 w-7" />
                </span>
                <h2 className="mt-4 text-lg font-semibold">Select a conversation</h2>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  Pick a chat from the list. New WhatsApp messages, status ticks and teammates’ actions appear here live.
                </p>
                {(counts.unreplied ?? 0) > 0 && (
                  <Button className="mt-5" variant="outline" onClick={() => selectView("unreplied")}>
                    {counts.unreplied} customer{counts.unreplied === 1 ? " is" : "s are"} waiting for a reply
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <InboxSettingsDialog
        open={!!settingsOpen}
        onClose={() => setSettingsOpen(null)}
        settings={settings}
        canManage={canManage && settingsOpen === "all"}
        focusQuickReplies={settingsOpen === "qr"}
        onSaved={setSettings}
        onToast={toast}
      />
      <SaveViewDialog
        open={saveViewOpen}
        onClose={() => setSaveViewOpen(false)}
        summary={`${VIEWS.find((v) => v.id === view)?.label}${activeFilterCount(filters) ? ` + ${activeFilterCount(filters)} filter(s)` : ""}${q ? ` + search “${q}”` : ""}`}
        onSave={async (name) => {
          const sv: SavedView = { id: newClientId().slice(0, 12), name, filters: { ...filters, ...(q ? { q } : {}), view } };
          if (await persistViews([...savedViews, sv].slice(-20))) {
            setSavedId(sv.id);
            toast("View saved");
            return true;
          }
          return false;
        }}
      />
      <Toasts items={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </>
  );
}

function SaveViewDialog({ open, onClose, summary, onSave }: { open: boolean; onClose: () => void; summary: string; onSave: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setName("");
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Save view"
      description={`Saves: ${summary}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!name.trim() || busy} onClick={async () => { setBusy(true); const ok = await onSave(name.trim()); setBusy(false); if (ok) onClose(); }}>Save</Button>
        </>
      }
    >
      <Field label="View name">
        <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={async (e) => { if (e.key === "Enter" && name.trim()) { setBusy(true); const ok = await onSave(name.trim()); setBusy(false); if (ok) onClose(); } }} className={inputCls} placeholder="e.g. Urgent leads" />
      </Field>
    </Modal>
  );
}
