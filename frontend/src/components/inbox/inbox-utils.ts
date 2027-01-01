import {
  Archive,
  Ban,
  Bot,
  CheckCircle2,
  Clock,
  Hand,
  Inbox,
  type LucideIcon,
  MailOpen,
  MessageSquareReply,
  Star,
  User,
  UserX,
} from "lucide-react";
import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isYesterday } from "date-fns";

import type { ConversationEvent, ConversationResponse, InboxAgent, Priority } from "@/types/inbox";

export interface ViewDef {
  id: string;
  label: string;
  icon: LucideIcon;
  hint: string;
}

/** Inbox views (backend: conversation_repository.VIEWS). */
export const VIEWS: ViewDef[] = [
  { id: "all", label: "All open", icon: Inbox, hint: "Every open conversation" },
  { id: "mine", label: "Mine", icon: User, hint: "Assigned to me or where I collaborate" },
  { id: "unassigned", label: "Unassigned", icon: UserX, hint: "Open and nobody owns it yet" },
  { id: "requested", label: "Needs a human", icon: Hand, hint: "The bot handed these over to a person" },
  { id: "unread", label: "Unread", icon: MailOpen, hint: "Customer messages nobody has opened" },
  { id: "unreplied", label: "Unreplied", icon: MessageSquareReply, hint: "The customer is waiting for a reply" },
  { id: "bot", label: "Bot handling", icon: Bot, hint: "Automations / AI are replying" },
  { id: "snoozed", label: "Snoozed", icon: Clock, hint: "Hidden until the snooze time or the customer replies" },
  { id: "starred", label: "Starred", icon: Star, hint: "Marked as important" },
  { id: "closed", label: "Closed", icon: CheckCircle2, hint: "Resolved conversations" },
  { id: "archived", label: "Archived", icon: Archive, hint: "Archived conversations" },
  { id: "blocked", label: "Spam / blocked", icon: Ban, hint: "Conversations with blocked contacts" },
];

export const PRIORITIES: { id: Priority; label: string; dot: string; text: string }[] = [
  { id: "urgent", label: "Urgent", dot: "bg-red-500", text: "text-red-600" },
  { id: "high", label: "High", dot: "bg-orange-500", text: "text-orange-600" },
  { id: "medium", label: "Medium", dot: "bg-amber-400", text: "text-amber-600" },
  { id: "low", label: "Low", dot: "bg-sky-400", text: "text-sky-600" },
  { id: "none", label: "No priority", dot: "bg-slate-300", text: "text-slate-500" },
];

export const LIFECYCLE = [
  { id: "new", label: "New lead" },
  { id: "contacted", label: "Contacted" },
  { id: "qualified", label: "Qualified" },
  { id: "converted", label: "Customer" },
  { id: "lost", label: "Lost" },
];

export function priorityMeta(p?: string | null) {
  return PRIORITIES.find((x) => x.id === p) ?? PRIORITIES[PRIORITIES.length - 1];
}

const AVATAR_COLORS = [
  "bg-emerald-100 text-emerald-700",
  "bg-teal-100 text-teal-700",
  "bg-sky-100 text-sky-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-800",
  "bg-rose-100 text-rose-700",
  "bg-lime-100 text-lime-800",
  "bg-cyan-100 text-cyan-700",
];

export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function initials(name?: string | null, phone?: string): string {
  const n = (name || "").trim();
  if (!n) return (phone || "?").replace(/\D/g, "").slice(-2) || "?";
  const parts = n.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function displayName(c: { name: string | null; phone: string }): string {
  return c.name?.trim() || formatPhone(c.phone);
}

export function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length < 6) return phone; // not a phone number (e.g. a mistyped value) — show as-is
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return phone.startsWith("+") ? phone : `+${d}`;
}

export function listTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isToday(d)) return format(d, "HH:mm");
  if (isYesterday(d)) return "Yesterday";
  if (differenceInCalendarDays(new Date(), d) < 7) return format(d, "EEE");
  return format(d, "dd/MM/yy");
}

export function dayLabel(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  return format(d, "EEEE, d MMMM yyyy");
}

export function shortDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Customer waiting for a reply → minutes waiting (null = not waiting). */
export function waitingMinutes(c: ConversationResponse): number | null {
  if (c.status !== "open" || !c.last_inbound_at) return null;
  if (c.last_outbound_at && c.last_outbound_at >= c.last_inbound_at) return null;
  return Math.max(0, (Date.now() - new Date(c.last_inbound_at).getTime()) / 60000);
}

export function windowState(c: ConversationResponse): { open: boolean; label: string } {
  const now = Date.now();
  const candidates = [c.session_expires_at, c.last_inbound_at ? new Date(new Date(c.last_inbound_at).getTime() + 24 * 3600e3).toISOString() : null]
    .filter(Boolean)
    .map((x) => new Date(x as string).getTime());
  const exp = candidates.length ? Math.max(...candidates) : 0;
  if (exp > now) {
    const mins = Math.round((exp - now) / 60000);
    return { open: true, label: mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m left` : `${mins}m left` };
  }
  return { open: false, label: "Closed" };
}

export function relative(iso: string): string {
  return formatDistanceToNowStrict(new Date(iso), { addSuffix: true });
}

export function agentName(agents: InboxAgent[], id: string | null | undefined, meId?: string): string {
  if (!id) return "Unassigned";
  if (id === meId) return "You";
  return agents.find((a) => a.user_id === id)?.full_name ?? "Former member";
}

/** Human sentence for a timeline event. */
export function describeEvent(e: ConversationEvent, agents: InboxAgent[], meId?: string): string {
  const who = e.actor_id ? agentName(agents, e.actor_id, meId) : "System";
  const d = e.data as Record<string, string | string[] | undefined>;
  const reason = d.reason as string | undefined;
  switch (e.event_type) {
    case "assigned":
      if (reason === "round_robin" || reason === "least_busy")
        return `Auto-assigned to ${agentName(agents, d.to as string, meId)} (${reason === "round_robin" ? "round-robin" : "least busy"})`;
      if (reason === "replied") return `${agentName(agents, d.to as string, meId)} took the conversation by replying`;
      return `${who} assigned to ${agentName(agents, d.to as string, meId)}`;
    case "unassigned":
      return `${who} removed the assignee`;
    case "resolved":
      return `${who} closed the conversation${d.category ? ` · ${d.category}` : ""}`;
    case "reopened":
      return reason === "reply" ? `${who} reopened by replying` : `${who} reopened the conversation`;
    case "priority":
      return `${who} set priority to ${priorityMeta(d.to as string).label}`;
    case "snoozed":
      return `${who} snoozed until ${format(new Date(d.until as string), "d MMM, HH:mm")}`;
    case "unsnoozed":
      return reason === "customer_replied" ? "Woke up — the customer replied" : `${who} cancelled the snooze`;
    case "archived":
      return `${who} archived the conversation`;
    case "unarchived":
      return `${who} moved it back to the inbox`;
    case "handling":
      if (reason === "phone_reply") return "Replied from the phone (WhatsApp Business App) — bot paused";
      return d.to === "bot" ? `${who} handed the chat back to the bot` : d.to === "requested" ? "Bot requested a human" : `${who} took over from the bot`;
    case "collaborators":
      return `${who} updated collaborators`;
    default:
      return `${who}: ${e.event_type}`;
  }
}

export function newClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID().replace(/-/g, "");
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export const EMOJIS =
  "😀 😁 😂 🤣 😊 😍 😘 😎 🤩 🙂 😉 😇 🤗 🤔 😅 😢 😭 😡 😴 🤝 👍 👎 👏 🙏 💪 👌 ✌️ 🤞 👋 🙌 ❤️ 🧡 💛 💚 💙 💜 🖤 💯 ✅ ❌ ⚠️ ⭐ 🔥 🎉 🎁 🛒 💰 💳 📦 🚚 📍 📞 📧 📅 ⏰ 📝 📄 📷 🎥 🔗 ✨ 🌟 🙋 💬 🏠 🍽️ ☕ 🎂 🌹 🌙 ☀️ 🕌 🚗 ✈️ 🏨 🏖️ 📈 💡 🔒".split(" ");

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "✅"];

export const LANGUAGES = ["English", "Hindi", "Hinglish", "Urdu", "Arabic", "Bengali", "Marathi", "Gujarati", "Tamil", "Telugu", "Spanish", "French"];
