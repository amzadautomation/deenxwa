/**
 * Every lead source a workspace can connect, with honest setup steps.
 * Keys match backend/app/services/lead_source_service.py PLATFORMS.
 *
 * method
 *   meta       log in with Facebook and pick Pages; Meta sends every lead to DeenX
 *   webhook    the platform itself sends leads to the DeenX URL
 *   pull       DeenX fetches leads with your API key every 10 minutes
 *   portal     the portal pushes leads to the URL once you ask them to
 *   soon       direct connection needs the platform's partner approval first
 */
export type LeadMethod = "meta" | "webhook" | "pull" | "portal" | "soon";

export type LeadGroup =
  | "Ads" | "Website & forms" | "E-commerce" | "Marketplaces" | "Real estate portals" | "Other";

export interface LeadPlatform {
  key: string;
  label: string;
  group: LeadGroup;
  method: LeadMethod;
  blurb: string;
  /** Extra inputs the connect form shows */
  secret?: { label: string; help: string; required?: boolean };
  tradeindia?: boolean;
  /** Setup steps; {url} and {key} are filled in */
  steps: string[];
  /** For "soon": what has to happen before it can connect directly */
  process?: string[];
  /** Code to copy (HTML snippet / Apps Script / curl) */
  code?: string;
  note?: string;
}

export const METHOD_LABEL: Record<LeadMethod, string> = {
  meta: "Direct · Connect with Facebook",
  webhook: "Direct",
  pull: "Auto-sync with API key",
  portal: "On request from the portal",
  soon: "Direct connect · coming soon",
};

const META_STEPS = [
  "Click Connect with Facebook and log in with the Facebook account that manages your Page.",
  "Allow DeenX to see your Pages and their leads, then tick the Pages that run your lead ads.",
  "Done. Every new lead from Facebook and Instagram lead forms on those Pages arrives here within seconds.",
  "If leads don't arrive: Meta Business Settings → Integrations → Leads access → make sure DeenX WA (or \"CRMs\") is allowed for the Page.",
  "Test it with Meta's Lead Ads Testing Tool: developers.facebook.com/tools/lead-ads-testing",
];

const PORTAL_STEPS = (portal: string): string[] => [
  `${portal} can send every new lead to your own CRM URL. Ask your ${portal} account manager or support team to "push leads to our CRM URL".`,
  "Give them this URL: {url}",
  "They can send the lead as POST (JSON or form) or GET, with fields such as name, mobile, email, city and message.",
  "When the first lead arrives it appears below automatically.",
];

export const LEAD_PLATFORMS: LeadPlatform[] = [
  /* ── Ads ─────────────────────────────────────────── */
  {
    key: "facebook_leads", label: "Facebook Lead Ads", group: "Ads", method: "meta",
    blurb: "Leads from Facebook lead form ads",
    steps: META_STEPS,
  },
  {
    key: "instagram_leads", label: "Instagram Lead Ads", group: "Ads", method: "meta",
    blurb: "Leads from Instagram lead form ads",
    steps: META_STEPS,
    note: "Instagram lead ads run through the Facebook Page linked to your Instagram account. Connect that Page once: Facebook and Instagram leads both arrive, each counted under its own platform.",
  },
  {
    key: "google_ads", label: "Google Ads", group: "Ads", method: "webhook",
    blurb: "Lead form assets on Search, YouTube, Discovery",
    steps: [
      "In Google Ads open Assets → Lead forms, and open (or create) your lead form.",
      "Under Lead delivery choose Webhook integration (\"Other data integration options\").",
      "Webhook URL: {url}",
      "Key: {key}",
      "Click \"Send test data\" — the test lead appears below. Save the form.",
    ],
  },
  {
    key: "linkedin", label: "LinkedIn Lead Gen", group: "Ads", method: "soon",
    blurb: "LinkedIn Lead Gen Form responses", steps: [],
    process: [
      "DeenX applies for LinkedIn's Lead Sync API (a separate approval from LinkedIn, with our company details and use case).",
      "After approval, you click Connect with LinkedIn, pick your ad account / company page, and leads arrive automatically.",
    ],
  },
  {
    key: "pinterest", label: "Pinterest Lead Ads", group: "Ads", method: "soon",
    blurb: "Leads from Pinterest lead ads", steps: [],
    process: [
      "DeenX registers a Pinterest developer app and gets ads access approved by Pinterest.",
      "After that you click Connect with Pinterest, choose the ad account, and DeenX subscribes to your lead forms.",
    ],
  },
  {
    key: "snapchat", label: "Snapchat Lead Ads", group: "Ads", method: "soon",
    blurb: "Leads from Snapchat lead generation ads", steps: [],
    process: [
      "DeenX applies for Snap Marketing API access (approved by Snap).",
      "After that you click Connect with Snapchat and choose the ad account.",
    ],
  },
  {
    key: "microsoft_ads", label: "Microsoft Ads", group: "Ads", method: "soon",
    blurb: "Bing / Microsoft Advertising lead forms", steps: [],
    process: [
      "DeenX gets a Microsoft Advertising developer token approved.",
      "After that you click Connect with Microsoft and choose the ad account; lead form submissions are fetched automatically.",
    ],
  },

  /* ── Website & forms ─────────────────────────────── */
  {
    key: "landing_page", label: "Website / Landing page", group: "Website & forms", method: "webhook",
    blurb: "Any HTML form on your site",
    steps: [
      "Paste this form (or just its <script>) into your page. Keep the field names name, phone, email.",
      "Submissions go straight to DeenX. Change the thank-you text as you like.",
    ],
    code: `<form id="deenx-lead">
  <input name="name" placeholder="Your name" required>
  <input name="phone" placeholder="WhatsApp number" required>
  <input name="email" type="email" placeholder="Email">
  <input name="_hp" style="display:none" tabindex="-1" autocomplete="off">
  <button type="submit">Send</button>
</form>
<script>
document.getElementById("deenx-lead").addEventListener("submit", function (e) {
  e.preventDefault();
  var data = new URLSearchParams(new FormData(this));
  data.append("form_name", "Website form");
  data.append("campaign", new URLSearchParams(location.search).get("utm_campaign") || "");
  fetch("{url}", { method: "POST", mode: "no-cors", body: data });
  this.innerHTML = "<p>Thank you! We'll contact you on WhatsApp shortly.</p>";
});
</script>`,
  },
  {
    key: "wordpress", label: "WordPress", group: "Website & forms", method: "webhook",
    blurb: "WPForms, Gravity Forms, Contact Form 7, Fluent Forms",
    steps: [
      "Use your form plugin's webhook option: WPForms (Webhooks addon), Gravity Forms (Webhooks add-on), Fluent Forms (Webhook integration) or Contact Form 7 (a \"CF7 to Webhook\" plugin).",
      "Request URL: {url} — method POST, format JSON or form.",
      "Send the fields name, phone and email (other fields are saved too). Submit a test entry.",
    ],
    note: "No plugin? Use the Website / Landing page snippet instead.",
  },
  {
    key: "elementor", label: "Elementor", group: "Website & forms", method: "webhook",
    blurb: "Elementor Pro forms",
    steps: [
      "Edit the page, select the Form widget → Actions After Submit → add Webhook.",
      "In the Webhook section paste: {url}",
      "Give the fields the IDs name, phone and email (Advanced tab of each field). Update the page and submit a test entry.",
    ],
  },
  {
    key: "wix", label: "Wix", group: "Website & forms", method: "webhook",
    blurb: "Wix Forms via Automations",
    steps: [
      "In your Wix dashboard open Automations → New automation.",
      "Trigger: \"Form submitted\" (choose your form). Action: \"Send HTTP request\" (webhook).",
      "Target URL: {url} — body: all form fields (JSON). Activate and submit a test entry.",
    ],
  },
  {
    key: "webflow", label: "Webflow", group: "Website & forms", method: "webhook",
    blurb: "Webflow form submissions",
    steps: [
      "Open Site settings → Apps & Integrations → Webhooks → Add webhook.",
      "Trigger type: Form submission. Webhook URL: {url}",
      "Publish the site and submit a test entry. Name the form fields Name, Phone, Email.",
    ],
  },
  {
    key: "google_forms", label: "Google Forms", group: "Website & forms", method: "webhook",
    blurb: "Send every form response",
    steps: [
      "Open your form → ⋮ menu → Apps Script. Replace the code with the script below and save.",
      "In Apps Script open Triggers (clock icon) → Add trigger → function onFormSubmit, event source \"From form\", event type \"On form submit\". Allow access.",
      "Submit a test response. Questions titled Name / Phone / Email are read automatically.",
    ],
    code: `const DEENX_URL = "{url}";

function onFormSubmit(e) {
  const data = { form_name: FormApp.getActiveForm().getTitle() };
  e.response.getItemResponses().forEach(function (r) {
    data[r.getItem().getTitle()] = String(r.getResponse());
  });
  UrlFetchApp.fetch(DEENX_URL, {
    method: "post", contentType: "application/json",
    payload: JSON.stringify(data), muteHttpExceptions: true,
  });
}`,
  },
  {
    key: "google_sheets", label: "Google Sheets", group: "Website & forms", method: "webhook",
    blurb: "New rows become leads",
    steps: [
      "Open the sheet → Extensions → Apps Script. Paste the script below and save. Row 1 must hold the column names (e.g. Name, Phone, Email).",
      "Run setStart once, so rows already in the sheet are not sent.",
      "Open Triggers → Add trigger → function sendNewRows, event source \"Time-driven\", every 5 minutes. New rows are sent from then on.",
    ],
    code: `const DEENX_URL = "{url}";

function setStart() {
  const sh = SpreadsheetApp.getActiveSheet();
  PropertiesService.getScriptProperties().setProperty("lastRow", String(sh.getLastRow()));
}

function sendNewRows() {
  const sh = SpreadsheetApp.getActiveSheet();
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty("lastRow") || 1);
  const rows = sh.getLastRow();
  if (rows <= last) return;
  const cols = sh.getLastColumn();
  const head = sh.getRange(1, 1, 1, cols).getValues()[0];
  sh.getRange(last + 1, 1, rows - last, cols).getValues().forEach(function (v) {
    const d = { form_name: sh.getName() };
    head.forEach(function (h, i) { d[h] = String(v[i]); });
    UrlFetchApp.fetch(DEENX_URL, {
      method: "post", contentType: "application/json",
      payload: JSON.stringify(d), muteHttpExceptions: true,
    });
  });
  props.setProperty("lastRow", String(rows));
}`,
  },

  /* ── E-commerce ──────────────────────────────────── */
  {
    key: "shopify", label: "Shopify", group: "E-commerce", method: "webhook",
    blurb: "New customers and orders",
    secret: { label: "Webhook signing key (recommended)", help: "Shown on the Shopify Webhooks page (\"Your webhooks will be signed with…\"). With it, DeenX accepts only real Shopify calls." },
    steps: [
      "In Shopify admin open Settings → Notifications → Webhooks → Create webhook.",
      "Event: Customer creation (and, if you like, a second webhook for Order creation). Format: JSON.",
      "URL: {url} — Save, then click \"Send test\".",
      "Copy the signing key shown on that page into \"Webhook signing key\" here.",
    ],
  },
  {
    key: "woocommerce", label: "WooCommerce", group: "E-commerce", method: "webhook",
    blurb: "New orders and customers",
    secret: { label: "Webhook secret (recommended)", help: "Type any secret text here and the same text in WooCommerce's Secret field." },
    steps: [
      "In WordPress open WooCommerce → Settings → Advanced → Webhooks → Add webhook.",
      "Status: Active. Topic: Order created (or Customer created). Delivery URL: {url}",
      "Secret: the same text you enter here. Save the webhook.",
    ],
  },

  /* ── Marketplaces ────────────────────────────────── */
  {
    key: "indiamart", label: "IndiaMART", group: "Marketplaces", method: "pull",
    blurb: "Buy-leads and enquiries",
    secret: { label: "IndiaMART CRM key", help: "Seller panel → Lead Manager → CRM Integration (API) → generate the CRM key.", required: true },
    steps: [
      "In the IndiaMART seller panel open Lead Manager → Integrations → CRM Integration (Pull API) and generate your CRM key.",
      "Paste the key here. DeenX fetches new enquiries every 10 minutes (IndiaMART allows one fetch per 5 minutes).",
      "Prefer instant delivery? Also set up IndiaMART's Push API with this URL: {url}",
    ],
  },
  {
    key: "tradeindia", label: "TradeIndia", group: "Marketplaces", method: "pull",
    blurb: "Buyer enquiries", tradeindia: true,
    secret: { label: "TradeIndia API key", help: "From your TradeIndia seller panel (My Inquiries → API).", required: true },
    steps: [
      "In the TradeIndia seller panel open My Inquiries → Inquiry API and note your User ID, Profile ID and Key.",
      "Enter all three here. DeenX fetches new enquiries every 10 minutes.",
    ],
    note: "Beta: if the fetch shows an error, check the three values with TradeIndia support.",
  },
  {
    key: "justdial", label: "JustDial", group: "Marketplaces", method: "portal",
    blurb: "JustDial enquiries", steps: PORTAL_STEPS("JustDial"),
  },
  {
    key: "sulekha", label: "Sulekha", group: "Marketplaces", method: "portal",
    blurb: "Sulekha service leads", steps: PORTAL_STEPS("Sulekha"),
  },

  /* ── Real estate portals ─────────────────────────── */
  { key: "acres99", label: "99acres", group: "Real estate portals", method: "portal", blurb: "Property enquiries", steps: PORTAL_STEPS("99acres") },
  { key: "magicbricks", label: "MagicBricks", group: "Real estate portals", method: "portal", blurb: "Property enquiries", steps: PORTAL_STEPS("MagicBricks") },
  { key: "housing", label: "Housing.com", group: "Real estate portals", method: "portal", blurb: "Property enquiries", steps: PORTAL_STEPS("Housing.com") },

  /* ── Other ───────────────────────────────────────── */
  {
    key: "custom", label: "Other / Custom API", group: "Other", method: "webhook",
    blurb: "Your own CRM, app or any system",
    steps: [
      "Send each lead as an HTTP POST (JSON or form) or GET to: {url}",
      "Use fields like name, phone, email, city, campaign, form_name, message. A lead_id field stops duplicates.",
    ],
    code: `curl -X POST "{url}" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Test Lead","phone":"9876543210","email":"test@example.com","campaign":"Test"}'`,
  },
];

export const LEAD_GROUPS: LeadGroup[] = [
  "Ads", "Website & forms", "E-commerce", "Marketplaces", "Real estate portals", "Other",
];

export const PLATFORM_MAP: Record<string, LeadPlatform> = Object.fromEntries(LEAD_PLATFORMS.map((p) => [p.key, p]));

export const platformLabel = (key: string) => PLATFORM_MAP[key]?.label || key;

export function fill(text: string, url: string, key?: string | null) {
  return text.replaceAll("{url}", url).replaceAll("{key}", key || "(shown after you connect)");
}

/** Colour for a platform's initial badge, by group (decorative only). */
export const GROUP_TONE: Record<LeadGroup, string> = {
  "Ads": "bg-blue-100 text-blue-700",
  "Website & forms": "bg-emerald-100 text-emerald-700",
  "E-commerce": "bg-violet-100 text-violet-700",
  "Marketplaces": "bg-amber-100 text-amber-800",
  "Real estate portals": "bg-rose-100 text-rose-700",
  "Other": "bg-slate-100 text-slate-700",
};
