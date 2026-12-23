"use client";
import "reactflow/dist/style.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import ReactFlow, {
  Background, BackgroundVariant, MarkerType, MiniMap, Panel, ReactFlowProvider,
  useEdgesState, useNodesInitialized, useNodesState, useReactFlow, useStore,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange, type OnConnectStartParams,
} from "reactflow";
import {
  AlertTriangle, ArrowLeft, Check, Command, History, Loader2, Maximize2, Minus,
  PanelLeftClose, PanelLeftOpen, Pencil, Play, Plus, Redo2, Rocket, Save, Search, Sparkles, Undo2, Wand2, X,
} from "lucide-react";

import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { FlowResponse } from "@/types/chatbot";
import { BuilderContext, FlowNode, InsertEdge, type BuilderActions } from "@/components/flow-builder/flow-node";
import { Inspector } from "@/components/flow-builder/inspector";
import { CATEGORIES, getDef, NODE_DEFS, nodeIssues, outputsOf, TONES, type NodeData } from "@/components/flow-builder/node-defs";
import { matchesSearch, NodePicker } from "@/components/flow-builder/node-picker";
import { TestPanel } from "@/components/flow-builder/test-panel";
import { VersionsPanel, type FlowVersion } from "@/components/flow-builder/versions-panel";

/* ── Static reactflow config (stable references = no re-mounts) ─────── */
const nodeTypes = Object.fromEntries(NODE_DEFS.map((d) => [d.type, FlowNode]));
const edgeTypes = { insert: InsertEdge };
const EDGE_DEFAULTS = {
  type: "insert",
  markerEnd: { type: MarkerType.ArrowClosed, color: "#94A3B8", width: 16, height: 16 },
} as const;
const NODE_W = 272;
const V_GAP = 96;
const H_GAP = 48;

type FNode = Node<NodeData>;
type Snapshot = { nodes: FNode[]; edges: Edge[] };
type PickerMode =
  | { kind: "after"; nodeId: string; handle: string }
  | { kind: "edge"; edgeId: string }
  | { kind: "drop"; nodeId: string; handle: string; at: { x: number; y: number } }
  | { kind: "free" };
type RightPanel = "inspect" | "test" | "versions" | null;

const newId = () => `n_${Math.random().toString(36).slice(2, 10)}`;
const edgeId = (s: string, h: string, t: string) => `e_${s}_${h}_${t}_${Math.random().toString(36).slice(2, 6)}`;

const toApi = (nodes: FNode[], edges: Edge[]) => ({
  nodes: nodes.map((n) => ({ id: n.id, type: n.type ?? "send_text", position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, data: n.data ?? {} })),
  edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null, label: null })),
});
const signature = (nodes: FNode[], edges: Edge[]) => JSON.stringify(toApi(nodes, edges));

function makeEdge(source: string, sourceHandle: string, target: string): Edge {
  return { id: edgeId(source, sourceHandle, target), source, sourceHandle, target, ...EDGE_DEFAULTS };
}

/** Tree layout, top to bottom, branches side by side. */
function tidy(nodes: FNode[], edges: Edge[]): FNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, string[]>();
  for (const n of nodes) {
    const order = outputsOf(n.type, n.data).map((o) => o.id);
    const out = edges.filter((e) => e.source === n.id)
      .sort((a, b) => order.indexOf(a.sourceHandle || "default") - order.indexOf(b.sourceHandle || "default"));
    kids.set(n.id, out.map((e) => e.target));
  }
  const incoming = new Set(edges.map((e) => e.target));
  const roots = [
    ...nodes.filter((n) => getDef(n.type).trigger),
    ...nodes.filter((n) => !getDef(n.type).trigger && !incoming.has(n.id)),
  ];
  const seen = new Set<string>();
  const tree = new Map<string, string[]>();
  const build = (id: string) => {
    seen.add(id);
    const list: string[] = [];
    for (const k of kids.get(id) ?? []) if (!seen.has(k) && byId.has(k)) { seen.add(k); list.push(k); }
    tree.set(id, list);
    list.forEach(build);
  };
  roots.forEach((r) => { if (!seen.has(r.id)) build(r.id); });
  nodes.forEach((n) => { if (!seen.has(n.id)) build(n.id); }); // cycles without a root

  const width = new Map<string, number>();
  const w = (id: string): number => {
    const c = tree.get(id) ?? [];
    const v = Math.max(NODE_W, c.reduce((s, k) => s + w(k), 0) + H_GAP * Math.max(0, c.length - 1));
    width.set(id, v);
    return v;
  };
  const pos = new Map<string, { x: number; y: number }>();
  const place = (id: string, left: number, y: number) => {
    const wid = width.get(id)!;
    pos.set(id, { x: left + wid / 2 - NODE_W / 2, y });
    const h = byId.get(id)?.height ?? 150;
    let cursor = left + (wid - ((tree.get(id) ?? []).reduce((s, k) => s + width.get(k)!, 0) + H_GAP * Math.max(0, (tree.get(id)?.length ?? 1) - 1))) / 2;
    for (const k of tree.get(id) ?? []) { place(k, cursor, y + h + V_GAP); cursor += width.get(k)! + H_GAP; }
  };
  let left = 0;
  for (const r of [...tree.keys()].filter((id) => !(Array.from(tree.values()).some((l) => l.includes(id))))) {
    w(r); place(r, left, 0); left += width.get(r)! + H_GAP * 3;
  }
  return nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }));
}

/* ── Page ──────────────────────────────────────────────────────────── */
function Builder() {
  const params = useParams();
  const router = useRouter();
  const flowId = params.id as string;
  const rf = useReactFlow();

  const [flow, setFlow] = useState<FlowResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<NodeData>([]);
  const [edges, setEdges, onEdgesChangeBase] = useEdgesState([]);
  const [baseline, setBaseline] = useState("");
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [panel, setPanel] = useState<RightPanel>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ anchor: { x: number; y: number }; mode: PickerMode } | null>(null);
  const [trace, setTrace] = useState<{ visited: Set<string>; waiting: string | null }>({ visited: new Set(), waiting: null });
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" | "info" } | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(true);
  useEffect(() => { if (window.innerWidth < 1024) setLibraryOpen(false); }, []);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [, force] = useState(0);

  // Refs keep callbacks stable so node cards don't re-render on every drag frame.
  const nodesRef = useRef(nodes); nodesRef.current = nodes;
  const edgesRef = useRef(edges); edgesRef.current = edges;
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const lastEdit = useRef(0);
  const connectStart = useRef<OnConnectStartParams | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const notify = useCallback((text: string, tone: "ok" | "error" | "info" = "ok") => {
    setToast({ text, tone });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), tone === "error" ? 5000 : 2600);
  }, []);

  /* history */
  const snapshot = useCallback(() => {
    undoStack.current = [...undoStack.current.slice(-59), { nodes: nodesRef.current, edges: edgesRef.current }];
    redoStack.current = [];
    force((x) => x + 1);
  }, []);
  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodes(prev.nodes); setEdges(prev.edges); force((x) => x + 1);
  }, [setNodes, setEdges]);
  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push({ nodes: nodesRef.current, edges: edgesRef.current });
    setNodes(next.nodes); setEdges(next.edges); force((x) => x + 1);
  }, [setNodes, setEdges]);

  /* load */
  useEffect(() => {
    let on = true;
    api.get<FlowResponse>(`/flows/${flowId}`).then(({ data }) => {
      if (!on) return;
      const raw = (data.nodes ?? []) as unknown as { id: string; type: string; position?: { x: number; y: number }; data?: NodeData }[];
      let loaded: FNode[] = raw.map((n) => ({ id: n.id, type: n.type, position: n.position ?? { x: 0, y: 0 }, data: n.data ?? {} }));
      const singleOut = new Set(loaded.filter((n) => { const o = outputsOf(n.type, n.data); return o.length === 1 && o[0].id === "default"; }).map((n) => n.id));
      const loadedEdges: Edge[] = ((data.edges ?? []) as unknown as { id: string; source: string; target: string; sourceHandle?: string | null }[])
        .map((e) => ({
          id: e.id || edgeId(e.source, e.sourceHandle || "default", e.target),
          source: e.source, target: e.target,
          sourceHandle: e.sourceHandle ?? (singleOut.has(e.source) ? "default" : null),
          ...EDGE_DEFAULTS,
        }));
      if (loaded.length === 0) {
        loaded = [{ id: newId(), type: "keyword_trigger", position: { x: 0, y: 0 }, data: { ...getDef("keyword_trigger").defaults } }];
      }
      setFlow(data);
      setNodes(loaded);
      setEdges(loadedEdges);
      setBaseline(signature(loaded, loadedEdges));
    }).catch((e) => on && setLoadError(getErrorMessage(e, "Couldn't load this flow.")));
    return () => { on = false; };
  }, [flowId, setNodes, setEdges]);

  // Flows built with the old left-to-right editor are re-arranged top-to-bottom
  // once, after the cards have been measured. Only positions change.
  const initialized = useNodesInitialized();
  const tidiedOnce = useRef(false);
  useEffect(() => {
    if (!initialized || tidiedOnce.current || !flow) return;
    tidiedOnce.current = true;
    const ns = nodesRef.current, es = edgesRef.current;
    const byId = new Map(ns.map((n) => [n.id, n]));
    const legacy = es.some((e) => {
      const a = byId.get(e.source), b = byId.get(e.target);
      return a && b && b.position.y < a.position.y + (a.height ?? 100) * 0.5;
    });
    if (!legacy) return;
    const next = tidy(ns, es);
    const wasClean = signature(ns, es) === baseline;
    setNodes(next);
    if (wasClean) setBaseline(signature(next, es));
    setTimeout(() => rf.fitView({ padding: 0.2, maxZoom: 1 }), 30);
  }, [initialized, flow, baseline, rf, setNodes]);

  const dirty = useMemo(() => flow !== null && signature(nodes, edges) !== baseline, [flow, nodes, edges, baseline]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /* graph helpers */
  const createNode = useCallback((type: string, position: { x: number; y: number }): FNode => {
    const def = getDef(type);
    const data: NodeData = JSON.parse(JSON.stringify(def.defaults ?? {}));
    if (typeof data.variable_name === "string" && data.variable_name) {
      const taken = new Set(nodesRef.current.map((n) => String(n.data?.variable_name ?? "")));
      let name = data.variable_name, i = 2;
      while (taken.has(name)) name = `${data.variable_name}_${i++}`;
      data.variable_name = name;
    }
    return { id: newId(), type, position, data, selected: true };
  }, []);

  const hasTrigger = useCallback(() => nodesRef.current.some((n) => getDef(n.type).trigger), []);

  const openInspector = useCallback((id: string) => { setInspectId(id); setPanel("inspect"); }, []);

  /** Pan (keeping the zoom) when a new step lands outside the visible canvas. */
  const revealNode = useCallback((pos: { x: number; y: number }) => {
    const pane = document.querySelector(".react-flow")?.getBoundingClientRect();
    if (!pane) return;
    const zoom = rf.getZoom();
    const tl = rf.flowToScreenPosition(pos);
    const br = { x: tl.x + NODE_W * zoom, y: tl.y + 160 * zoom };
    const inside = tl.x >= pane.left + 16 && br.x <= pane.right - 16 && tl.y >= pane.top + 16 && br.y <= pane.bottom - 90;
    if (!inside) setTimeout(() => rf.setCenter(pos.x + NODE_W / 2, pos.y + 80, { zoom, duration: 350 }), 20);
  }, [rf]);

  const addNode = useCallback((type: string, position: { x: number; y: number }, connectFrom?: { nodeId: string; handle: string }) => {
    if (getDef(type).trigger && hasTrigger()) { notify("A flow has one trigger — add more keywords to the existing trigger instead.", "info"); return; }
    snapshot();
    const node = createNode(type, position);
    setNodes((ns) => [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), node]);
    if (connectFrom) {
      setEdges((es) => [...es.filter((e) => !(e.source === connectFrom.nodeId && (e.sourceHandle || "default") === connectFrom.handle)), makeEdge(connectFrom.nodeId, connectFrom.handle, node.id)]);
    }
    openInspector(node.id);
    revealNode(node.position);
  }, [createNode, hasTrigger, notify, openInspector, revealNode, setEdges, setNodes, snapshot]);

  const belowPosition = useCallback((nodeId: string, handle: string) => {
    const src = nodesRef.current.find((n) => n.id === nodeId);
    if (!src) return { x: 0, y: 0 };
    const outs = outputsOf(src.type, src.data);
    const i = Math.max(0, outs.findIndex((o) => o.id === handle));
    const spread = (i - (outs.length - 1) / 2) * (NODE_W + H_GAP);
    return { x: src.position.x + spread, y: src.position.y + (src.height ?? 150) + V_GAP };
  }, []);

  const shiftDown = useCallback((fromId: string, dy: number, ns: FNode[], es: Edge[]) => {
    const move = new Set<string>();
    const stack = [fromId];
    while (stack.length) {
      const id = stack.pop()!;
      if (move.has(id)) continue;
      move.add(id);
      es.filter((e) => e.source === id).forEach((e) => stack.push(e.target));
    }
    return ns.map((n) => (move.has(n.id) ? { ...n, position: { x: n.position.x, y: n.position.y + dy } } : n));
  }, []);

  /** Add from the library / "Add step": attach below the selected step when
   *  it has a free output, otherwise drop it in the middle of the screen. */
  const addFree = useCallback((type: string) => {
    const sel = nodesRef.current.find((n) => n.selected);
    const free = sel && outputsOf(sel.type, sel.data).find((o) => !edgesRef.current.some((e) => e.source === sel.id && (e.sourceHandle || "default") === o.id));
    if (sel && free && !getDef(type).trigger) { addNode(type, belowPosition(sel.id, free.id), { nodeId: sel.id, handle: free.id }); return; }
    const center = rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    addNode(type, { x: center.x - NODE_W / 2, y: center.y - 60 });
  }, [addNode, belowPosition, rf]);

  const pick = useCallback((type: string) => {
    if (!picker) return;
    const mode = picker.mode;
    setPicker(null);
    if (mode.kind === "after") {
      addNode(type, belowPosition(mode.nodeId, mode.handle), { nodeId: mode.nodeId, handle: mode.handle });
    } else if (mode.kind === "drop") {
      addNode(type, mode.at, { nodeId: mode.nodeId, handle: mode.handle });
    } else if (mode.kind === "edge") {
      const edge = edgesRef.current.find((e) => e.id === mode.edgeId);
      if (!edge) return;
      snapshot();
      const target = nodesRef.current.find((n) => n.id === edge.target);
      const node = createNode(type, target ? { ...target.position } : belowPosition(edge.source, edge.sourceHandle || "default"));
      const firstOut = outputsOf(type, node.data)[0];
      const rest = edgesRef.current.filter((e) => e.id !== edge.id);
      const nextEdges = [...rest, makeEdge(edge.source, edge.sourceHandle || "default", node.id), ...(firstOut ? [makeEdge(node.id, firstOut.id, edge.target)] : [])];
      const shifted = target ? shiftDown(target.id, 150 + V_GAP, nodesRef.current, rest) : nodesRef.current;
      setNodes([...shifted.map((n) => (n.selected ? { ...n, selected: false } : n)), node]);
      setEdges(nextEdges);
      openInspector(node.id);
      revealNode(node.position);
    } else {
      addFree(type);
    }
  }, [picker, addFree, addNode, belowPosition, createNode, openInspector, revealNode, setEdges, setNodes, shiftDown, snapshot]);

  const deleteNode = useCallback((id: string) => {
    snapshot();
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setInspectId((cur) => (cur === id ? null : cur));
    setPanel((p) => (p === "inspect" ? null : p));
  }, [setEdges, setNodes, snapshot]);

  const duplicateNode = useCallback((id: string) => {
    const orig = nodesRef.current.find((n) => n.id === id);
    if (!orig) return;
    if (getDef(orig.type).trigger) { notify("A flow has one trigger.", "info"); return; }
    snapshot();
    const copy: FNode = { id: newId(), type: orig.type, position: { x: orig.position.x + 40, y: orig.position.y + 40 }, data: JSON.parse(JSON.stringify(orig.data ?? {})), selected: true };
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), copy]);
    openInspector(copy.id);
  }, [notify, openInspector, setNodes, snapshot]);

  const updateData = useCallback((id: string, patch: NodeData) => {
    const now = Date.now();
    if (now - lastEdit.current > 800) snapshot(); // one undo step per burst of typing
    lastEdit.current = now;
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)));
  }, [setNodes, snapshot]);

  const actions = useMemo<BuilderActions>(() => ({
    addAfter: (nodeId, handle, anchor) => setPicker({ anchor, mode: { kind: "after", nodeId, handle } }),
    insertOnEdge: (id, anchor) => setPicker({ anchor, mode: { kind: "edge", edgeId: id } }),
    deleteEdge: (id) => { snapshot(); setEdges((es) => es.filter((e) => e.id !== id)); },
    duplicateNode, deleteNode, trace,
  }), [deleteNode, duplicateNode, setEdges, snapshot, trace]);

  /* reactflow handlers */
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    if (changes.some((c) => c.type === "remove")) {
      snapshot();
      const removed = new Set(changes.flatMap((c) => (c.type === "remove" ? [c.id] : [])));
      if (inspectId && removed.has(inspectId)) { setInspectId(null); setPanel((p) => (p === "inspect" ? null : p)); }
    }
    onNodesChangeBase(changes);
  }, [inspectId, onNodesChangeBase, snapshot]);
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    if (changes.some((c) => c.type === "remove")) snapshot();
    onEdgesChangeBase(changes);
  }, [onEdgesChangeBase, snapshot]);

  const isValidConnection = useCallback((c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return false;
    const target = nodesRef.current.find((n) => n.id === c.target);
    return !!target && !getDef(target.type).trigger;
  }, []);
  const onConnect = useCallback((c: Connection) => {
    if (!c.source || !c.target) return;
    snapshot();
    const handle = c.sourceHandle || "default";
    setEdges((es) => [...es.filter((e) => !(e.source === c.source && (e.sourceHandle || "default") === handle)), makeEdge(c.source!, handle, c.target!)]);
  }, [setEdges, snapshot]);
  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent) => {
    const start = connectStart.current;
    connectStart.current = null;
    const target = event.target as HTMLElement | null;
    if (!start?.nodeId || start.handleType !== "source" || !target?.classList.contains("react-flow__pane")) return;
    const point = "changedTouches" in event ? event.changedTouches[0] : event;
    const at = rf.screenToFlowPosition({ x: point.clientX, y: point.clientY });
    setPicker({
      anchor: { x: point.clientX, y: point.clientY + 8 },
      mode: { kind: "drop", nodeId: start.nodeId, handle: start.handleId || "default", at: { x: at.x - NODE_W / 2, y: at.y } },
    });
  }, [rf]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const type = e.dataTransfer.getData("application/deenx-node");
    if (!type) return;
    const at = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    addNode(type, { x: at.x - NODE_W / 2, y: at.y - 30 });
  }, [addNode, rf]);

  /* validation */
  const problems = useMemo(() => {
    const list: { nodeId?: string; text: string; blocking: boolean }[] = [];
    const trigger = nodes.find((n) => getDef(n.type).trigger);
    if (!trigger) list.push({ text: "Add a trigger so the flow knows when to start", blocking: true });
    for (const n of nodes) for (const t of nodeIssues(n.type, n.data)) list.push({ nodeId: n.id, text: `${getDef(n.type).label}: ${t}`, blocking: true });
    if (trigger) {
      const reach = new Set<string>([trigger.id]);
      const stack = [trigger.id];
      while (stack.length) { const id = stack.pop()!; for (const e of edges) if (e.source === id && !reach.has(e.target)) { reach.add(e.target); stack.push(e.target); } }
      if (reach.size === 1 && nodes.length > 1) list.push({ nodeId: trigger.id, text: "Connect the trigger to the first step", blocking: true });
      for (const n of nodes) if (!reach.has(n.id) && reach.size > 1) list.push({ nodeId: n.id, text: `${getDef(n.type).label} is not connected — it will never run`, blocking: false });
      if (nodes.length === 1) list.push({ text: "Add at least one step after the trigger", blocking: true });
    }
    return list;
  }, [nodes, edges]);
  const blocking = problems.filter((p) => p.blocking).length;

  const focusNode = useCallback((id: string) => {
    const n = nodesRef.current.find((x) => x.id === id);
    if (!n) return;
    setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === id })));
    rf.setCenter(n.position.x + NODE_W / 2, n.position.y + (n.height ?? 150) / 2, { zoom: Math.max(rf.getZoom(), 0.9), duration: 400 });
    openInspector(id);
  }, [openInspector, rf, setNodes]);

  /* save / publish / rename */
  const save = useCallback(async (quiet = false) => {
    if (saving) return false;
    setSaving(true);
    const ns = nodesRef.current, es = edgesRef.current;
    try {
      await api.put(`/flows/${flowId}/graph`, { ...toApi(ns, es), viewport: rf.getViewport() });
      setBaseline(signature(ns, es));
      if (!quiet) notify(flow?.is_active ? "Saved — the live flow now uses these changes" : "Draft saved");
      return true;
    } catch (e) {
      notify(getErrorMessage(e, "Couldn't save. Check your connection and try again."), "error");
      return false;
    } finally { setSaving(false); }
  }, [flow?.is_active, flowId, notify, rf, saving]);

  const publish = useCallback(async () => {
    if (blocking) { setIssuesOpen(true); notify(`Fix ${blocking} issue${blocking === 1 ? "" : "s"} before publishing`, "error"); return; }
    setPublishing(true);
    try {
      if (!(await save(true))) return;
      await api.post(`/flows/${flowId}/publish`, { changelog: null });
      setFlow((f) => (f ? { ...f, is_active: true } : f));
      notify("Published — your flow is live on WhatsApp");
    } catch (e) {
      notify(getErrorMessage(e, "Couldn't publish the flow."), "error");
    } finally { setPublishing(false); }
  }, [blocking, flowId, notify, save]);

  const rename = useCallback(async (name: string) => {
    const clean = name.trim();
    if (!flow || !clean || clean === flow.name) return;
    const prev = flow.name;
    setFlow({ ...flow, name: clean });
    try { await api.patch(`/flows/${flowId}`, { name: clean }); }
    catch (e) { setFlow((f) => (f ? { ...f, name: prev } : f)); notify(getErrorMessage(e, "Couldn't rename the flow."), "error"); }
  }, [flow, flowId, notify]);

  const runTidy = useCallback(() => {
    snapshot();
    setNodes((ns) => tidy(ns, edgesRef.current));
    setTimeout(() => rf.fitView({ padding: 0.2, duration: 400, maxZoom: 1 }), 30);
  }, [rf, setNodes, snapshot]);

  const restoreVersion = useCallback((v: FlowVersion) => {
    snapshot();
    const ns = (v.nodes as unknown as FNode[]).map((n) => ({ id: n.id, type: n.type, position: n.position ?? { x: 0, y: 0 }, data: n.data ?? {} }));
    const es = (v.edges as unknown as Edge[]).map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? "default", ...EDGE_DEFAULTS }));
    setNodes(ns); setEdges(es); setPanel(null);
    notify(`Version ${v.version_number} loaded — save or publish to keep it`, "info");
    setTimeout(() => rf.fitView({ padding: 0.2, duration: 300, maxZoom: 1 }), 30);
  }, [notify, rf, setEdges, setNodes, snapshot]);

  /* keyboard */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const el = e.target as HTMLElement;
      const typing = el.closest("input, textarea, select, [contenteditable=true]");
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === "d") {
        const sel = nodesRef.current.find((n) => n.selected);
        if (sel) { e.preventDefault(); duplicateNode(sel.id); }
      } else if (e.key === "/" || (mod && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setPicker({ anchor: { x: window.innerWidth / 2, y: 140 }, mode: { kind: "free" } });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [duplicateNode, redo, save, undo]);

  /* derived */
  const inspectNode = inspectId ? nodes.find((n) => n.id === inspectId) : undefined;
  const variables = useMemo(() => {
    const set = new Set<string>(["message", "contact_name", "contact_phone"]);
    for (const n of nodes) {
      const d = n.data ?? {};
      if (typeof d.variable_name === "string" && d.variable_name) set.add(d.variable_name);
      if (n.type === "send_buttons") set.add("_button_choice");
      if (n.type === "send_list") set.add("_list_choice");
      if (n.type === "api_request") set.add(String(d.save_response_variable || "api_response"));
      if (n.type === "find_record") ["_record_name", "_record_phone", "_record_email"].forEach((v) => set.add(v));
    }
    return [...set];
  }, [nodes]);
  const suggestedStart = useMemo(() => {
    const t = nodes.find((n) => n.type === "keyword_trigger");
    return String(t?.data?.keywords_raw ?? "").split(",")[0]?.trim() || "Hi";
  }, [nodes]);
  const graphForTest = useCallback(() => toApi(nodesRef.current, edgesRef.current), []);
  const onTrace = useCallback((visited: string[], waiting: string | null) => setTrace({ visited: new Set(visited), waiting }), []);

  const goBack = () => {
    if (dirty && !window.confirm("You have unsaved changes. Leave without saving?")) return;
    router.push("/flows");
  };

  if (loadError) {
    return (
      <div className="flex h-svh flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-amber-500" />
        <p className="font-semibold text-slate-800">{loadError}</p>
        <Link href="/flows" className="text-sm font-medium text-brand-dark hover:underline">Back to flows</Link>
      </div>
    );
  }
  if (!flow) {
    return (
      <div className="flex h-svh items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading flow…
      </div>
    );
  }

  return (
    <BuilderContext.Provider value={actions}>
      <div className="flex h-svh flex-col bg-[#F6F8FB]">
        {/* ── Top bar ───────────────────────────────────────────── */}
        <header className="relative z-20 flex h-16 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-4">
          <button type="button" onClick={goBack}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
            <ArrowLeft className="h-4 w-4" /><span className="hidden whitespace-nowrap 2xl:inline">Back to Flows</span>
          </button>
          <span className="hidden h-6 w-px bg-slate-200 2xl:block" />
          <FlowName name={flow.name} onRename={rename} />
          <span className={cn("hidden shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold sm:inline-flex",
            flow.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>
            <span className={cn("h-1.5 w-1.5 rounded-full", flow.is_active ? "bg-emerald-500" : "bg-slate-400")} />
            {flow.is_active ? "Published" : "Draft"}
          </span>
          <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap text-[12px] text-slate-500 xl:inline-flex" aria-live="polite">
            {saving ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Saving…</>
              : dirty ? <><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Unsaved changes</>
              : <><Check className="h-3.5 w-3.5 text-emerald-600" />All changes saved</>}
          </span>

          <div className="mx-auto hidden items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 md:flex">
            <IconBtn label="Undo (Ctrl+Z)" onClick={undo} disabled={!undoStack.current.length}><Undo2 className="h-4 w-4" /></IconBtn>
            <IconBtn label="Redo (Ctrl+Y)" onClick={redo} disabled={!redoStack.current.length}><Redo2 className="h-4 w-4" /></IconBtn>
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <ZoomControls />
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <IconBtn label="Tidy up layout" onClick={runTidy}><Wand2 className="h-4 w-4" /></IconBtn>
          </div>

          <div className="ml-auto flex items-center gap-1.5 md:ml-0">
            <div className="relative">
              <button type="button" onClick={() => setIssuesOpen((o) => !o)}
                className={cn("inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium",
                  blocking ? "text-amber-700 hover:bg-amber-50" : "text-emerald-700 hover:bg-emerald-50")}>
                {blocking ? <AlertTriangle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                <span className="hidden whitespace-nowrap 2xl:inline">{blocking ? `${blocking} issue${blocking === 1 ? "" : "s"}` : problems.length ? "Ready (warnings)" : "Ready"}</span>
              </button>
              {issuesOpen && (
                <IssuesPopover problems={problems} onPick={(id) => { setIssuesOpen(false); focusNode(id); }} onClose={() => setIssuesOpen(false)} />
              )}
            </div>
            <IconBtn label="Version history" onClick={() => setPanel((p) => (p === "versions" ? null : "versions"))} active={panel === "versions"}>
              <History className="h-4 w-4" />
            </IconBtn>
            <button type="button" onClick={() => setPanel((p) => (p === "test" ? null : "test"))}
              className={cn("inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition",
                panel === "test" ? "border-brand bg-brand-50 text-brand-dark" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
              <Play className="h-4 w-4" /><span className="hidden whitespace-nowrap sm:inline">Test Flow</span>
            </button>
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} title="Save (Ctrl+S)"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}<span className="hidden sm:inline">Save</span>
            </button>
            <button type="button" onClick={() => void publish()} disabled={publishing}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-brand to-brand-dark px-3.5 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition hover:brightness-105 disabled:opacity-60">
              {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
              <span className="hidden whitespace-nowrap sm:inline">{flow.is_active && dirty ? "Publish changes" : "Publish"}</span>
            </button>
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1">
          {/* ── Node library ─────────────────────────────────────── */}
          {libraryOpen && (
            <Library onClose={() => setLibraryOpen(false)}
              onAdd={(type) => { addFree(type); if (window.innerWidth < 1024) setLibraryOpen(false); }} />
          )}

          {/* ── Canvas ───────────────────────────────────────────── */}
          <div className="relative min-w-0 flex-1" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop}>
            <ReactFlow
              nodes={nodes} edges={edges}
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
              onConnect={onConnect} isValidConnection={isValidConnection}
              onConnectStart={(_, p) => { connectStart.current = p; }} onConnectEnd={onConnectEnd}
              onNodeClick={(_, n) => openInspector(n.id)}
              onNodeDragStart={() => snapshot()}
              onPaneClick={() => { setIssuesOpen(false); if (panel === "inspect") { setPanel(null); setInspectId(null); } }}
              nodeTypes={nodeTypes} edgeTypes={edgeTypes} defaultEdgeOptions={EDGE_DEFAULTS}
              fitView fitViewOptions={{ padding: 0.25, maxZoom: 1 }}
              minZoom={0.2} maxZoom={1.75}
              deleteKeyCode={["Delete", "Backspace"]}
              multiSelectionKeyCode={["Shift", "Meta", "Control"]}
              connectionLineStyle={{ stroke: "#08A66A", strokeWidth: 2, strokeDasharray: "6 4" }}
              snapToGrid snapGrid={[8, 8]}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="#CBD5E1" />
              <MiniMap position="bottom-left" pannable zoomable ariaLabel="Flow overview"
                className="!m-4 !h-[110px] !w-[170px] overflow-hidden max-md:!hidden rounded-2xl border border-slate-200 !bg-white shadow-lg shadow-slate-900/5"
                nodeColor={(n) => TONES[getDef(n.type).tone].solid} nodeBorderRadius={8} maskColor="rgba(241,245,249,.7)" />
              <Panel position="bottom-left" className="!mb-24 !ml-4 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg shadow-slate-900/5 md:!hidden">
                <MobileZoom />
              </Panel>
              {!libraryOpen && (
                <Panel position="top-left" className="!m-4">
                  <button type="button" onClick={() => setLibraryOpen(true)}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
                    <PanelLeftOpen className="h-4 w-4" />Node Library
                  </button>
                </Panel>
              )}
              <Panel position="bottom-center" className="!mb-5">
                <button type="button"
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPicker({ anchor: { x: r.left + r.width / 2, y: r.top - 420 }, mode: { kind: "free" } }); }}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-slate-900 px-5 text-sm font-semibold text-white shadow-xl shadow-slate-900/20 transition hover:bg-slate-800">
                  <Plus className="h-4 w-4" />Add step
                  <kbd className="ml-1 hidden rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-medium sm:inline">/</kbd>
                </button>
              </Panel>
            </ReactFlow>

            {toast && (
              <div role="status" className={cn("pointer-events-none absolute left-1/2 top-4 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg",
                toast.tone === "error" ? "bg-red-600 text-white" : toast.tone === "info" ? "bg-slate-900 text-white" : "bg-emerald-600 text-white")}>
                {toast.text}
              </div>
            )}
          </div>

          {/* ── Right panel ──────────────────────────────────────── */}
          {panel && (
            <div className="absolute inset-y-0 right-0 z-20 w-full border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/10 sm:w-[380px] lg:static lg:shadow-none">
              {panel === "inspect" && inspectNode && (
                <Inspector key={inspectNode.id} nodeId={inspectNode.id} type={inspectNode.type ?? ""} data={inspectNode.data ?? {}}
                  variables={variables} currentFlowId={flowId}
                  onChange={(patch) => updateData(inspectNode.id, patch)}
                  onClose={() => { setPanel(null); setInspectId(null); }}
                  onDuplicate={() => duplicateNode(inspectNode.id)} onDelete={() => deleteNode(inspectNode.id)} />
              )}
              {panel === "test" && (
                <TestPanel flowId={flowId} graph={graphForTest} suggestedStart={suggestedStart} onTrace={onTrace} onClose={() => setPanel(null)} />
              )}
              {panel === "versions" && (
                <VersionsPanel flowId={flowId} onRestore={restoreVersion} onClose={() => setPanel(null)} />
              )}
            </div>
          )}
        </div>

        {picker && (
          <NodePicker anchor={picker.anchor.y < 0 ? { x: picker.anchor.x, y: 80 } : picker.anchor}
            allowTriggers={picker.mode.kind === "free" && !hasTrigger()}
            onPick={pick} onClose={() => setPicker(null)} />
        )}
      </div>
    </BuilderContext.Provider>
  );
}

/* ── Small pieces ──────────────────────────────────────────────────── */
function IconBtn({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled}
      className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-35",
        active && "bg-brand-50 text-brand-dark")}>
      {children}
    </button>
  );
}

function ZoomControls() {
  const rf = useReactFlow();
  const zoom = useStore((s) => s.transform[2]);
  return (
    <>
      <IconBtn label="Zoom out" onClick={() => rf.zoomOut({ duration: 200 })}><Minus className="h-4 w-4" /></IconBtn>
      <button type="button" title="Fit to screen" onClick={() => rf.fitView({ padding: 0.2, duration: 300, maxZoom: 1 })}
        className="h-8 min-w-[3.25rem] rounded-lg px-1.5 text-[12.5px] font-semibold tabular-nums text-slate-700 hover:bg-slate-100">
        {Math.round(zoom * 100)}%
      </button>
      <IconBtn label="Zoom in" onClick={() => rf.zoomIn({ duration: 200 })}><Plus className="h-4 w-4" /></IconBtn>
      <IconBtn label="Fit to screen" onClick={() => rf.fitView({ padding: 0.2, duration: 300, maxZoom: 1 })}><Maximize2 className="h-4 w-4" /></IconBtn>
    </>
  );
}

function MobileZoom() {
  const rf = useReactFlow();
  return (
    <>
      <IconBtn label="Zoom in" onClick={() => rf.zoomIn({ duration: 200 })}><Plus className="h-4 w-4" /></IconBtn>
      <IconBtn label="Zoom out" onClick={() => rf.zoomOut({ duration: 200 })}><Minus className="h-4 w-4" /></IconBtn>
      <IconBtn label="Fit to screen" onClick={() => rf.fitView({ padding: 0.2, duration: 300, maxZoom: 1 })}><Maximize2 className="h-4 w-4" /></IconBtn>
    </>
  );
}

function FlowName({ name, onRename }: { name: string; onRename: (n: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  if (editing) {
    return (
      <input autoFocus value={draft} maxLength={255} aria-label="Flow name"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); onRename(draft); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") { setDraft(name); setEditing(false); }
        }}
        className="h-9 w-48 min-w-0 rounded-lg border border-brand px-2.5 text-[15px] font-semibold text-slate-900 outline-none ring-4 ring-brand/10 sm:w-64" />
    );
  }
  return (
    <button type="button" onClick={() => setEditing(true)} title="Rename flow"
      className="group inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-slate-100">
      <span className="max-w-[9rem] truncate text-[15px] font-semibold text-slate-900 sm:max-w-[14rem] 2xl:max-w-[20rem]">{name}</span>
      <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-600" />
    </button>
  );
}

function IssuesPopover({ problems, onPick, onClose }: {
  problems: { nodeId?: string; text: string; blocking: boolean }[];
  onPick: (nodeId: string) => void; onClose: () => void;
}) {
  return (
    <div className="absolute right-0 top-full z-30 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <p className="text-sm font-semibold text-slate-800">Flow check</p>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
      </div>
      {problems.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-4 text-sm text-emerald-700"><Sparkles className="h-4 w-4" />Everything looks good. Ready to publish.</p>
      ) : (
        <ul className="max-h-72 overflow-y-auto p-1.5">
          {problems.map((p, i) => (
            <li key={i}>
              <button type="button" disabled={!p.nodeId} onClick={() => p.nodeId && onPick(p.nodeId)}
                className="flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] text-slate-700 enabled:hover:bg-slate-50">
                <AlertTriangle className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", p.blocking ? "text-amber-600" : "text-slate-400")} />
                <span>{p.text}{!p.blocking && <span className="ml-1 text-slate-400">(warning)</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Library({ onAdd, onClose }: { onAdd: (type: string) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const defs = NODE_DEFS.filter((d) => !d.hidden && matchesSearch(d, q));
  return (
    <aside className="absolute inset-y-0 left-0 z-20 flex w-[272px] shrink-0 flex-col border-r border-slate-200 bg-white shadow-xl lg:static lg:shadow-none" aria-label="Node library">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h2 className="text-[15px] font-semibold text-slate-900">Node Library</h2>
        <button type="button" onClick={onClose} title="Hide library" aria-label="Hide library"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>
      <div className="relative px-4 pb-3">
        <Search className="pointer-events-none absolute left-7 top-[18px] h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search nodes…" aria-label="Search nodes"
          className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
      </div>
      <div className="flex-1 overflow-y-auto px-2.5 pb-4">
        {CATEGORIES.map((cat) => {
          const list = defs.filter((d) => d.category === cat);
          if (!list.length) return null;
          return (
            <div key={cat} className="mb-2">
              <p className="px-2 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{cat}</p>
              {list.map((d) => {
                const Icon = d.icon;
                return (
                  <button key={d.type} type="button" draggable
                    onDragStart={(e) => { e.dataTransfer.setData("application/deenx-node", d.type); e.dataTransfer.effectAllowed = "move"; }}
                    onClick={() => onAdd(d.type)}
                    title="Click to add, or drag onto the canvas"
                    className="group flex w-full cursor-grab items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition hover:bg-slate-50 active:cursor-grabbing">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white shadow-sm" style={{ backgroundColor: TONES[d.tone].solid }}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-slate-800">{d.label}</span>
                      <span className="block truncate text-[11.5px] text-slate-500">{d.description}</span>
                    </span>
                    <Plus className="h-4 w-4 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" />
                  </button>
                );
              })}
            </div>
          );
        })}
        {defs.length === 0 && <p className="px-3 py-8 text-center text-sm text-slate-400">No nodes match “{q}”.</p>}
      </div>
      <div className="border-t border-slate-100 px-4 py-3 text-[11.5px] leading-relaxed text-slate-500">
        <Command className="mr-1 inline h-3 w-3" />Tips: press <kbd className="rounded bg-slate-100 px-1">/</kbd> to add a step,
        drag from a dot to connect, <kbd className="rounded bg-slate-100 px-1">Del</kbd> removes.
      </div>
    </aside>
  );
}

export default function FlowBuilderPage() {
  return (
    <ReactFlowProvider>
      <Builder />
    </ReactFlowProvider>
  );
}
