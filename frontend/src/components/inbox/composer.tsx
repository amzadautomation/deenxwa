"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  Ban,
  Clock,
  FileText,
  Image as ImageIcon,
  LayoutList,
  Languages,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MousePointerClick,
  Package,
  Paperclip,
  Send,
  Smile,
  Sparkles,
  UserSquare,
  Wand2,
  X,
  Zap,
} from "lucide-react";

import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { InboxAgent, MessageResponse, QuickReply } from "@/types/inbox";

import {
  ContactCardDialog,
  InteractiveDialog,
  LocationDialog,
  ProductDialog,
  type SendPayload,
  TemplateDialog,
} from "./composer-dialogs";
import { EMOJIS, LANGUAGES } from "./inbox-utils";
import { MenuItem, Popover } from "./primitives";

interface Upload {
  media_id: string;
  mime_type: string;
  filename: string;
  kind: "image" | "video" | "audio" | "document";
  size: number;
  previewUrl?: string;
}

const ACCEPT: Record<string, string> = {
  media: "image/jpeg,image/png,video/mp4,video/3gpp",
  audio: "audio/aac,audio/mp4,audio/mpeg,audio/amr,audio/ogg,.mp3,.m4a,.ogg,.aac",
  document: ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv",
};

export function Composer({
  conversationId,
  contactName,
  windowOpen,
  blocked,
  agents,
  meId,
  quickReplies,
  replyTo,
  onCancelReply,
  onSend,
  onNote,
  onToast,
  onEditQuickReplies,
}: {
  conversationId: string;
  contactName: string;
  windowOpen: boolean;
  blocked: boolean;
  agents: InboxAgent[];
  meId?: string;
  quickReplies: QuickReply[];
  replyTo: MessageResponse | null;
  onCancelReply: () => void;
  onSend: (p: SendPayload & { reply_to_message_id?: string }) => Promise<boolean>;
  onNote: (text: string, mentions: string[]) => Promise<boolean>;
  onToast: (text: string, tone?: "success" | "error" | "info") => void;
  onEditQuickReplies: () => void;
}) {
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState("");
  const [upload, setUpload] = useState<Upload | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState<null | "attach" | "emoji" | "ai" | "qr" | "translate">(null);
  const [dialog, setDialog] = useState<null | "template" | "buttons" | "list" | "location" | "contact" | "product">(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [mentions, setMentions] = useState<{ id: string; name: string }[]>([]);
  const [slashIdx, setSlashIdx] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [accept, setAccept] = useState(ACCEPT.media);

  // Drafts are kept per conversation while the page is open
  const drafts = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    setText(drafts.current.get(conversationId) ?? "");
    setUpload(null);
    setMentions([]);
    setMode("reply");
  }, [conversationId]);
  useEffect(() => {
    drafts.current.set(conversationId, text);
  }, [text, conversationId]);

  // auto-grow
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 180) + "px";
  }, [text]);

  useEffect(() => {
    if (replyTo) {
      setMode("reply");
      taRef.current?.focus();
    }
  }, [replyTo]);

  const replyLocked = mode === "reply" && (!windowOpen || blocked);

  // Show the customer blue ticks + "typing…" while the agent types a
  // reply. Meta's bubble lasts ~25 s, so refresh it at most every 20 s.
  const lastTyping = useRef(0);
  const pingTyping = () => {
    if (mode !== "reply" || replyLocked) return;
    const now = Date.now();
    if (now - lastTyping.current < 20000) return;
    lastTyping.current = now;
    api.post(`/conversations/${conversationId}/typing`).catch(() => {});
  };
  useEffect(() => {
    lastTyping.current = 0;
  }, [conversationId]);

  // "/" quick replies
  const slash = mode === "reply" && text.startsWith("/") && !text.includes("\n") ? text.slice(1).toLowerCase() : null;
  const slashMatches = useMemo(
    () => (slash === null ? [] : quickReplies.filter((q) => q.shortcut.toLowerCase().includes(slash) || q.text.toLowerCase().includes(slash)).slice(0, 8)),
    [slash, quickReplies]
  );
  // "@" mentions in notes
  const atMatch = mode === "note" ? /(?:^|\s)@([\w.]*)$/.exec(text) : null;
  const mentionMatches = atMatch ? agents.filter((a) => a.full_name.toLowerCase().includes(atMatch[1].toLowerCase())).slice(0, 6) : [];

  const atQuery = atMatch?.[1];
  useEffect(() => setSlashIdx(0), [slash, atQuery]);

  const insert = (s: string) => {
    const ta = taRef.current;
    if (!ta) return setText((t) => t + s);
    const start = ta.selectionStart ?? text.length;
    const end = ta.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(start + s.length, start + s.length);
    });
  };

  const pickMention = (a: InboxAgent) => {
    setText((t) => t.replace(/@([\w.]*)$/, `@${a.full_name} `));
    setMentions((m) => (m.some((x) => x.id === a.user_id) ? m : [...m, { id: a.user_id, name: a.full_name }]));
    taRef.current?.focus();
  };

  const send = async () => {
    if (sending) return;
    const body = text.trim();
    if (mode === "note") {
      if (!body) return;
      setSending(true);
      const ids = mentions.filter((m) => body.includes(`@${m.name}`)).map((m) => m.id);
      const ok = await onNote(body, ids);
      setSending(false);
      if (ok) {
        setText("");
        setMentions([]);
      }
      return;
    }
    if (replyLocked) return;
    if (!body && !upload) return;
    setSending(true);
    const payload: SendPayload & { reply_to_message_id?: string } = upload
      ? { message_type: upload.kind, media_id: upload.media_id, media_mime_type: upload.mime_type, filename: upload.filename, content: body || undefined }
      : { message_type: "text", content: body };
    if (replyTo) payload.reply_to_message_id = replyTo.id;
    setText("");
    const prevUpload = upload;
    setUpload(null);
    const ok = await onSend(payload);
    setSending(false);
    if (!ok) {
      setText(body);
      setUpload(prevUpload);
    } else {
      onCancelReply();
    }
    taRef.current?.focus();
  };

  const sendDialog = async (p: SendPayload) => {
    const ok = await onSend(replyTo ? { ...p, reply_to_message_id: replyTo.id } : p);
    if (ok) onCancelReply();
    return ok;
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", f);
      const { data } = await api.post<Upload>(`/conversations/${conversationId}/media`, form, { headers: { "Content-Type": "multipart/form-data" } });
      setUpload({ ...data, previewUrl: data.kind === "image" ? URL.createObjectURL(f) : undefined });
      taRef.current?.focus();
    } catch (e) {
      onToast(getErrorMessage(e, "Upload failed"), "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const ai = async (kind: "suggest" | "rewrite" | "translate", arg?: string) => {
    setMenu(null);
    if (kind !== "suggest" && !text.trim()) return onToast("Type something first, then let AI improve it.", "info");
    setAiBusy(kind);
    try {
      if (kind === "suggest") {
        const { data } = await api.post<{ suggestion: string }>(`/conversations/${conversationId}/ai/suggest`);
        setText(data.suggestion);
      } else if (kind === "rewrite") {
        const { data } = await api.post<{ text: string }>(`/conversations/${conversationId}/ai/rewrite`, { text, style: arg });
        setText(data.text);
      } else {
        const { data } = await api.post<{ text: string }>(`/conversations/${conversationId}/ai/translate`, { text, target_language: arg });
        setText(data.text);
      }
      taRef.current?.focus();
    } catch (e) {
      onToast(getErrorMessage(e, "AI request failed"), "error");
    } finally {
      setAiBusy(null);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const list = slashMatches.length ? slashMatches : mentionMatches;
    if (list.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        return setSlashIdx((i) => (i + 1) % list.length);
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        return setSlashIdx((i) => (i - 1 + list.length) % list.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        if (slashMatches.length) setText(slashMatches[slashIdx].text);
        else pickMention(mentionMatches[slashIdx]);
        return;
      }
      if (e.key === "Escape") return setText((t) => t + " ");
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const openFile = (kind: keyof typeof ACCEPT) => {
    setAccept(ACCEPT[kind]);
    setMenu(null);
    requestAnimationFrame(() => fileRef.current?.click());
  };

  return (
    <div className={cn("flex-shrink-0 border-t border-border px-3 pb-3 pt-2 sm:px-4", mode === "note" ? "bg-amber-50/60" : "bg-card")}>
      <input ref={fileRef} type="file" accept={accept} className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />

      {/* Mode tabs */}
      <div className="mb-2 flex items-center gap-1">
        <button
          onClick={() => setMode("reply")}
          className={cn("whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold transition", mode === "reply" ? "bg-brand-50 text-brand-dark" : "text-slate-500 hover:bg-muted")}
        >
          Reply
        </button>
        <button
          onClick={() => setMode("note")}
          className={cn("flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1 text-sm font-semibold transition", mode === "note" ? "bg-amber-100 text-amber-800" : "text-slate-500 hover:bg-muted")}
        >
          <Lock className="h-3.5 w-3.5" /> Internal note
        </button>
        <span className="ml-auto hidden min-w-0 truncate text-[11px] text-muted-foreground 2xl:block">
          {mode === "note" ? "Only your team sees notes · type @ to mention" : replyLocked ? "" : "Enter to send · / for quick replies"}
        </span>
      </div>

      {replyTo && mode === "reply" && (
        <div className="mb-2 flex items-start gap-2 rounded-lg border-l-[3px] border-brand bg-brand-50/60 px-3 py-1.5 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-brand-dark">Replying to {replyTo.direction === "inbound" ? contactName : "your message"}</p>
            <p className="truncate text-slate-600">{replyTo.content || `[${replyTo.message_type}]`}</p>
          </div>
          <button onClick={onCancelReply} className="rounded p-0.5 text-slate-500 hover:text-foreground" aria-label="Cancel reply"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {upload && mode === "reply" && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border border-border bg-slate-50 p-2">
          {upload.previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={upload.previewUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-dark">
              {upload.kind === "audio" ? <Mic className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{upload.filename}</p>
            <p className="text-xs text-muted-foreground">{(upload.size / 1024).toFixed(0)} KB · {upload.kind === "audio" ? "audio has no caption" : "add a caption below (optional)"}</p>
          </div>
          <button onClick={() => setUpload(null)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600" aria-label="Remove attachment"><X className="h-4 w-4" /></button>
        </div>
      )}

      {replyLocked ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 py-2 pl-3 pr-2 text-amber-900">
          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            {blocked ? <Ban className="h-3.5 w-3.5" aria-hidden="true" /> : <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
          </span>
          <p className="min-w-0 flex-1 text-[12.5px] leading-snug">
            {blocked ? (
              <>
                <span className="font-semibold">Contact is blocked.</span>{" "}
                <span className="text-amber-800/90">Unblock them from the contact panel to reply.</span>
              </>
            ) : (
              <>
                <span className="font-semibold">24-hour window closed.</span>{" "}
                <span className="text-amber-800/90">Only an approved template can be sent until the customer replies.</span>
              </>
            )}
          </p>
          {!blocked && (
            <button
              onClick={() => setDialog("template")}
              className="inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-full bg-brand px-3 text-xs font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-brand-dark"
            >
              <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" /> <span className="min-[400px]:hidden">Template</span><span className="hidden min-[400px]:inline">Send template</span>
            </button>
          )}
        </div>
      ) : (
        <div className="relative">
          {(slashMatches.length > 0 || (slash !== null && quickReplies.length === 0)) && (
            <div className="absolute bottom-full left-0 z-30 mb-2 w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-xl">
              <p className="border-b border-border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quick replies</p>
              {slashMatches.length === 0 ? (
                <p className="px-3 py-3 text-sm text-muted-foreground">No quick replies yet. <button onClick={onEditQuickReplies} className="font-semibold text-brand-dark hover:underline">Create one</button></p>
              ) : (
                slashMatches.map((q, i) => (
                  <button
                    key={q.shortcut + i}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setText(q.text);
                    }}
                    className={cn("block w-full px-3 py-2 text-left text-sm", i === slashIdx ? "bg-brand-50" : "hover:bg-muted")}
                  >
                    <span className="font-semibold text-brand-dark">/{q.shortcut}</span>
                    <span className="ml-2 text-slate-600">{q.text.length > 90 ? q.text.slice(0, 90) + "…" : q.text}</span>
                  </button>
                ))
              )}
            </div>
          )}
          {mentionMatches.length > 0 && (
            <div className="absolute bottom-full left-0 z-30 mb-2 w-64 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
              {mentionMatches.map((a, i) => (
                <button
                  key={a.user_id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickMention(a);
                  }}
                  className={cn("flex w-full items-center gap-2 px-3 py-2 text-left text-sm", i === slashIdx ? "bg-amber-50" : "hover:bg-muted")}
                >
                  <span className={cn("h-2 w-2 rounded-full", a.is_online ? "bg-emerald-500" : "bg-slate-300")} />
                  {a.full_name}
                  {a.user_id === meId && <span className="text-xs text-muted-foreground">(you)</span>}
                </button>
              ))}
            </div>
          )}

          {mode === "reply" && (
            <div className="relative mb-2">
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <Chip icon={Zap} label="Quick Replies" active={menu === "qr"} onClick={() => setMenu(menu === "qr" ? null : "qr")} />
                <Chip icon={AlignLeft} label="Templates" onClick={() => setDialog("template")} />
                <Chip icon={Sparkles} label="AI Assist" accent active={menu === "ai" || menu === "translate"} busy={!!aiBusy} onClick={() => setMenu(menu === "ai" || menu === "translate" ? null : "ai")} />
                <Chip icon={ImageIcon} label="Add Media" busy={uploading} onClick={() => openFile("media")} />
                <Chip icon={UserSquare} label="Contact Card" onClick={() => setDialog("contact")} />
                <Chip icon={MousePointerClick} label="Interactive" active={menu === "attach"} onClick={() => setMenu(menu === "attach" ? null : "attach")} />
              </div>
              <Popover open={menu === "qr"} onClose={() => setMenu(null)} side="top" className="max-h-72 w-80 overflow-y-auto">
                {quickReplies.length === 0 ? (
                  <p className="px-2.5 py-2 text-sm text-muted-foreground">No quick replies yet.</p>
                ) : (
                  quickReplies.map((q, i) => (
                    <MenuItem key={q.shortcut + i} onClick={() => { setText(q.text); setMenu(null); taRef.current?.focus(); }} hint={`/${q.shortcut}`}>
                      {q.text}
                    </MenuItem>
                  ))
                )}
                <div className="mt-1 border-t border-border pt-1">
                  <MenuItem onClick={() => { setMenu(null); onEditQuickReplies(); }}>Manage quick replies…</MenuItem>
                </div>
              </Popover>
              <Popover open={menu === "attach"} onClose={() => setMenu(null)} side="top" className="w-56">
                <MenuItem icon={MousePointerClick} onClick={() => { setMenu(null); setDialog("buttons"); }}>Reply buttons</MenuItem>
                <MenuItem icon={LayoutList} onClick={() => { setMenu(null); setDialog("list"); }}>List message</MenuItem>
                <MenuItem icon={Package} onClick={() => { setMenu(null); setDialog("product"); }}>Product from catalogue</MenuItem>
                <MenuItem icon={MapPin} onClick={() => { setMenu(null); setDialog("location"); }}>Location</MenuItem>
              </Popover>
              <Popover open={menu === "ai"} onClose={() => setMenu(null)} side="top" className="w-60">
                <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">DeenX AI · always editable</p>
                <MenuItem icon={Sparkles} onClick={() => ai("suggest")}>Suggest a reply</MenuItem>
                <MenuItem icon={Wand2} onClick={() => ai("rewrite", "professional")}>Make it professional</MenuItem>
                <MenuItem icon={Wand2} onClick={() => ai("rewrite", "friendly")}>Make it friendlier</MenuItem>
                <MenuItem icon={Wand2} onClick={() => ai("rewrite", "shorter")}>Make it shorter</MenuItem>
                <MenuItem icon={Wand2} onClick={() => ai("rewrite", "grammar")}>Fix spelling &amp; grammar</MenuItem>
                <MenuItem icon={Languages} onClick={() => setMenu("translate")}>Translate to…</MenuItem>
              </Popover>
              <Popover open={menu === "translate"} onClose={() => setMenu(null)} side="top" className="max-h-72 w-52 overflow-y-auto">
                {LANGUAGES.map((l) => (
                  <MenuItem key={l} onClick={() => ai("translate", l)}>{l}</MenuItem>
                ))}
              </Popover>
            </div>
          )}

          <div className="flex items-end gap-2">
            <div className={cn("flex min-w-0 flex-1 items-end gap-0.5 rounded-3xl border bg-card px-1.5 py-1 transition focus-within:ring-2", mode === "note" ? "border-amber-300 focus-within:ring-amber-200" : "border-border focus-within:border-brand focus-within:ring-brand/15")}>
              <div className="relative">
                <ToolBtn label="Emoji" active={menu === "emoji"} onClick={() => setMenu(menu === "emoji" ? null : "emoji")}>
                  <Smile className="h-5 w-5" />
                </ToolBtn>
                <Popover open={menu === "emoji"} onClose={() => setMenu(null)} side="top" className="w-72 p-2">
                  <div className="grid max-h-52 grid-cols-8 gap-0.5 overflow-y-auto">
                    {EMOJIS.map((e) => (
                      <button key={e} onClick={() => insert(e)} className="rounded-md p-1 text-xl hover:bg-muted">{e}</button>
                    ))}
                  </div>
                </Popover>
              </div>
              <textarea
                ref={taRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (e.target.value.trim()) pingTyping();
                }}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={4096}
                placeholder={mode === "note" ? "Write a note for your team…" : upload ? "Add a caption…" : "Type a message…"}
                className="block max-h-[180px] min-h-[36px] min-w-0 flex-1 resize-none self-center bg-transparent px-1.5 py-2 text-[14px] outline-none placeholder:text-muted-foreground"
                aria-label={mode === "note" ? "Internal note" : "Message"}
              />
              {mode === "reply" && (
                <>
                  <ToolBtn label="Attach document" onClick={() => openFile("document")} busy={uploading}>
                    <Paperclip className="h-[18px] w-[18px]" />
                  </ToolBtn>
                  <span className="hidden sm:contents">
                    <ToolBtn label="Photo or video" onClick={() => openFile("media")}>
                      <ImageIcon className="h-[18px] w-[18px]" />
                    </ToolBtn>
                    <ToolBtn label="Send a template" onClick={() => setDialog("template")}>
                      <FileText className="h-[18px] w-[18px]" />
                    </ToolBtn>
                  </span>
                  <ToolBtn label="Audio file" onClick={() => openFile("audio")}>
                    <Mic className="h-[18px] w-[18px]" />
                  </ToolBtn>
                </>
              )}
            </div>
            <button
              onClick={send}
              disabled={sending || uploading || (!text.trim() && !(upload && mode === "reply"))}
              className={cn(
                "flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-white shadow-md transition disabled:opacity-40 disabled:shadow-none",
                mode === "note" ? "bg-amber-600 shadow-amber-600/30 hover:bg-amber-700" : "bg-brand shadow-brand/30 hover:bg-brand-dark"
              )}
              aria-label={mode === "note" ? "Add note" : "Send"}
              title={mode === "note" ? "Add note" : "Send"}
            >
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : mode === "note" ? <Lock className="h-5 w-5" /> : <Send className="h-5 w-5" />}
            </button>
          </div>
          {aiBusy && <p className="mt-1 pl-3 text-xs text-muted-foreground">AI is writing…</p>}
        </div>
      )}

      <TemplateDialog open={dialog === "template"} onClose={() => setDialog(null)} onSend={sendDialog} contactName={contactName} windowOpen={windowOpen} />
      <InteractiveDialog open={dialog === "buttons" || dialog === "list"} kind={dialog === "list" ? "list" : "buttons"} onClose={() => setDialog(null)} onSend={sendDialog} initialText={text} />
      <LocationDialog open={dialog === "location"} onClose={() => setDialog(null)} onSend={sendDialog} />
      <ContactCardDialog open={dialog === "contact"} onClose={() => setDialog(null)} onSend={sendDialog} />
      <ProductDialog open={dialog === "product"} onClose={() => setDialog(null)} onSend={sendDialog} />
    </div>
  );
}

function Chip({ icon: Icon, label, onClick, active, busy, accent }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; active?: boolean; busy?: boolean; accent?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition",
        active ? "border-brand bg-brand-50 text-brand-dark" : accent ? "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100" : "border-border bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
      )}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />}
      {label}
    </button>
  );
}

function ToolBtn({ label, onClick, children, active, busy }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={cn("flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-muted hover:text-slate-800", active && "bg-muted text-slate-800")}
    >
      {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : children}
    </button>
  );
}
