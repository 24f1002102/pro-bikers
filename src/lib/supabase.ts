import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabase = createClient(supabaseUrl || '', supabaseAnonKey || '');

export interface Enquiry {
  id?: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  created_at?: string;
  status?: string;
}

export interface DbProduct {
  id?: string;
  name: string;
  brand: string;
  category: string;
  type: 'bike' | 'apparel' | 'accessory' | 'component';
  price: number;
  original_price?: number;
  description?: string;
  images: string[];
  specifications: Record<string, string>;
  stock_quantity: number;
  stock_status: 'In Stock' | 'Arriving Soon' | 'Available on Order' | 'Out of Stock' | 'Limited Stock' | '1 left' | '2 left' | '3 left' | string;
  tag?: string;
  size?: string;
  color?: string;
  is_active?: boolean;
  on_sale?: boolean;
  variant_stock?: Record<string, number>;
  created_at?: string;
}

export interface Sale {
  id?: string;
  title: string;
  description?: string;
  discount_percentage?: number;
  banner_image?: string;
  valid_from?: string;
  valid_until?: string;
  is_active: boolean;
  created_at?: string;
}

export interface OrderItem {
  id?: number;
  product_id?: string;
  name: string;
  brand: string;
  image: string;
  color: string;
  size: string;
  variant_key?: string | null;
  quantity: number;
  price?: number;
  line_total?: number;
}

export interface Profile {
  id: string;
  email?: string;
  full_name?: string;
  created_at?: string;
}

/**
 * The 10 canonical statuses (Phase 3's 7 plus Phase 7's `ready_for_pickup`, `delivery_failed` and `returned` —
 * see docs/orchestration/phase-04-06-07-contract.md "Phase 7"), plus the legacy strings a row may still carry
 * before the migration in `supabase/sql/phase-03/` is applied. Always read through `normalizeOrderStatus`
 * (src/lib/orderStatus.ts) rather than comparing against this union directly, so legacy rows display correctly
 * either way.
 */
export type OrderStatusValue =
  | 'placed'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'out_for_delivery'
  | 'ready_for_pickup' // Phase 7
  | 'delivery_failed' // Phase 7
  | 'delivered'
  | 'cancelled'
  | 'returned' // Phase 7
  | 'order placed'
  | 'ready for dispatch'
  | 'out for delivery'
  | 'to_be_delivered';

/** A row of `order_status_history` (see docs/orchestration/phase-03-contract.md). Read-only from the client. */
export interface OrderStatusHistory {
  id: string;
  order_id: string;
  kind: 'status' | 'payment';
  from_value: string | null;
  to_value: string;
  actor_role: 'admin' | 'customer' | 'guest' | 'system';
  actor_id: string | null;
  note: string | null;
  created_at: string;
}

export interface Order {
  id?: string;
  user_id?: string;
  order_number?: string;
  customer_name: string;
  customer_email?: string;
  customer_phone: string;
  delivery_address: string;
  items: OrderItem[];
  total_amount: number;
  subtotal?: number;
  payment_method: 'cod' | 'upi';
  payment_status?: 'pending' | 'paid' | 'failed' | 'refunded';
  order_status?: OrderStatusValue;
  /** Set once, by `admin_set_order_status` / `customer_cancel_order`, when the order is cancelled. */
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  /** Set once stock has been released back for this order (cancellation or return; never written by the client). */
  stock_released_at?: string | null;
  idempotency_key?: string;
  created_at?: string;
  updated_at?: string;
  // ---- Phase 7 fields (docs/orchestration/phase-04-06-07-contract.md "Phase 7") ----
  /** The choice made at checkout. Defaults to 'delivery' server-side for every pre-Phase-7 row. */
  delivery_preference?: 'delivery' | 'pickup';
  /** Set by `admin_set_dispatch`; null until the admin has recorded how the order will move. */
  delivery_method?: 'courier' | 'store_delivery' | 'pickup' | null;
  courier_name?: string | null;
  tracking_number?: string | null;
  /** Always starts with `https://` when set (enforced by a column CHECK and by `admin_set_dispatch`). */
  tracking_url?: string | null;
  delivery_person?: string | null;
  /** Set once, the first time the order enters `shipped` or `out_for_delivery`. */
  dispatched_at?: string | null;
  /** Set once, when the order first enters `delivered`. */
  delivered_at?: string | null;
  delivery_note?: string | null;
  /** Incremented by `admin_set_order_status` each time the order moves into `delivery_failed`. */
  delivery_attempts?: number;
}

// ---- Phase 7 types ----

/** The payload shape `admin_set_dispatch`'s `p_details` expects (see the contract's Phase 7 SQL section). */
export interface DispatchDetails {
  method: 'courier' | 'store_delivery' | 'pickup';
  courier_name?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  delivery_person?: string | null;
  note?: string | null;
}

export interface ProductReview {
  id?: string;
  product_id: string;
  product_name: string;
  customer_name: string;
  customer_email: string;
  rating: number;
  review_text: string;
  admin_reply?: string;
  replied_at?: string;
  created_at?: string;
}

export interface ProductQuery {
  id?: string;
  product_id: string;
  product_name: string;
  customer_name: string;
  customer_email: string;
  query_message: string;
  admin_reply?: string;
  replied_at?: string;
  status?: 'pending' | 'replied';
  created_at?: string;
}

export interface ServiceRequest {
  id?: string;
  user_id?: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  package_id: string;
  package_name: string;
  service_date: string;
  scheduled_date?: string;
  service_time_slot: string;
  priority_booking: boolean;
  pickup_delivery: boolean;
  total_price: number;
  reference?: string;
  idempotency_key?: string;
  bike_brand?: string;
  bike_model?: string;
  problem_description: string;
  bike_photos?: string[];
  invoice_url?: string;
  status?: 'received' | 'diagnosing' | 'awaiting-approval' | 'in-service' | 'ready' | 'delivered' | 'denied';
  created_at?: string;
}

export interface CommunityEvent {
  id?: string;
  name: string;
  description: string;
  banner_image: string;
  faqs: string;
  register_details: string;
  rules: string;
  event_count?: string;
  date_range?: string;
  location?: string;
  reward?: string;
  created_at?: string;
}


