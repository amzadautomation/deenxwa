"use client";
import { useEffect, useState } from "react";
import { History, Loader2, X } from "lucide-react";

import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface FlowVersion {
  id: string;
  version_number: number;
  status: string;
  nodes: Record<string, unknown>[];
  edges: Record<string, unknown>[];
  published_at: string | null;
  changelog: string | null;
  created_at: string;
}

export function VersionsPanel({
  flowId, onRestore, onClose,
}: {
  flowId: string;
  onRestore: (v: FlowVersion) => void;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<FlowVersion[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let on = true;
    api.get<FlowVersion[]>(`/flows/${flowId}/versions`)
      .then(({ data }) => on && setVersions(data))
      .catch(() => on && setFailed(true));
    return () => { on = false; };
  }, [flowId]);

  return (
    <aside className="flex h-full w-full flex-col bg-white" aria-label="Version history">
      <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-900">Version history</h2>
          <p className="text-[12px] text-slate-500">Every publish is saved here</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close history"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
        {versions === null && !failed && (
          <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>
        )}
        {failed && <p className="py-10 text-center text-sm text-red-600">Couldn&apos;t load versions.</p>}
        {versions?.length === 0 && (
          <div className="py-10 text-center text-sm text-slate-500">
            <History className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            No published versions yet.<br />Publish the flow to create one.
          </div>
        )}
        {versions?.map((v) => (
          <div key={v.id} className="rounded-2xl border border-slate-200 p-3.5">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-800">Version {v.version_number}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold",
                v.status === "published" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>
                {v.status === "published" ? "Live" : "Archived"}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-slate-500">
              {new Date(v.published_at || v.created_at).toLocaleString()} · {v.nodes.length} steps
            </p>
            {v.changelog && <p className="mt-1.5 text-[12.5px] text-slate-600">{v.changelog}</p>}
            <button type="button" onClick={() => onRestore(v)}
              className="mt-2.5 inline-flex h-8 items-center rounded-lg border border-slate-200 px-3 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50">
              Load into editor
            </button>
          </div>
        ))}
      </div>
    </aside>
  );
}
