"use client";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowRightLeft, Building2, Check, KeyRound, MessageCircle, Phone, Plus, Send, ShieldCheck, Smartphone, Star, Webhook,
  type LucideIcon,
} from "lucide-react";

import { api, getErrorMessage } from "@/lib/api";
import type { WhatsAppAccountResponse } from "@/types/whatsapp";

/**
 * Primary: real Meta Embedded Signup (Tech Provider flow) — see
 * backend/app/services/whatsapp_service.py for the full server-side
 * half. The customer never sees or types an App ID, App Secret,
 * access token, WABA ID or phone number ID — Meta's own popup
 * collects everything and hands it back to this page automatically.
 *
 * Fallback: a manual credentials form, collapsed under "Advanced",
 * for cases where Embedded Signup itself is unavailable (e.g. the
 * Meta app is still in Development Mode / missing Business
 * Verification / App Review) — same backend endpoint that existed
 * before Embedded Signup was built.
 */

declare global {
  interface Window {
    fbAsyncInit?: () => void;
    FB?: {
      init: (opts: Record<string, unknown>) => void;
      login: (
        callback: (response: { status?: string; authResponse?: { code?: string } }) => void,
        options: Record<string, unknown>
      ) => void;
    };
  }
}

type SignupMode = "api" | "app" | "existing";

const CONNECT_OPTIONS: {
  mode: SignupMode; title: string; subtitle: string; points: string[]; cta: string;
  tone: string; button: string; note?: string; icon: LucideIcon; iconTone: string;
}[] = [
  {
    mode: "api",
    title: "New Number",
    subtitle: "Start fresh with a number that isn't on WhatsApp yet.",
    points: [
      "Full API: campaigns, chatbot and flows",
      "Ready in minutes, just verify with an OTP",
    ],
    cta: "Connect new number",
    icon: Plus,
    iconTone: "bg-blue-100 text-blue-700",
    tone: "border-border bg-card",
    button: "bg-[#1877F2] text-white hover:bg-[#1864d9]",
    note: "Number already on WhatsApp? Use one of the options below.",
  },
  {
    mode: "app",
    title: "Keep Existing Number",
    subtitle: "Use the WhatsApp Business App? Keep it, and add DeenX to the same number.",
    points: [
      "Phone app keeps working",
      "Phone replies show in your Inbox",
      "Import recent chats and contacts",
    ],
    cta: "Connect app number",
    icon: Smartphone,
    iconTone: "bg-emerald-100 text-emerald-700",
    tone: "border-emerald-200 bg-emerald-50/60",
    button: "border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50",
    note: "Approve it in the WhatsApp Business App. Chats can be imported once, within 24 hours.",
  },
  {
    mode: "existing",
    title: "Existing API Number",
    subtitle: "On the WhatsApp API with another provider? Bring the same number here.",
    points: [
      "Same number, no new SIM",
      "Display name and quality rating stay",
      "Works with AiSensy, WATI, Interakt and others",
    ],
    cta: "Connect API number",
    icon: ArrowRightLeft,
    iconTone: "bg-indigo-100 text-indigo-700",
    tone: "border-indigo-200 bg-indigo-50/50",
    button: "border border-indigo-300 bg-white text-indigo-800 hover:bg-indigo-50",
    note: "Don't see your account in the popup? Ask your old provider to turn off two-step verification, then use New Number with the same number.",
  },
];

type SignupConfig = { app_id: string; config_id: string; configured: boolean; missing?: string[] };

type WaEmbeddedSignupMessage = {
  type: string;
  event: "FINISH" | "FINISH_ONLY_WABA" | "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" | "CANCEL" | string;
  data?: {
    waba_id?: string;
    phone_number_id?: string;
    business_id?: string;
    error_message?: string;
  };
};

export function WhatsAppSettingsTab() {
  const [account, setAccount] = useState<WhatsAppAccountResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [config, setConfig] = useState<SignupConfig | null>(null);
  const [showManual, setShowManual] = useState(false);
  const [savingManual, setSavingManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    waba_id: "", phone_number_id: "", display_phone_number: "",
    business_name: "", access_token: "",
  });

  // Holds whichever pieces have arrived so far — the popup's
  // `code` (from FB.login's callback) and `waba_id`/`phone_number_id`
  // (from Meta's postMessage) arrive as two independent async
  // events, in no guaranteed order.
  const pending = useRef<{ code?: string; waba_id?: string; phone_number_id?: string; coexistence?: boolean }>({});
  // Which of the three connect options started the popup.
  const signupMode = useRef<SignupMode>("api");
  const idWait = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadAccount = useCallback(async () => {
    try {
      const { data } = await api.get<WhatsAppAccountResponse | null>("/whatsapp/account");
      setAccount(data);
    } catch {
      setError("Couldn't load WhatsApp account.");
    } finally {
      setLoading(false);
    }
  }, []);

  const finishIfReady = useCallback(async (force = false) => {
    const { code, waba_id, phone_number_id, coexistence } = pending.current;
    if (!code) return; // the login callback hasn't arrived yet
    if (!force && (!waba_id || !phone_number_id)) {
      // Meta's postMessage normally lands within a second. If it never
      // does (blocked by the browser), let the server read the IDs from
      // the token instead of leaving the user stuck on "Connecting…".
      if (!idWait.current) idWait.current = setTimeout(() => { idWait.current = null; finishIfReady(true); }, 5000);
      return;
    }
    if (idWait.current) { clearTimeout(idWait.current); idWait.current = null; }
    pending.current = {};

    setConnecting(true);
    setError(null);
    try {
      const { data } = await api.post<WhatsAppAccountResponse>("/whatsapp/embedded-signup/complete", {
        code, waba_id: waba_id || undefined, phone_number_id: phone_number_id || undefined, coexistence: !!coexistence,
      });
      setAccount(data);
      setSuccess("WhatsApp connected! It's ready to use right away.");
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Couldn't complete the connection — please try again."));
    } finally {
      setConnecting(false);
      pending.current = {};
    }
  }, []);

  // 1) Fetch the (non-secret) app_id + config_id our backend has configured
  useEffect(() => {
    api.get<SignupConfig>("/whatsapp/embedded-signup/config")
      .then(({ data }) => setConfig(data))
      .catch(() => {});
    loadAccount();
  }, [loadAccount]);

  // One-click signup can't run without its server config — open the manual
  // form straight away (when nothing is connected yet) so there's a working path.
  useEffect(() => {
    if (!loading && config && !config.configured && !account) setShowManual(true);
  }, [loading, config, account]);

  // 2) Load the Facebook JS SDK once config_id/app_id is known
  useEffect(() => {
    if (!config?.app_id || typeof window === "undefined") return;
    if (document.getElementById("facebook-jssdk")) { setSdkReady(true); return; }

    window.fbAsyncInit = () => {
      window.FB?.init({ appId: config.app_id, cookie: true, xfbml: false, version: "v27.0" });
      setSdkReady(true);
    };

    const script = document.createElement("script");
    script.id = "facebook-jssdk";
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }, [config?.app_id]);

  // 3) Listen for Meta's postMessage — this is the ONLY way we get
  // waba_id / phone_number_id; they are never typed by the user.
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      // Only trust messages from Meta's own pages (www., web., business.facebook.com).
      let host = "";
      try { host = new URL(event.origin).hostname; } catch { return; }
      if (!event.origin.startsWith("https://") || !(host === "facebook.com" || host.endsWith(".facebook.com"))) return;
      let data: WaEmbeddedSignupMessage;
      try {
        data = JSON.parse(event.data);
      } catch {
        return; // not a JSON message meant for us
      }
      if (data.type !== "WA_EMBEDDED_SIGNUP") return;

      if (data.event === "FINISH" || data.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
        pending.current.waba_id = data.data?.waba_id;
        pending.current.phone_number_id = data.data?.phone_number_id;
        pending.current.coexistence = data.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING";
        finishIfReady();
      } else if (data.event === "FINISH_ONLY_WABA" && signupMode.current === "existing") {
        // "Existing API number": the customer shared a WABA that already
        // has a live number — the server picks that number up.
        pending.current.waba_id = data.data?.waba_id;
        pending.current.phone_number_id = data.data?.phone_number_id;
        finishIfReady(true);
      } else if (data.event === "FINISH_ONLY_WABA") {
        // The business account was shared but no phone number was added.
        setError("No phone number was added in the Meta popup. Please click Connect again and add and verify a phone number.");
        setConnecting(false);
        pending.current = {};
        if (idWait.current) { clearTimeout(idWait.current); idWait.current = null; }
      } else if (data.event === "CANCEL") {
        setError(data.data?.error_message || "Signup was cancelled — please try again.");
        setConnecting(false);
        pending.current = {};
        if (idWait.current) { clearTimeout(idWait.current); idWait.current = null; }
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [finishIfReady]);

  // mode "api"      = a new number, straight onto the Cloud API.
  // mode "app"      = Coexistence: keep the number on the WhatsApp Business
  //                   App (phone) and also use it through DeenX.
  // mode "existing" = a number already on the Cloud API with another
  //                   provider, in a WhatsApp Business account the customer
  //                   owns — they share that account, no new number is added.
  const launchSignup = (mode: SignupMode = "api") => {
    setError(null); setSuccess(null);
    if (!window.FB || !config?.config_id) {
      setError("Facebook SDK is still loading — please try again in a moment.");
      return;
    }
    setConnecting(true);
    pending.current = {};
    signupMode.current = mode;
    if (idWait.current) { clearTimeout(idWait.current); idWait.current = null; }
    const extras: Record<string, unknown> = { version: "v4", sessionInfoVersion: "3", setup: {} };
    if (mode === "app") extras.featureType = "whatsapp_business_app_onboarding";
    if (mode === "existing") extras.featureType = "only_waba_sharing";
    window.FB.login(
      (response) => {
        if (response.authResponse?.code) {
          pending.current.code = response.authResponse.code;
          finishIfReady();
        } else {
          setConnecting(false);
          setError("Facebook login was cancelled or didn't complete.");
        }
      },
      {
        config_id: config.config_id,
        response_type: "code",
        override_default_response_type: true,
        // Matches Meta's current Embedded Signup launch code (ES v4, session info v3).
        extras,
      }
    );
  };

  const handleDisconnect = async () => {
    if (!confirm("Disconnect this WhatsApp account? Messaging will stop immediately.")) return;
    try {
      await api.delete("/whatsapp/disconnect");
      setAccount(null);
      setSuccess("Disconnected.");
    } catch {
      setError("Couldn't disconnect. Please try again.");
    }
  };

  const handleManualConnect = async () => {
    if (!manualForm.waba_id.trim() || !manualForm.phone_number_id.trim() || !manualForm.access_token.trim()) {
      setError("WABA ID, Phone Number ID and Access Token are required.");
      return;
    }
    setSavingManual(true); setError(null);
    try {
      const { data } = await api.post<WhatsAppAccountResponse>("/whatsapp/connect", manualForm);
      setAccount(data);
      setSuccess(data.webhook_subscribed ? "WhatsApp connected and verified with Meta. Webhook subscribed." : "WhatsApp connected and verified. Webhook subscription failed — make sure the webhook URL is set in your Meta app.");
      setManualForm({ waba_id: "", phone_number_id: "", display_phone_number: "", business_name: "", access_token: "" });
      setShowManual(false);
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Manual connection failed."));
    } finally {
      setSavingManual(false);
    }
  };

  if (loading) {
    return <div className="max-w-5xl text-sm text-muted-foreground">Loading...</div>;
  }

  const limit = account?.messaging_limit_tier
    ? account.messaging_limit_tier.replace(/^TIER_/, "").replace("UNLIMITED", "Unlimited") +
      (account.messaging_limit_tier.startsWith("TIER_") && account.messaging_limit_tier !== "TIER_UNLIMITED" ? " / day" : "")
    : "—";
  const status = !account ? "none" : account.status === "live" ? "live" : account.status === "restricted" ? "restricted" : "off";
  const STATUS = {
    live: { label: "Connected", pill: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500", text: "Your WhatsApp is connected and ready to use" },
    restricted: { label: "Restricted", pill: "border-amber-200 bg-amber-50 text-amber-800", dot: "bg-amber-500", text: "Connected, but Meta has limited this number — see the notice below" },
    off: { label: "Disconnected", pill: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500", text: "This number is disconnected — reconnect it below" },
    none: { label: "Not connected", pill: "border-border bg-muted text-muted-foreground", dot: "bg-muted-foreground/50", text: "Connect your number with Meta in one click" },
  }[status];
  const qualityTone: Record<string, string> = {
    GREEN: "bg-emerald-100 text-emerald-700", YELLOW: "bg-amber-100 text-amber-800", RED: "bg-red-100 text-red-700",
  };
  const tiles = account ? [
    { icon: Building2, label: "Business Name", value: account.verified_business_name || "—" },
    { icon: Phone, label: "Phone Number", value: account.display_phone_number || "—" },
    { icon: ShieldCheck, label: "WABA ID", value: account.waba_id, mono: true },
    { icon: Star, label: "Quality Rating", badge: account.quality_rating ? qualityTone[account.quality_rating.toUpperCase()] || "bg-muted text-foreground" : undefined, value: account.quality_rating || "—" },
    { icon: Send, label: "Messaging Limit", value: limit },
    { icon: Webhook, label: "Webhook", value: account.webhook_subscribed ? "Subscribed" : "Not subscribed", warn: !account.webhook_subscribed },
  ] : [];

  return (
    <div className="max-w-5xl space-y-5">
      {error && <Alert variant="destructive">{error}</Alert>}
      {success && <Alert variant="success">{success}</Alert>}

      {/* ── Account header ── */}
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
        <div className="flex flex-wrap items-center gap-4 p-5">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-emerald-500 text-white shadow-sm">
            <MessageCircle className="h-7 w-7" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold">WhatsApp Business API</h2>
              {account?.coexistence && (
                <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <Smartphone className="h-3 w-3" /> Phone app + API
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{STATUS.text}</p>
          </div>
          <span className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold ${STATUS.pill}`}>
            <span className={`h-2.5 w-2.5 rounded-full ${STATUS.dot}`} /> {STATUS.label}
          </span>
          {account && (
            <Button variant="outline" onClick={handleDisconnect} className="border-red-200 text-red-600 hover:bg-red-50">
              Disconnect
            </Button>
          )}
        </div>

        {account && (
          <div className="grid grid-cols-2 gap-px border-t border-emerald-100 bg-emerald-100/70 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map((t) => (
              <div key={t.label} className="flex items-start gap-2.5 bg-emerald-50/70 px-4 py-3">
                <t.icon className={`mt-0.5 h-4 w-4 shrink-0 ${t.warn ? "text-amber-600" : "text-emerald-700"}`} />
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{t.label}</p>
                  {t.badge ? (
                    <span className={`mt-0.5 inline-block rounded-md px-2 py-0.5 text-xs font-bold ${t.badge}`}>{t.value}</span>
                  ) : (
                    <p className={`truncate text-sm font-medium ${t.mono ? "font-mono text-xs" : ""} ${t.warn ? "text-amber-700" : ""}`} title={t.value}>{t.value}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {account?.status_reason && (
        <div className={`rounded-xl border p-3 text-sm ${account.status === "live" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-red-200 bg-red-50 text-red-900"}`}>
          <p className="font-semibold">Notice from Meta</p>
          <p className="mt-0.5 leading-relaxed">{account.status_reason}</p>
          {account.status_updated_at && (
            <p className="mt-1 text-xs opacity-70">{new Date(account.status_updated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
          )}
          {account.status !== "disconnected" && (
            <a href="https://business.facebook.com/wa/manage/home/" target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-semibold underline">Open WhatsApp Manager</a>
          )}
        </div>
      )}

      {account?.coexistence && <CoexistenceSync account={account} onUpdate={setAccount} onError={setError} />}

      {/* ── Connect options: 2 × 2 grid ── */}
      <section>
        <h3 className="font-semibold">{account ? "Switch to a different number" : "Connect your number"}</h3>
        <p className="mb-3 text-sm text-muted-foreground">
          Pick the option that fits you. Each one opens a Facebook popup — no tokens or IDs to type.
        </p>

        {!config?.configured && (
          <div className="mb-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">One-click &quot;Connect WhatsApp&quot; is not set up on the server yet.</p>
            <p className="mt-1">
              Missing in the backend .env:{" "}
              {(config?.missing?.length ? config.missing : ["META_APP_ID", "META_APP_SECRET", "META_EMBEDDED_SIGNUP_CONFIG_ID"]).map((m, i) => (
                <span key={m}>{i > 0 && ", "}<code className="rounded bg-amber-100 px-1 py-0.5 text-xs font-semibold">{m}</code></span>
              ))}
            </p>
            {config?.missing?.includes("META_EMBEDDED_SIGNUP_CONFIG_ID") && (
              <p className="mt-2 text-xs leading-relaxed">
                Get it from Meta App Dashboard → Facebook Login for Business → Configurations → create a
                &quot;WhatsApp Embedded Signup&quot; configuration and copy its Configuration ID. Restart the backend after
                saving the .env file.
              </p>
            )}
            <p className="mt-2 text-xs">Until then, use <strong>Manual Setup</strong> below — it works right now.</p>
          </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {config?.configured && CONNECT_OPTIONS.map((opt) => (
            <div key={opt.mode} className={`flex flex-col rounded-2xl border p-5 shadow-card ${opt.tone}`}>
              <div className="mb-3 flex items-center gap-3">
                <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${opt.iconTone}`}>
                  <opt.icon className="h-5 w-5" />
                </div>
                <p className="text-base font-bold">{opt.title}</p>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">{opt.subtitle}</p>
              <ul className="mt-3 space-y-1.5">
                {opt.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2 text-sm">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
              {opt.note && <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{opt.note}</p>}
              <div className="mt-auto pt-4">
                <button
                  onClick={() => launchSignup(opt.mode)}
                  disabled={connecting || !sdkReady}
                  className={`w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${opt.button}`}
                >
                  {connecting ? "Connecting..." : opt.cta}
                </button>
              </div>
            </div>
          ))}

          {/* Manual setup — the fourth card */}
          <div className="flex flex-col rounded-2xl border border-border bg-card p-5 shadow-card">
            <div className="mb-3 flex items-center gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <p className="text-base font-bold">Manual Setup</p>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">For advanced users: connect with your own Meta app details.</p>
            <ul className="mt-3 space-y-1.5">
              {["Use a Phone Number ID, WABA ID and token", "Handy if the popup isn't available yet"].map((pt) => (
                <li key={pt} className="flex items-start gap-2 text-sm">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Find these in Meta App Dashboard → WhatsApp → API Setup.</p>
            <div className="mt-auto pt-4">
              <button
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className="w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
              >
                {showManual ? "Hide form" : "Enter details"}
              </button>
            </div>
          </div>
        </div>

        {showManual && (
          <div className="mt-4 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card">
            <h4 className="font-semibold">Manual Setup</h4>
            <p className="text-xs text-muted-foreground">
              You&apos;ll find these values in Meta App Dashboard → WhatsApp → API Setup.
            </p>
            <div className="space-y-1.5">
              <Label>Business Name <span className="font-normal text-muted-foreground">(optional — read from Meta)</span></Label>
              <Input
                placeholder="Deenx Consultancy" autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false}
                value={manualForm.business_name}
                onChange={(e) => setManualForm((f) => ({ ...f, business_name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Phone Number ID *</Label>
              <Input
                placeholder="106911733..." autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false}
                value={manualForm.phone_number_id}
                onChange={(e) => setManualForm((f) => ({ ...f, phone_number_id: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>WABA ID *</Label>
              <Input
                placeholder="133294082..." autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false}
                value={manualForm.waba_id}
                onChange={(e) => setManualForm((f) => ({ ...f, waba_id: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Display Phone Number <span className="font-normal text-muted-foreground">(optional — read from Meta)</span></Label>
              <Input
                placeholder="+91 98969 00461" autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false}
                value={manualForm.display_phone_number}
                onChange={(e) => setManualForm((f) => ({ ...f, display_phone_number: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Permanent Access Token *</Label>
              <Input
                type="text"
                name="meta-system-user-token"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore
                spellCheck={false}
                style={{ WebkitTextSecurity: "disc" } as CSSProperties}
                placeholder="EAAxxxxxxx..."
                value={manualForm.access_token}
                onChange={(e) => setManualForm((f) => ({ ...f, access_token: e.target.value }))}
              />
              <p className="text-[10px] text-muted-foreground">Paste the System User token (starts with &quot;EA&quot;). If your browser filled in a saved password here, clear it first. We check the details with Meta before saving, and the token is stored encrypted.</p>
            </div>
            <Button
              onClick={handleManualConnect}
              disabled={savingManual || !manualForm.waba_id || !manualForm.phone_number_id || !manualForm.access_token}
            >
              {savingManual ? "Connecting..." : "Manually Connect"}
            </Button>
          </div>
        )}
      </section>

      {/* Webhook URL — informational, already auto-subscribed during Connect */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <h3 className="mb-2 font-semibold">Webhook URL</h3>
        <p className="mb-3 text-sm text-muted-foreground">
          Already set in the Meta App Dashboard. Each number you connect is subscribed to it automatically.
        </p>
        <code className="block break-all rounded bg-muted px-3 py-2 text-sm">
          {process.env.NEXT_PUBLIC_API_URL?.replace("/api/v1", "")}/api/v1/webhooks/whatsapp
        </code>
      </div>
    </div>
  );
}

const SYNC_LABEL: Record<string, string> = {
  requested: "Requested — arriving from your phone",
  importing: "Importing…",
  done: "Done",
  declined: "Not shared (you chose not to share chats in the app)",
  failed: "Failed",
};

function CoexistenceSync({
  account, onUpdate, onError,
}: {
  account: WhatsAppAccountResponse;
  onUpdate: (a: WhatsAppAccountResponse) => void;
  onError: (e: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const s = account.coexistence_sync || {};
  const failed = s.contacts === "failed" || s.history === "failed" || (!s.contacts && !s.history);
  const retry = async () => {
    setBusy(true); onError(null);
    try {
      const { data } = await api.post<WhatsAppAccountResponse>("/whatsapp/coexistence/sync");
      onUpdate(data);
    } catch (e: unknown) {
      onError(getErrorMessage(e, "Could not request the import."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-5 rounded-md border border-emerald-200 bg-emerald-50/50 p-3 text-sm">
      <p className="font-semibold text-emerald-900">Import from your phone</p>
      <div className="mt-1 space-y-0.5 text-xs text-emerald-900/90">
        <p>Contacts: {SYNC_LABEL[s.contacts || ""] || "—"}{s.imported_contacts ? ` · ${s.imported_contacts} added` : ""}</p>
        <p>
          Past chats: {SYNC_LABEL[s.history || ""] || "—"}
          {s.history === "importing" && s.history_progress != null ? ` (${s.history_progress}%)` : ""}
          {s.imported_messages ? ` · ${s.imported_messages} messages` : ""}
        </p>
        {(s.contacts_error || s.history_error) && <p className="text-red-700">{s.history_error || s.contacts_error}</p>}
      </div>
      {failed && (
        <button onClick={retry} disabled={busy} className="mt-2 text-xs font-semibold text-emerald-800 underline disabled:opacity-60">
          {busy ? "Requesting…" : "Try the import again"}
        </button>
      )}
      <p className="mt-2 text-[11px] text-emerald-900/70">
        Meta allows the import only within 24 hours of connecting. A reply you send from the phone pauses the bot for that chat.
      </p>
    </div>
  );
}

