"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { TemplateListResponse, TemplateResponse } from "@/types/templates";

import { Field, inputCls, Modal } from "./primitives";

export interface SendPayload {
  message_type: string;
  content?: string;
  media_id?: string;
  media_mime_type?: string;
  filename?: string;
  template_id?: string;
  template_variables?: Record<string, string>;
  buttons?: string[];
  list_message?: { button: string; rows: { title: string; description?: string }[] };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contact_card?: { name: string; phone: string };
  product_id?: string;
}

let templateCache: TemplateResponse[] | null = null;

export function TemplateDialog({
  open,
  onClose,
  onSend,
  contactName,
  windowOpen,
}: {
  open: boolean;
  onClose: () => void;
  onSend: (p: SendPayload) => Promise<boolean>;
  contactName: string;
  windowOpen: boolean;
}) {
  const [templates, setTemplates] = useState<TemplateResponse[] | null>(templateCache);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<TemplateResponse | null>(null);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSel(null);
    setVars({});
    setQ("");
    api
      .get<TemplateListResponse>("/templates")
      .then(({ data }) => {
        templateCache = data.items;
        setTemplates(data.items);
      })
      .catch((e) => setError(getErrorMessage(e, "Could not load templates")));
  }, [open]);

  const needed = useMemo(
    () => (sel ? Array.from(new Set((sel.body_text || "").match(/\{\{(\d+)\}\}/g)?.map((m) => m.replace(/\D/g, "")) ?? [])).sort((a, b) => +a - +b) : []),
    [sel]
  );
  const preview = useMemo(() => {
    let t = sel?.body_text || "";
    needed.forEach((n) => (t = t.replaceAll(`{{${n}}}`, vars[n] || `{{${n}}}`)));
    return t;
  }, [sel, vars, needed]);

  const list = (templates ?? []).filter((t) => t.name.toLowerCase().includes(q.toLowerCase()) || (t.body_text || "").toLowerCase().includes(q.toLowerCase()));
  const approved = list.filter((t) => t.status === "approved");
  const others = list.filter((t) => t.status !== "approved");
  const missing = needed.filter((n) => !vars[n]?.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Send a template"
      description={windowOpen ? "Approved WhatsApp templates can be sent any time." : "The 24-hour window is closed — only an approved template can restart the conversation."}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!sel || sending || missing.length > 0}
            onClick={async () => {
              if (!sel) return;
              setSending(true);
              const ok = await onSend({ message_type: "template", template_id: sel.id, template_variables: vars });
              setSending(false);
              if (ok) onClose();
            }}
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send template
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[1fr_1.1fr]">
        <div className="min-w-0 space-y-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" className={cn(inputCls, "pl-9")} />
          </div>
          <div className="max-h-[46vh] space-y-1 overflow-y-auto pr-1">
            {templates === null && !error && <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
            {error && <p className="py-4 text-sm text-red-600">{error}</p>}
            {templates && approved.length === 0 && (
              <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">No approved templates yet. Create one in Templates and wait for Meta’s approval.</p>
            )}
            {approved.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setSel(t);
                  setVars({});
                }}
                className={cn("w-full rounded-lg border px-3 py-2 text-left transition", sel?.id === t.id ? "border-brand bg-brand-50" : "border-border hover:bg-muted/60")}
              >
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className="truncate">{t.name}</span>
                  <span className="ml-auto flex-shrink-0 rounded bg-emerald-100 px-1.5 text-[10px] font-semibold uppercase text-emerald-700">Approved</span>
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{t.body_text}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{t.language} · {t.category}</p>
              </button>
            ))}
            {others.length > 0 && (
              <>
                <p className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Not sendable yet</p>
                {others.map((t) => (
                  <div key={t.id} className="rounded-lg border border-dashed border-border px-3 py-2 opacity-70">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{t.name}</span>
                      <span className="ml-auto rounded bg-slate-100 px-1.5 text-[10px] font-semibold uppercase text-slate-600">{t.status}</span>
                    </p>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          {sel ? (
            <>
              {needed.length > 0 && (
                <div className="space-y-2">
                  {needed.map((n) => (
                    <Field key={n} label={`Variable {{${n}}}`}>
                      <div className="flex gap-1.5">
                        <input value={vars[n] ?? ""} onChange={(e) => setVars((v) => ({ ...v, [n]: e.target.value }))} className={inputCls} placeholder={n === "1" ? contactName : "Value"} />
                        {n === "1" && contactName && !vars[n] && (
                          <button onClick={() => setVars((v) => ({ ...v, [n]: contactName }))} className="flex-shrink-0 rounded-lg border border-border px-2 text-xs font-medium hover:bg-muted">Use name</button>
                        )}
                      </div>
                    </Field>
                  ))}
                </div>
              )}
              <div className="rounded-xl bg-[#efeae2] p-3">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Preview</p>
                <div className="ml-auto max-w-[95%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#dcf8e8] px-3 py-2 text-sm text-slate-800 shadow-sm">
                  {sel.header_type === "text" && sel.header_content && <p className="mb-1 font-semibold">{sel.header_content}</p>}
                  {preview}
                  {sel.footer_text && <p className="mt-1 text-xs text-slate-500">{sel.footer_text}</p>}
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-[160px] items-center justify-center rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Choose a template to fill in its variables and preview it.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

export function InteractiveDialog({
  open,
  kind,
  onClose,
  onSend,
  initialText,
}: {
  open: boolean;
  kind: "buttons" | "list";
  onClose: () => void;
  onSend: (p: SendPayload) => Promise<boolean>;
  initialText: string;
}) {
  const [text, setText] = useState("");
  const [buttons, setButtons] = useState<string[]>(["", ""]);
  const [listBtn, setListBtn] = useState("View options");
  const [rows, setRows] = useState<{ title: string; description: string }[]>([{ title: "", description: "" }, { title: "", description: "" }]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) setText(initialText);
  }, [open, initialText]);

  const cleanButtons = buttons.map((b) => b.trim()).filter(Boolean);
  const cleanRows = rows.filter((r) => r.title.trim());
  const dupButtons = new Set(cleanButtons.map((b) => b.toLowerCase())).size !== cleanButtons.length;
  const valid = text.trim() && (kind === "buttons" ? cleanButtons.length > 0 && !dupButtons : cleanRows.length > 0 && listBtn.trim());

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={kind === "buttons" ? "Send reply buttons" : "Send a list message"}
      description={kind === "buttons" ? "Up to 3 tappable buttons (20 characters each). The customer's tap comes back as a reply." : "Up to 10 options the customer picks from a menu."}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!valid || sending}
            onClick={async () => {
              setSending(true);
              const ok = await onSend(
                kind === "buttons"
                  ? { message_type: "buttons", content: text, buttons: cleanButtons }
                  : { message_type: "list", content: text, list_message: { button: listBtn.trim(), rows: cleanRows.map((r) => ({ title: r.title.trim(), ...(r.description.trim() ? { description: r.description.trim() } : {}) })) } }
              );
              setSending(false);
              if (ok) onClose();
            }}
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Message">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1024} rows={3} className={cn(inputCls, "h-auto py-2")} placeholder="How can we help you today?" />
        </Field>
        {kind === "buttons" ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Buttons</p>
            {buttons.map((b, i) => (
              <div key={i} className="flex gap-2">
                <div className="relative flex-1">
                  <input value={b} maxLength={20} onChange={(e) => setButtons((bs) => bs.map((x, j) => (j === i ? e.target.value : x)))} className={inputCls} placeholder={`Button ${i + 1}`} />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">{b.length}/20</span>
                </div>
                {buttons.length > 1 && (
                  <button onClick={() => setButtons((bs) => bs.filter((_, j) => j !== i))} className="rounded-lg px-2 text-slate-400 hover:bg-muted hover:text-red-600" aria-label="Remove button"><Trash2 className="h-4 w-4" /></button>
                )}
              </div>
            ))}
            {dupButtons && <p className="text-xs text-red-600">Button labels must be different.</p>}
            {buttons.length < 3 && (
              <button onClick={() => setButtons((bs) => [...bs, ""])} className="flex items-center gap-1 text-sm font-semibold text-brand-dark hover:underline"><Plus className="h-4 w-4" /> Add button</button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <Field label="Menu button label">
              <input value={listBtn} maxLength={20} onChange={(e) => setListBtn(e.target.value)} className={inputCls} />
            </Field>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Options</p>
            {rows.map((r, i) => (
              <div key={i} className="flex gap-2">
                <input value={r.title} maxLength={24} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className={cn(inputCls, "w-2/5")} placeholder={`Option ${i + 1}`} />
                <input value={r.description} maxLength={72} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} className={inputCls} placeholder="Description (optional)" />
                {rows.length > 1 && (
                  <button onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} className="rounded-lg px-2 text-slate-400 hover:bg-muted hover:text-red-600" aria-label="Remove option"><Trash2 className="h-4 w-4" /></button>
                )}
              </div>
            ))}
            {rows.length < 10 && (
              <button onClick={() => setRows((rs) => [...rs, { title: "", description: "" }])} className="flex items-center gap-1 text-sm font-semibold text-brand-dark hover:underline"><Plus className="h-4 w-4" /> Add option</button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function LocationDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (p: SendPayload) => Promise<boolean> }) {
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [sending, setSending] = useState(false);
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const la = parseFloat(lat), lo = parseFloat(lng);
  const valid = !isNaN(la) && !isNaN(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Share a location"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!valid || sending}
            onClick={async () => {
              setSending(true);
              const ok = await onSend({ message_type: "location", location: { latitude: la, longitude: lo, ...(name.trim() ? { name: name.trim() } : {}), ...(address.trim() ? { address: address.trim() } : {}) } });
              setSending(false);
              if (ok) onClose();
            }}
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send location
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Latitude"><input value={lat} onChange={(e) => setLat(e.target.value)} className={inputCls} placeholder="28.6139" inputMode="decimal" /></Field>
          <Field label="Longitude"><input value={lng} onChange={(e) => setLng(e.target.value)} className={inputCls} placeholder="77.2090" inputMode="decimal" /></Field>
        </div>
        <button
          type="button"
          onClick={() => {
            setGeoErr(null);
            if (!navigator.geolocation) return setGeoErr("Location isn't available in this browser.");
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                setLat(pos.coords.latitude.toFixed(6));
                setLng(pos.coords.longitude.toFixed(6));
              },
              () => setGeoErr("Location permission was denied.")
            );
          }}
          className="text-sm font-semibold text-brand-dark hover:underline"
        >
          Use my current location
        </button>
        {geoErr && <p className="text-xs text-red-600">{geoErr}</p>}
        <Field label="Place name (optional)"><input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Our store" /></Field>
        <Field label="Address (optional)"><input value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} className={inputCls} placeholder="Street, city" /></Field>
      </div>
    </Modal>
  );
}

export function ContactCardDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (p: SendPayload) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [sending, setSending] = useState(false);
  const valid = name.trim() && phone.replace(/\D/g, "").length >= 7;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Share a contact card"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!valid || sending}
            onClick={async () => {
              setSending(true);
              const ok = await onSend({ message_type: "contact", contact_card: { name: name.trim(), phone: phone.trim() } });
              setSending(false);
              if (ok) onClose();
            }}
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Support desk" /></Field>
        <Field label="Phone (with country code)"><input value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} placeholder="+91 98765 43210" inputMode="tel" /></Field>
      </div>
    </Modal>
  );
}

interface Product {
  id: string;
  name: string;
  price: number;
  currency: string;
  image_url: string | null;
  is_active: boolean;
  description: string | null;
}

export function ProductDialog({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (p: SendPayload) => Promise<boolean> }) {
  const [items, setItems] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    api
      .get<Product[]>("/catalogue/products")
      .then(({ data }) => setItems(data.filter((p) => p.is_active)))
      .catch((e) => setError(getErrorMessage(e, "Could not load the catalogue")));
  }, [open]);
  const list = (items ?? []).filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title="Share a product" description="Sends the product photo (when it has a public image link), name, price and description from your DeenX catalogue.">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className={cn(inputCls, "pl-9")} />
        </div>
        {items === null && !error && <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        {items && list.length === 0 && <p className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">No active products. Add products in Catalogue.</p>}
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {list.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-lg border border-border p-2">
              {p.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image_url} alt="" className="h-11 w-11 rounded-md object-cover" />
              ) : (
                <div className="h-11 w-11 rounded-md bg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{p.name}</p>
                <p className="text-xs text-muted-foreground">{p.currency === "INR" ? "₹" : p.currency + " "}{(p.price / 100).toLocaleString("en-IN")}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={!!sending}
                onClick={async () => {
                  setSending(p.id);
                  const ok = await onSend({ message_type: "product", product_id: p.id });
                  setSending(null);
                  if (ok) onClose();
                }}
              >
                {sending === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send"}
              </Button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
