/**
 * Public site identity used by metadata, sitemap, robots and JSON-LD.
 * Set NEXT_PUBLIC_SITE_URL in production (e.g. https://app.deenxconsultancy.com).
 */
const rawUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://app.deenxconsultancy.com";

export const SITE = {
  name: "DeenX WA",
  category: "WhatsApp Business OS",
  tagline: "Everything Your Business Needs on WhatsApp.",
  description:
    "DeenX WA brings your WhatsApp shared inbox, broadcast campaigns, AI chatbot and agents, visual flow builder, contacts, catalogue, team and analytics into one platform built on the official WhatsApp Business Cloud API.",
  url: rawUrl.replace(/\/+$/, ""),
} as const;
