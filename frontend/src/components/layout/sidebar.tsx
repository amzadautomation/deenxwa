"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Crown, LogOut, MessageCircle, X } from "lucide-react";

import { useAuth } from "@/context/auth-context";
import { api } from "@/lib/api";
import { roleHasPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";

import { useSidebar } from "./sidebar-context";
import { NAV_ITEMS } from "./sidebar-nav";

interface Plan {
  plan: string;
  status: string;
  current_period_end: string | null;
}

const PLAN_LABEL: Record<string, string> = { free: "Free", starter: "Starter", growth: "Growth", pro: "Pro", enterprise: "Enterprise" };

/** Unread chats for the Inbox badge; refreshed every minute and when the tab regains focus. */
function useUnread(enabled: boolean, pathname: string | null) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      api
        .get<Record<string, number>>("/conversations/counts")
        .then(({ data }) => alive && setUnread(data.unread ?? 0))
        .catch(() => {});
    load();
    const t = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("focus", load);
    };
  }, [enabled, pathname]);
  return unread;
}

/**
 * Left navigation rail.
 * Desktop (md+): fixed 216px rail, always visible.
 * Mobile: slides in as a drawer when the Topbar hamburger sets mobileOpen.
 */
export function Sidebar() {
  const pathname = usePathname();
  const { user, activeWorkspace, logout } = useAuth();
  const { mobileOpen, setMobileOpen } = useSidebar();
  const role = activeWorkspace?.role;
  const canInbox = roleHasPermission(role, "conversations.read");
  const canBilling = roleHasPermission(role, "billing.manage");
  const unread = useUnread(canInbox, pathname);
  const [plan, setPlan] = useState<Plan | null>(null);

  useEffect(() => {
    if (!activeWorkspace) return;
    api.get<Plan>("/billing/subscription").then(({ data }) => setPlan(data)).catch(() => setPlan(null));
  }, [activeWorkspace]);

  // close the drawer with Escape
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen, setMobileOpen]);

  const visibleItems = NAV_ITEMS.filter((item) => !item.permission || roleHasPermission(role, item.permission));
  const planName = plan ? PLAN_LABEL[plan.plan] ?? plan.plan.charAt(0).toUpperCase() + plan.plan.slice(1) : null;
  const planActive = plan?.status === "active";
  const name = user?.full_name?.trim() || user?.email || "You";

  const nav = (
    <>
      <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-sidebar-active text-white shadow-lg shadow-black/20">
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white">{activeWorkspace?.name ?? "Workspace"}</span>
            <span className="block text-[11px] text-sidebar-foreground/60">DeenX WA</span>
          </span>
        </div>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1 text-sidebar-foreground/70 hover:bg-white/10 hover:text-white md:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2 [scrollbar-width:thin]" aria-label="Main">
        {visibleItems.map((item) => {
          const isActive = !!pathname?.startsWith(item.href);
          const Icon = item.icon;
          const badge = item.href === "/inbox" && unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null;
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              onClick={() => setMobileOpen(false)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors",
                isActive
                  ? "bg-sidebar-active font-semibold text-white shadow-md shadow-black/20"
                  : "text-sidebar-foreground/75 hover:bg-white/[0.07] hover:text-white"
              )}
            >
              <Icon className="h-[18px] w-[18px] flex-shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {badge && (
                <span
                  className={cn(
                    "min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold tabular-nums",
                    isActive ? "bg-white text-brand-dark" : "bg-sidebar-active text-white"
                  )}
                  aria-label={`${badge} unread`}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-2 px-3 pb-3 pt-2">
        {planName && (
          <div className="rounded-2xl bg-white/[0.07] p-3 ring-1 ring-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-white">
                <Crown className="h-4 w-4 flex-shrink-0 text-amber-400" aria-hidden="true" />
                <span className="truncate">{planName} Plan</span>
              </span>
              <span
                className={cn(
                  "flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  planActive ? "bg-sidebar-active/25 text-emerald-300" : "bg-red-500/20 text-red-300"
                )}
              >
                {planActive ? "Active" : "Expired"}
              </span>
            </div>
            {plan?.current_period_end && (
              <p className="mt-1 text-[11px] text-sidebar-foreground/60 [@media(max-height:820px)]:hidden">
                {planActive ? "Renews" : "Ended"} {new Date(plan.current_period_end).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
              </p>
            )}
            {canBilling && (
              <Link
                href="/billing#plans"
                onClick={() => setMobileOpen(false)}
                className="mt-2.5 flex h-8 items-center justify-center rounded-lg bg-sidebar-active text-xs font-semibold text-white transition hover:brightness-110"
              >
                {!planActive ? "Renew plan" : plan?.plan === "enterprise" || plan?.plan === "pro" ? "View plan" : "Upgrade"}
              </Link>
            )}
          </div>
        )}

        <div className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-sidebar-active/25 text-sm font-semibold uppercase text-emerald-200">
            {name.charAt(0)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-white">{name}</span>
            <span className="block truncate text-[11px] capitalize text-sidebar-foreground/60">{role ?? "Member"}</span>
          </span>
          <button
            onClick={logout}
            className="rounded-lg p-2 text-sidebar-foreground/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Log out"
            title="Log out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-[216px] flex-shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex">
        {nav}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 flex w-[272px] max-w-[85vw] flex-col bg-sidebar text-sidebar-foreground shadow-xl">
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
