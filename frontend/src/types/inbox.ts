export interface TagBrief {
  id: string;
  name: string;
  color: string | null;
}

export interface ContactBrief {
  id: string;
  name: string | null;
  phone: string;
  email?: string | null;
  status?: string | null;
  opted_in?: boolean;
  is_blocked?: boolean;
  tags?: TagBrief[];
}

export type Priority = "none" | "low" | "medium" | "high" | "urgent";

export interface ConversationResponse {
  id: string;
  contact: ContactBrief;
  whatsapp_account_id?: string | null;
  status: string;
  handling: string;
  unread_count: number;
  last_message_at: string | null;
  last_message_preview: string | null;
  session_expires_at: string | null;
  assigned_agent_id: string | null;
  created_at: string;
  priority?: Priority;
  is_starred?: boolean;
  is_archived?: boolean;
  snoozed_until?: string | null;
  snooze_note?: string | null;
  last_inbound_at?: string | null;
  last_outbound_at?: string | null;
  first_response_at?: string | null;
  resolved_at?: string | null;
  resolved_by_id?: string | null;
  closing_note?: string | null;
  resolution_category?: string | null;
  collaborator_ids?: string[];
}

export interface MessageResponse {
  id: string;
  conversation_id?: string | null;
  wamid: string | null;
  direction: string;
  message_type: string;
  content: string | null;
  media_url: string | null;
  media_mime_type?: string | null;
  payload?: Record<string, unknown>;
  status: string;
  error_code?: string | null;
  error_message?: string | null;
  sent_by_id: string | null;
  replied_to_wamid?: string | null;
  client_message_id?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  created_at: string;
}

export interface ConversationListResponse {
  items: ConversationResponse[];
  total: number;
  page: number;
  page_size: number;
}

export interface MessageListResponse {
  items: MessageResponse[];
  total: number;
  has_more?: boolean;
}

export interface ConversationEvent {
  id: string;
  actor_id: string | null;
  event_type: string;
  data: Record<string, unknown>;
  created_at: string;
}

export interface InboxAgent {
  member_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  is_online: boolean;
  open_conversations_assigned: number;
}

export interface QuickReply {
  shortcut: string;
  text: string;
}

export interface InboxSettings {
  auto_assign: "off" | "round_robin" | "least_busy";
  only_online: boolean;
  sla_first_response_minutes: number;
  resolution_categories: string[];
  quick_replies: QuickReply[];
}

export interface InboxFilters {
  q?: string;
  agent?: string; // "" any | "unassigned" | user id
  priority?: string;
  tag_id?: string;
  lifecycle?: string;
  handling?: string;
  date_from?: string;
  date_to?: string;
  sort?: "recent" | "oldest" | "waiting" | "priority";
}

export interface SavedView {
  id: string;
  name: string;
  filters: InboxFilters & { view?: string };
}

export interface AgentStat {
  user_id: string;
  full_name: string;
  is_online: boolean;
  open_assigned: number;
  resolved: number;
  replies: number;
  avg_first_response_seconds: number | null;
}

export interface InboxStats {
  days: number;
  total_conversations: number;
  open_conversations: number;
  unassigned_conversations: number;
  unreplied_conversations: number;
  overdue_conversations: number;
  resolved_conversations: number;
  avg_first_response_seconds: number | null;
  avg_resolution_seconds: number | null;
  sla_target_minutes: number;
  sla_compliance_percent: number | null;
  bot_resolved_percent: number | null;
  agents: AgentStat[];
}

export interface AiInsights {
  summary: string;
  sentiment: string;
  intent: string;
  lead_score: number;
  lead_stage: string;
  key_points: string[];
  next_action: string;
}
