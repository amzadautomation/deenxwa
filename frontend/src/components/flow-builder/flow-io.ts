/**
 * Flow JSON import / export and auto layout.
 *
 * File format (version 1):
 *   { "format": "deenx-flow", "version": 1, "name": "...", "description": "...",
 *     "nodes": [{ "id", "type", "position": {x,y}, "data": {...} }],
 *     "edges": [{ "id", "source", "sourceHandle", "target" }] }
 * A bare { "nodes": [...], "edges": [...] } object is accepted too.
 */
import { getDef, outputsOf, type NodeData } from "./node-defs";

export interface FlowNodeJson { id: string; type: string; position: { x: number; y: number }; data: NodeData }
export interface FlowEdgeJson { id: string; source: string; target: string; sourceHandle: string; targetHandle?: string | null }
export interface FlowJson {
  format: "deenx-flow";
  version: 1;
  name: string;
  description?: string;
  exported_at?: string;
  nodes: FlowNodeJson[];
  edges: FlowEdgeJson[];
}

export const NODE_W = 272;
export const V_GAP = 96;
export const H_GAP = 48;

type Positioned = { id: string; type?: string; data?: NodeData; position: { x: number; y: number }; height?: number | null };
type Linked = { source: string; target: string; sourceHandle?: string | null };

/** Tree layout, top to bottom, branches side by side. */
export function tidy<N extends Positioned>(nodes: N[], edges: Linked[]): N[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kids = new Map<string, string[]>();
  for (const n of nodes) {
    const order = outputsOf(n.type, n.data ?? {}).map((o) => o.id);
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
    const h = byId.get(id)?.height ?? 170;
    const children = tree.get(id) ?? [];
    let cursor = left + (wid - (children.reduce((s, k) => s + width.get(k)!, 0) + H_GAP * Math.max(0, children.length - 1))) / 2;
    for (const k of children) { place(k, cursor, y + h + V_GAP); cursor += width.get(k)! + H_GAP; }
  };
  let left = 0;
  const childSet = new Set(Array.from(tree.values()).flat());
  for (const r of [...tree.keys()].filter((id) => !childSet.has(id))) {
    w(r); place(r, left, 0); left += width.get(r)! + H_GAP * 3;
  }
  return nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }));
}

/** Build the downloadable JSON for a flow. */
export function toFlowJson(name: string, description: string | null | undefined, nodes: Positioned[], edges: (Linked & { id?: string })[]): FlowJson {
  return {
    format: "deenx-flow",
    version: 1,
    name,
    description: description || undefined,
    exported_at: new Date().toISOString(),
    nodes: nodes.map((n) => ({
      id: n.id, type: n.type ?? "send_text",
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      data: n.data ?? {},
    })),
    edges: edges.map((e, i) => ({
      id: e.id || `e_${i}`, source: e.source, target: e.target, sourceHandle: e.sourceHandle || "default",
    })),
  };
}

export function downloadFlowJson(flow: FlowJson) {
  const blob = new Blob([JSON.stringify(flow, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safe = flow.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "flow";
  a.href = url;
  a.download = `${safe}.deenx-flow.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ParsedFlow { name: string; description: string; nodes: FlowNodeJson[]; edges: FlowEdgeJson[]; warnings: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Read and check a flow JSON. Throws an Error with a clear message when
 *  the file can't be used. */
export function parseFlowJson(text: string): ParsedFlow {
  let raw: unknown;
  try { raw = JSON.parse(text); }
  catch { throw new Error("This is not valid JSON. Check for missing commas or brackets."); }
  if (!isObj(raw)) throw new Error("The JSON must be an object with \"nodes\" and \"edges\".");
  if (raw.format && raw.format !== "deenx-flow") throw new Error(`Unknown format "${String(raw.format)}". Expected a DeenX flow export.`);
  if (!Array.isArray(raw.nodes) || raw.nodes.length === 0) throw new Error("The JSON has no \"nodes\" list.");
  if (raw.nodes.length > 300) throw new Error("This flow has more than 300 steps — split it into smaller flows.");

  const warnings: string[] = [];
  const ids = new Set<string>();
  const unknown = new Set<string>();
  let triggers = 0;
  const nodes: FlowNodeJson[] = raw.nodes.map((n: unknown, i: number) => {
    if (!isObj(n)) throw new Error(`Step #${i + 1} is not an object.`);
    const id = String(n.id ?? "").trim();
    const type = String(n.type ?? "").trim();
    if (!id) throw new Error(`Step #${i + 1} has no "id".`);
    if (ids.has(id)) throw new Error(`Two steps use the same id "${id}". Every id must be unique.`);
    ids.add(id);
    if (!type) throw new Error(`Step "${id}" has no "type".`);
    if (getDef(type).type === "unknown") unknown.add(type);
    if (getDef(type).trigger) triggers += 1;
    const p = isObj(n.position) ? n.position : {};
    const x = Number(p.x), y = Number(p.y);
    return {
      id, type,
      position: { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 },
      data: isObj(n.data) ? (n.data as NodeData) : {},
    };
  });
  if (unknown.size) throw new Error(`Unknown step type${unknown.size > 1 ? "s" : ""}: ${[...unknown].join(", ")}.`);
  if (triggers === 0) warnings.push("There is no trigger step — add one before publishing.");
  if (triggers > 1) throw new Error("A flow can have only one trigger step.");

  const rawEdges = Array.isArray(raw.edges) ? raw.edges : [];
  const seen = new Set<string>();
  const edges: FlowEdgeJson[] = [];
  let dropped = 0;
  rawEdges.forEach((e: unknown, i: number) => {
    if (!isObj(e)) { dropped += 1; return; }
    const source = String(e.source ?? ""), target = String(e.target ?? "");
    const sourceHandle = String(e.sourceHandle || "default");
    if (!ids.has(source) || !ids.has(target) || source === target) { dropped += 1; return; }
    const key = `${source}|${sourceHandle}`;
    if (seen.has(key)) { dropped += 1; return; } // one connection per output
    seen.add(key);
    edges.push({ id: String(e.id || `e_${source}_${sourceHandle}_${target}_${i}`), source, target, sourceHandle });
  });
  if (dropped) warnings.push(`${dropped} connection${dropped === 1 ? " was" : "s were"} skipped (missing step or duplicate output).`);

  const noLayout = nodes.every((n) => n.position.x === 0 && n.position.y === 0);
  const laidOut = noLayout ? tidy(nodes, edges) : nodes;
  return {
    name: String(raw.name || "").trim().slice(0, 255),
    description: String(raw.description || "").trim().slice(0, 2000),
    nodes: laidOut, edges, warnings,
  };
}
