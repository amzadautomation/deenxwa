"use client";
import { useEffect, useRef, useState } from "react";
import { FileJson, Loader2, Upload, X } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Paste or upload a flow JSON. `onImport` returns an error message, or
 * null when the import worked (it may also be async).
 */
export function ImportDialog({ onImport, onClose, replace = false }: {
  onImport: (text: string) => string | null | Promise<string | null>;
  onClose: () => void;
  /** Shows a warning that the current canvas is replaced. */
  replace?: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const readFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setError("The file is larger than 2 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => { setText(String(reader.result ?? "")); setError(null); };
    reader.onerror = () => setError("Couldn't read this file.");
    reader.readAsText(file);
  };

  const submit = async () => {
    if (!text.trim()) { setError("Paste the flow JSON or choose a file first."); return; }
    setBusy(true);
    try {
      const err = await onImport(text);
      setError(err);
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="import-title"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-dark"><FileJson className="h-5 w-5" /></span>
            <div>
              <h2 id="import-title" className="text-[15px] font-semibold text-slate-900">Import flow JSON</h2>
              <p className="text-xs text-slate-500">Use a file exported from DeenX, or paste the JSON.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {replace && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-800">
              This replaces the steps on the canvas. You can undo with Ctrl+Z, and nothing is saved until you click Save.
            </p>
          )}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); readFile(e.dataTransfer.files?.[0]); }}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 px-4 py-5 text-center">
            <Upload className="h-5 w-5 text-slate-400" />
            <p className="text-sm text-slate-600">Drop a <span className="font-mono text-[12px]">.json</span> file here, or</p>
            <button type="button" onClick={() => fileRef.current?.click()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Choose file</button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} />
          </div>
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-slate-700">Or paste JSON</span>
            <textarea value={text} onChange={(e) => { setText(e.target.value); setError(null); }} rows={10} spellCheck={false}
              placeholder={'{\n  "format": "deenx-flow",\n  "version": 1,\n  "name": "My flow",\n  "nodes": [...],\n  "edges": [...]\n}'}
              className={cn("w-full rounded-xl border bg-slate-50 px-3 py-2 font-mono text-[12px] leading-relaxed outline-none focus:bg-white focus:ring-4 focus:ring-brand/10",
                error ? "border-red-300 focus:border-red-400" : "border-slate-200 focus:border-brand")} />
          </label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={onClose} className="h-9 rounded-xl px-3 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}Import
          </button>
        </div>
      </div>
    </div>
  );
}
