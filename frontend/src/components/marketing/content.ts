/**
 * Marketing copy for the DeenX WA homepage.
 *
 * Every capability described here exists in the product today. When you
 * add copy, check it against the app first: no invented features,
 * statistics, customers or integrations.
 */
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bot,
  BookOpen,
  Briefcase,
  Building2,
  Code2,
  FileText,
  GitBranch,
  GraduationCap,
  Hand,
  HeartPulse,
  Inbox,
  Layers,
  Megaphone,
  Plane,
  PlayCircle,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Tags,
  Upload,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  Workflow,
  HelpCircle,
  CalendarCheck,
  MessageSquareText,
  BadgeIndianRupee,
} from "lucide-react";

/** Trial and plan purchase go through the demo/access request form. */
export const CTA = {
  trial: "/demo",
  demo: "/demo",
  login: "/login",
} as const;

export type Screenshot = { src: string; width: number; height: number; alt: string };

const shot = (name: string, alt: string, width = 2160, height = 1350): Screenshot => ({
  src: `/product/${name}.webp`,
  width,
  height,
  alt,
});

export const SHOTS = {
  inbox: shot("inbox", "DeenX WA shared inbox with a customer conversation, assignment and conversation tabs"),
  aiSettings: shot("ai-settings", "AI chatbot settings: assistant name, tone, business category and provider"),
  aiKnowledge: shot("ai-knowledge", "AI knowledge base built from a website crawl and uploaded documents"),
  campaigns: shot("campaigns", "Broadcast campaigns list with sent, delivered and read counts"),
  templates: shot("templates", "Approved WhatsApp message templates synced from Meta"),
  flow: shot("flow-builder", "Visual flow builder canvas with trigger, question and condition nodes"),
  contacts: shot("contacts", "Contacts list with tags, city, source and search filters"),
  catalogue: shot("catalogue", "Product catalogue with price, SKU, stock and active status"),
  agents: shot("agents", "Agents page showing roles, online status and live conversation workload"),
  team: shot("team", "Sub-admin management with Admin, Manager and Agent roles"),
  analytics: shot("analytics", "Analytics: messages sent and received over time, and campaign delivery and read rates", 1860, 910),
  chatbotRules: shot("chatbot-rules", "Keyword chatbot rules with trigger words and automatic replies"),
  dashboard: shot("dashboard", "DeenX WA dashboard: open conversations, contacts, response time and messages over the last 7 days"),
  mobileChat: shot("mobile-chat", "DeenX WA inbox on a phone, showing a customer conversation", 780, 1688),
} as const;

/* ------------------------------------------------------------------ */
/* Navigation                                                          */
/* ------------------------------------------------------------------ */

export type MegaItem = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  preview: { image: Screenshot; heading: string; body: string };
};

export const FEATURE_MENU: MegaItem[] = [
  {
    title: "Shared team inbox",
    description: "One WhatsApp number, every agent",
    href: "#inbox",
    icon: Inbox,
    preview: { image: SHOTS.inbox, heading: "One inbox for the whole team.", body: "Assign, tag, resolve and take over from the bot without leaving the chat." },
  },
  {
    title: "Broadcast campaigns",
    description: "Template messages at scale",
    href: "#campaigns",
    icon: Megaphone,
    preview: { image: SHOTS.campaigns, heading: "Reach every opted-in customer.", body: "Pick a tag, map template variables, schedule and track reads." },
  },
  {
    title: "Visual flow builder",
    description: "Automations without code",
    href: "#flows",
    icon: Workflow,
    preview: { image: SHOTS.flow, heading: "Connect blocks. Publish. Done.", body: "Questions, buttons, conditions, delays and actions on one canvas." },
  },
  {
    title: "AI chatbot",
    description: "Answers from your own knowledge",
    href: "#ai",
    icon: Bot,
    preview: { image: SHOTS.aiKnowledge, heading: "Trained on your business.", body: "Feed it your website and documents; it answers in your tone." },
  },
  {
    title: "AI agents",
    description: "Books, quotes and updates records",
    href: "#ai",
    icon: Sparkles,
    preview: { image: SHOTS.aiSettings, heading: "AI that takes action.", body: "Book appointments, send quotation PDFs and hand over to a human." },
  },
  {
    title: "Product catalogue",
    description: "Prices, SKUs and stock",
    href: "#catalogue",
    icon: ShoppingBag,
    preview: { image: SHOTS.catalogue, heading: "Your products, ready to share.", body: "The AI assistant can search the catalogue while it chats." },
  },
  {
    title: "Contacts & CRM",
    description: "Tags, sources and history",
    href: "#crm",
    icon: Users,
    preview: { image: SHOTS.contacts, heading: "Know every customer.", body: "Tag, filter, import and export contacts with full chat history." },
  },
  {
    title: "Team & roles",
    description: "Admins, managers and agents",
    href: "#team",
    icon: UserCog,
    preview: { image: SHOTS.agents, heading: "See who is handling what.", body: "Roles, online status and live workload for every agent." },
  },
  {
    title: "Analytics",
    description: "Messages and campaign results",
    href: "#analytics",
    icon: BarChart3,
    preview: { image: SHOTS.analytics, heading: "Measure what matters.", body: "Message volume over time and delivery and read rates per campaign." },
  },
  {
    title: "API & webhooks",
    description: "Connect your own systems",
    href: "#features",
    icon: Code2,
    preview: { image: SHOTS.templates, heading: "Built to connect.", body: "API keys and outbound webhooks for your own apps and tools." },
  },
];

export type MenuLink = { title: string; description: string; href: string; icon: LucideIcon };

export const RESOURCE_MENU: MenuLink[] = [
  { title: "Product demo video", description: "A one-minute tour of the platform", href: "#demo", icon: PlayCircle },
  { title: "Pricing", description: "Plans, billing cycles and add-ons", href: "#pricing", icon: Wallet },
  { title: "FAQ", description: "Answers to common questions", href: "#faq", icon: HelpCircle },
  { title: "Book a live demo", description: "Walk through it with our team", href: CTA.demo, icon: CalendarCheck },
];

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

export const INTRO_BENEFITS = [
  {
    icon: Layers,
    title: "One platform instead of five tools",
    body: "Inbox, campaigns, chatbots, flows, contacts and reports share the same data, so nothing has to be copied between apps.",
  },
  {
    icon: ShieldCheck,
    title: "Official WhatsApp Cloud API",
    body: "Connect your number through Meta's embedded signup. Messages go through WhatsApp's official Business Platform.",
  },
  {
    icon: Sparkles,
    title: "AI that does real work",
    body: "The assistant answers from your knowledge base and can book, quote, update records and hand over to your team.",
  },
];

export type Feature = { icon: LucideIcon; title: string; body: string };

export const FEATURES: Feature[] = [
  { icon: Inbox, title: "Shared team inbox", body: "All WhatsApp chats in one place, with Bot, Requested and Intervened views." },
  { icon: Hand, title: "Human handover", body: "Agents take over from the bot in one click and hand it back when done." },
  { icon: Megaphone, title: "Broadcast campaigns", body: "Send approved templates to tagged audiences, now or on a schedule." },
  { icon: FileText, title: "Template manager", body: "Create templates with media headers and sync approval status from Meta." },
  { icon: Bot, title: "AI chatbot", body: "Replies around the clock using your website, PDFs and documents." },
  { icon: Sparkles, title: "AI agents with tools", body: "Books appointments, sends quotation and itinerary PDFs, updates CRM." },
  { icon: MessageSquareText, title: "Keyword auto-replies", body: "Simple rules that answer common words and phrases instantly." },
  { icon: Workflow, title: "Visual flow builder", body: "Drag-and-drop journeys with questions, buttons, lists and conditions." },
  { icon: Users, title: "Contacts & CRM", body: "Every customer with tags, city, source and complete chat history." },
  { icon: Upload, title: "CSV import & export", body: "Bring contacts in from a spreadsheet and export them any time." },
  { icon: ShoppingBag, title: "Product catalogue", body: "Products with categories, prices, SKUs, stock and visibility." },
  { icon: UserCog, title: "Roles & permissions", body: "Admin, Manager and Agent roles, plus sub-admins per workspace." },
  { icon: Tags, title: "Assignment & tags", body: "Route chats to the right agent and label them for follow-up." },
  { icon: BarChart3, title: "Analytics & reports", body: "Conversations, contacts, messages and campaign read rates." },
  { icon: Code2, title: "API keys & webhooks", body: "Push WhatsApp events to your systems and automate from outside." },
  { icon: BookOpen, title: "Conversation history", body: "Search past conversations and pick up any thread with full context." },
];

export const DEMO_CHAPTERS = [
  { title: "Platform overview", start: 0 },
  { title: "WhatsApp inbox & CRM", start: 8.1 },
  { title: "Campaign management", start: 19.44 },
  { title: "AI chatbot & AI agents", start: 27.4 },
  { title: "Visual flow builder", start: 38.76 },
  { title: "Contact management", start: 44.3 },
  { title: "Analytics & reports", start: 51.66 },
] as const;

export type Showcase = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  points: string[];
  image: Screenshot;
  cta?: { label: string; href: string };
};

export const SHOWCASES: Showcase[] = [
  {
    id: "inbox",
    eyebrow: "Shared inbox",
    title: "Every customer chat, handled by the right person.",
    description:
      "Your whole team works from one WhatsApp number. See which chats the bot is handling, which need a person, and who is on them.",
    points: [
      "Bot, Requested and Intervened views so nothing waits unseen",
      "Assign conversations, add tags and resolve when done",
      "Take over from the bot instantly, with quick replies and AI-suggested answers",
      "Conversation summaries and the 24-hour session window at a glance",
    ],
    image: SHOTS.inbox,
    cta: { label: "Book a demo", href: CTA.demo },
  },
  {
    id: "ai",
    eyebrow: "AI chatbot & agents",
    title: "An assistant that knows your business and gets things done.",
    description:
      "Give the AI your website and documents, choose its name and tone, and let it answer customers around the clock, even while your team is offline.",
    points: [
      "Knowledge base from a website crawl plus PDF and DOCX uploads",
      "Actions: book appointments, update CRM, search products, send quotation and itinerary PDFs",
      "Hands the chat to a human when it should",
      "Use the built-in AI or connect your own provider key",
    ],
    image: SHOTS.aiKnowledge,
    cta: { label: "See it in the demo", href: "#demo" },
  },
  {
    id: "campaigns",
    eyebrow: "Campaigns",
    title: "Broadcast to the right audience, then see who read it.",
    description:
      "Send Meta-approved templates to the contacts you choose, personalise every message and follow delivery in real time.",
    points: [
      "Audience by tags or hand-picked contacts",
      "Map template variables to each contact's details",
      "Send now or schedule, and pause if you need to",
      "Sent, delivered, read and failed counts per campaign",
    ],
    image: SHOTS.campaigns,
    cta: { label: "Explore Campaigns", href: "#demo" },
  },
  {
    id: "flows",
    eyebrow: "Visual flow builder",
    title: "Design conversations by joining blocks, not writing code.",
    description:
      "Start a flow from a keyword, a new message, a webhook or a schedule. Ask questions, branch on answers and act on them.",
    points: [
      "Send text, media, buttons, lists and templates",
      "Collect names, phone numbers, emails, dates and files",
      "If/else, switch, delays and wait-for-reply steps",
      "Tag contacts, assign agents, call APIs, then test, version and publish",
    ],
    image: SHOTS.flow,
    cta: { label: "Watch the flow chapter", href: "#demo" },
  },
  {
    id: "crm",
    eyebrow: "Contacts & CRM",
    title: "A clean customer list that grows with every chat.",
    description:
      "Contacts are created from conversations automatically, and you can bring your existing list in from a spreadsheet.",
    points: [
      "Tags, city and source on every contact",
      "Search and filter by tag in seconds",
      "CSV import with a ready-made template, and export any time",
      "The AI assistant can record lead details while it chats",
    ],
    image: SHOTS.contacts,
  },
  {
    id: "catalogue",
    eyebrow: "Catalogue",
    title: "Keep your products ready for every conversation.",
    description:
      "Maintain products with categories, prices, SKUs and stock. Switch items on or off without deleting them.",
    points: [
      "Categories, prices, SKUs and stock levels",
      "Active toggle to hide items instantly",
      "Product search available to the AI assistant",
    ],
    image: SHOTS.catalogue,
  },
  {
    id: "team",
    eyebrow: "Team collaboration",
    title: "Give each person the access they need, and no more.",
    description:
      "Invite your team, set their role and watch the live workload so chats are shared fairly.",
    points: [
      "Admin, Manager and Agent roles",
      "Sub-admins with access to specific workspaces",
      "Online status and open conversations per agent",
    ],
    image: SHOTS.agents,
  },
  {
    id: "analytics",
    eyebrow: "Analytics",
    title: "Understand your WhatsApp channel with real numbers.",
    description:
      "Track message volume over time and see how each campaign was delivered and read, for the period you choose.",
    points: [
      "Conversations, contacts and messages for any date range",
      "Sent versus received messages day by day",
      "Delivery rate, read rate and failures per campaign",
    ],
    image: SHOTS.analytics,
  },
];

export type Industry = { icon: LucideIcon; name: string; body: string };

export const INDUSTRIES: Industry[] = [
  { icon: Store, name: "Retail & e-commerce", body: "Answer product questions from your catalogue and announce new collections to tagged buyers." },
  { icon: Plane, name: "Travel & tourism", body: "Qualify enquiries and let the AI send a branded itinerary PDF in the chat." },
  { icon: Building2, name: "Real estate", body: "Capture budget and location with a flow, then assign the lead to an agent." },
  { icon: GraduationCap, name: "Education & coaching", body: "Handle admission questions and send batch updates to enrolled students." },
  { icon: HeartPulse, name: "Clinics & healthcare", body: "Let the assistant book appointments and remind patients with templates." },
  { icon: UtensilsCrossed, name: "Restaurants & food", body: "Share the menu, take enquiries and promote offers to regular customers." },
  { icon: Briefcase, name: "Services & consulting", body: "Answer from your service documents and send a quotation PDF on request." },
  { icon: GitBranch, name: "Franchises & multi-branch", body: "Several numbers and workspaces, with sub-admins for each location." },
];

export const WHY_US: Feature[] = [
  { icon: ShieldCheck, title: "Official API, your own number", body: "Built on the WhatsApp Business Cloud API with Meta's embedded signup." },
  { icon: Layers, title: "Everything in one place", body: "Inbox, AI, campaigns, flows, contacts and reports work on the same data." },
  { icon: Sparkles, title: "AI that acts, not just chats", body: "Real tools for booking, quoting, CRM updates and human handover." },
  { icon: Users, title: "Made for teams", body: "Roles, assignment and live workload so every chat has an owner." },
  { icon: BadgeIndianRupee, title: "Clear INR pricing", body: "Published plan prices, quarterly and yearly savings, GST on the invoice." },
  { icon: Code2, title: "Open to your systems", body: "API keys, outbound webhooks and API-request steps inside flows." },
];

/**
 * Real customer testimonials only. Leave empty until you have written
 * permission to publish a quote; the section then shows a demo invite.
 */
export type Testimonial = { quote: string; name: string; role: string; company: string };
export const TESTIMONIALS: Testimonial[] = [];

export const FAQS: { q: string; a: string }[] = [
  {
    q: "What is DeenX WA?",
    a: "DeenX WA is a WhatsApp Business platform. It combines a shared team inbox, broadcast campaigns, an AI chatbot with action-taking agents, a visual flow builder, contacts, a product catalogue, team roles and analytics in one workspace.",
  },
  {
    q: "Do I need the WhatsApp Business API?",
    a: "DeenX WA runs on the official WhatsApp Business Cloud API. You connect your number from Settings using Meta's embedded signup; you will need a Meta Business account and a phone number you can verify.",
  },
  {
    q: "How do I start the free trial?",
    a: "Fill in the short request form and our team sets up your workspace. Every new workspace starts on a free trial with all features, including the AI chatbot. The Pricing section shows the trial's current length and limits.",
  },
  {
    q: "How do payments and plan changes work?",
    a: "There is no card checkout on the site yet. Choose a plan and our team activates it on your workspace and issues an invoice. You can move to a different plan or billing cycle the same way.",
  },
  {
    q: "Are prices inclusive of GST?",
    a: "No. Plan prices are shown before GST; GST is added and shown separately on your invoice.",
  },
  {
    q: "Are WhatsApp's own messaging charges included?",
    a: "No. Plan prices cover the DeenX WA software. Meta charges for WhatsApp conversations according to its own pricing, billed to your WhatsApp Business Account.",
  },
  {
    q: "Can several team members use one WhatsApp number?",
    a: "Yes. Everyone works from the shared inbox with their own login. Each plan includes a number of seats, and you can add more seats as an add-on.",
  },
  {
    q: "How does the AI chatbot learn about my business?",
    a: "Add your website for crawling and upload PDF or DOCX files to the knowledge base. Set the assistant's name, tone and business category, and decide when it should hand over to a person.",
  },
  {
    q: "Can I import my existing contacts?",
    a: "Yes. Download the CSV template, fill it in and import it. You can export your contacts as CSV whenever you need to.",
  },
  {
    q: "Can I send bulk messages?",
    a: "Yes, through campaigns using Meta-approved message templates to contacts who have opted in. You can schedule campaigns and track delivered, read and failed messages.",
  },
];
