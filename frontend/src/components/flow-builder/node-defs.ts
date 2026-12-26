/**
 * Node catalogue for the flow builder.
 *
 * Every visible entry here is executed by the backend engine
 * (backend/app/services/flow_engine.py). Older node types that the engine
 * does not fully support are kept with `hidden: true` so flows that
 * already use them still render and can be edited or removed, but they
 * are not offered in the library any more.
 */
import {
  AlarmClock, ArrowRightLeft, AtSign, BellOff, CalendarClock, CalendarDays, Calculator,
  CaseSensitive, CircleStop, Clock, Database, Eraser, ExternalLink, FileText, Film, Flag,
  GitBranch, Globe, Hash, Headphones, Image as ImageIcon, Inbox, LayoutList, ListChecks,
  Mail, MapPin, MessageCircleQuestion, MessageSquareText, MousePointerClick, Paperclip,
  Phone, Repeat, Search, Shuffle, Split, StickyNote, Tag, Tags, UserCog, UserPlus,
  UserRound, UserRoundCheck, Variable, Webhook, Zap, type LucideIcon,
} from "lucide-react";

export type NodeData = Record<string, unknown>;

export type Tone =
  | "green" | "blue" | "teal" | "violet" | "amber" | "pink" | "sky" | "slate" | "rose";

export const TONES: Record<Tone, { solid: string; soft: string; text: string; ring: string }> = {
  green:  { solid: "#08A66A", soft: "#ECFDF5", text: "#047857", ring: "rgba(8,166,106,.35)" },
  blue:   { solid: "#2563EB", soft: "#EFF6FF", text: "#1D4ED8", ring: "rgba(37,99,235,.30)" },
  teal:   { solid: "#0D9488", soft: "#F0FDFA", text: "#0F766E", ring: "rgba(13,148,136,.30)" },
  violet: { solid: "#7C3AED", soft: "#F5F3FF", text: "#6D28D9", ring: "rgba(124,58,237,.30)" },
  amber:  { solid: "#D97706", soft: "#FFFBEB", text: "#B45309", ring: "rgba(217,119,6,.30)" },
  pink:   { solid: "#DB2777", soft: "#FDF2F8", text: "#BE185D", ring: "rgba(219,39,119,.28)" },
  sky:    { solid: "#0284C7", soft: "#F0F9FF", text: "#0369A1", ring: "rgba(2,132,199,.30)" },
  slate:  { solid: "#475569", soft: "#F8FAFC", text: "#334155", ring: "rgba(71,85,105,.28)" },
  rose:   { solid: "#E11D48", soft: "#FFF1F2", text: "#BE123C", ring: "rgba(225,29,72,.28)" },
};

export type FieldType =
  | "text" | "textarea" | "select" | "number" | "keywords"
  | "buttons" | "list_rows" | "flow" | "agent" | "variable_name";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  help?: string;
  options?: { label: string; value: string }[];
  rows?: number;
  maxLength?: number;
  required?: boolean;
  min?: number;
  max?: number;
  /** Text fields that accept {{variables}} get the "insert variable" menu. */
  variables?: boolean;
  showIf?: (data: NodeData) => boolean;
}

export interface OutputDef { id: string; label: string; tone: Tone }

export type Category =
  | "Triggers" | "Messages" | "Ask the user" | "Logic"
  | "Contacts & team" | "Integrations" | "Finish";

export const CATEGORIES: Category[] = [
  "Triggers", "Messages", "Ask the user", "Logic", "Contacts & team", "Integrations", "Finish",
];

export interface NodeDef {
  type: string;
  label: string;
  description: string;
  icon: LucideIcon;
  tone: Tone;
  category: Category;
  fields: FieldDef[];
  /** Branch outputs. Omitted = one plain "next" output. */
  outputs?: (data: NodeData) => OutputDef[];
  /** Ends the flow — no outgoing connection. */
  terminal?: boolean;
  trigger?: boolean;
  hidden?: boolean;
  /** Extra search words. */
  keywords?: string;
  defaults?: NodeData;
}

export const DEFAULT_OUTPUT: OutputDef = { id: "default", label: "Next", tone: "slate" };

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

const ASK_HELP = "The customer's reply is saved in this variable — use it later as {{name}}.";

const TIME_ZONES = [
  { label: "India (UTC+05:30)", value: "+05:30" }, { label: "UTC / UK (UTC+00:00)", value: "+00:00" },
  { label: "UAE (UTC+04:00)", value: "+04:00" }, { label: "Saudi Arabia (UTC+03:00)", value: "+03:00" },
  { label: "Pakistan (UTC+05:00)", value: "+05:00" }, { label: "Bangladesh (UTC+06:00)", value: "+06:00" },
  { label: "Nepal (UTC+05:45)", value: "+05:45" }, { label: "Singapore (UTC+08:00)", value: "+08:00" },
  { label: "Europe Central (UTC+01:00)", value: "+01:00" },
  { label: "US East (UTC−05:00)", value: "-05:00" }, { label: "US West (UTC−08:00)", value: "-08:00" },
];

const VALIDATION_FIELDS: FieldDef[] = [
  { key: "validate", label: "Check the answer", type: "select", options: [
    { label: "Yes — ask again if it's not valid", value: "on" }, { label: "No — accept any reply", value: "off" },
  ] },
  { key: "retry_message", label: "Message when the answer is wrong", type: "text", variables: true, placeholder: "Leave empty for a standard message", showIf: (d) => d.validate !== "off" },
  { key: "max_retries", label: "Ask again up to (times)", type: "number", min: 0, max: 5, showIf: (d) => d.validate !== "off", help: "After that the flow takes the “Invalid answer” path (or continues if it is not connected)." },
];
const validationOutputs = (d: NodeData): OutputDef[] =>
  d.validate === "off" ? [DEFAULT_OUTPUT] : [DEFAULT_OUTPUT, { id: "invalid", label: "Invalid answer", tone: "rose" }];

export function listRowTitles(d: NodeData): string[] {
  return (Array.isArray(d.sections) ? (d.sections as { rows?: { title?: string }[] }[]) : [])
    .flatMap((x) => x.rows || []).map((r) => str(r.title).trim().slice(0, 24)).filter(Boolean);
}

export const NODE_DEFS: NodeDef[] = [
  /* ── Triggers ─────────────────────────────────────────── */
  {
    type: "keyword_trigger", label: "Keyword Trigger", description: "Start when a message matches a keyword",
    icon: Zap, tone: "green", category: "Triggers", trigger: true, keywords: "start begin hi hello",
    defaults: { keywords_raw: "", match_type: "contains" },
    fields: [
      { key: "keywords_raw", label: "Keywords", type: "keywords", required: true, placeholder: "Type a keyword and press Enter", help: "The flow starts when an incoming message matches any of these." },
      { key: "match_type", label: "Match", type: "select", options: [
        { label: "Message contains the keyword", value: "contains" },
        { label: "Message is exactly the keyword", value: "exact" },
        { label: "Message starts with the keyword", value: "starts_with" },
      ] },
    ],
  },
  {
    type: "new_message_trigger", label: "Any Message", description: "Start on every new incoming message",
    icon: MessageSquareText, tone: "green", category: "Triggers", trigger: true, keywords: "new inbound default welcome",
    defaults: { channel: "whatsapp" }, fields: [],
  },
  { type: "webhook_trigger", label: "Webhook Trigger", description: "Legacy trigger", icon: Webhook, tone: "green", category: "Triggers", trigger: true, hidden: true,
    fields: [{ key: "secret_key", label: "Webhook path", type: "text" }] },
  { type: "schedule_trigger", label: "Schedule Trigger", description: "Legacy trigger", icon: CalendarDays, tone: "green", category: "Triggers", trigger: true, hidden: true,
    fields: [{ key: "time", label: "Time", type: "text" }] },

  /* ── Messages ─────────────────────────────────────────── */
  {
    type: "send_text", label: "Send Message", description: "Send a text message",
    icon: MessageSquareText, tone: "blue", category: "Messages", keywords: "text reply",
    defaults: { message: "" },
    fields: [
      { key: "message", label: "Message", type: "textarea", rows: 5, maxLength: 4096, required: true, variables: true, placeholder: "Hi {{contact_name}}! How can we help you today?" },
      { key: "footer", label: "Footer (optional)", type: "text", maxLength: 60, variables: true, placeholder: "Reply STOP to unsubscribe" },
    ],
  },
  {
    type: "send_buttons", label: "Send Buttons", description: "Message with up to 3 reply buttons",
    icon: MousePointerClick, tone: "blue", category: "Messages", keywords: "quick reply options choice menu",
    defaults: { message: "", button_1: "", button_2: "" },
    fields: [
      { key: "message", label: "Message", type: "textarea", rows: 3, maxLength: 1024, required: true, variables: true, placeholder: "How can we help you?" },
      { key: "buttons", label: "Buttons", type: "buttons", help: "Up to 3 buttons, 20 characters each. Each button gets its own path." },
    ],
    outputs: (d) => {
      const out: OutputDef[] = [];
      for (let i = 1; i <= 3; i++) {
        const label = str(d[`button_${i}`]).trim();
        if (label || i === 1) out.push({ id: `button_${i}`, label: label || `Button ${i}`, tone: "blue" });
      }
      return out;
    },
  },
  {
    type: "send_list", label: "Send List", description: "Menu with up to 10 options",
    icon: LayoutList, tone: "blue", category: "Messages", keywords: "menu catalogue options",
    defaults: { title: "", description: "", sections: [{ title: "Options", rows: [{ title: "", description: "" }] }] },
    fields: [
      { key: "title", label: "Header", type: "text", maxLength: 60, required: true, variables: true, placeholder: "Our services" },
      { key: "description", label: "Message", type: "textarea", rows: 2, maxLength: 1024, variables: true, placeholder: "Choose an option from the menu" },
      { key: "sections", label: "Options", type: "list_rows", help: "Each option gets its own path. The choice is also saved as {{_list_choice}}." },
    ],
    outputs: (d) => [
      ...listRowTitles(d).map((title, i) => ({ id: `row_${i + 1}`, label: title, tone: "blue" as Tone })),
      { id: "default", label: "Other reply", tone: "slate" },
    ],
  },
  {
    type: "send_cta_url", label: "Send Link Button", description: "Message with a website button",
    icon: ExternalLink, tone: "blue", category: "Messages", keywords: "cta url link website buy pay checkout",
    defaults: { message: "", button_text: "Buy now", url: "" },
    fields: [
      { key: "message", label: "Message", type: "textarea", rows: 3, maxLength: 1024, required: true, variables: true, placeholder: "Tap below to complete your order." },
      { key: "button_text", label: "Button text", type: "text", maxLength: 20, required: true, placeholder: "Buy now" },
      { key: "url", label: "Website link", type: "text", required: true, variables: true, placeholder: "https://yourshop.com/checkout?ref={{contact_phone}}", help: "Must start with https://. Use it for payment, booking or product pages." },
      { key: "footer", label: "Footer (optional)", type: "text", maxLength: 60 },
    ],
  },
  {
    type: "send_location", label: "Send Location", description: "Share a map pin",
    icon: MapPin, tone: "blue", category: "Messages", keywords: "map address store office directions",
    defaults: { latitude: "", longitude: "", name: "", address: "" },
    fields: [
      { key: "name", label: "Place name", type: "text", maxLength: 100, placeholder: "DeenX Store" },
      { key: "address", label: "Address", type: "text", maxLength: 300, placeholder: "MG Road, Bengaluru" },
      { key: "latitude", label: "Latitude", type: "text", required: true, placeholder: "12.9716", help: "In Google Maps, right-click the place to copy its latitude and longitude." },
      { key: "longitude", label: "Longitude", type: "text", required: true, placeholder: "77.5946" },
    ],
  },
  {
    type: "send_image", label: "Send Image", description: "Image with an optional caption",
    icon: ImageIcon, tone: "blue", category: "Messages", keywords: "photo picture media",
    defaults: { image_url: "", caption: "" },
    fields: [
      { key: "image_url", label: "Image URL", type: "text", required: true, placeholder: "https://example.com/photo.jpg", help: "A public HTTPS link to a JPG or PNG (max 5 MB)." },
      { key: "caption", label: "Caption", type: "text", maxLength: 1024, variables: true },
    ],
  },
  {
    type: "send_video", label: "Send Video", description: "Video with an optional caption",
    icon: Film, tone: "blue", category: "Messages", keywords: "media mp4",
    defaults: { video_url: "", caption: "" },
    fields: [
      { key: "video_url", label: "Video URL", type: "text", required: true, placeholder: "https://example.com/video.mp4", help: "A public HTTPS link to an MP4 (max 16 MB)." },
      { key: "caption", label: "Caption", type: "text", maxLength: 1024, variables: true },
    ],
  },
  {
    type: "send_audio", label: "Send Audio", description: "Audio or voice note",
    icon: Headphones, tone: "blue", category: "Messages", keywords: "voice media mp3",
    defaults: { audio_url: "" },
    fields: [{ key: "audio_url", label: "Audio URL", type: "text", required: true, placeholder: "https://example.com/audio.mp3" }],
  },
  {
    type: "send_document", label: "Send Document", description: "PDF or any file",
    icon: FileText, tone: "blue", category: "Messages", keywords: "pdf file brochure media",
    defaults: { file_url: "", file_name: "" },
    fields: [
      { key: "file_url", label: "File URL", type: "text", required: true, placeholder: "https://example.com/brochure.pdf" },
      { key: "file_name", label: "File name", type: "text", placeholder: "Brochure.pdf" },
    ],
  },
  {
    type: "send_template", label: "Send Template", description: "Approved WhatsApp template",
    icon: ListChecks, tone: "blue", category: "Messages", keywords: "hsm approved",
    defaults: { template_name: "", language: "en" },
    fields: [
      { key: "template_name", label: "Template name", type: "text", required: true, placeholder: "order_confirmed", help: "Exact name of an approved template without variables." },
      { key: "language", label: "Language code", type: "text", placeholder: "en" },
    ],
  },

  /* ── Ask the user ─────────────────────────────────────── */
  {
    type: "ask_question", label: "Ask Question", description: "Ask anything and save the answer",
    icon: MessageCircleQuestion, tone: "teal", category: "Ask the user", keywords: "input collect reply",
    defaults: { question: "", variable_name: "answer" },
    fields: [
      { key: "question", label: "Question", type: "textarea", rows: 3, maxLength: 1024, required: true, variables: true, placeholder: "What would you like to order?" },
      { key: "variable_name", label: "Save answer as", type: "variable_name", required: true, help: ASK_HELP },
    ],
  },
  ...([
    ["ask_name", "Ask Name", "Collect the customer's name", UserRound, "contact_name", "Please share your full name:", false],
    ["ask_phone", "Ask Phone", "Collect a phone number (checked)", Phone, "phone_number", "Please share your phone number:", true],
    ["ask_email", "Ask Email", "Collect an email address (checked)", AtSign, "email", "Please share your email address:", true],
    ["ask_date", "Ask Date", "Collect a date (checked)", CalendarDays, "date", "Please enter the date (DD/MM/YYYY):", true],
    ["ask_file", "Ask File", "Ask for a photo or document", Paperclip, "file", "Please upload a file:", true],
  ] as const).map(([type, label, description, icon, variable, prompt, validated]): NodeDef => ({
    type, label, description, icon, tone: "teal", category: "Ask the user",
    defaults: { question: "", variable_name: variable },
    fields: [
      { key: "question", label: "Question", type: "textarea", rows: 2, maxLength: 1024, variables: true, placeholder: prompt, help: "Leave empty to use the default question shown." },
      { key: "variable_name", label: "Save answer as", type: "variable_name", required: true, help: ASK_HELP },
      ...(validated ? VALIDATION_FIELDS : []),
    ],
    outputs: validated ? validationOutputs : undefined,
  })),
  {
    type: "ask_number", label: "Ask Number", description: "Collect a number (checked)",
    icon: Hash, tone: "teal", category: "Ask the user", keywords: "quantity amount",
    defaults: { question: "", variable_name: "quantity" },
    fields: [
      { key: "question", label: "Question", type: "textarea", rows: 2, maxLength: 1024, variables: true, placeholder: "Please enter a number:", help: "Leave empty to use the default question." },
      { key: "variable_name", label: "Save answer as", type: "variable_name", required: true, help: ASK_HELP },
      { key: "min", label: "Minimum (optional)", type: "number", showIf: (d) => d.validate !== "off" },
      { key: "max", label: "Maximum (optional)", type: "number", showIf: (d) => d.validate !== "off" },
      ...VALIDATION_FIELDS,
    ],
    outputs: validationOutputs,
  },

  /* ── Logic ────────────────────────────────────────────── */
  {
    type: "if_else", label: "Condition", description: "Branch with If / Else",
    icon: GitBranch, tone: "violet", category: "Logic", keywords: "if else branch compare check",
    defaults: { variable: "", operator: "equals", value: "" },
    fields: [
      { key: "variable", label: "If variable", type: "variable_name", required: true, placeholder: "answer", help: "Variable to check, e.g. answer or _button_choice." },
      { key: "operator", label: "Condition", type: "select", options: [
        { label: "equals", value: "equals" }, { label: "does not equal", value: "not_equals" },
        { label: "contains", value: "contains" }, { label: "starts with", value: "starts_with" },
        { label: "ends with", value: "ends_with" }, { label: "is greater than", value: "greater_than" },
        { label: "is less than", value: "less_than" }, { label: "is empty", value: "is_empty" },
        { label: "is not empty", value: "is_not_empty" },
      ] },
      { key: "value", label: "Value", type: "text", variables: true, placeholder: "yes",
        showIf: (d) => !["is_empty", "is_not_empty"].includes(str(d.operator)), help: "Text comparisons ignore upper/lower case." },
    ],
    outputs: () => [{ id: "true", label: "Yes", tone: "green" }, { id: "false", label: "No", tone: "rose" }],
  },
  {
    type: "delay", label: "Delay", description: "Pause up to 30 seconds",
    icon: Clock, tone: "amber", category: "Logic", keywords: "wait pause typing",
    defaults: { seconds: 3 },
    fields: [{ key: "seconds", label: "Seconds", type: "number", min: 1, max: 30, required: true, help: "Makes replies feel natural. WhatsApp replies must stay quick, so the maximum is 30 seconds." }],
  },
  {
    type: "wait_for_reply", label: "Wait for Reply", description: "Pause until the customer replies",
    icon: AlarmClock, tone: "amber", category: "Logic", keywords: "pause input",
    defaults: { variable_name: "reply" },
    fields: [{ key: "variable_name", label: "Save reply as (optional)", type: "variable_name", placeholder: "reply", help: "The reply is also always available as {{last_reply}}." }],
  },
  {
    type: "save_variable", label: "Set Variable", description: "Store a value for later steps",
    icon: Variable, tone: "violet", category: "Logic", keywords: "save store assign",
    defaults: { variable_name: "", value: "" },
    fields: [
      { key: "variable_name", label: "Variable name", type: "variable_name", required: true, placeholder: "city" },
      { key: "value", label: "Value", type: "text", variables: true, placeholder: "{{answer}}" },
    ],
  },
  {
    type: "go_to_flow", label: "Go To Flow", description: "Continue in another flow",
    icon: ArrowRightLeft, tone: "violet", category: "Logic", keywords: "jump redirect subflow",
    defaults: { target_flow: "" }, terminal: true,
    fields: [{ key: "target_flow", label: "Flow", type: "flow", required: true, help: "The customer continues from the start of the chosen flow." }],
  },
  {
    type: "switch", label: "Switch (Multi-path)", description: "One path per value",
    icon: Split, tone: "violet", category: "Logic", keywords: "case multiple branch route menu",
    defaults: { variable: "", cases_raw: "", match: "equals" },
    fields: [
      { key: "variable", label: "Check variable", type: "variable_name", required: true, placeholder: "_button_choice" },
      { key: "cases_raw", label: "Values", type: "keywords", required: true, placeholder: "Type a value and press Enter", help: "Each value gets its own path. Anything else goes to “Other”." },
      { key: "match", label: "Match", type: "select", options: [
        { label: "Value is exactly (ignores case)", value: "equals" },
        { label: "Value contains", value: "contains" },
      ] },
    ],
    outputs: (d) => [
      ...str(d.cases_raw).split(",").map((c) => c.trim()).filter(Boolean).slice(0, 10)
        .map((c, i) => ({ id: `case_${i + 1}`, label: c, tone: "violet" as Tone })),
      { id: "other", label: "Other", tone: "slate" },
    ],
  },
  {
    type: "business_hours", label: "Business Hours", description: "Branch on open / closed",
    icon: CalendarClock, tone: "violet", category: "Logic", keywords: "time office open closed timing schedule",
    defaults: { days_raw: "Mon, Tue, Wed, Thu, Fri, Sat", start_time: "09:00", end_time: "18:00", utc_offset: "+05:30" },
    fields: [
      { key: "days_raw", label: "Open days", type: "keywords", placeholder: "Mon, Tue…", help: "Use short day names: Mon Tue Wed Thu Fri Sat Sun." },
      { key: "start_time", label: "Opens at (24h)", type: "text", placeholder: "09:00" },
      { key: "end_time", label: "Closes at (24h)", type: "text", placeholder: "18:00" },
      { key: "utc_offset", label: "Time zone", type: "select", options: TIME_ZONES },
    ],
    outputs: () => [{ id: "open", label: "Open", tone: "green" }, { id: "closed", label: "Closed", tone: "rose" }],
  },
  {
    type: "random_split", label: "Random Split (A/B)", description: "Send people down path A or B",
    icon: Shuffle, tone: "violet", category: "Logic", keywords: "ab test experiment percent",
    defaults: { percent_a: 50 },
    fields: [{ key: "percent_a", label: "% that go to path A", type: "number", min: 1, max: 99, required: true, help: "The rest go to path B. The path is saved as {{_split}}." }],
    outputs: () => [{ id: "a", label: "Path A", tone: "violet" }, { id: "b", label: "Path B", tone: "sky" }],
  },
  {
    type: "calculate", label: "Calculate", description: "Math on numbers (price × qty…)",
    icon: Calculator, tone: "violet", category: "Logic", keywords: "math total price sum multiply discount",
    defaults: { left: "", operator: "*", right: "", variable_name: "total", decimals: 0 },
    fields: [
      { key: "left", label: "First number", type: "text", required: true, variables: true, placeholder: "{{quantity}}" },
      { key: "operator", label: "Operation", type: "select", options: [
        { label: "× multiply", value: "*" }, { label: "+ add", value: "+" }, { label: "− subtract", value: "-" },
        { label: "÷ divide", value: "/" }, { label: "% percent of (first × second / 100)", value: "%" },
      ] },
      { key: "right", label: "Second number", type: "text", required: true, variables: true, placeholder: "499" },
      { key: "variable_name", label: "Save result as", type: "variable_name", required: true, placeholder: "total" },
      { key: "decimals", label: "Decimal places", type: "number", min: 0, max: 6 },
    ],
    outputs: () => [{ id: "success", label: "Done", tone: "green" }, { id: "error", label: "Not a number", tone: "rose" }],
  },
  {
    type: "format_text", label: "Format Text", description: "Clean up or change text",
    icon: CaseSensitive, tone: "violet", category: "Logic", keywords: "uppercase lowercase trim digits clean",
    defaults: { text: "", operation: "capitalize", variable_name: "formatted" },
    fields: [
      { key: "text", label: "Text", type: "text", required: true, variables: true, placeholder: "{{contact_name}}" },
      { key: "operation", label: "Change to", type: "select", options: [
        { label: "Capitalize Each Word", value: "capitalize" }, { label: "UPPERCASE", value: "uppercase" },
        { label: "lowercase", value: "lowercase" }, { label: "Trim spaces", value: "trim" },
        { label: "Digits only", value: "digits_only" }, { label: "First word", value: "first_word" },
      ] },
      { key: "variable_name", label: "Save as", type: "variable_name", required: true },
    ],
  },
  {
    type: "get_datetime", label: "Date & Time", description: "Save the current date or time",
    icon: CalendarClock, tone: "violet", category: "Logic", keywords: "today now date time day",
    defaults: { format: "%d/%m/%Y %H:%M", utc_offset: "+05:30", variable_name: "current_datetime" },
    fields: [
      { key: "format", label: "Format", type: "select", options: [
        { label: "25/12/2026 14:30", value: "%d/%m/%Y %H:%M" }, { label: "25/12/2026", value: "%d/%m/%Y" },
        { label: "25 December 2026", value: "%d %B %Y" }, { label: "2026-12-25", value: "%Y-%m-%d" },
        { label: "14:30", value: "%H:%M" }, { label: "Day name (Friday)", value: "%A" },
      ] },
      { key: "utc_offset", label: "Time zone", type: "select", options: TIME_ZONES },
      { key: "variable_name", label: "Save as", type: "variable_name", required: true },
    ],
  },
  { type: "update_variable", label: "Update Variable", description: "Change a variable", icon: Variable, tone: "violet", category: "Logic", hidden: true,
    fields: [{ key: "variable_name", label: "Variable name", type: "variable_name" }, { key: "new_value", label: "New value", type: "text", variables: true }] },
  {
    type: "delete_variable", label: "Clear Variable", description: "Empty a saved variable",
    icon: Eraser, tone: "violet", category: "Logic", keywords: "reset remove",
    defaults: { variable_name: "" },
    fields: [{ key: "variable_name", label: "Variable name", type: "variable_name", required: true }],
  },

  /* ── Contacts & team ─────────────────────────────────── */
  {
    type: "update_contact", label: "Update Contact", description: "Save details to the contact",
    icon: UserCog, tone: "pink", category: "Contacts & team", keywords: "crm profile name email city",
    defaults: { name: "", email: "", city: "" },
    fields: [
      { key: "name", label: "Name", type: "text", variables: true, placeholder: "{{contact_name}}" },
      { key: "email", label: "Email", type: "text", variables: true, placeholder: "{{email}}" },
      { key: "city", label: "City", type: "text", variables: true, placeholder: "{{city}}" },
      { key: "status", label: "Lead stage", type: "select", options: [
        { label: "Don't change", value: "" }, { label: "New lead", value: "new" }, { label: "Contacted", value: "contacted" },
        { label: "Qualified", value: "qualified" }, { label: "Customer", value: "converted" }, { label: "Lost", value: "lost" },
      ] },
    ],
  },
  {
    type: "set_contact_attribute", label: "Save Custom Field", description: "Store any detail on the contact",
    icon: Database, tone: "pink", category: "Contacts & team", keywords: "attribute crm field budget product custom",
    defaults: { key: "", value: "" },
    fields: [
      { key: "key", label: "Field name", type: "variable_name", required: true, placeholder: "budget", help: "Shown on the contact's profile. Also available later as {{field name}}." },
      { key: "value", label: "Value", type: "text", variables: true, placeholder: "{{answer}}" },
    ],
  },
  {
    type: "subscription", label: "Opt-in / Opt-out", description: "Subscribe or unsubscribe the contact",
    icon: BellOff, tone: "pink", category: "Contacts & team", keywords: "stop unsubscribe marketing consent",
    defaults: { action: "opt_out" },
    fields: [{ key: "action", label: "Action", type: "select", options: [
      { label: "Opt out (stop campaigns)", value: "opt_out" }, { label: "Opt in (allow campaigns)", value: "opt_in" },
    ], help: "Opted-out contacts are skipped by campaigns." }],
  },
  {
    type: "add_tag", label: "Add Tag", description: "Tag the contact",
    icon: Tag, tone: "pink", category: "Contacts & team", keywords: "label segment",
    defaults: { tag_name: "" },
    fields: [{ key: "tag_name", label: "Tag", type: "text", required: true, variables: true, placeholder: "Interested" }],
  },
  {
    type: "remove_tag", label: "Remove Tag", description: "Remove a tag from the contact",
    icon: Tags, tone: "pink", category: "Contacts & team", keywords: "label untag",
    defaults: { tag_name: "" },
    fields: [{ key: "tag_name", label: "Tag", type: "text", required: true, variables: true, placeholder: "Interested" }],
  },
  {
    type: "create_contact", label: "Create Contact", description: "Add a new contact",
    icon: UserPlus, tone: "pink", category: "Contacts & team", keywords: "lead crm",
    defaults: { name: "", phone: "", email: "" },
    fields: [
      { key: "phone", label: "Phone", type: "text", required: true, variables: true, placeholder: "{{phone_number}}" },
      { key: "name", label: "Name", type: "text", variables: true, placeholder: "{{contact_name}}" },
      { key: "email", label: "Email", type: "text", variables: true, placeholder: "{{email}}" },
    ],
  },
  {
    type: "assign_agent", label: "Assign Agent", description: "Hand the chat to a team member",
    icon: UserRoundCheck, tone: "rose", category: "Contacts & team", keywords: "human handover support team",
    defaults: { strategy: "least_busy", agent_id: "" },
    fields: [
      { key: "strategy", label: "Assign to", type: "select", options: [
        { label: "Least busy agent (automatic)", value: "least_busy" },
        { label: "A specific agent", value: "specific" },
      ] },
      { key: "agent_id", label: "Agent", type: "agent", required: true, showIf: (d) => d.strategy === "specific" },
    ],
  },
  {
    type: "transfer_chat", label: "Talk to Human", description: "Stop the bot, hand over to the inbox",
    icon: Headphones, tone: "rose", category: "Contacts & team", keywords: "handover agent live",
    defaults: { team: "" },
    fields: [{ key: "team", label: "Note for the team (optional)", type: "text", placeholder: "Sales" }],
  },
  {
    type: "update_conversation", label: "Update Chat", description: "Set priority or close the chat",
    icon: Inbox, tone: "rose", category: "Contacts & team", keywords: "priority resolve close urgent inbox",
    defaults: { priority: "", status: "" },
    fields: [
      { key: "priority", label: "Priority", type: "select", options: [
        { label: "Don't change", value: "" }, { label: "Urgent", value: "urgent" }, { label: "High", value: "high" },
        { label: "Medium", value: "medium" }, { label: "Low", value: "low" }, { label: "No priority", value: "none" },
      ] },
      { key: "status", label: "Status", type: "select", options: [
        { label: "Keep open", value: "" }, { label: "Close (resolve) the chat", value: "resolved" },
      ] },
    ],
  },
  {
    type: "add_note", label: "Internal Note", description: "Add a note only your team sees",
    icon: StickyNote, tone: "rose", category: "Contacts & team", keywords: "comment team inbox summary",
    defaults: { note: "" },
    fields: [{ key: "note", label: "Note", type: "textarea", rows: 4, required: true, variables: true, placeholder: "New lead: {{contact_name}}, budget {{budget}}" }],
  },
  { type: "create_ticket", label: "Create Ticket", description: "Legacy", icon: ListChecks, tone: "rose", category: "Contacts & team", hidden: true,
    fields: [{ key: "subject", label: "Subject", type: "text" }] },

  /* ── Integrations ─────────────────────────────────────── */
  {
    type: "api_request", label: "API Request", description: "Call an external API / webhook",
    icon: Globe, tone: "sky", category: "Integrations", keywords: "http webhook rest integration zapier",
    defaults: { method: "GET", url: "", body: "", save_response_variable: "api_response" },
    fields: [
      { key: "method", label: "Method", type: "select", options: ["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({ label: m, value: m })) },
      { key: "url", label: "URL", type: "text", required: true, variables: true, placeholder: "https://api.example.com/orders/{{order_id}}" },
      { key: "body", label: "JSON body", type: "textarea", rows: 4, variables: true, placeholder: '{"phone": "{{phone_number}}"}', showIf: (d) => !["GET", "DELETE"].includes(str(d.method || "GET")) },
      { key: "save_response_variable", label: "Save response as", type: "variable_name", placeholder: "api_response" },
    ],
    outputs: () => [{ id: "success", label: "Success", tone: "green" }, { id: "error", label: "Failed", tone: "rose" }],
  },
  {
    type: "find_record", label: "Find Contact", description: "Look up a contact by phone or email",
    icon: Search, tone: "sky", category: "Integrations", keywords: "lookup search crm database",
    defaults: { table: "contacts", conditions: '{"phone": "{{phone_number}}"}' },
    fields: [
      { key: "conditions", label: "Match on (JSON)", type: "textarea", rows: 3, variables: true, required: true, placeholder: '{"phone": "{{phone_number}}"}',
        help: "Keys: phone, email or name. Found contacts are available as {{_record_name}}, {{_record_email}}, {{_record_phone}}." },
    ],
    outputs: () => [{ id: "found", label: "Found", tone: "green" }, { id: "not_found", label: "Not found", tone: "amber" }],
  },
  {
    type: "notify_email", label: "Email Alert", description: "Email your team (e.g. new lead)",
    icon: Mail, tone: "sky", category: "Integrations", keywords: "notify alert email team lead",
    defaults: { to: "", subject: "New WhatsApp lead: {{contact_name}}", body: "Name: {{contact_name}}\nPhone: {{contact_phone}}" },
    fields: [
      { key: "to", label: "Send to", type: "text", required: true, placeholder: "sales@yourcompany.com", help: "Up to 5 emails, separated by commas. Needs SMTP settings on the server." },
      { key: "subject", label: "Subject", type: "text", maxLength: 200, variables: true },
      { key: "body", label: "Message", type: "textarea", rows: 5, variables: true },
    ],
  },
  { type: "create_record", label: "Create Record", description: "Legacy", icon: Repeat, tone: "sky", category: "Integrations", hidden: true,
    fields: [{ key: "data", label: "Data (JSON)", type: "textarea" }] },
  { type: "create_payment_link", label: "Payment Link", description: "Legacy — not connected to a payment gateway", icon: Hash, tone: "sky", category: "Integrations", hidden: true,
    fields: [{ key: "amount", label: "Amount", type: "number" }] },

  /* ── Finish ───────────────────────────────────────────── */
  {
    type: "end_flow", label: "End Flow", description: "Finish the conversation",
    icon: Flag, tone: "green", category: "Finish", terminal: true, keywords: "stop finish complete",
    defaults: { completion_message: "" },
    fields: [{ key: "completion_message", label: "Closing message (optional)", type: "textarea", rows: 3, maxLength: 4096, variables: true, placeholder: "Thank you! Have a great day." }],
  },
  { type: "stop_flow", label: "Stop Flow", description: "Stop immediately", icon: CircleStop, tone: "slate", category: "Finish", terminal: true, hidden: true, fields: [] },
];

export const NODE_MAP: Record<string, NodeDef> = Object.fromEntries(NODE_DEFS.map((d) => [d.type, d]));

const UNKNOWN: NodeDef = {
  type: "unknown", label: "Unknown step", description: "Not supported", icon: CircleStop, tone: "slate",
  category: "Logic", hidden: true, fields: [],
};
export const getDef = (type?: string | null): NodeDef => (type && NODE_MAP[type]) || UNKNOWN;

export function outputsOf(type: string | undefined, data: NodeData): OutputDef[] {
  const def = getDef(type);
  if (def.terminal) return [];
  return def.outputs ? def.outputs(data) : [DEFAULT_OUTPUT];
}

/* ── Previews shown on the canvas card ───────────────────────────── */
export interface Preview { bubble?: string; line?: string; chips?: string[]; muted?: boolean }

export function previewOf(type: string | undefined, d: NodeData): Preview {
  const s = (k: string) => str(d[k]).trim();
  switch (type) {
    case "keyword_trigger": {
      const kws = s("keywords_raw").split(",").map((k) => k.trim()).filter(Boolean);
      return kws.length ? { chips: kws.slice(0, 6), line: `Message ${s("match_type") === "exact" ? "is" : s("match_type") === "starts_with" ? "starts with" : "contains"}` } : { line: "Add a keyword to start this flow", muted: true };
    }
    case "new_message_trigger": return { line: "Runs on every new incoming message" };
    case "send_text": return s("message") ? { bubble: s("message") } : { line: "Write your message…", muted: true };
    case "send_buttons": return { bubble: s("message") || "Write your message…", muted: !s("message") };
    case "send_list": {
      const rows = (Array.isArray(d.sections) ? (d.sections as { rows?: { title?: string }[] }[]) : []).flatMap((x) => x.rows || []).map((r) => str(r.title)).filter(Boolean);
      return { bubble: s("title") || "Set a header…", chips: rows.slice(0, 5), muted: !s("title") };
    }
    case "send_image": case "send_video": case "send_audio": case "send_document": {
      const url = s("image_url") || s("video_url") || s("audio_url") || s("file_url");
      return url ? { line: s("caption") || s("file_name") || url.replace(/^https?:\/\//, "") } : { line: "Add a public file URL", muted: true };
    }
    case "send_template": return s("template_name") ? { line: `Template: ${s("template_name")}` } : { line: "Choose a template name", muted: true };
    case "ask_question": case "ask_name": case "ask_phone": case "ask_email": case "ask_number": case "ask_date": case "ask_file": {
      const def = getDef(type);
      const fallback = def.fields[0]?.placeholder || "";
      return { bubble: s("question") || fallback, line: s("variable_name") ? `Saves to {{${s("variable_name")}}}` : undefined };
    }
    case "if_else": {
      if (!s("variable")) return { line: "Set a condition…", muted: true };
      const op = getDef("if_else").fields[1].options?.find((o) => o.value === (s("operator") || "equals"))?.label || "equals";
      return { line: `If {{${s("variable").replace(/[{}]/g, "")}}} ${op}${["is_empty", "is_not_empty"].includes(s("operator")) ? "" : ` “${s("value")}”`}` };
    }
    case "delay": {
      const secs = Number(d.seconds || 0) + Number(d.minutes || 0) * 60 + Number(d.hours || 0) * 3600;
      return secs ? { line: `Wait ${Math.min(secs, 30)} second${secs === 1 ? "" : "s"}` } : { line: "Set the delay", muted: true };
    }
    case "wait_for_reply": return { line: "Pauses until the customer replies" };
    case "save_variable": return s("variable_name") ? { line: `{{${s("variable_name")}}} = ${s("value") || "“”"}` } : { line: "Set a variable", muted: true };
    case "go_to_flow": return s("target_flow") ? { line: str(d.target_flow_name) || "Continues in another flow" } : { line: "Choose a flow", muted: true };
    case "update_contact": {
      const parts = ["name", "email", "city"].filter((k) => s(k)).map((k) => `${k}: ${s(k)}`);
      return parts.length ? { line: parts.join(" · ") } : { line: "Choose fields to update", muted: true };
    }
    case "add_tag": case "remove_tag": return s("tag_name") ? { chips: [s("tag_name")] } : { line: "Choose a tag", muted: true };
    case "create_contact": return s("phone") ? { line: `${s("name") || "New contact"} · ${s("phone")}` } : { line: "Set a phone number", muted: true };
    case "assign_agent": return { line: s("strategy") === "specific" ? (str(d.agent_name) || "Specific agent") : "Least busy agent" };
    case "transfer_chat": return { line: s("team") ? `Hand over to ${s("team")}` : "Bot stops — a person replies from the Inbox" };
    case "api_request": return s("url") ? { line: `${s("method") || "GET"} ${s("url").replace(/^https?:\/\//, "")}` } : { line: "Set the URL", muted: true };
    case "find_record": return { line: s("conditions") || "Set match fields", muted: !s("conditions") };
    case "end_flow": return s("completion_message") ? { bubble: s("completion_message") } : { line: "Flow ends here" };
    case "send_cta_url": return s("message") ? { bubble: s("message"), chips: s("button_text") ? [`🔗 ${s("button_text")}`] : undefined } : { line: "Write your message…", muted: true };
    case "send_location": return s("latitude") && s("longitude") ? { line: `📍 ${s("name") || `${s("latitude")}, ${s("longitude")}`}` } : { line: "Set the location", muted: true };
    case "switch": return s("variable") ? { line: `Check {{${s("variable").replace(/[{}]/g, "")}}}` } : { line: "Choose a variable", muted: true };
    case "business_hours": return { line: `${s("days_raw") || "Mon–Sat"} · ${s("start_time") || "09:00"}–${s("end_time") || "18:00"}` };
    case "random_split": return { line: `${Number(d.percent_a || 50)}% → A · ${100 - Number(d.percent_a || 50)}% → B` };
    case "calculate": return s("left") && s("right") ? { line: `{{${s("variable_name") || "result"}}} = ${s("left")} ${s("operator") || "*"} ${s("right")}` } : { line: "Set the numbers", muted: true };
    case "format_text": return s("text") ? { line: `{{${s("variable_name") || "formatted"}}} ← ${s("operation") || "capitalize"}(${s("text")})` } : { line: "Choose the text", muted: true };
    case "get_datetime": return { line: `Saves to {{${s("variable_name") || "current_datetime"}}}` };
    case "delete_variable": return s("variable_name") ? { line: `Clears {{${s("variable_name")}}}` } : { line: "Choose a variable", muted: true };
    case "set_contact_attribute": return s("key") ? { line: `${s("key")} = ${s("value") || "“”"}` } : { line: "Set a field name", muted: true };
    case "subscription": return { line: s("action") === "opt_in" ? "Opt the contact in" : "Opt the contact out" };
    case "update_conversation": {
      const parts = [s("priority") && `Priority: ${s("priority")}`, s("status") === "resolved" && "Close the chat"].filter(Boolean) as string[];
      return parts.length ? { line: parts.join(" · ") } : { line: "Choose what to change", muted: true };
    }
    case "add_note": return s("note") ? { line: s("note") } : { line: "Write a note…", muted: true };
    case "notify_email": return s("to") ? { line: `Email → ${s("to")}` } : { line: "Add an email address", muted: true };
    default: {
      const def = getDef(type);
      const first = def.fields[0];
      return first && s(first.key) ? { line: s(first.key) } : { line: def.description, muted: true };
    }
  }
}

/* ── Validation ──────────────────────────────────────────────────── */
export function nodeIssues(type: string | undefined, d: NodeData): string[] {
  const def = getDef(type);
  const issues: string[] = [];
  if (def.type === "unknown") return ["This step type is not supported. Delete it."];
  for (const f of def.fields) {
    if (!f.required || (f.showIf && !f.showIf(d))) continue;
    const v = d[f.key];
    if (v == null || (typeof v === "string" && !v.trim())) issues.push(`${f.label} is required`);
  }
  if (type === "send_buttons" && ![1, 2, 3].some((i) => str(d[`button_${i}`]).trim())) issues.push("Add at least one button");
  if (type === "send_list") {
    const rows = (Array.isArray(d.sections) ? (d.sections as { rows?: { title?: string }[] }[]) : []).flatMap((x) => x.rows || []);
    if (!rows.some((r) => str(r.title).trim())) issues.push("Add at least one option");
  }
  if (type === "find_record" && str(d.conditions).trim()) {
    try { JSON.parse(str(d.conditions).replace(/\{\{[^}]+\}\}/g, "x")); } catch { issues.push("Match fields must be valid JSON"); }
  }
  if (type === "send_cta_url" && str(d.url).trim() && !/^https?:\/\//i.test(str(d.url).trim()) && !str(d.url).startsWith("{{")) issues.push("Website link must start with https://");
  if (type === "send_location") {
    const lat = Number(d.latitude), lng = Number(d.longitude);
    if (str(d.latitude).trim() && (Number.isNaN(lat) || lat < -90 || lat > 90)) issues.push("Latitude must be between -90 and 90");
    if (str(d.longitude).trim() && (Number.isNaN(lng) || lng < -180 || lng > 180)) issues.push("Longitude must be between -180 and 180");
  }
  if (type === "business_hours") {
    for (const k of ["start_time", "end_time"]) if (str(d[k]).trim() && !/^\d{1,2}:\d{2}$/.test(str(d[k]).trim())) issues.push("Times must look like 09:00");
  }
  if (type === "notify_email" && str(d.to).trim() && !str(d.to).split(",").every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.trim()))) issues.push("Check the email addresses");
  if (type === "api_request" && str(d.url).trim() && !/^https?:\/\//i.test(str(d.url).trim()) && !str(d.url).startsWith("{{")) issues.push("URL must start with https://");
  return issues;
}
