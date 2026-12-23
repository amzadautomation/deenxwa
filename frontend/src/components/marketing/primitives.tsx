import Image from "next/image";
import Link from "next/link";
import { MessageCircle } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Screenshot } from "./content";

export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8", className)}>{children}</div>;
}

export function Logo({ dark = false, withTagline = true }: { dark?: boolean; withTagline?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand" aria-label="DeenX WA home">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white shadow-sm shadow-brand/30">
        <MessageCircle className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" />
      </span>
      <span className="flex flex-col leading-none">
        <span className={cn("text-[17px] font-bold tracking-tight", dark ? "text-white" : "text-ink")}>
          DeenX <span className="text-brand">WA</span>
        </span>
        {withTagline && (
          <span className={cn("mt-1 text-[10.5px] font-medium uppercase tracking-[0.12em]", dark ? "text-white/55" : "text-slate-muted")}>
            WhatsApp Business OS
          </span>
        )}
      </span>
    </Link>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  dark = false,
  id,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "center" | "left";
  dark?: boolean;
  id?: string;
}) {
  return (
    <div className={cn("max-w-3xl", align === "center" && "mx-auto text-center")}>
      {eyebrow && (
        <p className={cn("text-sm font-semibold uppercase tracking-[0.14em]", dark ? "text-emerald-300" : "text-brand")}>{eyebrow}</p>
      )}
      <h2
        id={id}
        className={cn(
          "mt-3 text-balance text-3xl font-bold tracking-tight sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]",
          dark ? "text-white" : "text-ink",
        )}
      >
        {title}
      </h2>
      {description && (
        <p className={cn("mt-4 text-pretty text-base leading-relaxed sm:text-lg", dark ? "text-white/70" : "text-slate-muted")}>{description}</p>
      )}
    </div>
  );
}

/** Real product screenshot inside a neutral browser window frame. */
export function BrowserFrame({
  image,
  priority = false,
  className,
  sizes = "(min-width: 1024px) 50vw, 100vw",
}: {
  image: Screenshot;
  priority?: boolean;
  className?: string;
  sizes?: string;
}) {
  return (
    <figure className={cn("overflow-hidden rounded-xl border border-line bg-white shadow-[0_24px_60px_-20px_rgba(11,18,32,0.25)]", className)}>
      <div className="flex items-center gap-2 border-b border-line bg-surface px-4 py-2.5" aria-hidden="true">
        <span className="h-2.5 w-2.5 rounded-full bg-[#FF6058]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" />
        <span className="h-2.5 w-2.5 rounded-full bg-[#28C941]" />
        <span className="ml-3 hidden h-5 flex-1 max-w-xs rounded-md border border-line bg-white sm:block" />
      </div>
      <Image
        src={image.src}
        width={image.width}
        height={image.height}
        alt={image.alt}
        sizes={sizes}
        priority={priority}
        className="h-auto w-full"
      />
    </figure>
  );
}

export const btn = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:border-slate-300 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2",
  ghostDark:
    "inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
} as const;
