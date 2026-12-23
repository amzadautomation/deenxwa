"use client";

import { BarChart3, Bookmark, Plus, Settings2, Smartphone, Trash2 } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { SavedView } from "@/types/inbox";

import { VIEWS } from "./inbox-utils";

export interface NumberStatus {
  phone: string | null;
  name: string | null;
  status: string;
  quality: string | null;
}

export function InboxNav({
  view,
  activeSavedId,
  counts,
  savedViews,
  onSelectView,
  onSelectSaved,
  onSaveView,
  onDeleteSaved,
  onOpenStats,
  onOpenSettings,
  statsActive,
  canSeeStats,
  canManage,
  online,
  onToggleOnline,
  number,
  className,
}: {
  view: string;
  activeSavedId: string | null;
  counts: Record<string, number>;
  savedViews: SavedView[];
  onSelectView: (id: string) => void;
  onSelectSaved: (v: SavedView) => void;
  onSaveView: () => void;
  onDeleteSaved: (id: string) => void;
  onOpenStats: () => void;
  onOpenSettings: () => void;
  statsActive: boolean;
  canSeeStats: boolean;
  canManage: boolean;
  online: boolean | null;
  onToggleOnline: (v: boolean) => void;
  number: NumberStatus | null | undefined;
  className?: string;
}) {
  const badge = (id: string) => {
    const n = id === "unread" ? counts.unread_messages ?? counts.unread : counts[id];
    return n ? (n > 999 ? "999+" : String(n)) : "";
  };
  const live = number?.status === "live";

  return (
    <aside className={cn("flex w-60 flex-shrink-0 flex-col border-r border-border bg-slate-50/70", className)}>
      {/* Connected number */}
      <div className="border-b border-border px-3 py-3">
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", live ? "bg-brand-50 text-brand-dark" : "bg-amber-50 text-amber-600")}>
            <Smartphone className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {number === undefined ? "Loading…" : number?.phone || "No number connected"}
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500")} />
              {number === undefined ? "Checking" : live ? `Connected${number?.quality ? ` · Quality ${number.quality.toLowerCase()}` : ""}` : number ? `Status: ${number.status}` : "Connect in Settings"}
            </p>
          </div>
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Inbox views">
        <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Conversations</p>
        {VIEWS.map((v) => {
          const Icon = v.icon;
          const active = !statsActive && !activeSavedId && view === v.id;
          const b = badge(v.id);
          return (
            <button
              key={v.id}
              onClick={() => onSelectView(v.id)}
              title={v.hint}
              className={cn(
                "group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-sm transition-colors",
                active ? "bg-card font-semibold text-brand-dark shadow-sm ring-1 ring-border" : "text-slate-600 hover:bg-white hover:text-foreground"
              )}
            >
              <Icon className={cn("h-4 w-4 flex-shrink-0", active ? "text-brand" : "text-slate-400 group-hover:text-slate-500")} />
              <span className="flex-1 truncate text-left">{v.label}</span>
              {b && (
                <span
                  className={cn(
                    "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums",
                    v.id === "unread" || v.id === "requested" ? "bg-brand text-white" : "bg-slate-200/70 text-slate-600"
                  )}
                >
                  {b}
                </span>
              )}
            </button>
          );
        })}

        <div className="mt-4 flex items-center justify-between px-2 pb-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Saved views</p>
          <button onClick={onSaveView} className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-brand-dark" title="Save the current view and filters">
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
        {savedViews.length === 0 ? (
          <p className="px-2.5 py-1 text-xs leading-relaxed text-muted-foreground">Set filters, then press + to save them as a view.</p>
        ) : (
          savedViews.map((sv) => (
            <div key={sv.id} className="group flex items-center">
              <button
                onClick={() => onSelectSaved(sv)}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-sm",
                  activeSavedId === sv.id ? "bg-card font-semibold text-brand-dark shadow-sm ring-1 ring-border" : "text-slate-600 hover:bg-white"
                )}
              >
                <Bookmark className="h-4 w-4 flex-shrink-0 text-slate-400" />
                <span className="truncate">{sv.name}</span>
              </button>
              <button
                onClick={() => onDeleteSaved(sv.id)}
                className="ml-0.5 rounded-md p-1 text-slate-400 opacity-0 hover:bg-white hover:text-red-600 group-hover:opacity-100"
                title="Delete view"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}

        {(canSeeStats || canManage) && (
          <>
            <p className="mt-4 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Team</p>
            {canSeeStats && (
              <button
                onClick={onOpenStats}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-sm",
                  statsActive ? "bg-card font-semibold text-brand-dark shadow-sm ring-1 ring-border" : "text-slate-600 hover:bg-white"
                )}
              >
                <BarChart3 className={cn("h-4 w-4", statsActive ? "text-brand" : "text-slate-400")} /> Inbox insights
              </button>
            )}
            {canManage && (
              <button onClick={onOpenSettings} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-sm text-slate-600 hover:bg-white">
                <Settings2 className="h-4 w-4 text-slate-400" /> Inbox settings
              </button>
            )}
          </>
        )}
      </nav>

      {/* Availability */}
      <div className="border-t border-border px-3 py-3">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2 ring-1 ring-border">
          <div className="min-w-0">
            <p className="text-sm font-medium">{online ? "Available" : "Away"}</p>
            <p className="text-xs text-muted-foreground">{online ? "You can receive auto-assigned chats" : "No auto-assigned chats"}</p>
          </div>
          <Switch size="sm" checked={!!online} disabled={online === null} onCheckedChange={onToggleOnline} aria-label="Availability" />
        </div>
      </div>
    </aside>
  );
}
