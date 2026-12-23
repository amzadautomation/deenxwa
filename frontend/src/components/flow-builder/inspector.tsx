"use client";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Braces, Copy, Plus, Trash2, X } from "lucide-react";

import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { getDef, nodeIssues, TONES, type FieldDef, type NodeData } from "./node-defs";

const inputCls =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand focus:ring-4 focus:ring-brand/10";

interface FlowOption { id: string; name: string }
interface AgentOption { id: string; name: string }

// Small module-level caches so switching between nodes doesn't refetch.
let flowsCache: Promise<FlowOption[]> | null = null;
let agentsCache: Promise<AgentOption[]> | null = null;
const loadFlows = () =>
  (flowsCache ??= api.get<{ items: { id: string; name: string }[] }>("/flows")
    .then(({ data }) => data.items.map((f) => ({ id: f.id, name: f.name })))
    .catch(() => { flowsCache = null; return []; }));
const loadAgents = () =>
  (agentsCache ??= api.get<{ user: { id: string; full_name: string; email: string } }[]>("/workspaces/current/members")
    .then(({ data }) => data.map((m) => ({ id: m.user.id, name: m.user.full_name || m.user.email })))
    .catch(() => { agentsCache = null; return []; }));

export function Inspector({
  nodeId, type, data, variables, currentFlowId, onChange, onClose, onDuplicate, onDelete,
}: {
  nodeId: string;
  type: string;
  data: NodeData;
  variables: string[];
  currentFlowId: string;
  onChange: (patch: NodeData) => void;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const def = getDef(type);
  const tone = TONES[def.tone];
  const Icon = def.icon;
  const issues = nodeIssues(type, data);

  return (
    <aside className="flex h-full w-full flex-col bg-white" aria-label={`${def.label} settings`}>
      <header className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: tone.solid }}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold text-slate-900">{def.label}</h2>
          <p className="text-[12.5px] leading-snug text-slate-500">{def.description}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close settings"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {def.fields.length === 0 && (
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">Nothing to configure — this step works as is.</p>
        )}
        {def.fields.filter((f) => !f.showIf || f.showIf(data)).map((f) => (
          <Field key={`${nodeId}-${f.key}`} field={f} data={data} variables={variables}
            currentFlowId={currentFlowId} onChange={onChange} />
        ))}
        {issues.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
            <p className="mb-1 flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-3.5 w-3.5" />Needs attention</p>
            <ul className="list-disc space-y-0.5 pl-5">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
        )}
      </div>

      <footer className="flex items-center gap-2 border-t border-slate-100 px-5 py-3">
        <button type="button" onClick={onDuplicate}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <Copy className="h-4 w-4" />Duplicate
        </button>
        <button type="button" onClick={onDelete}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 px-3 text-sm font-medium text-red-600 hover:bg-red-50">
          <Trash2 className="h-4 w-4" />Delete
        </button>
        <span className="ml-auto truncate font-mono text-[10.5px] text-slate-400" title="Step id">{nodeId}</span>
      </footer>
    </aside>
  );
}

function Label({ field, count }: { field: FieldDef; count?: number }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label htmlFor={`f-${field.key}`} className="text-[13px] font-semibold text-slate-800">
        {field.label}{field.required && <span className="text-red-500"> *</span>}
      </label>
      {field.maxLength && count !== undefined && (
        <span className={cn("text-[11px] tabular-nums", count > field.maxLength ? "text-red-600" : "text-slate-400")}>
          {count}/{field.maxLength}
        </span>
      )}
    </div>
  );
}
const Help = ({ text }: { text?: string }) =>
  text ? <p className="mt-1.5 text-[12px] leading-snug text-slate-500">{text}</p> : null;

function Field({
  field, data, variables, currentFlowId, onChange,
}: {
  field: FieldDef; data: NodeData; variables: string[]; currentFlowId: string;
  onChange: (patch: NodeData) => void;
}) {
  const raw = data[field.key];
  const value = raw == null ? "" : String(raw);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  const insertVariable = (name: string) => {
    const el = ref.current;
    const token = `{{${name}}}`;
    if (!el) { onChange({ [field.key]: value + token }); return; }
    const start = el.selectionStart ?? value.length, end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    onChange({ [field.key]: next });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  };

  switch (field.type) {
    case "select":
      return (
        <div>
          <Label field={field} />
          <select id={`f-${field.key}`} value={value || field.options?.[0]?.value || ""}
            onChange={(e) => onChange({ [field.key]: e.target.value })} className={inputCls}>
            {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <Help text={field.help} />
        </div>
      );
    case "number":
      return (
        <div>
          <Label field={field} />
          <input id={`f-${field.key}`} type="number" inputMode="numeric" min={field.min} max={field.max} value={value}
            onChange={(e) => {
              const n = e.target.value === "" ? "" : Math.max(field.min ?? -Infinity, Math.min(field.max ?? Infinity, Number(e.target.value)));
              onChange({ [field.key]: n });
            }}
            className={inputCls} />
          <Help text={field.help} />
        </div>
      );
    case "keywords":
      return <KeywordsField field={field} value={value} onChange={(v) => onChange({ [field.key]: v })} />;
    case "buttons":
      return (
        <div>
          <Label field={field} />
          <div className="space-y-2">
            {[1, 2, 3].map((i) => {
              const v = String(data[`button_${i}`] ?? "");
              return (
                <div key={i} className="relative">
                  <input value={v} maxLength={20} placeholder={i === 1 ? "e.g. Book a demo" : `Button ${i} (optional)`}
                    aria-label={`Button ${i}`}
                    onChange={(e) => onChange({ [`button_${i}`]: e.target.value })}
                    className={cn(inputCls, "pr-14")} />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-slate-400">{v.length}/20</span>
                </div>
              );
            })}
          </div>
          <Help text={field.help} />
        </div>
      );
    case "list_rows":
      return <ListRowsField field={field} data={data} onChange={onChange} />;
    case "flow":
      return <FlowField field={field} data={data} currentFlowId={currentFlowId} onChange={onChange} />;
    case "agent":
      return <AgentField field={field} data={data} onChange={onChange} />;
    case "variable_name":
      return (
        <div>
          <Label field={field} />
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">{"{{"}</span>
            <input id={`f-${field.key}`} list={`vars-${field.key}`} value={value.replace(/[{}]/g, "")} placeholder={field.placeholder}
              onChange={(e) => onChange({ [field.key]: e.target.value.replace(/[^\w.]/g, "_") })}
              className={cn(inputCls, "px-8 font-mono")} autoComplete="off" spellCheck={false} />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">{"}}"}</span>
            <datalist id={`vars-${field.key}`}>{variables.map((v) => <option key={v} value={v} />)}</datalist>
          </div>
          <Help text={field.help} />
        </div>
      );
    default: {
      const isArea = field.type === "textarea";
      return (
        <div>
          <Label field={field} count={field.maxLength ? value.length : undefined} />
          {isArea ? (
            <textarea id={`f-${field.key}`} ref={ref} rows={field.rows ?? 3} value={value} placeholder={field.placeholder}
              onChange={(e) => onChange({ [field.key]: e.target.value })}
              className={cn(inputCls, "resize-y leading-relaxed", field.key === "body" || field.key === "conditions" ? "font-mono text-[12.5px]" : "")} />
          ) : (
            <input id={`f-${field.key}`} ref={ref} value={value} placeholder={field.placeholder}
              onChange={(e) => onChange({ [field.key]: e.target.value })} className={inputCls} />
          )}
          {field.variables && variables.length > 0 && <VariableMenu variables={variables} onPick={insertVariable} />}
          <Help text={field.help} />
        </div>
      );
    }
  }
}

function VariableMenu({ variables, onPick }: { variables: string[]; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={box} className="relative mt-1.5">
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[12px] font-medium text-brand-dark hover:bg-brand-50">
        <Braces className="h-3.5 w-3.5" />Insert variable
      </button>
      {open && (
        <div className="absolute left-0 top-full z-10 mt-1 max-h-52 w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {variables.map((v) => (
            <button key={v} type="button" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onPick(v); setOpen(false); }}
              className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left font-mono text-[12px] text-slate-700 hover:bg-slate-100">
              {`{{${v}}}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function KeywordsField({ field, value, onChange }: { field: FieldDef; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState("");
  const list = value.split(",").map((k) => k.trim()).filter(Boolean);
  const commit = () => {
    const parts = draft.split(",").map((k) => k.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...list];
    for (const p of parts) if (!next.some((k) => k.toLowerCase() === p.toLowerCase())) next.push(p);
    onChange(next.join(", "));
    setDraft("");
  };
  return (
    <div>
      <Label field={field} />
      <div className="flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10">
        {list.map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-0.5 pl-2.5 pr-1 text-[12.5px] font-medium text-brand-dark">
            {k}
            <button type="button" aria-label={`Remove ${k}`} onClick={() => onChange(list.filter((x) => x !== k).join(", "))}
              className="rounded-full p-0.5 hover:bg-brand-100"><X className="h-3 w-3" /></button>
          </span>
        ))}
        <input id={`f-${field.key}`} value={draft} placeholder={list.length ? "Add another…" : field.placeholder}
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commit(); }
            else if (e.key === "Backspace" && !draft && list.length) onChange(list.slice(0, -1).join(", "));
          }}
          className="min-w-[8rem] flex-1 bg-transparent px-1 py-1 text-sm outline-none placeholder:text-slate-400" />
      </div>
      <Help text={field.help} />
    </div>
  );
}

type ListRow = { title?: string; description?: string };
function ListRowsField({ field, data, onChange }: { field: FieldDef; data: NodeData; onChange: (p: NodeData) => void }) {
  const sections = Array.isArray(data.sections) ? (data.sections as { title?: string; rows?: ListRow[] }[]) : [];
  const rows: ListRow[] = sections[0]?.rows?.length ? sections[0].rows : [{ title: "", description: "" }];
  const set = (next: ListRow[]) => onChange({ sections: [{ title: sections[0]?.title || "Options", rows: next }] });
  return (
    <div>
      <Label field={field} />
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-2">
            <div className="flex gap-2">
              <input value={r.title ?? ""} maxLength={24} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1} title`}
                onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
                className={cn(inputCls, "h-9 py-1.5")} />
              <button type="button" aria-label={`Remove option ${i + 1}`} disabled={rows.length === 1}
                onClick={() => set(rows.filter((_, j) => j !== i))}
                className="shrink-0 rounded-lg px-2 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <input value={r.description ?? ""} maxLength={72} placeholder="Description (optional)" aria-label={`Option ${i + 1} description`}
              onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
              className={cn(inputCls, "mt-1.5 h-9 py-1.5 text-[13px]")} />
          </div>
        ))}
      </div>
      {rows.length < 10 && (
        <button type="button" onClick={() => set([...rows, { title: "", description: "" }])}
          className="mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-medium text-brand-dark hover:bg-brand-50">
          <Plus className="h-4 w-4" />Add option
        </button>
      )}
      <Help text={field.help} />
    </div>
  );
}

function FlowField({ field, data, currentFlowId, onChange }: { field: FieldDef; data: NodeData; currentFlowId: string; onChange: (p: NodeData) => void }) {
  const [flows, setFlows] = useState<FlowOption[] | null>(null);
  useEffect(() => { let on = true; loadFlows().then((f) => on && setFlows(f)); return () => { on = false; }; }, []);
  const options = (flows ?? []).filter((f) => f.id !== currentFlowId);
  return (
    <div>
      <Label field={field} />
      <select id={`f-${field.key}`} value={String(data.target_flow ?? "")}
        onChange={(e) => onChange({ target_flow: e.target.value, target_flow_name: options.find((f) => f.id === e.target.value)?.name ?? "" })}
        className={inputCls} disabled={flows === null}>
        <option value="">{flows === null ? "Loading flows…" : options.length ? "Choose a flow" : "No other flows yet"}</option>
        {options.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
      <Help text={field.help} />
    </div>
  );
}

function AgentField({ field, data, onChange }: { field: FieldDef; data: NodeData; onChange: (p: NodeData) => void }) {
  const [agents, setAgents] = useState<AgentOption[] | null>(null);
  useEffect(() => { let on = true; loadAgents().then((a) => on && setAgents(a)); return () => { on = false; }; }, []);
  return (
    <div>
      <Label field={field} />
      <select id={`f-${field.key}`} value={String(data.agent_id ?? "")}
        onChange={(e) => onChange({ agent_id: e.target.value, agent_name: agents?.find((a) => a.id === e.target.value)?.name ?? "" })}
        className={inputCls} disabled={agents === null}>
        <option value="">{agents === null ? "Loading team…" : "Choose an agent"}</option>
        {(agents ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <Help text={field.help} />
    </div>
  );
}
