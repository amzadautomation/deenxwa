export interface WhatsAppAccountResponse {
  id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_business_name: string | null;
  quality_rating: string | null;
  messaging_limit_tier?: string | null;
  status: string;
  status_reason?: string | null;
  status_updated_at?: string | null;
  webhook_subscribed: boolean;
  connected_at: string | null;
  created_at: string;
  coexistence?: boolean;
  coexistence_sync?: {
    contacts?: string;
    history?: string;
    history_progress?: number;
    imported_messages?: number;
    imported_contacts?: number;
    requested_at?: string;
    contacts_error?: string;
    history_error?: string;
  };
}
