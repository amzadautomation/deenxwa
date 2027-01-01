"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Sparkles, X } from "lucide-react";

import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  "Lead capture: greet the customer, ask their name, phone and budget, tag them as a lead and hand over to the sales team.",
  "Menu of our services as a list. Each option explains the service and offers to talk to the team.",
  "Appointment request: ask for the preferred date and time, confirm the details and notify the team.",
  "Outside business hours (Mon–Sat 10:00–19:00), tell customers when we'll reply and collect their query.",
];

/**
 * "Create flow with AI": describe the flow, the workspace's own AI provider
 * drafts it from the business info, knowledge base and products.
 * `onFlow` receives the flow JSON text (the same format Import uses) and
 * returns an error message, or null when the flow was created.
 */
export function AiFlowDialog({ onFlow, onClose }: {
  onFlow: (json: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const generate = async () => {
    if (prompt.trim().length < 10) { setError("Describe the flow in a sentence or two."); return; }
    setBusy(true); setError(null);
    try {
      const { data } = await api.post("/flows/ai-generate", { prompt: prompt.trim() }, { timeout: 200_000 });
      const err = await onFlow(JSON.stringify({ format: "deenx-flow", version: 1, ...data }));
      if (err) setError(err);
    } catch (e) {
      setError(getErrorMessage(e, "The AI couldn't create the flow. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="ai-flow-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><Sparkles className="h-5 w-5" /></span>
            <div>
              <h2 id="ai-flow-title" className="text-[15px] font-semibold text-slate-900">Create flow with AI</h2>
              <p className="text-xs text-slate-500">Say what the flow should do. AI builds it for your business.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 disabled:opacity-50"><X className="h-4 w-4" /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-slate-700">What should this flow do?</span>
            <textarea value={prompt} onChange={(e) => { setPrompt(e.target.value); setError(null); }} rows={5} maxLength={2000} disabled={busy}
              placeholder="e.g. When someone says hi, show our packages as buttons, ask their travel date and budget, then pass them to the sales team."
              className={cn("w-full rounded-xl border bg-slate-50 px-3 py-2 text-sm leading-relaxed outline-none focus:bg-white focus:ring-4 focus:ring-violet-500/10",
                error ? "border-red-300" : "border-slate-200 focus:border-violet-400")} />
          </label>

          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-500">Or start from an idea</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" disabled={busy} onClick={() => { setPrompt(ex); setError(null); }}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-left text-xs text-slate-600 hover:border-violet-300 hover:bg-violet-50 disabled:opacity-50">
                  {ex.split(":")[0].split(".")[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-violet-50/60 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
            AI uses your business details from <b>AI Chatbot</b> (category, instructions, language), your <b>knowledge base</b> and your <b>products</b>.
            It won&apos;t make up prices or links. The new flow is saved <b>turned off</b>: check it in the editor, then turn it on.
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
              {/AI is not set up/i.test(error) && <> <Link href="/ai-chatbot" className="font-semibold underline">Open AI Chatbot</Link></>}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <p className="text-[11px] text-slate-400">{busy ? "Building your flow… this can take up to a minute." : "Uses your own AI provider key."}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={busy} className="h-9 rounded-xl px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50">Cancel</button>
            <button type="button" onClick={() => void generate()} disabled={busy || prompt.trim().length < 10}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {busy ? "Creating…" : "Create flow"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
