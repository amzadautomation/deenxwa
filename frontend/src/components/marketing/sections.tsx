import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, MessageSquareQuote, PlayCircle } from "lucide-react";

import { cn } from "@/lib/utils";

import { CurveLines, DotPatch, Glow, HeroBackdrop, Section } from "./backgrounds";
import {
  CTA,
  FEATURES,
  INDUSTRIES,
  INTRO_BENEFITS,
  SHOTS,
  TESTIMONIALS,
  WHY_US,
  type Showcase,
} from "./content";
import { DeviceShowcase } from "./device-showcase";
import { BrowserFrame, Container, Logo, SectionHeading, btn } from "./primitives";

/** White card used across sections. */
const card = "rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(4,120,87,0.18)]";

/** Green icon tile used on cards. */
function IconTile({ icon: Icon, className }: { icon: React.ComponentType<{ className?: string }>; className?: string }) {
  return (
    <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-dark", className)}>
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

/* 2 — Hero ----------------------------------------------------------- */
export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      <HeroBackdrop />
      <Container className="relative grid items-center gap-12 pb-24 pt-12 sm:pt-16 lg:grid-cols-2 lg:gap-10 lg:pb-32 lg:pt-20">
        <div className="text-center lg:text-left">
          <p className="inline-flex items-center gap-2 rounded-full bg-brand-100/80 px-3.5 py-1.5 text-xs font-semibold text-brand-dark sm:text-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
            Everything your business needs on WhatsApp
          </p>
          <h1
            id="hero-title"
            className="mt-6 text-balance text-4xl font-extrabold tracking-tight text-ink sm:text-5xl lg:text-[3.4rem] lg:leading-[1.06]"
          >
            Turn Every WhatsApp Conversation Into a <span className="text-brand">Business Opportunity.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-pretty text-lg leading-relaxed text-slate-muted lg:mx-0">
            DeenX WA is the WhatsApp Business OS for growing teams: a shared inbox, broadcast campaigns, an AI assistant that takes
            action, and no-code flows, on the official WhatsApp Cloud API.
          </p>
          <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center lg:justify-start">
            <Link href={CTA.trial} className={cn(btn.primary, "px-6 py-3.5 text-base")}>
              Start Free Trial <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a href="#demo" className={cn(btn.secondary, "bg-white/90 px-6 py-3.5 text-base")}>
              <PlayCircle className="h-5 w-5 text-brand" aria-hidden="true" /> Watch Product Demo
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-muted lg:justify-start">
            {["Free trial with all features", "Official WhatsApp Cloud API", "Set up with our team"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="h-4 w-4 text-brand" aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <DeviceShowcase priority />
          <p className="mt-2 text-center text-xs text-slate-muted">Real product screens, shown with demo data.</p>
        </div>
      </Container>
    </section>
  );
}

/* 3 — Product intro ------------------------------------------------- */
export function ProductIntro() {
  return (
    <Section labelledBy="intro-title" tone="white" side="left">
      <Container>
        <SectionHeading
          id="intro-title"
          eyebrow="Why DeenX WA"
          title="Everything Your Business Needs in One Platform."
          description="Stop juggling a phone, a spreadsheet and three separate tools. Sales, support and marketing on WhatsApp now run from one place."
        />
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {INTRO_BENEFITS.map((b) => (
            <div key={b.title} className={cn(card, "p-7")}>
              <IconTile icon={b.icon} className="h-12 w-12" />
              <h3 className="mt-5 text-lg font-semibold text-ink">{b.title}</h3>
              <p className="mt-2 leading-relaxed text-slate-muted">{b.body}</p>
            </div>
          ))}
        </div>
      </Container>
    </Section>
  );
}

/* 4 — Features grid ------------------------------------------------- */
export function FeaturesGrid() {
  return (
    <Section id="features" labelledBy="features-title" tone="mint">
      <Container>
        <SectionHeading
          id="features-title"
          eyebrow="Features"
          title="Built for every conversation your business has."
          description="Sixteen capabilities that work together, from the first message to the repeat order."
        />
        <ul className="mt-14 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <li key={f.title} className={cn(card, "group p-4 transition hover:-translate-y-0.5 hover:border-brand/30 sm:p-6")}>
              <IconTile icon={f.icon} className="transition group-hover:bg-brand group-hover:text-white" />
              <h3 className="mt-4 font-semibold text-ink">{f.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-muted">{f.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}

/* 6–13 — Feature showcases ----------------------------------------- */
export function ShowcaseSection({ s, index }: { s: Showcase; index: number }) {
  const flip = index % 2 === 1;
  const titleId = `${s.id}-title`;
  return (
    <Section id={s.id} labelledBy={titleId} tone={flip ? "mint" : "white"} side={flip ? "left" : "right"} className="sm:py-24">
      <Container className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className={cn("lg:col-span-5", flip && "lg:order-2")}>
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-brand">{s.eyebrow}</p>
          <h2 id={titleId} className="mt-3 text-balance text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            {s.title}
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-slate-muted">{s.description}</p>
          <ul className="mt-7 space-y-3.5">
            {s.points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-ink/85">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-dark">
                  <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                </span>
                {p}
              </li>
            ))}
          </ul>
          {s.cta && (
            <div className="mt-8">
              {s.cta.href.startsWith("#") ? (
                <a href={s.cta.href} className="inline-flex items-center gap-1.5 font-semibold text-brand-dark hover:text-brand">
                  {s.cta.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <Link href={s.cta.href} className="inline-flex items-center gap-1.5 font-semibold text-brand-dark hover:text-brand">
                  {s.cta.label} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </div>
          )}
        </div>
        <div className={cn("relative lg:col-span-7", flip && "lg:order-1")}>
          <Glow className="inset-x-10 inset-y-6 bg-emerald-200/40" />
          <BrowserFrame image={s.image} sizes="(min-width: 1024px) 58vw, 100vw" className="relative" />
        </div>
      </Container>
    </Section>
  );
}

/* 14 — Business solutions ------------------------------------------- */
export function Solutions() {
  return (
    <Section id="solutions" labelledBy="solutions-title" tone="white">
      <Container>
        <SectionHeading
          id="solutions-title"
          eyebrow="Solutions"
          title="Made for the way your industry sells and supports."
          description="The same building blocks, arranged for your business. The AI assistant can also be set to your business category."
        />
        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {INDUSTRIES.map((s) => {
            const Icon = s.icon;
            return (
              <li key={s.name} className={cn(card, "relative overflow-hidden p-6 transition hover:-translate-y-0.5 hover:border-brand/30")}>
                <div aria-hidden="true" className="absolute -right-8 -top-8 h-24 w-24 rounded-full bg-brand-50" />
                <span className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-white shadow-sm shadow-brand/30">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="relative mt-4 font-semibold text-ink">{s.name}</h3>
                <p className="relative mt-1.5 text-sm leading-relaxed text-slate-muted">{s.body}</p>
              </li>
            );
          })}
        </ul>
      </Container>
    </Section>
  );
}

/* 15 — Why choose --------------------------------------------------- */
export function WhyChoose() {
  return (
    <Section labelledBy="why-title" tone="mint" side="left">
      <Container>
        <SectionHeading id="why-title" eyebrow="Why teams choose DeenX WA" title="Serious about WhatsApp? Use a platform built for it." />
        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {WHY_US.map((w) => (
            <li key={w.title} className={cn(card, "p-7")}>
              <IconTile icon={w.icon} />
              <h3 className="mt-5 text-lg font-semibold text-ink">{w.title}</h3>
              <p className="mt-2 leading-relaxed text-slate-muted">{w.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}

/* 16 — Testimonials (real quotes only) ------------------------------ */
export function Testimonials() {
  return (
    <Section labelledBy="stories-title" tone="mint">
      <Container>
        <SectionHeading id="stories-title" eyebrow="Customer stories" title="Hear it from businesses using DeenX WA." />
        {TESTIMONIALS.length > 0 ? (
          <ul className="mt-14 grid gap-5 md:grid-cols-3">
            {TESTIMONIALS.map((t) => (
              <li key={t.name} className={cn(card, "flex flex-col p-7")}>
                <MessageSquareQuote className="h-7 w-7 text-brand" aria-hidden="true" />
                <blockquote className="mt-4 flex-1 leading-relaxed text-ink/85">“{t.quote}”</blockquote>
                <p className="mt-6 font-semibold text-ink">{t.name}</p>
                <p className="text-sm text-slate-muted">{t.role}, {t.company}</p>
              </li>
            ))}
          </ul>
        ) : (
          <div className={cn(card, "mx-auto mt-12 max-w-2xl p-8 text-center sm:p-10")}>
            <IconTile icon={MessageSquareQuote} className="mx-auto h-12 w-12" />
            <p className="mt-5 text-lg font-semibold text-ink">Customer stories are on their way.</p>
            <p className="mt-2 text-slate-muted">
              We only publish reviews from real customers, with their permission. Until then, see the product for yourself in a live
              walkthrough with our team.
            </p>
            <Link href={CTA.demo} className={cn(btn.primary, "mt-6")}>
              Book a Demo
            </Link>
          </div>
        )}
      </Container>
    </Section>
  );
}

/* 19 — Final CTA ----------------------------------------------------- */
export function FinalCta() {
  return (
    <section id="contact" aria-labelledby="cta-title" className="relative bg-white pb-20 pt-8 sm:pb-24">
      <Container>
        <div className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-[#053D2E] via-[#065F46] to-brand-dark px-6 py-16 text-center sm:px-12 sm:py-20">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <Glow className="-left-20 -top-24 h-72 w-72 bg-emerald-400/25" />
            <Glow className="-bottom-24 -right-16 h-80 w-80 bg-emerald-300/20" />
            <div className="absolute -right-16 top-10 h-56 w-56 rounded-full border border-white/10" />
            <div className="absolute -left-10 bottom-6 h-40 w-40 rounded-full border border-white/10" />
            <CurveLines className="bottom-0 h-40 opacity-20" />
            <DotPatch className="right-10 top-8 h-24 w-36 opacity-40" />
          </div>
          <div className="relative mx-auto max-w-2xl">
            <h2 id="cta-title" className="text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Ready to Grow Your Business with DeenX WA?
            </h2>
            <p className="mt-5 text-lg text-emerald-50/80">
              Tell us about your business and we&apos;ll set up your workspace with a free trial, or walk you through it live.
            </p>
            <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Link
                href={CTA.trial}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-6 py-3.5 text-base font-semibold text-brand-dark shadow-sm transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                Start Free Trial <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link href={CTA.demo} className={cn(btn.ghostDark, "px-6 py-3.5 text-base")}>
                Book a Demo
              </Link>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

/* 20 — Footer -------------------------------------------------------- */
const FOOTER_COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Shared inbox", href: "#inbox" },
      { label: "AI chatbot & agents", href: "#ai" },
      { label: "Campaigns", href: "#campaigns" },
      { label: "Flow builder", href: "#flows" },
      { label: "Contacts & CRM", href: "#crm" },
      { label: "Analytics", href: "#analytics" },
    ],
  },
  {
    title: "Solutions",
    links: [
      { label: "Retail & e-commerce", href: "#solutions" },
      { label: "Travel & tourism", href: "#solutions" },
      { label: "Real estate", href: "#solutions" },
      { label: "Education & coaching", href: "#solutions" },
      { label: "Clinics & healthcare", href: "#solutions" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Product demo", href: "#demo" },
      { label: "Pricing", href: "#pricing" },
      { label: "FAQ", href: "#faq" },
      { label: "All features", href: "#features" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Book a demo", href: CTA.demo },
      { label: "Contact us", href: CTA.demo },
      { label: "Login", href: CTA.login },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-white/10 bg-navy text-white">
      <Container className="py-16">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2fr]">
          <div>
            <Logo dark />
            <p className="mt-5 max-w-sm leading-relaxed text-white/60">
              The WhatsApp Business OS: inbox, campaigns, AI, flows and CRM in one platform, on the official WhatsApp Cloud API.
            </p>
            <Link href={CTA.trial} className={cn(btn.primary, "mt-6")}>Start Free Trial</Link>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {FOOTER_COLUMNS.map((col) => (
              <nav key={col.title} aria-label={col.title}>
                <p className="text-sm font-semibold text-white">{col.title}</p>
                <ul className="mt-4 space-y-3">
                  {col.links.map((l) => (
                    <li key={l.label}>
                      {l.href.startsWith("#") ? (
                        <a href={l.href} className="text-sm text-white/60 transition hover:text-white">{l.label}</a>
                      ) : (
                        <Link href={l.href} className="text-sm text-white/60 transition hover:text-white">{l.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <div className="mt-14 flex flex-col gap-3 border-t border-white/10 pt-8 text-sm text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} DeenX WA. All rights reserved.</p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="transition hover:text-white">Privacy Policy</Link>
            <Link href="/terms" className="transition hover:text-white">Terms</Link>
            <Link href="/data-deletion" className="transition hover:text-white">Data Deletion</Link>
          </nav>
        </div>
        <p className="mt-4 text-xs text-white/40">
          WhatsApp is a trademark of its respective owner. DeenX WA is an independent platform.
        </p>
      </Container>
    </footer>
  );
}

/** Small strip of more real product screens under the demo video. */
export function ScreenStrip() {
  const items = [SHOTS.templates, SHOTS.chatbotRules, SHOTS.team];
  return (
    <ul className="mt-10 hidden gap-4 md:grid md:grid-cols-3" aria-label="More product screens">
      {items.map((img) => (
        <li key={img.src} className={cn(card, "overflow-hidden p-1.5")}>
          <Image src={img.src} width={img.width} height={img.height} alt={img.alt} sizes="33vw" className="h-auto w-full rounded-xl" />
        </li>
      ))}
    </ul>
  );
}
