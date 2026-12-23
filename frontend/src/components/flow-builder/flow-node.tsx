"use client";
import { createContext, memo, useContext } from "react";
import {
  BaseEdge, EdgeLabelRenderer, getSmoothStepPath, Handle, NodeToolbar, Position, useStore,
  type EdgeProps, type NodeProps,
} from "reactflow";
import { AlertTriangle, Copy, Plus, Trash2, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { getDef, nodeIssues, outputsOf, previewOf, TONES, type NodeData } from "./node-defs";

/* Builder actions the canvas pieces need, without prop-drilling through reactflow. */
export interface BuilderActions {
  addAfter: (nodeId: string, handleId: string, anchor: { x: number; y: number }) => void;
  insertOnEdge: (edgeId: string, anchor: { x: number; y: number }) => void;
  deleteEdge: (edgeId: string) => void;
  duplicateNode: (nodeId: string) => void;
  deleteNode: (nodeId: string) => void;
  /** Nodes the last test run passed through, and the one it waits on. */
  trace: { visited: Set<string>; waiting: string | null };
}
export const BuilderContext = createContext<BuilderActions | null>(null);
const useBuilder = () => {
  const ctx = useContext(BuilderContext);
  if (!ctx) throw new Error("BuilderContext missing");
  return ctx;
};

const anchorOf = (e: React.MouseEvent) => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.bottom + 6 };
};

/* ── Node card ─────────────────────────────────────────────────────── */
function FlowNodeCard({ id, type, data, selected }: NodeProps<NodeData>) {
  const def = getDef(type);
  const tone = TONES[def.tone];
  const b = useBuilder();
  const preview = previewOf(type, data);
  const issues = nodeIssues(type, data);
  const outputs = outputsOf(type, data);
  // Handles that already have a connection — those don't show a "+" button.
  const usedHandles = useStore((s) =>
    s.edges.filter((e) => e.source === id).map((e) => e.sourceHandle || "default").sort().join("|"),
  );
  const used = new Set(usedHandles ? usedHandles.split("|") : []);
  const visited = b.trace.visited.has(id);
  const waiting = b.trace.waiting === id;
  const Icon = def.icon;
  const multi = outputs.length > 1 || (outputs.length === 1 && outputs[0].id !== "default");

  return (
    <div
      className={cn(
        "group/node relative w-[272px] rounded-2xl border bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,.06),0_8px_24px_-12px_rgba(15,23,42,.18)] transition-[box-shadow,border-color]",
        selected ? "border-transparent" : "border-slate-200 hover:border-slate-300",
        waiting && "animate-[pulse_1.6s_ease-in-out_infinite]",
      )}
      style={{
        boxShadow: selected
          ? `0 0 0 2px ${tone.solid}, 0 12px 32px -12px ${tone.ring}`
          : visited ? `0 0 0 2px ${TONES.green.solid}55, 0 8px 24px -12px rgba(15,23,42,.18)` : undefined,
      }}
    >
      <NodeToolbar isVisible={selected} position={Position.Top} offset={10}
        className="flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
        <button type="button" title="Duplicate (Ctrl+D)" onClick={() => b.duplicateNode(id)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button type="button" title="Delete (Del)" onClick={() => b.deleteNode(id)}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </NodeToolbar>

      {!def.trigger && (
        <Handle type="target" position={Position.Top}
          className="!h-3 !w-3 !border-2 !border-white !bg-slate-400 transition-colors hover:!bg-brand" />
      )}

      {/* Header */}
      <div className="flex items-center gap-2.5 rounded-t-2xl px-3.5 pb-2 pt-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
          style={{ backgroundColor: tone.solid }}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-tight text-slate-900">{def.label}</p>
          <p className="truncate text-[11px] leading-tight text-slate-500">{def.trigger ? "Start" : def.category}</p>
        </div>
        {issues.length > 0 && (
          <span title={issues.join("\n")} className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

      {/* Body preview */}
      <div className="space-y-2 px-3.5 pb-3">
        {preview.bubble !== undefined && (
          <div className={cn(
            "whitespace-pre-line rounded-xl rounded-tl-sm px-3 py-2 text-[12.5px] leading-snug line-clamp-4",
            preview.muted ? "bg-slate-50 text-slate-400" : "bg-[#E7F8EF] text-slate-800",
          )}>
            {preview.bubble}
          </div>
        )}
        {preview.line && (
          <p className={cn("text-[12px] leading-snug line-clamp-2", preview.muted ? "text-slate-400" : "text-slate-600")}>
            {preview.line}
          </p>
        )}
        {preview.chips && preview.chips.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {preview.chips.map((c, i) => (
              <span key={`${c}-${i}`} className="max-w-full truncate rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{ borderColor: tone.ring, color: tone.text, backgroundColor: tone.soft }}>
                {c}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Outputs */}
      {multi ? (
        <div className={cn("grid gap-1.5 border-t border-slate-100 px-2.5 pb-2.5 pt-2",
          outputs.length === 1 ? "grid-cols-1" : outputs.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
          {outputs.map((o) => {
            const t = TONES[o.tone];
            return (
              <div key={o.id} className="relative flex h-8 items-center justify-center rounded-lg border px-2 text-[11.5px] font-semibold"
                style={{ borderColor: t.ring, backgroundColor: t.soft, color: t.text }}>
                <span className="truncate">{o.label}</span>
                <Handle type="source" id={o.id} position={Position.Bottom}
                  className="!-bottom-[7px] !h-3 !w-3 !border-2 !border-white"
                  style={{ backgroundColor: t.solid }} />
                {!used.has(o.id) && (
                  <AddButton onClick={(e) => b.addAfter(id, o.id, anchorOf(e))} />
                )}
              </div>
            );
          })}
        </div>
      ) : outputs.length === 1 ? (
        <>
          <Handle type="source" id="default" position={Position.Bottom}
            className="!h-3 !w-3 !border-2 !border-white !bg-slate-400 transition-colors hover:!bg-brand" />
          {!used.has("default") && (
            <div className="absolute left-1/2 top-full -translate-x-1/2">
              <AddButton onClick={(e) => b.addAfter(id, "default", anchorOf(e))} />
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

function AddButton({ onClick }: { onClick: (e: React.MouseEvent) => void }) {
  return (
    <div className="nodrag nopan absolute left-1/2 top-full flex -translate-x-1/2 flex-col items-center">
      <span className="h-4 w-px bg-slate-300" />
      <button type="button" onClick={onClick} title="Add next step"
        className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:scale-110 hover:border-brand hover:bg-brand hover:text-white">
        <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
    </div>
  );
}

export const FlowNode = memo(FlowNodeCard);

/* ── Edge with "+" insert button ───────────────────────────────────── */
function InsertEdgeInner({
  id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, selected, style,
}: EdgeProps) {
  const b = useBuilder();
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 18, offset: 24,
  });
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd}
        style={{ ...style, stroke: selected ? "#08A66A" : "#94A3B8", strokeWidth: selected ? 2.5 : 2 }} />
      <EdgeLabelRenderer>
        <div className="nodrag nopan absolute flex items-center gap-1"
          style={{ transform: `translate(-50%,-50%) translate(${labelX}px,${labelY}px)`, pointerEvents: "all" }}>
          <button type="button" title="Insert a step here"
            onClick={(e) => b.insertOnEdge(id, anchorOf(e))}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-500 shadow-sm transition hover:scale-110 hover:border-brand hover:bg-brand hover:text-white">
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
          </button>
          {selected && (
            <button type="button" title="Remove connection" onClick={() => b.deleteEdge(id)}
              className="flex h-6 w-6 items-center justify-center rounded-full border border-red-200 bg-white text-red-500 shadow-sm hover:bg-red-500 hover:text-white">
              <X className="h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
export const InsertEdge = memo(InsertEdgeInner);
