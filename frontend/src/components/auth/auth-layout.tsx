import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowLeft, Bot, Inbox, Megaphone, MessageCircle } from "lucide-react";

import { HeroBackdrop } from "@/components/marketing/backgrounds";
import { Logo } from "@/components/marketing/primitives";

export type AuthPanel = {
  badgeIcon: LucideIcon;
  badge: string;
  heading: React.ReactNode;
  description: string;
  points: { icon: LucideIcon; title: string }[];
};

const DEFAULT_PANEL: AuthPanel = {
  badgeIcon: MessageCircle,
  badge: "WhatsApp Business OS",
  heading: (
    <>
      Everything your business needs on <span className="text-brand">WhatsApp.</span>
    </>
  ),
  description: "Inbox, campaigns, AI chatbot and flows for your whole team, on the official WhatsApp Cloud API.",
  points: [
    { icon: Inbox, title: "Shared Team Inbox" },
    { icon: Megaphone, title: "Broadcast Campaigns" },
    { icon: Bot, title: "AI Chatbot & Agents" },
  ],
};

/**
 * Shared shell for /login, /forgot-password, /reset-password and
 * /verify-email, in the mint visual language of the homepage and /demo.
 * Desktop: brand panel on the left, form card on the right, one screen
 * tall. Mobile: header + card.
 */
export function AuthLayout({
  title,
  description,
  children,
  footer,
  panel = DEFAULT_PANEL,
  cardIcon: CardIcon = MessageCircle,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  panel?: AuthPanel;
  cardIcon?: LucideIcon;
}) {
  const BadgeIcon = panel.badgeIcon;
  return (
    <div className="relative isolate flex min-h-svh flex-col overflow-x-clip bg-white text-ink">
      <HeroBackdrop />

      <header className="relative z-10 shrink-0">
        <div className="mx-auto flex h-[60px] w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:h-[76px] lg:px-8">
          <Logo />
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink shadow-[0_6px_20px_-8px_rgba(4,120,87,0.35)] ring-1 ring-line transition hover:ring-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ArrowLeft className="h-4 w-4 text-brand" aria-hidden="true" />
            <span className="hidden sm:inline">Back to Home</span>
            <span className="sm:hidden">Home</span>
          </Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-4 pb-10 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:px-8 lg:pb-12 lg:pt-0 xl:gap-20">
        {/* Brand panel (desktop) */}
        <div className="hidden lg:block">
          <p className="inline-flex items-center gap-2 rounded-full bg-brand-100/90 px-4 py-1.5 text-sm font-semibold text-brand-dark">
            <BadgeIcon className="h-4 w-4" aria-hidden="true" /> {panel.badge}
          </p>
          <p className="mt-5 text-balance text-5xl font-extrabold leading-[1.05] tracking-tight text-navy xl:text-6xl">
            {panel.heading}
          </p>
          <p className="mt-5 max-w-[30rem] text-pretty text-lg leading-relaxed text-ink/75">{panel.description}</p>
          <ul className="mt-7 space-y-3.5">
            {panel.points.map((p) => {
              const Icon = p.icon;
              return (
                <li key={p.title} className="flex items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-dark ring-4 ring-white/70">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="text-base font-medium text-ink">{p.title}</span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Card */}
        <div className="mx-auto w-full max-w-md lg:max-w-none">
          <div className="rounded-3xl border border-line bg-white/95 p-6 shadow-[0_30px_70px_-30px_rgba(4,120,87,0.35)] backdrop-blur sm:p-9">
            <div className="mb-7 flex flex-col items-center text-center">
              <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 text-brand-dark">
                <CardIcon className="h-8 w-8" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="text-[1.75rem] font-extrabold tracking-tight text-navy sm:text-[2rem]">{title}</h1>
              <p className="mt-1 text-base text-ink/70">{description}</p>
            </div>

            {children}

            {footer && <div className="mt-6 text-center text-sm text-slate-muted">{footer}</div>}
          </div>
        </div>
      </main>
    </div>
  );
}
