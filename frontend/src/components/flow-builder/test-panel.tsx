"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, CircleCheck, CircleX, ListTree, Loader2, RotateCcw, SendHorizonal, X } from "lucide-react";

import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { getDef } from "./node-defs";

export interface SimMessage { node_id: string; text: string; buttons: string[]; media?: string | null }
export interface SimStep { node_id: string; type: string; status: string; handle?: string | null; duration_ms?: number | null; note?: string | null; error?: string | null }
export interface SimResult {
  status: "waiting" | "completed" | "error";
  error?: string | null;
  messages: SimMessage[];
  steps: SimStep[];
  variables: Record<string, unknown>;
  waiting_node_id?: string | null;
  save_as?: string | null;
}

type ChatItem =
  | { kind: "user"; text: string }
  | { kind: "bot"; msg: SimMessage; turn: number }
  | { kind: "system"; text: string; tone: "ok" | "error" | "info" };

export function TestPanel({
  flowId, graph, suggestedStart, onTrace, onClose,
}: {
  flowId: string;
  /** The current canvas, so unsaved changes can be tested. */
  graph: () => { nodes: unknown[]; edges: unknown[] };
  suggestedStart: string;
  onTrace: (visited: string[], waiting: string | null) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [state, setState] = useState<SimResult | null>(null);
  const [steps, setSteps] = useState<SimStep[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const turn = useRef(0);
  const visited = useRef<string[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [items, busy]);
  useEffect(() => () => onTrace([], null), [onTrace]);

  const finished = state !== null && state.status !== "waiting";

  const send = async (reply: string) => {
    const value = reply.trim();
    if (!value || busy) return;
    setText("");
    setItems((it) => [...it, { kind: "user", text: value }]);
    setBusy(true);
    const starting = state === null || state.status !== "waiting";
    try {
      const { nodes, edges } = graph();
      const body = starting
        ? { nodes, edges, variables: { message: value } }
        : { nodes, edges, variables: state!.variables, waiting_node_id: state!.waiting_node_id, save_as: state!.save_as, reply: value };
      if (starting) visited.current = [];
      const { data } = await api.post<SimResult>(`/flows/${flowId}/test`, body);
      turn.current += 1;
      const t = turn.current;
      setState(data);
      setSteps((s) => (starting ? data.steps : [...s, ...data.steps]));
      visited.current = [...visited.current, ...data.steps.map((s) => s.node_id)];
      onTrace(visited.current, data.status === "waiting" ? data.waiting_node_id ?? null : null);
      setItems((it) => [
        ...it,
        ...data.messages.map((m) => ({ kind: "bot" as const, msg: m, turn: t })),
        ...(data.status === "completed" ? [{ kind: "system" as const, text: "Flow finished", tone: "ok" as const }] : []),
        ...(data.status === "error" ? [{ kind: "system" as const, text: data.error || "The test stopped with an error.", tone: "error" as const }] : []),
        ...(data.status === "waiting" && data.messages.length === 0 ? [{ kind: "system" as const, text: "Waiting for the customer's reply…", tone: "info" as const }] : []),
      ]);
    } catch (e) {
      setItems((it) => [...it, { kind: "system", text: getErrorMessage(e, "Couldn't run the test. Check your connection and try again."), tone: "error" }]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const restart = () => {
    setItems([]); setState(null); setSteps([]); turn.current = 0; visited.current = [];
    onTrace([], null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <aside className="flex h-full w-full flex-col bg-white" aria-label="Test flow">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-900">Test Flow</h2>
          <p className="text-[12px] text-slate-500">Simulation — nothing is sent to WhatsApp</p>
        </div>
        <button type="button" onClick={restart} title="Restart test"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[12.5px] font-medium text-slate-600 hover:bg-slate-50">
          <RotateCcw className="h-3.5 w-3.5" />Restart
        </button>
        <button type="button" onClick={onClose} aria-label="Close test"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" />
        </button>
      </header>

      {/* Chat */}
      <div ref={scroller} className="flex-1 space-y-2 overflow-y-auto bg-[#EFEAE2] bg-[radial-gradient(rgba(0,0,0,.035)_1px,transparent_1px)] bg-[length:14px_14px] px-4 py-4">
        {items.length === 0 && (
          <div className="mx-auto mt-6 max-w-[17rem] rounded-2xl bg-white/90 p-4 text-center text-[13px] text-slate-600 shadow-sm">
            <p className="font-semibold text-slate-800">Chat with your flow</p>
            <p className="mt-1">Send a message as the customer. Unsaved changes are included.</p>
            {suggestedStart && (
              <button type="button" onClick={() => send(suggestedStart)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-brand-dark">
                Send “{suggestedStart}”
              </button>
            )}
          </div>
        )}
        {items.map((it, i) => {
          if (it.kind === "user") {
            return (
              <div key={i} className="flex justify-end">
                <p className="max-w-[80%] whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#D9FDD3] px-3 py-2 text-[13.5px] text-slate-900 shadow-sm">{it.text}</p>
              </div>
            );
          }
          if (it.kind === "system") {
            return (
              <div key={i} className="flex justify-center">
                <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium shadow-sm",
                  it.tone === "ok" ? "bg-emerald-50 text-emerald-700" : it.tone === "error" ? "bg-red-50 text-red-700" : "bg-white/90 text-slate-600")}>
                  {it.tone === "ok" ? <CircleCheck className="h-3.5 w-3.5" /> : it.tone === "error" ? <CircleX className="h-3.5 w-3.5" /> : null}
                  {it.text}
                </span>
              </div>
            );
          }
          const latest = it.turn === turn.current && state?.status === "waiting";
          return (
            <div key={i} className="flex justify-start">
              <div className="max-w-[85%]">
                <p className="whitespace-pre-wrap rounded-xl rounded-tl-sm bg-white px-3 py-2 text-[13.5px] text-slate-900 shadow-sm">{it.msg.text}</p>
                {it.msg.buttons.length > 0 && (
                  <div className="mt-1 space-y-1">
                    {it.msg.buttons.map((b) => (
                      <button key={b} type="button" disabled={!latest || busy} onClick={() => send(b)}
                        className="block w-full rounded-xl bg-white px-3 py-2 text-center text-[13px] font-semibold text-sky-600 shadow-sm transition enabled:hover:bg-sky-50 disabled:opacity-60">
                        {b}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {busy && (
          <div className="flex justify-start">
            <span className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2.5 shadow-sm">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400" />
            </span>
          </div>
        )}
      </div>

      {/* Steps trace */}
      {steps.length > 0 && (
        <div className="border-t border-slate-100">
          <button type="button" onClick={() => setShowSteps((s) => !s)}
            className="flex w-full items-center gap-2 px-5 py-2.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50">
            <ListTree className="h-4 w-4" />Steps run ({steps.length})
            <ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", showSteps && "rotate-180")} />
          </button>
          {showSteps && (
            <ol className="max-h-44 space-y-1 overflow-y-auto px-5 pb-3">
              {steps.map((s, i) => (
                <li key={i} className="flex items-start gap-2 text-[12px]">
                  <span className={cn("mt-1 h-1.5 w-1.5 shrink-0 rounded-full", s.status === "ok" ? "bg-emerald-500" : "bg-red-500")} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-slate-700">{getDef(s.type).label}</span>
                    {s.handle && s.handle !== "default" && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600">{s.handle.replace("_", " ")}</span>}
                    {s.note && <span className="block text-[11px] text-slate-400">{s.note}</span>}
                    {s.error && <span className="block text-[11px] text-red-600">{s.error}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Composer */}
      <form className="flex items-center gap-2 border-t border-slate-100 bg-white px-3 py-3"
        onSubmit={(e) => { e.preventDefault(); if (finished) restart(); send(text); }}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} maxLength={4096}
          placeholder={state?.status === "waiting" ? "Type the customer's reply…" : "Type a message to start…"}
          aria-label="Message"
          className="h-10 flex-1 rounded-full border border-slate-200 bg-slate-50 px-4 text-sm outline-none focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-brand text-white transition hover:bg-brand-dark disabled:opacity-40">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
        </button>
      </form>
    </aside>
  );
}
