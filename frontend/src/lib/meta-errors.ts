/**
 * Turns WhatsApp Cloud API / Meta error codes into plain-language
 * explanations with a next step. The raw text stays available as
 * "technical details" for support.
 */

export interface FriendlyError {
  /** Short headline, e.g. "Payment method missing". */
  title: string;
  /** What to do about it, in one or two sentences. */
  hint: string;
  /** Optional button that fixes or explains the problem. */
  action?: { label: string; href: string; external?: boolean };
  /** True when sending the same message again can work. */
  retryable: boolean;
  code: string | null;
  raw: string | null;
}

type Rule = Omit<FriendlyError, "code" | "raw">;

const META_BILLING = "https://business.facebook.com/billing_hub";
const META_BUSINESS = "https://business.facebook.com/settings";
const META_TEMPLATES = "/templates";
const WA_SETTINGS = "/settings";

const RULES: Record<string, Rule> = {
  "131042": {
    title: "Payment method missing in Meta",
    hint: "WhatsApp charges for this kind of message, but your Meta business account has no payment method or currency yet. Add one in Meta Billing, then retry.",
    action: { label: "Open Meta Billing", href: META_BILLING, external: true },
    retryable: true,
  },
  "131047": {
    title: "24-hour reply window has closed",
    hint: "The customer last wrote more than 24 hours ago. Send an approved template to start the chat again.",
    retryable: false,
  },
  "470": {
    title: "24-hour reply window has closed",
    hint: "The customer last wrote more than 24 hours ago. Send an approved template to start the chat again.",
    retryable: false,
  },
  "131026": {
    title: "Couldn't reach this number",
    hint: "The number may not use WhatsApp, may have an old app version, or hasn't accepted WhatsApp's latest terms. Check the number with the customer.",
    retryable: false,
  },
  "131021": {
    title: "Can't message your own number",
    hint: "The recipient is the same as your business number. Use a different test phone.",
    retryable: false,
  },
  "131049": {
    title: "WhatsApp held this message back",
    hint: "To protect customers from too many marketing messages, WhatsApp didn't deliver it. Wait a day before sending this person another marketing template.",
    retryable: false,
  },
  "131050": {
    title: "Customer stopped marketing messages",
    hint: "This person turned off marketing messages from your business in WhatsApp. You can still reply when they message you.",
    retryable: false,
  },
  "131051": {
    title: "Message type not supported",
    hint: "WhatsApp doesn't support this kind of message. Send it as text, an image or a document instead.",
    retryable: false,
  },
  "131052": {
    title: "Customer's file couldn't be downloaded",
    hint: "WhatsApp couldn't fetch the media the customer sent. Ask them to send it again.",
    retryable: false,
  },
  "131053": {
    title: "File couldn't be sent",
    hint: "The file type or size isn't accepted by WhatsApp. Use JPG/PNG images up to 5 MB, MP4 videos up to 16 MB, or PDF documents up to 100 MB.",
    retryable: false,
  },
  "131056": {
    title: "Too many messages to this person",
    hint: "You sent this customer several messages very quickly. Wait a minute, then retry.",
    retryable: true,
  },
  "131048": {
    title: "Sending limited for spam protection",
    hint: "Many people blocked or reported recent messages, so WhatsApp slowed your sending. Wait, and send only to people who asked to hear from you.",
    retryable: true,
  },
  "130429": {
    title: "Sending too fast",
    hint: "Your number hit WhatsApp's speed limit. The message can be retried in a moment.",
    retryable: true,
  },
  "80007": {
    title: "Sending too fast",
    hint: "Your WhatsApp account hit Meta's request limit. Wait a little, then retry.",
    retryable: true,
  },
  "131031": {
    title: "WhatsApp account is locked",
    hint: "Meta locked your business account, often after a policy review. Check Business Support Home in Meta for the reason and how to appeal.",
    action: { label: "Open Meta Business", href: META_BUSINESS, external: true },
    retryable: false,
  },
  "368": {
    title: "Temporarily blocked by Meta",
    hint: "Meta blocked sending for a policy issue. Check Business Support Home in Meta for details.",
    action: { label: "Open Meta Business", href: META_BUSINESS, external: true },
    retryable: false,
  },
  "131016": {
    title: "WhatsApp is temporarily unavailable",
    hint: "Meta's service had a short outage. Retry in a few minutes.",
    retryable: true,
  },
  "131000": {
    title: "Something went wrong at WhatsApp",
    hint: "Meta returned an unknown error. Retry; if it keeps failing, check the technical details below.",
    retryable: true,
  },
  "133010": {
    title: "Business number not registered",
    hint: "Your WhatsApp number isn't fully registered with the Cloud API yet. Finish connecting it in Settings › WhatsApp.",
    action: { label: "Open WhatsApp settings", href: WA_SETTINGS },
    retryable: false,
  },
  "131045": {
    title: "Business number not registered",
    hint: "Your WhatsApp number isn't fully registered with the Cloud API yet. Finish connecting it in Settings › WhatsApp.",
    action: { label: "Open WhatsApp settings", href: WA_SETTINGS },
    retryable: false,
  },
  "190": {
    title: "WhatsApp connection expired",
    hint: "The access token for your number expired or was removed. Reconnect WhatsApp in Settings.",
    action: { label: "Reconnect WhatsApp", href: WA_SETTINGS },
    retryable: false,
  },
  "10": {
    title: "Permission missing",
    hint: "The connected Meta app doesn't have permission to send for this number. Reconnect WhatsApp in Settings and allow all requested permissions.",
    action: { label: "Open WhatsApp settings", href: WA_SETTINGS },
    retryable: false,
  },
  "200": {
    title: "Permission missing",
    hint: "The connected Meta app doesn't have permission to send for this number. Reconnect WhatsApp in Settings and allow all requested permissions.",
    action: { label: "Open WhatsApp settings", href: WA_SETTINGS },
    retryable: false,
  },
  "132000": {
    title: "Template details don't match",
    hint: "The number of variables sent doesn't match the approved template. Check the template's {{1}}, {{2}}… values.",
    action: { label: "Open templates", href: META_TEMPLATES },
    retryable: false,
  },
  "132001": {
    title: "Template not found",
    hint: "This template doesn't exist in that language, or isn't approved yet. Sync templates from Meta and pick an approved one.",
    action: { label: "Open templates", href: META_TEMPLATES },
    retryable: false,
  },
  "132005": {
    title: "Template text too long",
    hint: "With the variables filled in, the template is longer than WhatsApp allows. Use shorter values.",
    retryable: false,
  },
  "132007": {
    title: "Template breaks a WhatsApp rule",
    hint: "The filled-in template goes against WhatsApp's content policy. Change the variable values.",
    retryable: false,
  },
  "132012": {
    title: "Template variable format is wrong",
    hint: "A variable has the wrong type (for example text where an image is expected). Check the template's header and variables.",
    action: { label: "Open templates", href: META_TEMPLATES },
    retryable: false,
  },
  "132015": {
    title: "Template is paused",
    hint: "Meta paused this template because of low quality. Edit it or use another template.",
    action: { label: "Open templates", href: META_TEMPLATES },
    retryable: false,
  },
  "132016": {
    title: "Template is disabled",
    hint: "Meta disabled this template after repeated quality issues. Create a new template.",
    action: { label: "Open templates", href: META_TEMPLATES },
    retryable: false,
  },
  "100": {
    title: "WhatsApp rejected the message",
    hint: "Something in the message isn't valid (for example a bad phone number or an empty field). Check the technical details below.",
    retryable: false,
  },
};

/** Pulls a code out of strings like "[131042] text", "(#131042) text" or "code 131042". */
function codeFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /^\s*\[(\d{1,6})\]/.exec(text) || /\(#(\d{1,6})\)/.exec(text) || /\bcode[:\s]+(\d{1,6})\b/i.exec(text);
  return m ? m[1] : null;
}

/** First Meta-owned https link in the raw text, used as the action when the rule has none. */
function metaLink(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /(https:\/\/(?:business\.facebook\.com|www\.facebook\.com|developers\.facebook\.com)\/[^\s"')]+)/.exec(text);
  return m ? m[1].replace(/[.,;]+$/, "") : null;
}

/** Strips the "[code]" prefix and boilerplate so the raw text reads cleanly. */
function cleanRaw(text: string | null | undefined): string | null {
  if (!text) return null;
  return text.replace(/^\s*\[\d{1,6}\]\s*/, "").trim() || null;
}

export function friendlyMetaError(code: string | number | null | undefined, message: string | null | undefined): FriendlyError {
  const c = (code !== null && code !== undefined && String(code).trim()) || codeFromText(message);
  const raw = cleanRaw(message);
  const rule = c ? RULES[String(c)] : undefined;
  if (rule) {
    const link = metaLink(message);
    // prefer the exact page Meta pointed to (e.g. the right billing account)
    const action = rule.action?.external && link ? { ...rule.action, href: link } : rule.action;
    return { ...rule, action, code: String(c), raw };
  }
  const link = metaLink(message);
  return {
    title: "WhatsApp didn't deliver this message",
    hint: raw && raw.length <= 140 ? raw : "Meta returned an error. Retry, or check the technical details below.",
    action: link ? { label: "Open in Meta", href: link, external: true } : undefined,
    retryable: true,
    code: c ? String(c) : null,
    raw,
  };
}
