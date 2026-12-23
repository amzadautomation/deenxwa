"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";

import { cn } from "@/lib/utils";

import { FAQS } from "./content";

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const base = useId();
  return (
    <div className="mx-auto mt-12 max-w-3xl divide-y divide-line rounded-2xl border border-line bg-white">
      {FAQS.map((f, i) => {
        const isOpen = open === i;
        const btnId = `${base}-q${i}`;
        const panelId = `${base}-a${i}`;
        return (
          <div key={f.q}>
            <h3>
              <button
                id={btnId}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex w-full items-center justify-between gap-4 px-5 py-5 text-left text-base font-semibold text-ink transition hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand sm:px-6"
              >
                {f.q}
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition",
                    isOpen ? "rotate-45 border-brand bg-brand text-white" : "border-line text-ink/70",
                  )}
                  aria-hidden="true"
                >
                  <Plus className="h-4 w-4" />
                </span>
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-labelledby={btnId}
              hidden={!isOpen}
              className="px-5 pb-5 text-[15px] leading-relaxed text-slate-muted sm:px-6"
            >
              {f.a}
            </div>
          </div>
        );
      })}
    </div>
  );
}
