"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { CATEGORIES, NODE_DEFS, TONES, type NodeDef } from "./node-defs";

export function matchesSearch(def: NodeDef, q: string) {
  if (!q) return true;
  const hay = `${def.label} ${def.description} ${def.category} ${def.keywords ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/** Higher = better: label starts with the query, then a word in the label
 *  starts with it, then anything else that matches. */
export function searchScore(def: NodeDef, q: string) {
  const query = q.trim().toLowerCase();
  const label = def.label.toLowerCase();
  if (label.startsWith(query)) return 3;
  if (label.split(/\s+/).some((w) => w.startsWith(query))) return 2;
  if (`${def.keywords ?? ""}`.split(/\s+/).some((w) => w.startsWith(query))) return 1;
  return 0;
}

/** Floating "add a step" menu used by the + buttons and drag-to-empty-space. */
export function NodePicker({
  anchor, onPick, onClose, allowTriggers = false,
}: {
  anchor: { x: number; y: number };
  onPick: (type: string) => void;
  onClose: () => void;
  allowTriggers?: boolean;
}) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y });

  const items = useMemo(() => {
    const list = NODE_DEFS.filter((d) => !d.hidden && (allowTriggers || !d.trigger) && matchesSearch(d, q));
    // While searching, show one list ranked by relevance; otherwise group by category.
    return q.trim()
      ? list.map((d, i) => ({ d, i, s: searchScore(d, q) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.d)
      : CATEGORIES.flatMap((c) => list.filter((d) => d.category === c));
  }, [q, allowTriggers]);
  const searching = q.trim().length > 0;

  // Keep the menu inside the viewport.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = anchor.x - w / 2, top = anchor.y;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    if (top + h > window.innerHeight - 8) top = Math.max(8, anchor.y - h - 40);
    setPos({ left, top });
  }, [anchor]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && items[active]) { e.preventDefault(); onPick(items[active].type); }
  };

  let idx = -1;
  return (
    <div ref={boxRef} role="dialog" aria-label="Add a step"
      className="fixed z-[60] w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15"
      style={{ left: pos.left, top: pos.top }}>
      <div className="relative border-b border-slate-100 p-2">
        <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
          placeholder="Search steps…" aria-label="Search steps"
          className="h-10 w-full rounded-xl bg-slate-50 pl-9 pr-3 text-sm outline-none ring-brand/30 focus:bg-white focus:ring-2" />
      </div>
      <div ref={listRef} className="max-h-[340px] overflow-y-auto p-1.5">
        {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-400">No steps match “{q}”.</p>}
        {(searching ? [null] : CATEGORIES).map((cat) => {
          const defs = cat ? items.filter((d) => d.category === cat) : items;
          if (!defs.length) return null;
          return (
            <div key={cat ?? "results"} className="pb-1">
              {cat && <p className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{cat}</p>}
              {defs.map((d) => {
                idx += 1;
                const i = idx;
                const Icon = d.icon;
                return (
                  <button key={d.type} type="button" data-idx={i}
                    onMouseEnter={() => setActive(i)} onClick={() => onPick(d.type)}
                    className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left", active === i ? "bg-slate-100" : "hover:bg-slate-50")}>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: TONES[d.tone].solid }}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-slate-800">{d.label}</span>
                      <span className="block truncate text-[11.5px] text-slate-500">{d.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
