"use client";

import { useCallback, useEffect, useState } from "react";
import { Globe, Loader2, Pencil, Play, Plus, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

type Param = { name: string; description: string; required: boolean };
type Header = { name: string; value: string | null; value_masked?: string };
type CustomApi = {
  id: string;
  name: string;
  tool_name: string;
  description: string;
  method: "GET" | "POST";
  url: string;
  params: Param[];
  headers: { name: string; value_masked: string }[];
  send_customer: boolean;
  enabled: boolean;
};
type TestResult = { ok: boolean; status: number | null; ms: number | null; body: string; error: string | null };

const EMPTY = {
  name: "",
  description: "",
  method: "GET" as "GET" | "POST",
  url: "",
  params: [] as Param[],
  headers: [] as Header[],
  send_customer: false,
  enabled: true,
};

export function CustomApis({ toolOn, onToast }: { toolOn: boolean; onToast: (t: string, tone?: "success" | "error") => void }) {
  const [items, setItems] = useState<CustomApi[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CustomApi | "new" | null>(null);
  const [testing, setTesting] = useState<CustomApi | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get<CustomApi[]>("/ai-hub/custom-apis");
      setItems(data);
    } catch (e) {
      onToast(getErrorMessage(e), "error");
    } finally {
      setLoading(false);
    }
  }, [onToast]);
  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (a: CustomApi, enabled: boolean) => {
    try {
      await api.put(`/ai-hub/custom-apis/${a.id}`, {
        ...a,
        enabled,
        headers: a.headers.map((h) => ({ name: h.name, value: null })),
      });
      setItems((xs) => xs.map((x) => (x.id === a.id ? { ...x, enabled } : x)));
    } catch (e) {
      onToast(getErrorMessage(e), "error");
    }
  };

  const remove = async (a: CustomApi) => {
    if (!window.confirm(`Delete "${a.name}"? The AI will stop using it.`)) return;
    try {
      await api.delete(`/ai-hub/custom-apis/${a.id}`);
      setItems((xs) => xs.filter((x) => x.id !== a.id));
      onToast("API deleted", "success");
    } catch (e) {
      onToast(getErrorMessage(e), "error");
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Globe className="h-4 w-4 text-primary" /> Custom APIs
          </p>
          <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
            Connect your own system (order status, stock, booking slots, your CRM). The AI calls it during a WhatsApp chat
            when the description matches, and answers the customer from the response. HTTPS only, up to 10 APIs.
          </p>
        </div>
        <Button size="sm" onClick={() => setEditing("new")} disabled={items.length >= 10}>
          <Plus className="h-4 w-4" /> Add API
        </Button>
      </div>

      {!toolOn && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Turn on <b>API Request</b> above, or the AI won&apos;t use these APIs.
        </p>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          No APIs yet. Example: <b>Order status</b> — GET https://yourshop.com/api/orders/{"{{order_id}}"}
        </p>
      ) : (
        <div className="space-y-2">
          {items.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">{a.method}</span>
                  <p className="text-sm font-semibold">{a.name}</p>
                </div>
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{a.url}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{a.description}</p>
              </div>
              <div className="flex items-center gap-1">
                <Button size="sm" variant="outline" onClick={() => setTesting(a)}>
                  <Play className="h-3.5 w-3.5" /> Test
                </Button>
                <Button size="icon" variant="ghost" onClick={() => setEditing(a)} aria-label={`Edit ${a.name}`}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" onClick={() => remove(a)} aria-label={`Delete ${a.name}`}>
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
                <Switch checked={a.enabled} onCheckedChange={(v) => toggle(a, v)} aria-label={`${a.name} on/off`} />
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <ApiForm
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setItems((xs) => (xs.some((x) => x.id === saved.id) ? xs.map((x) => (x.id === saved.id ? saved : x)) : [...xs, saved]));
            setEditing(null);
            onToast("API saved", "success");
          }}
        />
      )}
      {testing && <ApiTest api={testing} onClose={() => setTesting(null)} />}
    </div>
  );
}

function ApiForm({ initial, onClose, onSaved }: { initial: CustomApi | null; onClose: () => void; onSaved: (a: CustomApi) => void }) {
  const [f, setF] = useState(() =>
    initial
      ? { ...initial, headers: initial.headers.map((h) => ({ name: h.name, value: null, value_masked: h.value_masked }) as Header) }
      : { ...EMPTY }
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setParam = (i: number, p: Partial<Param>) => setF((x) => ({ ...x, params: x.params.map((q, j) => (j === i ? { ...q, ...p } : q)) }));
  const setHeader = (i: number, h: Partial<Header>) => setF((x) => ({ ...x, headers: x.headers.map((q, j) => (j === i ? { ...q, ...h } : q)) }));

  const save = async () => {
    setSaving(true);
    setError(null);
    const body = {
      name: f.name,
      description: f.description,
      method: f.method,
      url: f.url,
      params: f.params.filter((p) => p.name.trim()),
      headers: f.headers.filter((h) => h.name.trim()).map((h) => ({ name: h.name.trim(), value: h.value })),
      send_customer: f.send_customer,
      enabled: f.enabled,
    };
    try {
      const { data } = initial
        ? await api.put<CustomApi>(`/ai-hub/custom-apis/${initial.id}`, body)
        : await api.post<CustomApi>("/ai-hub/custom-apis", body);
      onSaved(data);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose}>
      <DialogHeader>
        <DialogTitle>{initial ? "Edit API" : "Add API"}</DialogTitle>
        <DialogClose onClose={onClose} />
      </DialogHeader>
      <DialogContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="api-name">Name</Label>
          <Input id="api-name" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Order status" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="api-desc">When should the AI use it?</Label>
          <Textarea id="api-desc" rows={2} maxLength={600} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })}
            placeholder="When the customer asks where their order is or when it will arrive." />
          <p className="text-[11px] text-muted-foreground">The AI decides from this sentence, so be specific.</p>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-2">
          <div className="space-y-1.5">
            <Label htmlFor="api-method">Method</Label>
            <Select id="api-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as "GET" | "POST" })}>
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="api-url">URL</Label>
            <Input id="api-url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://yourshop.com/api/orders/{{order_id}}" className="font-mono text-xs" />
          </div>
        </div>
        <p className="-mt-2 text-[11px] text-muted-foreground">
          Use <code>{"{{name}}"}</code> to put a value in the URL. Other values go as query (GET) or JSON body (POST).{" "}
          <code>{"{{customer_phone}}"}</code> and <code>{"{{customer_name}}"}</code> are filled automatically.
        </p>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Values the AI collects</Label>
            <Button type="button" size="sm" variant="ghost" disabled={f.params.length >= 8}
              onClick={() => setF({ ...f, params: [...f.params, { name: "", description: "", required: true }] })}>
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
          {f.params.length === 0 && <p className="text-[11px] text-muted-foreground">None — the API is called without extra values.</p>}
          {f.params.map((p, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={p.name} onChange={(e) => setParam(i, { name: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") })} placeholder="order_id" className="w-32 font-mono text-xs" aria-label="Value name" />
              <Input value={p.description} onChange={(e) => setParam(i, { description: e.target.value })} placeholder="Order number from the customer" className="text-xs" aria-label="What it is" />
              <label className="flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground">
                <input type="checkbox" checked={p.required} onChange={(e) => setParam(i, { required: e.target.checked })} /> Required
              </label>
              <button type="button" onClick={() => setF({ ...f, params: f.params.filter((_, j) => j !== i) })} aria-label="Remove value" className="text-muted-foreground hover:text-red-600">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Headers (e.g. your API key)</Label>
            <Button type="button" size="sm" variant="ghost" disabled={f.headers.length >= 10}
              onClick={() => setF({ ...f, headers: [...f.headers, { name: "", value: "" }] })}>
              <Plus className="h-3.5 w-3.5" /> Add
            </Button>
          </div>
          {f.headers.map((h, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={h.name} onChange={(e) => setHeader(i, { name: e.target.value })} placeholder="Authorization" className="w-36 font-mono text-xs" aria-label="Header name" />
              <Input value={h.value ?? ""} onChange={(e) => setHeader(i, { value: e.target.value })}
                placeholder={h.value === null ? `Saved (${h.value_masked}) — type to replace` : "Bearer sk_live_…"} className="font-mono text-xs" aria-label="Header value" />
              <button type="button" onClick={() => setF({ ...f, headers: f.headers.filter((_, j) => j !== i) })} aria-label="Remove header" className="text-muted-foreground hover:text-red-600">
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground">Header values are stored encrypted and never shown again.</p>
        </div>

        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={f.send_customer} onChange={(e) => setF({ ...f, send_customer: e.target.checked })} />
          <span>Also send the customer&apos;s WhatsApp number and name (<code>customer_phone</code>, <code>customer_name</code>)</span>
        </label>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={saving || !f.name.trim() || !f.url.trim()}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

function ApiTest({ api: a, onClose }: { api: CustomApi; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<TestResult | null>(null);

  const run = async () => {
    setBusy(true);
    setRes(null);
    try {
      const { data } = await api.post<TestResult>(`/ai-hub/custom-apis/${a.id}/test`, { values });
      setRes(data);
    } catch (e) {
      setRes({ ok: false, status: null, ms: null, body: "", error: getErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose}>
      <DialogHeader>
        <DialogTitle>Test “{a.name}”</DialogTitle>
        <DialogClose onClose={onClose} />
      </DialogHeader>
      <DialogContent className="space-y-3">
        <p className="font-mono text-[11px] text-muted-foreground">{a.method} {a.url}</p>
        {a.params.map((p) => (
          <div key={p.name} className="space-y-1">
            <Label htmlFor={`t-${p.name}`}>{p.name}{p.required && " *"}</Label>
            <Input id={`t-${p.name}`} value={values[p.name] ?? ""} onChange={(e) => setValues({ ...values, [p.name]: e.target.value })} placeholder={p.description} />
          </div>
        ))}
        {a.send_customer && <p className="text-[11px] text-muted-foreground">Test uses customer_phone 919999999999 and customer_name “Test Customer”.</p>}
        {res && (
          <div className={cn("rounded-lg border p-3 text-xs", res.ok ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50")}>
            <p className="font-semibold">
              {res.error ? res.error : `HTTP ${res.status} · ${res.ms} ms`}
            </p>
            {res.body && <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">{res.body}</pre>}
          </div>
        )}
      </DialogContent>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Close</Button>
        <Button onClick={run} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Run test
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
