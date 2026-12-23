import Image from "next/image";
import { MessageCircle } from "lucide-react";

import { cn } from "@/lib/utils";

import { SHOTS } from "./content";

/**
 * Laptop + phone mockup built from real product screenshots
 * (dashboard on the laptop, inbox chat on the phone).
 */
export function DeviceShowcase({ className, priority = false }: { className?: string; priority?: boolean }) {
  const laptop = SHOTS.dashboard;
  const phone = SHOTS.mobileChat;
  return (
    <figure className={cn("relative mx-auto w-full max-w-[640px] pb-6 pr-[12%] sm:pr-[14%]", className)}>
      {/* Laptop */}
      <div className="relative">
        <div className="rounded-t-[14px] border-[7px] border-b-[9px] border-navy bg-navy shadow-[0_30px_60px_-25px_rgba(11,18,32,0.45)] sm:rounded-t-[18px] sm:border-[10px] sm:border-b-[12px]">
          <Image
            src={laptop.src}
            width={laptop.width}
            height={laptop.height}
            alt={laptop.alt}
            priority={priority}
            sizes="(min-width: 1024px) 560px, 88vw"
            className="h-auto w-full rounded-[4px]"
          />
        </div>
        <div className="relative -mx-[7%] h-3 rounded-b-2xl bg-gradient-to-b from-slate-300 to-slate-400 shadow-[0_12px_24px_-12px_rgba(11,18,32,0.5)] sm:h-4" aria-hidden="true">
          <span className="absolute left-1/2 top-0 h-1.5 w-20 -translate-x-1/2 rounded-b-md bg-slate-400/80" />
        </div>
      </div>

      {/* Phone */}
      <div className="absolute bottom-0 right-0 w-[27%] min-w-[96px] rounded-[1.4rem] border-[5px] border-navy bg-navy shadow-[0_24px_48px_-16px_rgba(11,18,32,0.55)] sm:rounded-[1.9rem] sm:border-[7px]">
        <Image
          src={phone.src}
          width={phone.width}
          height={phone.height}
          alt={phone.alt}
          priority={priority}
          sizes="(min-width: 1024px) 170px, 26vw"
          className="h-auto w-full rounded-[1rem] sm:rounded-[1.4rem]"
        />
      </div>

      {/* Brand bubble */}
      <span
        aria-hidden="true"
        className="absolute -top-4 right-[22%] flex h-11 w-11 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-brand/40 ring-4 ring-white sm:h-14 sm:w-14"
      >
        <MessageCircle className="h-5 w-5 sm:h-7 sm:w-7" />
      </span>
      <figcaption className="sr-only">Real DeenX WA screens, shown with demo data.</figcaption>
    </figure>
  );
}
