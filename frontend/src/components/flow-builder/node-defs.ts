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
  AlarmClock, ArrowRightLeft, AtSign, Braces, CalendarDays, CircleStop,
  Clock, FileText, Film, Flag, GitBranch, Globe, Hash, Headphones,
  Image as ImageIcon, LayoutList, ListChecks, MessageCircleQuestion,
  MessageSquareText, MousePointerClick, Paperclip, Phone, Repeat,
  Search, Tag, Tags, UserCog, UserPlus, UserRound, UserRoundCheck,
  Variable, Webhook, Zap, type LucideIcon,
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

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

const ASK_HELP = "The customer's reply is saved in this variable — use it later as {{name}}.";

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
      { key: "sections", label: "Options", type: "list_rows", help: "The choice is saved as {{_list_choice}} — branch on it with a Condition." },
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
    ["ask_name", "Ask Name", "Collect the customer's name", UserRound, "contact_name", "Please share your full name:"],
    ["ask_phone", "Ask Phone", "Collect a phone number", Phone, "phone_number", "Please share your phone number:"],
    ["ask_email", "Ask Email", "Collect an email address", AtSign, "email", "Please share your email address:"],
    ["ask_date", "Ask Date", "Collect a date", CalendarDays, "date", "Please enter the date (DD/MM/YYYY):"],
    ["ask_file", "Ask File", "Ask the customer to send a file", Paperclip, "file", "Please upload a file:"],
  ] as const).map(([type, label, description, icon, variable, prompt]): NodeDef => ({
    type, label, description, icon, tone: "teal", category: "Ask the user",
    defaults: { question: "", variable_name: variable },
    fields: [
      { key: "question", label: "Question", type: "textarea", rows: 2, maxLength: 1024, variables: true, placeholder: prompt, help: "Leave empty to use the default question shown." },
      { key: "variable_name", label: "Save answer as", type: "variable_name", required: true, help: ASK_HELP },
    ],
  })),
  {
    type: "ask_number", label: "Ask Number", description: "Collect a number",
    icon: Hash, tone: "teal", category: "Ask the user", keywords: "quantity amount",
    defaults: { question: "", variable_name: "quantity" },
    fields: [
      { key: "question", label: "Question", type: "textarea", rows: 2, maxLength: 1024, variables: true, placeholder: "Please enter a number:", help: "Leave empty to use the default question." },
      { key: "variable_name", label: "Save answer as", type: "variable_name", required: true, help: ASK_HELP },
    ],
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
    defaults: {}, fields: [],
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
  { type: "switch", label: "Switch", description: "Legacy multi-branch", icon: GitBranch, tone: "violet", category: "Logic", hidden: true,
    fields: [{ key: "variable", label: "Variable", type: "variable_name" }] },
  { type: "update_variable", label: "Update Variable", description: "Change a variable", icon: Variable, tone: "violet", category: "Logic", hidden: true,
    fields: [{ key: "variable_name", label: "Variable name", type: "variable_name" }, { key: "new_value", label: "New value", type: "text", variables: true }] },
  { type: "delete_variable", label: "Clear Variable", description: "Remove a variable", icon: Braces, tone: "violet", category: "Logic", hidden: true,
    fields: [{ key: "variable_name", label: "Variable name", type: "variable_name" }] },

  /* ── Contacts & team ─────────────────────────────────── */
  {
    type: "update_contact", label: "Update Contact", description: "Save details to the contact",
    icon: UserCog, tone: "pink", category: "Contacts & team", keywords: "crm profile name email city",
    defaults: { name: "", email: "", city: "" },
    fields: [
      { key: "name", label: "Name", type: "text", variables: true, placeholder: "{{contact_name}}" },
      { key: "email", label: "Email", type: "text", variables: true, placeholder: "{{email}}" },
      { key: "city", label: "City", type: "text", variables: true, placeholder: "{{city}}" },
    ],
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

export const DEFAULT_OUTPUT: OutputDef = { id: "default", label: "Next", tone: "slate" };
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
  if (type === "api_request" && str(d.url).trim() && !/^https?:\/\//i.test(str(d.url).trim()) && !str(d.url).startsWith("{{")) issues.push("URL must start with https://");
  return issues;
}
