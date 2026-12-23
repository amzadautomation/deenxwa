/**
 * Decorative backgrounds shared by the homepage and /demo:
 * soft mint gradients, flowing SVG waves, translucent circles and
 * dotted patches. Pure CSS/SVG (no images), aria-hidden, and static
 * (no animation) so they cost nothing at runtime.
 */
import { cn } from "@/lib/utils";

const MINT = "#D1FAE5";
const MINT_DEEP = "#A7F3D0";
const EMERALD = "#08A66A";

/** A patch of small dots that fades out at its edges. */
export function DotPatch({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute", className)}
      style={{
        backgroundImage: `radial-gradient(${EMERALD} 1.2px, transparent 1.4px)`,
        backgroundSize: "16px 16px",
        opacity: 0.22,
        maskImage: "radial-gradient(closest-side, black 55%, transparent)",
        WebkitMaskImage: "radial-gradient(closest-side, black 55%, transparent)",
      }}
    />
  );
}

/** Soft blurred colour glow. */
export function Glow({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("pointer-events-none absolute rounded-full blur-3xl", className)} />;
}

/** Thin translucent ring. */
export function Ring({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("pointer-events-none absolute rounded-full border border-emerald-200/70", className)} />;
}

/** Two layered mint waves anchored to the bottom of the parent. */
export function BottomWaves({ className, flip = false, fadeToWhite = false }: { className?: string; flip?: boolean; fadeToWhite?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 320"
      preserveAspectRatio="none"
      className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-40 w-full sm:h-56", flip && "-scale-x-100", className)}
    >
      <path d="M0 150 C 280 60, 520 230, 860 150 S 1300 40, 1440 90 L1440 320 L0 320 Z" fill={MINT} opacity="0.55" />
      <path d="M0 230 C 340 150, 640 300, 980 220 S 1330 140, 1440 170 L1440 320 L0 320 Z" fill={MINT_DEEP} opacity="0.35" />
      {/* Curved white edge so the next (white) section continues seamlessly. */}
      {fadeToWhite && <path d="M0 290 C 360 230, 700 320, 1040 275 S 1360 240, 1440 255 L1440 320 L0 320 Z" fill="#FFFFFF" />}
    </svg>
  );
}

/** Flowing outline curves, used as light texture on white sections. */
export function CurveLines({ className, flip = false }: { className?: string; flip?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 400"
      preserveAspectRatio="none"
      fill="none"
      className={cn("pointer-events-none absolute w-full", flip && "-scale-x-100", className)}
    >
      <path d="M-40 260 C 260 120, 520 340, 820 210 S 1320 60, 1480 150" stroke={MINT_DEEP} strokeWidth="1.5" opacity="0.7" />
      <path d="M-40 300 C 300 170, 560 380, 860 250 S 1340 110, 1480 190" stroke={MINT} strokeWidth="1.5" opacity="0.9" />
    </svg>
  );
}

/**
 * Hero composition (homepage hero and /demo): white base, large mint
 * curves on the right, glows, rings, dots and waves at the bottom.
 */
export function HeroBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-white via-[#F4FBF8] to-[#E6F7EF]" />
      {/* Large organic shape on the right */}
      <svg viewBox="0 0 800 900" preserveAspectRatio="xMaxYMin slice" className="absolute -right-24 top-0 hidden h-full sm:block sm:w-[70%] lg:w-[58%]">
        <path d="M800 0 L800 900 L420 900 C 250 820, 170 640, 260 470 C 340 320, 250 170, 330 60 C 360 20, 390 0, 420 0 Z" fill={MINT} opacity="0.55" />
        <path d="M800 0 L800 900 L560 900 C 420 800, 360 650, 440 500 C 520 350, 430 200, 520 70 C 545 35, 570 0, 600 0 Z" fill={MINT_DEEP} opacity="0.32" />
      </svg>
      <Glow className="-left-32 -top-32 h-96 w-96 bg-emerald-200/40" />
      <Glow className="bottom-10 right-1/4 h-80 w-80 bg-emerald-300/20" />
      <Ring className="-left-20 top-1/3 h-72 w-72" />
      <Ring className="right-[8%] top-16 h-40 w-40 border-white/80" />
      <div className="absolute right-[18%] top-24 h-24 w-24 rounded-full bg-white/50" />
      <DotPatch className="left-[40%] top-10 h-32 w-48" />
      <DotPatch className="bottom-24 left-6 h-28 w-40" />
      <BottomWaves fadeToWhite />
    </div>
  );
}

export type Tone = "white" | "mint";

/**
 * Background for a regular section. Mint sections fade to white at the
 * top and bottom so neighbouring sections blend without hard edges.
 */
export function SectionBackdrop({ tone, side = "right" }: { tone: Tone; side?: "left" | "right" }) {
  const right = side === "right";
  if (tone === "mint") {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-white via-[#EEF9F4] to-white" />
        <Glow className={cn("top-1/4 h-[28rem] w-[28rem] bg-emerald-200/35", right ? "-right-40" : "-left-40")} />
        <Ring className={cn("top-12 h-56 w-56", right ? "right-[6%]" : "left-[6%]")} />
        <DotPatch className={cn("bottom-16 h-28 w-44", right ? "left-[4%]" : "right-[4%]")} />
        <CurveLines className="top-1/2 h-64 -translate-y-1/2 opacity-70" flip={!right} />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <Glow className={cn("top-10 h-72 w-72 bg-emerald-100/60", right ? "-right-24" : "-left-24")} />
      <CurveLines className="bottom-0 h-48 opacity-60" flip={right} />
      <DotPatch className={cn("top-14 h-24 w-36", right ? "right-[5%]" : "left-[5%]")} />
    </div>
  );
}

/** Wrapper that gives a section its tone and decoration. */
export function Section({
  id,
  labelledBy,
  tone = "white",
  side = "right",
  className,
  decor,
  children,
}: {
  id?: string;
  labelledBy: string;
  tone?: Tone;
  side?: "left" | "right";
  className?: string;
  /** Extra decorative layers, positioned against the whole section. */
  decor?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn("relative isolate overflow-hidden py-20 sm:py-28", className)}>
      <SectionBackdrop tone={tone} side={side} />
      {decor && <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">{decor}</div>}
      <div className="relative">{children}</div>
    </section>
  );
}
