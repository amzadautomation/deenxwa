"use client";

import { memo, useEffect, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Smartphone,
  ExternalLink,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  Languages,
  Loader2,
  Lock,
  MapPin,
  Mic,
  Play,
  Reply,
  RotateCw,
  SmilePlus,
  User,
} from "lucide-react";

import { api } from "@/lib/api";
import { friendlyMetaError } from "@/lib/meta-errors";
import { cn } from "@/lib/utils";
import type { InboxAgent, MessageResponse } from "@/types/inbox";

import { agentName, QUICK_REACTIONS } from "./inbox-utils";

const mediaCache = new Map<string, string>();

function useMedia(conversationId: string, msg: MessageResponse, auto: boolean) {
  const key = msg.id;
  const [url, setUrl] = useState<string | null>(mediaCache.get(key) ?? null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    if (mediaCache.has(key)) return setUrl(mediaCache.get(key)!);
    setState("loading");
    try {
      const res = await api.get(`/conversations/${conversationId}/messages/${msg.id}/media`, { responseType: "blob" });
      const u = URL.createObjectURL(res.data as Blob);
      mediaCache.set(key, u);
      setUrl(u);
      setState("idle");
    } catch {
      setState("error");
      setError("Media unavailable (WhatsApp keeps files for 30 days)");
    }
  };
  useEffect(() => {
    if (auto && !url && msg.media_url && !msg.id.startsWith("tmp_")) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, msg.id]);
  return { url, state, error, load };
}

function FailedNotice({ msg, canRetry, onRetry }: { msg: MessageResponse; canRetry: boolean; onRetry: () => void }) {
  const e = friendlyMetaError(msg.error_code, msg.error_message);
  const btn = "inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold transition";
  return (
    <div role="alert" className="mt-2 rounded-xl border border-red-100 bg-red-50/70 p-2.5 text-left">
      <div className="flex gap-2">
        <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold leading-snug text-red-700">{e.title}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{e.hint}</p>
        </div>
      </div>
      {(e.action || canRetry) && (
        <div className="mt-2 flex flex-wrap gap-1.5 sm:pl-8">
          {e.action &&
            (e.action.external ? (
              <a href={e.action.href} target="_blank" rel="noopener noreferrer" className={cn(btn, "bg-slate-900 text-white hover:bg-slate-700")}>
                {e.action.label} <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : (
              <Link href={e.action.href} className={cn(btn, "bg-slate-900 text-white hover:bg-slate-700")}>
                {e.action.label}
              </Link>
            ))}
          {canRetry && (
            <button onClick={onRetry} className={cn(btn, "border border-red-200 bg-white text-red-700 hover:bg-red-50")}>
              <RotateCw className="h-3 w-3" aria-hidden="true" /> Retry
            </button>
          )}
        </div>
      )}
      {(e.raw || e.code) && (
        <details className="mt-1.5 text-[11px] text-slate-500 sm:pl-8">
          <summary className="cursor-pointer select-none font-medium hover:text-slate-700">Technical details</summary>
          <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {e.code && <span className="font-semibold">Meta code {e.code}. </span>}
            {e.raw}
          </p>
        </details>
      )}
    </div>
  );
}

function StatusTicks({ status }: { status: string }) {
  if (status === "sending") return <Clock className="h-3.5 w-3.5 text-slate-400" aria-label="Sending" />;
  if (status === "failed") return <AlertCircle className="h-3.5 w-3.5 text-red-500" aria-label="Failed" />;
  if (status === "read") return <CheckCheck className="h-3.5 w-3.5 text-sky-500" aria-label="Read" />;
  if (status === "delivered") return <CheckCheck className="h-3.5 w-3.5 text-slate-400" aria-label="Delivered" />;
  return <Check className="h-3.5 w-3.5 text-slate-400" aria-label="Sent" />;
}

function linkify(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all text-sky-700 underline">
        {p}
      </a>
    ) : (
      <span key={i}>{p}</span>
    )
  );
}

export const MessageItem = memo(function MessageItem({
  msg,
  conversationId,
  agents,
  meId,
  quoted,
  translation,
  highlight,
  onReply,
  onReact,
  onRetry,
  onTranslate,
  onTranscribe,
  onCopy,
  canWrite,
}: {
  msg: MessageResponse;
  conversationId: string;
  agents: InboxAgent[];
  meId?: string;
  quoted?: MessageResponse | null;
  translation?: string | "loading";
  highlight?: string;
  onReply: (m: MessageResponse) => void;
  onReact: (m: MessageResponse, emoji: string) => void;
  onRetry: (m: MessageResponse) => void;
  onTranslate: (m: MessageResponse) => void;
  onTranscribe: (m: MessageResponse) => void;
  onCopy: (text: string) => void;
  canWrite: boolean;
}) {
  const [reactOpen, setReactOpen] = useState(false);
  const p = (msg.payload ?? {}) as Record<string, unknown>;
  const reactions = (p.reactions ?? {}) as Record<string, string>;

  if (msg.direction === "note") {
    const mentions = (p.mentions as string[] | undefined) ?? [];
    return (
      <div className="flex justify-center px-2 py-1">
        <div className="w-full max-w-[560px] rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm shadow-sm">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <Lock className="h-3 w-3" /> Internal note · {msg.sent_by_id ? agentName(agents, msg.sent_by_id, meId) : "AI Assistant"}
            <span className="ml-auto font-normal text-amber-700/80">{format(new Date(msg.created_at), "HH:mm")}</span>
          </div>
          <p className="whitespace-pre-wrap break-words text-amber-950">{msg.content}</p>
          {mentions.length > 0 && (
            <p className="mt-1 text-xs text-amber-700">Mentioned: {mentions.map((m) => agentName(agents, m, meId)).join(", ")}</p>
          )}
        </div>
      </div>
    );
  }

  const out = msg.direction === "outbound";
  const source = (msg.payload as { source?: string } | undefined)?.source;
  const fromPhone = out && (source === "phone_app" || source === "phone_history");
  const isBot = out && !msg.sent_by_id && !fromPhone;
  const failed = msg.status === "failed";
  const text = msg.content ?? "";
  const dim = highlight && !text.toLowerCase().includes(highlight.toLowerCase());

  return (
    <div className={cn("group flex px-2 py-0.5", out ? "justify-end" : "justify-start", dim && "opacity-35")}>
      <div className={cn("relative flex max-w-[min(90%,560px)] sm:max-w-[min(78%,560px)] items-end gap-1", out ? "flex-row-reverse" : "flex-row")}>
        <div
          className={cn(
            "relative min-w-[84px] rounded-2xl px-3 py-2 text-[14px] leading-relaxed shadow-sm",
            out ? "rounded-br-md" : "rounded-bl-md",
            failed ? "bg-white ring-1 ring-red-200" : out ? (isBot ? "bg-[#e8f4fd] ring-1 ring-sky-100" : "bg-[#d9fdd3] ring-1 ring-[#c6efc0]") : "bg-white ring-1 ring-slate-100"
          )}
        >
          {out && (
            <p className={cn("mb-0.5 flex items-center gap-1 text-[11px] font-semibold", isBot ? "text-sky-700" : "text-brand-dark")}>
              {isBot ? <Bot className="h-3 w-3" /> : fromPhone ? <Smartphone className="h-3 w-3" /> : <User className="h-3 w-3" />}
              {isBot ? (msg.message_type === "template" ? "Campaign / automation" : "Bot") : fromPhone ? "Sent from phone" : agentName(agents, msg.sent_by_id, meId)}
            </p>
          )}

          {quoted !== undefined && msg.replied_to_wamid && (
            <div className={cn("mb-1.5 rounded-lg border-l-[3px] px-2 py-1 text-xs", out ? "border-brand bg-white/60" : "border-sky-400 bg-slate-50")}>
              <p className="font-semibold text-slate-600">{quoted ? (quoted.direction === "inbound" ? "Customer" : "You") : "Earlier message"}</p>
              <p className="line-clamp-2 text-slate-500">{quoted?.content || (quoted ? `[${quoted.message_type}]` : "Not loaded")}</p>
            </div>
          )}

          <Body msg={msg} conversationId={conversationId} onTranscribe={onTranscribe} />
          {text && !["location", "contact"].includes(msg.message_type) && !/^(📷 Photo|🎥 Video|🎵 Audio|📄 )/.test(text) && (
            <p className="whitespace-pre-wrap break-words text-slate-800">{linkify(text)}</p>
          )}

          {msg.message_type === "buttons" && Array.isArray(p.buttons) && (
            <div className="mt-2 space-y-1">
              {(p.buttons as string[]).map((b) => (
                <div key={b} className="rounded-lg bg-white/80 py-1.5 text-center text-xs font-semibold text-sky-700 ring-1 ring-slate-200">{b}</div>
              ))}
            </div>
          )}
          {msg.message_type === "list" && !!p.list && (
            <div className="mt-2 rounded-lg bg-white/80 py-1.5 text-center text-xs font-semibold text-sky-700 ring-1 ring-slate-200">
              ☰ {(p.list as { button: string }).button}
            </div>
          )}
          {msg.message_type === "template" && typeof p.footer === "string" && p.footer && (
            <p className="mt-1 text-xs text-slate-500">{p.footer}</p>
          )}

          {translation && (
            <div className="mt-1.5 border-t border-slate-200/80 pt-1.5 text-[13px] text-slate-600">
              {translation === "loading" ? (
                <span className="flex items-center gap-1.5 text-xs"><Loader2 className="h-3 w-3 animate-spin" /> Translating…</span>
              ) : (
                <><span className="mr-1 text-[10px] font-semibold uppercase text-slate-400">Translated</span>{translation}</>
              )}
            </div>
          )}

          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-slate-500">
            {msg.message_type === "template" && <span className="mr-auto rounded bg-white/70 px-1 text-[10px] font-semibold uppercase text-slate-500">Template</span>}
            <span className="tabular-nums">{format(new Date(msg.created_at), "HH:mm")}</span>
            {out && <StatusTicks status={msg.status} />}
          </div>

          {failed && <FailedNotice msg={msg} canRetry={canWrite && !msg.id.startsWith("tmp_")} onRetry={() => onRetry(msg)} />}

          {(reactions.customer || reactions.business) && (
            <div className={cn("absolute -bottom-3 flex gap-0.5 rounded-full bg-white px-1.5 py-0.5 text-xs shadow ring-1 ring-slate-100", out ? "left-2" : "right-2")}>
              {reactions.customer && <span title="Customer reaction">{reactions.customer}</span>}
              {reactions.business && <span title="Your reaction">{reactions.business}</span>}
            </div>
          )}
        </div>

        {/* Hover actions */}
        {!msg.id.startsWith("tmp_") && (
          <div className="relative flex flex-shrink-0 items-center gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            {canWrite && (
              <IconAction label="Reply" onClick={() => onReply(msg)} icon={Reply} />
            )}
            {canWrite && msg.wamid && !msg.wamid.startsWith("bot_") && (
              <IconAction label="React" onClick={() => setReactOpen((v) => !v)} icon={SmilePlus} />
            )}
            {text && <IconAction label="Translate" onClick={() => onTranslate(msg)} icon={Languages} />}
            {text && <IconAction label="Copy" onClick={() => onCopy(text)} icon={Copy} />}
            {reactOpen && (
              <div className={cn("absolute bottom-full z-30 mb-1 flex gap-0.5 rounded-full bg-white p-1 shadow-lg ring-1 ring-slate-200", out ? "right-0" : "left-0")}>
                {QUICK_REACTIONS.map((e) => (
                  <button
                    key={e}
                    onClick={() => {
                      onReact(msg, reactions.business === e ? "" : e);
                      setReactOpen(false);
                    }}
                    className={cn("rounded-full px-1.5 py-0.5 text-lg transition hover:scale-125", reactions.business === e && "bg-brand-50")}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

function IconAction({ label, onClick, icon: Icon }: { label: string; onClick: () => void; icon: React.ComponentType<{ className?: string }> }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className="rounded-full p-1.5 text-slate-400 hover:bg-white hover:text-slate-700 hover:shadow-sm">
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

function Body({ msg, conversationId, onTranscribe }: { msg: MessageResponse; conversationId: string; onTranscribe: (m: MessageResponse) => void }) {
  const t = msg.message_type;
  const p = (msg.payload ?? {}) as Record<string, unknown>;
  const isImage = t === "image" || (t === "product" && !!msg.media_url);
  const media = useMedia(conversationId, msg, isImage);

  if (t === "location") {
    const loc = (p.location ?? {}) as { latitude?: number; longitude?: number; name?: string; address?: string };
    const href = loc.latitude != null ? `https://www.google.com/maps?q=${loc.latitude},${loc.longitude}` : undefined;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="mb-1 flex items-center gap-2.5 rounded-xl bg-white/80 p-2.5 ring-1 ring-slate-200 hover:bg-white">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-500"><MapPin className="h-4 w-4" /></span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-800">{loc.name || "Location"}</span>
          <span className="block truncate text-xs text-slate-500">{loc.address || (loc.latitude != null ? `${loc.latitude}, ${loc.longitude}` : "")}</span>
        </span>
      </a>
    );
  }
  if (t === "contact") {
    const cards = (p.contact_cards as { name: string; phone: string }[] | undefined) ?? (p.contact_card ? [p.contact_card as { name: string; phone: string }] : []);
    return (
      <div className="mb-1 space-y-1">
        {cards.map((c, i) => (
          <div key={i} className="flex items-center gap-2.5 rounded-xl bg-white/80 p-2.5 ring-1 ring-slate-200">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-500"><User className="h-4 w-4" /></span>
            <span className="min-w-0"><span className="block truncate text-sm font-semibold">{c.name}</span><span className="block text-xs text-slate-500">{c.phone}</span></span>
          </div>
        ))}
      </div>
    );
  }
  if (!msg.media_url) {
    if (t === "unsupported") return null;
    return null;
  }
  if (isImage) {
    return (
      <div className="mb-1 overflow-hidden rounded-xl bg-slate-100">
        {media.url ? (
          <a href={media.url} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={media.url} alt={msg.content || "Image"} className="max-h-72 w-full object-cover" />
          </a>
        ) : (
          <div className="flex h-40 w-60 max-w-full items-center justify-center text-xs text-slate-500">
            {media.state === "error" ? media.error : <Loader2 className="h-5 w-5 animate-spin" />}
          </div>
        )}
      </div>
    );
  }
  if (t === "video" || t === "audio") {
    const transcript = p.transcript as string | undefined;
    return (
      <div className="mb-1 space-y-1.5">
        {media.url ? (
          t === "video" ? (
            <video src={media.url} controls className="max-h-72 w-full rounded-xl bg-black" />
          ) : (
            <audio src={media.url} controls className="w-64 max-w-full" />
          )
        ) : (
          <button onClick={media.load} className="flex items-center gap-2 rounded-xl bg-white/80 px-3 py-2.5 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-white">
            {media.state === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : t === "audio" ? <Mic className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            {media.state === "error" ? media.error : t === "audio" ? (p.voice ? "Play voice note" : "Play audio") : "Play video"}
          </button>
        )}
        {t === "audio" && (transcript ? (
          <p className="rounded-lg bg-white/70 px-2 py-1 text-xs italic text-slate-600">“{transcript}”</p>
        ) : msg.direction === "inbound" ? (
          <button onClick={() => onTranscribe(msg)} className="text-xs font-semibold text-brand-dark hover:underline">Transcribe</button>
        ) : null)}
      </div>
    );
  }
  // document
  const filename = (p.filename as string | undefined) || "Document";
  return (
    <button
      onClick={async () => {
        if (!media.url) await media.load();
        const u = mediaCache.get(msg.id);
        if (u) {
          const a = document.createElement("a");
          a.href = u;
          a.download = filename;
          a.click();
        }
      }}
      className="mb-1 flex w-64 max-w-full items-center gap-2.5 rounded-xl bg-white/80 p-2.5 text-left ring-1 ring-slate-200 hover:bg-white"
    >
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-dark"><FileText className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-slate-800">{filename}</span>
        <span className="block text-xs text-slate-500">{media.state === "error" ? media.error : msg.media_mime_type || "File"}</span>
      </span>
      {media.state === "loading" ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : <Download className="h-4 w-4 text-slate-400" />}
    </button>
  );
}
