export type UserRole = 'admin' | 'seller' | 'buyer';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export type MembershipTier = 'bronze' | 'silver' | 'gold';
export type ProductStatus = 'suspended' | 'active' | 'draft' | 'out_of_stock' | 'archived' | 'inactive' | 'sold_out' | 'unpublished';
export type ProductCondition =
  | 'New'
  | 'CPO'
  | '14 Day'
  | 'A Grade'
  | 'B Grade'
  | 'C Grade'
  | 'Untested'
  | 'Ber'
  | 'Other'
  | 'new'
  | 'used'
  | 'refurbished'
  | 'worn_out'
  | string;
export type WtbStatus = 'open' | 'fulfilled' | 'closed' | 'expired';
export type QuoteStatus = 'pending' | 'submitted' | 'accepted' | 'rejected' | 'expired' | 'withdrawn';
export type NotificationType = 'niche_alert' | 'barcode_match';
export type QueueStatus = 'pending' | 'sent' | 'failed';
export type SubscriptionStatus = 'active' | 'past_due' | 'canceled' | 'expired' | 'free';

export type TierConfig = {
  maxActiveProducts: number;
  maxMonthlyQuotes: number;
  csvUpload: boolean;
  hotListings: boolean;
  contactUnlocks: number;
};

export const TIER_LIMITS: Record<MembershipTier, TierConfig> = {
  bronze: {
    maxActiveProducts: 15,
    maxMonthlyQuotes: 10,
    csvUpload: false,
    hotListings: false,
    contactUnlocks: 2,
  },
  silver: {
    maxActiveProducts: 50,
    maxMonthlyQuotes: 25,
    csvUpload: false,
    hotListings: false,
    contactUnlocks: 20,
  },
  gold: {
    maxActiveProducts: Infinity,
    maxMonthlyQuotes: 50,
    csvUpload: true,
    hotListings: true,
    contactUnlocks: Infinity,
  },
};

export type Company = {
  id: string;
  user_id?: string | null;
  name: string;
  company_name?: string;
  company_number?: string | null;
  vat_number?: string | null;
  contact_name?: string;
  email?: string;
  contact_email?: string;
  phone?: string | null;
  role: UserRole;
  membership_tier: MembershipTier;
  tier?: MembershipTier;
  approval_status?: ApprovalStatus;
  rejection_reason?: string | null;
  categories: string[];
  niches?: string[];
  website?: string | null;
  address?: string | null;
  country?: string | null;
  unlocks_used?: number;
  created_at: string;
  updated_at?: string;
  last_login_at?: string | null;
  last_active_at?: string | null;
  last_inactivity_reminder_at?: string | null;
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  created_at?: string;
};

export type Product = {
  id: string;
  company_id: string;
  category_id?: string | null;
  category_slug: string;
  title: string;
  brand?: string | null;
  condition?: ProductCondition | string | null;
  ean_upc?: string | null;
  description?: string | null;
  barcode_or_sku?: string | null;
  unit_price: number;
  quantity_available: number;
  moq: number;
  status: ProductStatus;
  is_hot: boolean;
  images?: string[];
  image_urls?: string[] | null;
  created_at: string;
  updated_at?: string;
  activated_at?: string;
  expires_at?: string;
  unpublished_at?: string;
  company?: Company;
};

export type ProductInquiry = {
  id: string;
  product_id: string;
  seller_company_id: string;
  buyer_company_id?: string | null;
  buyer_company?: string | null;
  buyer_name: string;
  buyer_email: string;
  buyer_phone?: string | null;
  target_quantity?: number | null;
  requested_quantity?: number | null;
  offered_price?: number | null;
  target_price?: number | null;
  message: string;
  status?: string | null;
  created_at: string;
  product?: Product;
  seller_company?: Company;
};

export type WtbRequest = {
  id: string;
  buyer_company_id?: string | null;
  buyer_user_id?: string | null;
  buyer_company?: string | null;
  buyer_name: string;
  buyer_email: string;
  buyer_phone?: string | null;
  product_name: string;
  category_id?: string | null;
  category_slug: string;
  target_quantity: number;
  target_price: number;
  pricing_type?: 'fixed' | 'neg' | 'poa';
  delivery_deadline?: string | null;
  barcode_or_sku?: string | null;
  notes?: string | null;
  status: WtbStatus;
  created_at: string;
  updated_at?: string;
  last_login_at?: string | null;
  last_active_at?: string | null;
  last_inactivity_reminder_at?: string | null;
};

export type Quotation = {
  id: string;
  wtb_request_id: string;
  seller_company_id: string;
  offered_unit_price?: number;
  available_quantity?: number;
  unit_price?: number;
  total_price?: number | null;
  quantity_offered?: number;
  lead_time_days?: number | null;
  notes?: string | null;
  status: QuoteStatus;
  created_at: string;
  wtb_request?: WtbRequest;
  seller_company?: Company;
};

export type AdminRecord = {
  id: string;
  user_id?: string | null;
  email: string;
  notes?: string | null;
  role: 'super_admin' | 'staff' | string;
  full_name?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  job_title?: string | null;
  permissions: string[];
  status: 'invited' | 'active' | 'suspended' | string;
  invite_token_hash?: string | null;
  invite_expires_at?: string | null;
  invited_by?: string | null;
  invited_at?: string | null;
  onboarded_at?: string | null;
  created_at: string;
  updated_at?: string;
};

export type ContactUnlockRecord = {
  id: string;
  company_id: string;
  unlocked_by?: string | null;
  target_id: string;
  target_type: 'match' | 'inquiry' | 'product' | 'wtb' | 'lead';
  created_at: string;
};

export type WtbNotificationQueue = {
  id: string;
  wtb_request_id: string;
  seller_company_id: string;
  notification_type: NotificationType;
  status: QueueStatus;
  sent_at?: string | null;
  error_message?: string | null;
  created_at: string;
  wtb_request?: WtbRequest;
  seller_company?: Company;
};

export type Payment = {
  id: string;
  company_id: string | null;
  subscription_id?: string | null;
  company_name: string;
  contact_email: string;
  plan_or_service: string;
  amount_gbp: number;
  payment_method: string;
  wise_reference?: string | null;
  transaction_id?: string | null;
  status: 'Completed' | 'Pending Verification' | 'Failed' | 'Refunded';
  invoice_number: string;
  notes?: string | null;
  recorded_by?: string | null;
  created_at: string;
  completed_at?: string | null;
  updated_at?: string;
};

export type Subscription = {
  id: string;
  company_id: string;
  tier: 'silver' | 'gold';
  status: SubscriptionStatus;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  canceled_at?: string | null;
  retry_count: number;
  last_retry_at?: string | null;
  next_retry_at?: string | null;
  last_failure_reason?: string | null;
  payment_method: string;
  gateway_customer_id?: string | null;
  gateway_subscription_id?: string | null;
  created_at: string;
  updated_at: string;
  company?: Company;
};

export type Database = {
  public: {
    Tables: {
      companies: {
        Row: Company;
        Insert: Partial<Company> & Record<string, unknown>;
        Update: Partial<Company> & Record<string, unknown>;
        Relationships: [];
      };
      categories: {
        Row: Category;
        Insert: Partial<Category> & Pick<Category, 'name' | 'slug'>;
        Update: Partial<Category>;
        Relationships: [];
      };
      products: {
        Row: Product;
        Insert: Partial<Product> &
          Pick<
            Product,
            'company_id' | 'title' | 'unit_price' | 'quantity_available' | 'moq'
          >;
        Update: Partial<Product>;
        Relationships: [];
      };
      product_inquiries: {
        Row: ProductInquiry;
        Insert: Partial<ProductInquiry> & Record<string, unknown>;
        Update: Partial<ProductInquiry> & Record<string, unknown>;
        Relationships: [];
      };
      wtb_requests: {
        Row: WtbRequest;
        Insert: Partial<WtbRequest> &
          Pick<
            WtbRequest,
            'buyer_name' | 'buyer_email' | 'product_name' | 'target_quantity' | 'target_price'
          >;
        Update: Partial<WtbRequest>;
        Relationships: [];
      };
      quotations: {
        Row: Quotation;
        Insert: Partial<Quotation> &
          Pick<Quotation, 'wtb_request_id' | 'seller_company_id'> &
          ({ offered_unit_price: number; available_quantity: number } | { unit_price: number; quantity_offered: number });
        Update: Partial<Quotation>;
        Relationships: [];
      };
      wtb_notifications_queue: {
        Row: WtbNotificationQueue;
        Insert: Partial<WtbNotificationQueue> &
          Pick<WtbNotificationQueue, 'wtb_request_id' | 'seller_company_id' | 'notification_type'>;
        Update: Partial<WtbNotificationQueue>;
        Relationships: [];
      };
      customer_queries: {
        Row: {
          id: string;
          name: string;
          company: string;
          email: string;
          phone: string | null;
          topic: string;
          message: string;
          status: 'new' | 'replied';
          reply_text: string | null;
          replied_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          company: string;
          email: string;
          phone?: string | null;
          topic?: string;
          message: string;
          status?: 'new' | 'replied';
          reply_text?: string | null;
          replied_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          company?: string;
          email?: string;
          phone?: string | null;
          topic?: string;
          message?: string;
          status?: 'new' | 'replied';
          reply_text?: string | null;
          replied_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: Payment;
        Insert: Omit<Payment, 'created_at' | 'updated_at'> & {
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Payment>;
        Relationships: [];
      };
      subscriptions: {
        Row: Subscription;
        Insert: Omit<Subscription, 'id' | 'created_at' | 'updated_at'> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Subscription>;
        Relationships: [];
      };
      admins: {
        Row: AdminRecord;
        Insert: Partial<AdminRecord> & Pick<AdminRecord, 'email'>;
        Update: Partial<AdminRecord>;
        Relationships: [];
      };
      contact_unlocks: {
        Row: ContactUnlockRecord;
        Insert: Omit<ContactUnlockRecord, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<ContactUnlockRecord>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      replace_inquiry_transcript: {
        Args: { p_id: string; p_expected: string; p_message: string }
        Returns: boolean
      }
      fn_get_seller_monthly_quote_usage: {
        Args: {
          p_company_id: string;
        };
        Returns: number;
      };
      delete_account_atomic: {
        Args: {
          p_company_ids?: string[];
          p_user_ids?: string[];
          p_emails?: string[];
        };
        Returns: Record<string, unknown>;
      };
      unlock_contact_atomic: {
        Args: {
          p_company_id: string;
          p_user_id: string;
          p_target_id: string;
          p_target_type: 'match' | 'inquiry' | 'product' | 'wtb' | 'lead';
        };
        Returns: Record<string, unknown>;
      };
    };
  };
};
