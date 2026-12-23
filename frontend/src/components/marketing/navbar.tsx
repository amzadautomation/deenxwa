"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Menu, PlayCircle, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { CTA, FEATURE_MENU, INDUSTRIES, RESOURCE_MENU } from "./content";
import { Container, Logo, btn } from "./primitives";

type MenuKey = "features" | "solutions" | "resources";

export function Navbar() {
  const [open, setOpen] = useState<MenuKey | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Escape closes menus; a click outside the navbar closes desktop menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        setMobileOpen(false);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  // Lock page scroll behind the mobile menu.
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };
  const hoverOpen = (key: MenuKey) => {
    cancelClose();
    setOpen(key);
  };
  const hoverClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(null), 160);
  };
  const closeAll = useCallback(() => {
    setOpen(null);
    setMobileOpen(false);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-50 w-full border-b transition-colors",
        scrolled || open ? "border-line bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85" : "border-transparent bg-white",
      )}
    >
      <nav ref={navRef} aria-label="Main" onMouseLeave={hoverClose} onMouseEnter={cancelClose}>
        <Container className="flex h-16 items-center justify-between gap-4 lg:h-[72px]">
          <Logo />

          <ul className="hidden items-center gap-1 lg:flex">
            <li>
              <a href="#top" className="rounded-md px-3 py-2 text-sm font-medium text-ink/80 transition hover:text-ink">
                Home
              </a>
            </li>
            <DropdownTrigger label="Features" menu="features" open={open} setOpen={setOpen} onHover={hoverOpen} />
            <DropdownTrigger label="Solutions" menu="solutions" open={open} setOpen={setOpen} onHover={hoverOpen} />
            <li>
              <a href="#pricing" onMouseEnter={() => setOpen(null)} className="rounded-md px-3 py-2 text-sm font-medium text-ink/80 transition hover:text-ink">
                Pricing
              </a>
            </li>
            <DropdownTrigger label="Resources" menu="resources" open={open} setOpen={setOpen} onHover={hoverOpen} />
            <li>
              <Link href={CTA.demo} onMouseEnter={() => setOpen(null)} className="rounded-md px-3 py-2 text-sm font-medium text-ink/80 transition hover:text-ink">
                Contact
              </Link>
            </li>
          </ul>

          <div className="hidden items-center gap-2 lg:flex">
            <Link href={CTA.login} className="rounded-lg px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-surface">
              Login
            </Link>
            <Link href={CTA.trial} className={cn(btn.primary, "py-2.5")}>
              Start Free Trial
            </Link>
          </div>

          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:hidden"
            aria-expanded={mobileOpen}
            aria-controls="mobile-menu"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </Container>

        {/* Desktop panels */}
        <div className="absolute inset-x-0 top-full hidden lg:block">
          {open === "features" && <FeaturesPanel onNavigate={closeAll} />}
          {open === "solutions" && <SolutionsPanel onNavigate={closeAll} />}
          {open === "resources" && <ResourcesPanel onNavigate={closeAll} />}
        </div>
      </nav>

      {mobileOpen && <MobileMenu onNavigate={closeAll} />}
    </header>
  );
}

function DropdownTrigger({
  label,
  menu,
  open,
  setOpen,
  onHover,
}: {
  label: string;
  menu: MenuKey;
  open: MenuKey | null;
  setOpen: (k: MenuKey | null) => void;
  onHover: (k: MenuKey) => void;
}) {
  const isOpen = open === menu;
  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={`menu-${menu}`}
        onClick={() => setOpen(isOpen ? null : menu)}
        onMouseEnter={() => onHover(menu)}
        className={cn(
          "inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
          isOpen ? "text-ink" : "text-ink/80 hover:text-ink",
        )}
      >
        {label}
        <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} aria-hidden="true" />
      </button>
    </li>
  );
}

function PanelShell({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div id={id} className="animate-fade-in border-b border-line bg-white shadow-[0_24px_48px_-24px_rgba(11,18,32,0.25)]">
      <Container className="py-6">{children}</Container>
    </div>
  );
}

function FeaturesPanel({ onNavigate }: { onNavigate: () => void }) {
  const [active, setActive] = useState(0);
  const item = FEATURE_MENU[active];
  return (
    <PanelShell id="menu-features">
      <div className="grid grid-cols-[1fr_380px] gap-6">
        <div>
          <p className="px-3 text-xs font-semibold uppercase tracking-[0.14em] text-slate-muted">Platform</p>
          <ul className="mt-3 grid grid-cols-2 gap-1">
            {FEATURE_MENU.map((f, i) => {
              const Icon = f.icon;
              return (
                <li key={f.title}>
                  <a
                    href={f.href}
                    onClick={onNavigate}
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    className={cn(
                      "flex items-start gap-3 rounded-xl p-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                      active === i ? "bg-surface" : "hover:bg-surface",
                    )}
                  >
                    <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition", active === i ? "border-brand/30 bg-brand-50 text-brand" : "border-line bg-white text-ink/70")}>
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-ink">{f.title}</span>
                      <span className="mt-0.5 block text-[13px] text-slate-muted">{f.description}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex items-center gap-6 border-t border-line px-3 pt-4 text-sm font-semibold">
            <a href="#features" onClick={onNavigate} className="inline-flex items-center gap-1.5 text-brand hover:text-brand-dark">
              See all features <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a href="#demo" onClick={onNavigate} className="inline-flex items-center gap-1.5 text-ink/80 hover:text-ink">
              <PlayCircle className="h-4 w-4" aria-hidden="true" /> Watch the product demo
            </a>
          </div>
        </div>

        <div className="flex flex-col rounded-2xl bg-gradient-to-b from-brand-50 to-surface p-5" aria-live="polite">
          <div className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
            <Image
              key={item.preview.image.src}
              src={item.preview.image.src}
              width={item.preview.image.width}
              height={item.preview.image.height}
              alt={item.preview.image.alt}
              sizes="380px"
              className="aspect-[16/10] h-auto w-full object-cover object-left-top"
            />
          </div>
          <p className="mt-4 text-base font-semibold text-ink">{item.preview.heading}</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-muted">{item.preview.body}</p>
        </div>
      </div>
    </PanelShell>
  );
}

function SolutionsPanel({ onNavigate }: { onNavigate: () => void }) {
  return (
    <PanelShell id="menu-solutions">
      <p className="px-3 text-xs font-semibold uppercase tracking-[0.14em] text-slate-muted">By industry</p>
      <ul className="mt-3 grid grid-cols-4 gap-1">
        {INDUSTRIES.map((s) => {
          const Icon = s.icon;
          return (
            <li key={s.name}>
              <a href="#solutions" onClick={onNavigate} className="flex items-start gap-3 rounded-xl p-3 transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-brand">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-ink">{s.name}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </PanelShell>
  );
}

function ResourcesPanel({ onNavigate }: { onNavigate: () => void }) {
  return (
    <PanelShell id="menu-resources">
      <ul className="grid grid-cols-4 gap-2">
        {RESOURCE_MENU.map((r) => {
          const Icon = r.icon;
          const inner = (
            <>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-brand">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-ink">{r.title}</span>
                <span className="mt-0.5 block text-[13px] text-slate-muted">{r.description}</span>
              </span>
            </>
          );
          const cls = "flex items-start gap-3 rounded-xl p-3 transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";
          return (
            <li key={r.title}>
              {r.href.startsWith("#") ? (
                <a href={r.href} onClick={onNavigate} className={cls}>{inner}</a>
              ) : (
                <Link href={r.href} onClick={onNavigate} className={cls}>{inner}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </PanelShell>
  );
}

function MobileMenu({ onNavigate }: { onNavigate: () => void }) {
  return (
    <div id="mobile-menu" className="fixed inset-x-0 bottom-0 top-16 z-40 overflow-y-auto border-t border-line bg-white lg:hidden">
      <Container className="flex min-h-full flex-col py-4">
        <ul className="divide-y divide-line">
          <li><a href="#top" onClick={onNavigate} className="block py-3.5 text-base font-semibold text-ink">Home</a></li>
          <MobileGroup title="Features">
            {FEATURE_MENU.map((f) => {
              const Icon = f.icon;
              return (
                <li key={f.title}>
                  <a href={f.href} onClick={onNavigate} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-surface">
                    <Icon className="h-4 w-4 text-brand" aria-hidden="true" />
                    <span className="text-sm font-medium text-ink">{f.title}</span>
                  </a>
                </li>
              );
            })}
            <li><a href="#features" onClick={onNavigate} className="block px-2 py-2.5 text-sm font-semibold text-brand">See all features</a></li>
          </MobileGroup>
          <MobileGroup title="Solutions">
            {INDUSTRIES.map((s) => {
              const Icon = s.icon;
              return (
                <li key={s.name}>
                  <a href="#solutions" onClick={onNavigate} className="flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-surface">
                    <Icon className="h-4 w-4 text-brand" aria-hidden="true" />
                    <span className="text-sm font-medium text-ink">{s.name}</span>
                  </a>
                </li>
              );
            })}
          </MobileGroup>
          <li><a href="#pricing" onClick={onNavigate} className="block py-3.5 text-base font-semibold text-ink">Pricing</a></li>
          <MobileGroup title="Resources">
            {RESOURCE_MENU.map((r) => {
              const Icon = r.icon;
              const cls = "flex items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-surface";
              const inner = (
                <>
                  <Icon className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span className="text-sm font-medium text-ink">{r.title}</span>
                </>
              );
              return (
                <li key={r.title}>
                  {r.href.startsWith("#") ? (
                    <a href={r.href} onClick={onNavigate} className={cls}>{inner}</a>
                  ) : (
                    <Link href={r.href} onClick={onNavigate} className={cls}>{inner}</Link>
                  )}
                </li>
              );
            })}
          </MobileGroup>
          <li><Link href={CTA.demo} onClick={onNavigate} className="block py-3.5 text-base font-semibold text-ink">Contact</Link></li>
        </ul>
        <div className="mt-auto grid gap-3 pt-6">
          <Link href={CTA.trial} onClick={onNavigate} className={btn.primary}>Start Free Trial</Link>
          <Link href={CTA.login} onClick={onNavigate} className={btn.secondary}>Login</Link>
        </div>
      </Container>
    </div>
  );
}

function MobileGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between py-3.5 text-left text-base font-semibold text-ink"
      >
        {title}
        <ChevronDown className={cn("h-5 w-5 text-slate-muted transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && <ul id={id} className="pb-3">{children}</ul>}
    </li>
  );
}
