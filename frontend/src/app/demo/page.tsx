"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Lock,
  Mail,
  MessageSquareText,
  PlayCircle,
  Sparkles,
  User,
  Zap,
} from "lucide-react";

import { HeroBackdrop } from "@/components/marketing/backgrounds";
import { DeviceShowcase } from "@/components/marketing/device-showcase";
import { Logo } from "@/components/marketing/primitives";
import { api, getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const BUSINESS_TYPES = [
  "Retail / E-commerce", "Real Estate", "Education", "Healthcare",
  "Travel & Tourism", "Restaurant / Food", "Services / Consulting",
  "Manufacturing", "Franchise", "Other",
];

const COUNTRY_CODES = [
  { code: "+91", label: "IN" },
  { code: "+971", label: "AE" },
  { code: "+966", label: "SA" },
  { code: "+974", label: "QA" },
  { code: "+44", label: "UK" },
  { code: "+1", label: "US" },
];

const TIME_SLOTS = [
  "Morning (10 AM – 12 PM IST)",
  "Afternoon (12 PM – 3 PM IST)",
  "Evening (3 PM – 6 PM IST)",
];

const BENEFITS = [
  { icon: Zap, title: "Explore powerful features", body: "From campaigns to AI automation" },
  { icon: PlayCircle, title: "Get expert guidance", body: "A personalized demo from our team" },
  { icon: CheckCircle2, title: "Find the perfect plan", body: "Choose what works for your business" },
];

const TRUST = ["No Spam, No Pressure", "Personalized Demo", "Expert Support"];

type Form = {
  full_name: string;
  business_name: string;
  country: string;
  phone: string;
  email: string;
  business_type: string;
  date: string;
  time: string;
  message: string;
};
type Errors = Partial<Record<keyof Form, string>>;

const EMPTY: Form = {
  full_name: "", business_name: "", country: "+91", phone: "", email: "",
  business_type: "", date: "", time: "", message: "",
};

/** Fields on step 1 of the mobile form; the rest are step 2. */
const STEP_ONE: (keyof Form)[] = ["full_name", "business_name", "phone", "email"];

function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.full_name.trim().length < 2) e.full_name = "Please enter your name.";
  if (f.business_name.trim().length < 2) e.business_name = "Please enter your business name.";
  const digits = f.phone.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 15) e.phone = "Enter a valid phone number.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = "Enter a valid email address.";
  if (!f.business_type) e.business_type = "Please choose your business type.";
  return e;
}

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Focus a field after React has re-rendered (it may have just become visible). */
const focusField = (key: string) =>
  requestAnimationFrame(() => document.getElementById(`field-${key}`)?.focus());

export default function DemoRequestPage() {
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submittedName, setSubmittedName] = useState<string | null>(null);
  const [submittedSlot, setSubmittedSlot] = useState<string>("");

  // Earliest selectable demo date: tomorrow (local time).
  const minDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  /** Mobile "Next": check step-1 fields only. */
  const goNext = () => {
    const all = validate(form);
    const stepErrors: Errors = {};
    for (const k of STEP_ONE) if (all[k]) stepErrors[k] = all[k];
    setErrors(stepErrors);
    const first = STEP_ONE.find((k) => stepErrors[k]);
    if (first) {
      focusField(first);
      return;
    }
    setStep(2);
    focusField("business_type");
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    const keys = Object.keys(found) as (keyof Form)[];
    if (keys.length) {
      // On mobile, jump back to the step that holds the first problem.
      if (keys.some((k) => STEP_ONE.includes(k))) setStep(1);
      focusField(keys.find((k) => STEP_ONE.includes(k)) ?? keys[0]);
      return;
    }
    setSubmitting(true);
    setServerError(null);

    // The demo-request API stores free text; the preferred slot travels
    // inside the message so the team sees it in Superadmin > Demo Requests.
    const slot = [form.date && fmtDate(form.date), form.time].filter(Boolean).join(", ");
    const message = [form.message.trim(), slot && `Preferred demo slot: ${slot}`].filter(Boolean).join("\n\n");

    try {
      await api.post("/demo", {
        full_name: form.full_name.trim(),
        business_name: form.business_name.trim(),
        phone: `${form.country} ${form.phone.trim()}`,
        email: form.email.trim(),
        business_type: form.business_type,
        message: message || null,
      });
      setSubmittedSlot(slot);
      setSubmittedName(form.full_name.trim().split(/\s+/)[0]);
      // on phones the card may be scrolled away; bring the confirmation into view
      requestAnimationFrame(() => document.getElementById("demo-card")?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (err: unknown) {
      setServerError(getErrorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  // Hide the other step's fields below lg; desktop always shows everything.
  const s1 = step === 2 ? "max-lg:hidden" : "";
  const s2 = step === 1 ? "max-lg:hidden" : "";

  return (
    // One screen tall on desktop when the screen is tall enough; content
    // is never clipped: on short screens the page simply grows.
    <div className="relative isolate flex min-h-svh flex-col overflow-x-clip bg-white text-ink [@media(min-width:1024px)_and_(min-height:680px)]:h-svh">
      <HeroBackdrop />

      <header className="relative z-10 shrink-0">
        <div className="mx-auto flex h-[60px] w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:h-[68px] lg:px-8">
          <Logo />
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-slate-muted md:inline">
              Have an account?{" "}
              <Link href="/login" className="font-semibold text-brand-dark hover:underline">Sign in</Link>
            </span>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand/40 bg-white/80 px-3 py-1.5 text-sm font-semibold text-brand-dark backdrop-blur transition hover:border-brand hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Back to Home</span>
              <span className="sm:hidden">Home</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 pb-8 pt-2 sm:px-6
          lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:grid-rows-[auto_auto_minmax(0,1fr)] lg:gap-x-12 lg:gap-y-5 lg:px-8 lg:pb-5 lg:pt-1
          xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]"
      >
        {/* Heading */}
        <div className="lg:col-start-1 lg:row-start-1">
          <p className="hidden items-center gap-2 rounded-full bg-brand-100/80 px-3 py-1 text-sm font-semibold text-brand-dark sm:inline-flex">
            <CalendarDays className="h-4 w-4" aria-hidden="true" /> Book a Free Demo
          </p>
          <h1 className="text-balance text-3xl font-extrabold tracking-tight text-ink sm:mt-3 sm:text-4xl xl:text-5xl">
            See <span className="text-brand">DeenX WA</span> in Action
          </h1>
          <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-slate-muted sm:mt-3 sm:text-base max-sm:[@media(max-height:760px)]:hidden">
            Discover how DeenX WA helps you manage customers, automate conversations, and grow your business with WhatsApp.
          </p>
        </div>

        {/* Form card */}
        <div className="lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:self-center">
          <div id="demo-card" className="scroll-mt-4 rounded-2xl border border-line bg-white/95 p-4 shadow-[0_30px_70px_-30px_rgba(4,120,87,0.35)] backdrop-blur sm:p-6">
            {submittedName ? (
              <Success name={submittedName} slot={submittedSlot} email={form.email.trim()} onReset={() => { setForm(EMPTY); setStep(1); setSubmittedName(null); }} />
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-dark">
                    <CalendarDays className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">Schedule Your Demo</h2>
                    <p className="text-xs text-slate-muted sm:text-sm">We&apos;ll get back to you within 24 hours.</p>
                  </div>
                </div>

                {/* Mobile step indicator */}
                <div className="mt-3 lg:hidden" aria-live="polite">
                  <div className="flex gap-1.5" aria-hidden="true">
                    <span className="h-1.5 flex-1 rounded-full bg-brand" />
                    <span className={cn("h-1.5 flex-1 rounded-full", step === 2 ? "bg-brand" : "bg-line")} />
                  </div>
                  <p className="mt-1.5 text-xs font-medium text-slate-muted">
                    Step {step} of 2 · {step === 1 ? "Your details" : "Demo preferences"}
                  </p>
                </div>

                {serverError && (
                  <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {serverError}
                  </p>
                )}

                <form onSubmit={onSubmit} noValidate className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 lg:mt-5 lg:gap-y-3">
                  <Field label="Your Name" required error={errors.full_name} name="full_name" className={cn("col-span-2 sm:col-span-1", s1)}>
                    {(p) => (
                      <IconInput icon={User} {...p} autoComplete="name" placeholder="Enter your name"
                        value={form.full_name} onChange={(e) => set("full_name", e.target.value)} />
                    )}
                  </Field>
                  <Field label="Business Name" required error={errors.business_name} name="business_name" className={cn("col-span-2 sm:col-span-1", s1)}>
                    {(p) => (
                      <IconInput icon={Building2} {...p} autoComplete="organization" placeholder="Enter business name"
                        value={form.business_name} onChange={(e) => set("business_name", e.target.value)} />
                    )}
                  </Field>
                  <Field label="Phone Number" required error={errors.phone} name="phone" className={cn("col-span-2 sm:col-span-1", s1)}>
                    {(p) => (
                      <div className={cn("flex h-11 overflow-hidden rounded-lg border bg-white transition focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20 lg:h-10", p["aria-invalid"] ? "border-red-400" : "border-line")}>
                        <label className="sr-only" htmlFor="field-country">Country code</label>
                        <div className="relative shrink-0 border-r border-line bg-surface">
                          <select
                            id="field-country"
                            value={form.country}
                            onChange={(e) => set("country", e.target.value)}
                            className="h-full appearance-none bg-transparent pl-3 pr-7 text-sm font-medium text-ink outline-none"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>{c.label} {c.code}</option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-muted" aria-hidden="true" />
                        </div>
                        <input
                          {...p}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          placeholder="98765 43210"
                          value={form.phone}
                          onChange={(e) => set("phone", e.target.value)}
                          className="min-w-0 flex-1 bg-transparent px-3 text-sm text-ink outline-none placeholder:text-slate-400"
                        />
                      </div>
                    )}
                  </Field>
                  <Field label="Email" required error={errors.email} name="email" className={cn("col-span-2 sm:col-span-1", s1)}>
                    {(p) => (
                      <IconInput icon={Mail} {...p} type="email" autoComplete="email" placeholder="you@company.com"
                        value={form.email} onChange={(e) => set("email", e.target.value)} />
                    )}
                  </Field>
                  <Field label="Business Type" required error={errors.business_type} name="business_type" className={cn("col-span-2", s2)}>
                    {(p) => (
                      <IconSelect icon={Briefcase} {...p} value={form.business_type} onChange={(e) => set("business_type", e.target.value)}>
                        <option value="">Select business type</option>
                        {BUSINESS_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </IconSelect>
                    )}
                  </Field>
                  <Field label="Preferred Date" name="date" className={cn("col-span-1", s2)}>
                    {(p) => (
                      <IconInput icon={CalendarDays} compact {...p} type="date" min={minDate}
                        value={form.date} onChange={(e) => set("date", e.target.value)} />
                    )}
                  </Field>
                  <Field label="Preferred Time" name="time" className={cn("col-span-1", s2)}>
                    {(p) => (
                      <IconSelect icon={Clock} compact {...p} value={form.time} onChange={(e) => set("time", e.target.value)}>
                        <option value="">Select time</option>
                        {TIME_SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}
                      </IconSelect>
                    )}
                  </Field>
                  <Field label="Message (Optional)" name="message" className={cn("col-span-2", s2)}>
                    {(p) => (
                      <div className="relative">
                        <MessageSquareText className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                        <textarea
                          {...p}
                          rows={2}
                          maxLength={1500}
                          placeholder="Tell us about your requirements..."
                          value={form.message}
                          onChange={(e) => set("message", e.target.value)}
                          className={cn(inputCls, "h-auto min-h-[64px] resize-y py-2 pl-10 max-lg:min-h-[76px]")}
                        />
                      </div>
                    )}
                  </Field>

                  <div className="col-span-2 pt-1">
                    {/* Mobile step 1 */}
                    <button
                      type="button"
                      onClick={goNext}
                      className={cn(primaryBtn, "lg:hidden", step !== 1 && "hidden")}
                    >
                      Next <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {/* Desktop, and mobile step 2 */}
                    <div className={cn("flex gap-3", step === 1 && "max-lg:hidden")}>
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink hover:bg-surface lg:hidden"
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                      </button>
                      <button type="submit" disabled={submitting} className={primaryBtn}>
                        <CalendarDays className="h-5 w-5" aria-hidden="true" />
                        {submitting ? "Sending..." : "Schedule Demo"}
                        {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </div>
                    <p className="mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-muted">
                      <Lock className="h-3.5 w-3.5 text-brand" aria-hidden="true" /> Your information is safe with us
                    </p>
                  </div>
                </form>
              </>
            )}
          </div>

          <ul className="mt-3 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink/80 sm:text-sm">
            {TRUST.map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-brand" aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
        </div>

        {/* Benefits */}
        <ul className="grid gap-3 max-lg:mt-4 sm:grid-cols-3 lg:col-start-1 lg:row-start-2 lg:grid-cols-1 lg:gap-2.5">
          {BENEFITS.map((b) => {
            const Icon = b.icon;
            return (
              <li key={b.title} className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-dark ring-4 ring-white/70">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink sm:text-[15px]">{b.title}</span>
                  <span className="block text-xs text-slate-muted sm:text-sm">{b.body}</span>
                </span>
              </li>
            );
          })}
        </ul>

        {/* Devices: on desktop they scale to whatever height is left. */}
        <div className="flex flex-col lg:col-start-1 lg:row-start-3 lg:min-h-[240px]">
          <div className="lg:min-h-0 lg:flex-1 lg:[container-type:size]">
            <DeviceShowcase
              priority
              className="mt-6 max-w-[520px] lg:mx-0 lg:mt-3 lg:w-[min(100cqw,calc((100cqh-28px)*1.75))] lg:max-w-none"
            />
          </div>
          <p className="mt-1 text-center text-[11px] text-slate-muted lg:text-left">Real product screens, shown with demo data.</p>
          <p className="mt-4 text-center text-sm text-slate-muted md:hidden">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-brand-dark hover:underline">Sign in</Link>
          </p>
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const primaryBtn =
  "inline-flex h-11 w-full flex-1 items-center justify-center gap-2 rounded-lg bg-brand-dark text-base font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-[#065F46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70";

const inputCls =
  "h-11 w-full rounded-lg border border-line bg-white pl-10 pr-3 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/20 aria-[invalid=true]:border-red-400 lg:h-10";

type FieldProps = {
  id: string;
  name: string;
  "aria-invalid": boolean;
  "aria-required"?: boolean;
  "aria-describedby"?: string;
};

function Field({
  label,
  name,
  required = false,
  error,
  className,
  children,
}: {
  label: string;
  name: string;
  required?: boolean;
  error?: string;
  className?: string;
  children: (p: FieldProps) => React.ReactNode;
}) {
  const errId = useId();
  const id = `field-${name}`;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-ink">
        {label} {required && <span className="text-red-500" aria-hidden="true">*</span>}
      </label>
      {children({
        id,
        name,
        "aria-invalid": Boolean(error),
        "aria-required": required || undefined,
        "aria-describedby": error ? errId : undefined,
      })}
      {error && (
        <p id={errId} className="mt-1 text-xs font-medium text-red-600">{error}</p>
      )}
    </div>
  );
}

/** `compact`: drop the leading icon on phones so half-width fields keep their text. */
type IconProps = { icon: React.ComponentType<{ className?: string }>; compact?: boolean };

function IconInput({
  icon: Icon,
  compact = false,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & IconProps) {
  return (
    <div className="relative">
      <Icon className={cn("pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", compact && "max-sm:hidden")} aria-hidden="true" />
      <input {...props} className={cn(inputCls, compact && "max-sm:pl-3 max-sm:pr-2", className)} />
    </div>
  );
}

function IconSelect({
  icon: Icon,
  compact = false,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & IconProps) {
  return (
    <div className="relative">
      <Icon className={cn("pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400", compact && "max-sm:hidden")} aria-hidden="true" />
      <select {...props} className={cn(inputCls, "appearance-none pr-9", compact && "max-sm:pl-3 max-sm:pr-8", !props.value && "text-slate-400")}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-muted" aria-hidden="true" />
    </div>
  );
}

function Success({ name, slot, email, onReset }: { name: string; slot: string; email: string; onReset: () => void }) {
  const steps = [
    { icon: Mail, title: "We review your request", body: email ? `We'll reply to ${email} or call the number you gave.` : "Our team reads every request." },
    { icon: CalendarDays, title: "We confirm a time", body: slot ? `You asked for ${slot}. We'll confirm it or suggest the nearest free slot.` : "We'll call or message you to pick a time that suits you." },
    { icon: PlayCircle, title: "Your live demo", body: "A 30-minute walkthrough of the inbox, campaigns and flows for your business." },
  ];
  return (
    <div role="status" aria-live="polite" className="flex flex-col py-2 sm:py-3 lg:min-h-[520px] lg:justify-center">
      <div className="text-center">
        <span className="relative mx-auto flex h-16 w-16 items-center justify-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-brand/20 [animation-iteration-count:2]" aria-hidden="true" />
          <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-brand text-white shadow-lg shadow-brand/30">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </span>
        </span>
        <h2 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-[26px]">Thank you, {name}!</h2>
        <p className="mx-auto mt-1.5 max-w-sm text-sm text-slate-muted sm:text-[15px]">
          Your demo request is in. Our team will contact you within 24 hours.
        </p>
      </div>

      <ol className="mt-6 space-y-3 rounded-xl border border-line bg-surface/70 p-4">
        {steps.map((s, i) => {
          const Icon = s.icon;
          return (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-white text-brand-dark ring-1 ring-brand/20">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 pt-0.5">
                <span className="block text-sm font-semibold text-ink">
                  <span className="mr-1 text-brand">{i + 1}.</span>{s.title}
                </span>
                <span className="block text-xs leading-relaxed text-slate-muted sm:text-[13px]">{s.body}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-6 grid gap-2.5 sm:grid-cols-2">
        <Link href="/" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-brand-dark px-5 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-[#065F46]">
          <Sparkles className="h-4 w-4" aria-hidden="true" /> Explore DeenX WA
        </Link>
        <button type="button" onClick={onReset} className="inline-flex h-11 items-center justify-center rounded-lg border border-line bg-white px-5 text-sm font-semibold text-ink transition hover:bg-surface">
          Book another demo
        </button>
      </div>
    </div>
  );
}
