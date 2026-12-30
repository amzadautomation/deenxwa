"use client";
/**
 * Test Chat — talk to the AI bot exactly as a customer would (same
 * prompt, model and knowledge base) without sending anything on
 * WhatsApp. Tools such as PDFs or handoff are not run here.
 */
import { useEffect, useRef, useState } from "react";
import { BookOpen, Loader2, RotateCcw, Send } from "lucide-react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Turn { role: "user" | "assistant"; content: string; kb?: number }
interface PlaygroundResult { reply: string | null; error: string | null; knowledge_used: number; enabled?: boolean }

const SAMPLES = ["Hi", "Aapke services kya hain?", "Price kitna hai?", "Mujhe kisi insaan se baat karni hai"];

/** WhatsApp-style *bold* rendering for the preview bubbles. */
function WaText({ text }: { text: string }) {
  const parts = text.split(/(\*[^*\n]+\*)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^\*[^*\n]+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong> : <span key={i}>{p}</span>
      )}
    </>
  );
}

export function AiTestChat({ assistantName }: { assistantName: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [botOff, setBotOff] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, busy]);

  const send = async (text: string) => {
    const msg = text.trim();
    if (!msg || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: msg }];
    setTurns(next); setInput(""); setBusy(true); setError(null);
    try {
      const { data } = await api.post<PlaygroundResult>("/ai-hub/playground", {
        messages: next.map(({ role, content }) => ({ role, content })),
      });
      if (data.reply) {
        setTurns([...next, { role: "assistant", content: data.reply, kb: data.knowledge_used }]);
      }
      if (data.error) setError(data.error);
      setBotOff(data.enabled === false);
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Test failed"));
    } finally { setBusy(false); }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
      <div className="flex h-[560px] flex-col overflow-hidden rounded-xl border border-border">
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-2.5">
          <div>
            <p className="text-sm font-semibold">{assistantName || "Assistant"}</p>
            <p className="text-[11px] text-muted-foreground">Test chat — nothing is sent on WhatsApp</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => { setTurns([]); setError(null); }} disabled={busy || turns.length === 0}>
            <RotateCcw className="h-3.5 w-3.5" /> New chat
          </Button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4" style={{ backgroundColor: "hsl(40,30%,93%)" }}>
          {turns.length === 0 && (
            <div className="mx-auto mt-10 max-w-sm text-center text-sm text-muted-foreground">
              <p className="mb-3">Type a message like a customer would and see how the bot answers.</p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {SAMPLES.map((q) => (
                  <button key={q} onClick={() => send(q)} className="rounded-full border border-border bg-card px-3 py-1 text-xs hover:border-primary/50">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={cn("flex", t.role === "user" ? "justify-end" : "justify-start")}>
              <div className={cn(
                "max-w-[80%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm text-gray-800 shadow-sm",
                t.role === "user" ? "rounded-tr-none bg-[#d9fdd3]" : "rounded-tl-none bg-white"
              )}>
                <WaText text={t.content} />
                {t.role === "assistant" && (
                  <p className="mt-1 flex items-center gap-1 text-[10px] text-gray-400">
                    <BookOpen className="h-3 w-3" />
                    {t.kb ? `Used ${t.kb} knowledge snippet${t.kb === 1 ? "" : "s"}` : "No knowledge used"}
                  </p>
                )}
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex justify-start">
              <div className="flex items-center gap-1.5 rounded-lg rounded-tl-none bg-white px-3 py-2 text-xs text-gray-500 shadow-sm">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> typing…
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && <Alert variant="destructive" className="m-3 mb-0">{error}</Alert>}
        <form
          onSubmit={(e) => { e.preventDefault(); send(input); }}
          className="flex gap-2 border-t border-border bg-card p-3"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type a customer message…"
            maxLength={2000}
            className="flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <Button type="submit" size="sm" disabled={busy || !input.trim()} className="rounded-full">
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>

      <div className="space-y-3 text-sm">
        {botOff && (
          <Alert variant="destructive">
            The AI Master Switch is OFF — customers on WhatsApp get no AI replies right now. Turn it on in AI Settings.
          </Alert>
        )}
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="mb-2 font-semibold">How to make answers better</p>
          <ul className="list-disc space-y-1.5 pl-4 text-xs text-muted-foreground">
            <li>Add your prices, services, timings, address and policies in <b>Knowledge Base</b> — the bot only states facts it finds there.</li>
            <li>Write who you are and what the bot should push (booking, call, visit) in <b>AI Settings → System Prompt</b>.</li>
            <li>Pick your <b>Business Category</b> for an industry-expert persona.</li>
            <li>Keyword rules and flows answer first; the AI replies only when none of them match.</li>
          </ul>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
          Tools (PDFs, appointment requests, human handoff) run only in real WhatsApp chats, not in this test.
        </div>
      </div>
    </div>
  );
}
