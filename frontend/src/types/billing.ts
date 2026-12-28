export interface SubscriptionResponse {
  id: string;
  plan: string;
  billing_cycle: string;
  status: string;
  monthly_message_quota: number | null;
  contact_limit: number | null;
  seats: number;
  whatsapp_number_limit: number | null;
  ai_chatbot_enabled: boolean;
  addons: Record<string, number | boolean>;
  base_price_paise: number;
  gst_percent: number;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_used: boolean;
}

export interface InvoiceResponse {
  id: string;
  number: string;
  subtotal: number;
  gst_amount: number;
  amount: number;
  currency: string;
  status: string;
  line_items: { description?: string; amount_paise?: number }[];
  paid_at: string | null;
  created_at: string;
}

/** GET /billing/plans (public catalogue, same numbers the invoices use). */
export type BillingCycle = "monthly" | "quarterly" | "yearly";
export interface PublicPlanPrice {
  billing_cycle: BillingCycle;
  months: number;
  discount_percent: number;
  per_month_paise: number;
  total_paise: number;
}
export interface PublicPlan {
  plan: string;
  label: string;
  is_custom: boolean;
  trial_days: number | null;
  messages: number | null;
  contacts: number | null;
  seats: number | null;
  whatsapp_numbers: number | null;
  ai_chatbot: boolean;
  prices: PublicPlanPrice[];
}
export interface PublicPricingResponse {
  currency: string;
  gst_percent: number;
  plans: PublicPlan[];
  addons: { key: string; monthly_paise: number }[];
}

export interface UsageResponse {
  messages_used_this_period: number;
  messages_quota: number | null;
  seats_used: number;
  seats_quota: number;
}

export interface ApiKeyResponse {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface CreateApiKeyResponse {
  id: string;
  name: string;
  api_key: string;
  created_at: string;
}

export interface NotificationPreferences {
  email_new_message: boolean;
  email_campaign_complete: boolean;
  email_template_status: boolean;
  email_weekly_summary: boolean;
  push_new_message: boolean;
}

export interface AgentResponse {
  member_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  is_online: boolean;
  last_seen_at: string | null;
  open_conversations_assigned: number;
}
