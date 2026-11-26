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
  /** 'upi' is the retired manual-UPI option; older orders still carry it. */
  payment_method: 'cod' | 'upi' | 'razorpay';
  payment_status?: 'pending' | 'paid' | 'failed' | 'refunded';
  // ---- Phase 10 (supabase/sql/phase-10/001_razorpay_payments.sql); written only by the razorpay_* RPCs ----
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  paid_at?: string | null;
  /** Phase 10/004: 'test' | 'live' for online orders (a test-mode payment is not real money). */
  payment_mode?: 'test' | 'live' | null;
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
  // 'cancelled' added for Phase 6 (see the "Phase 6 types" section at the end of this file for why this one
  // line, unlike everything else Phase 6 adds, is an in-place edit rather than a merged declaration).
  status?: 'received' | 'diagnosing' | 'awaiting-approval' | 'in-service' | 'ready' | 'delivered' | 'denied' | 'cancelled';
  created_at?: string;
}

// ---- Phase 6 types ----
// Phase 6 (docs/orchestration/phase-04-06-07-contract.md): service status machine, estimates, cancel/reschedule.
//
// `ServiceRequest.status`'s existing literal union (above) needed `'cancelled'` added in place -- that one-line
// edit is a deliberate, flagged deviation from "do not edit existing types": TypeScript's declaration merging
// requires a property redeclared across merged `interface` blocks to have an IDENTICAL type, so a second,
// non-overlapping `status` member here would be a compile error, not a widening. Every other addition below
// (new fields, new types) uses declaration merging / new exports only, touching no other existing line.

/** New ServiceRequest fields, merged with the Phase 2 declaration above by TypeScript's interface merging (same
 * interface name, disjoint field names -- this works without editing the original declaration). */
export interface ServiceRequest {
  /** Set once, by `admin_set_service_status` / `customer_cancel_service`, when the request is cancelled. */
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  /** Set by `customer_decide_estimate` on approval: the server's total for the approved estimate. */
  approved_estimate_total?: number | null;
}

/** A row of `service_status_history` (see docs/orchestration/phase-04-06-07-contract.md, "Phase 6"). Read-only from the client. */
export interface ServiceStatusHistory {
  id: string;
  service_request_id: string;
  kind: 'status' | 'estimate' | 'schedule';
  from_value: string | null;
  to_value: string;
  actor_role: 'admin' | 'customer' | 'system';
  actor_id: string | null;
  note: string | null;
  created_at: string;
}

/** One line item of a `service_estimates.items` jsonb array. */
export interface ServiceEstimateItem {
  description: string;
  amount: number;
}

/** A row of `service_estimates`. Read-only from the client -- written exclusively by `admin_create_estimate` /
 * `customer_decide_estimate`. */
export interface ServiceEstimate {
  id: string;
  service_request_id: string;
  version: number;
  items: ServiceEstimateItem[];
  total: number;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'superseded';
  created_by: string | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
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

// ---- Phase 4 types ----
// See docs/orchestration/phase-04-06-07-contract.md "Phase 4". `stock_movements` is
// read-only from the client (admin SELECT only, no client write policy at all); stock is
// only ever changed by calling the `admin_adjust_stock` RPC (ProductsManagement.tsx),
// never by writing this table or `db_products.stock_quantity`/`variant_stock` directly.

/** A row of `stock_movements`, the append-only inventory ledger. SELECT is admin-only. */
export interface StockMovement {
  id: string;
  product_id: string;
  variant_key: string | null;
  delta: number;
  reason: 'opening' | 'receipt' | 'sale' | 'cancel_release' | 'return' | 'adjustment' | 'damage' | 'correction';
  order_id: string | null;
  note: string | null;
  actor_role: 'admin' | 'customer' | 'guest' | 'system';
  actor_id: string | null;
  created_at: string;
}

/** The `jsonb` shape `admin_adjust_stock()` returns. */
export interface AdminAdjustStockResult {
  product_id: string;
  stock_quantity: number;
  variant_stock: Record<string, number>;
  stock_status: string;
}

// ---- Phase 5 types ----
// See docs/orchestration/phase-05-contract.md. `notification_outbox` and `app_settings` are
// read-only from the client's point of view: every write goes through the SECURITY DEFINER
// RPCs (`admin_retry_notification`, `admin_set_setting`) or the Phase 5 triggers themselves
// (never a direct `.insert()`/`.update()`). `notification_outbox` is admin SELECT-only;
// `app_settings` is admin SELECT (and, per the contract, admin UPDATE - see
// supabase/sql/phase-05/README.md "Assumptions" for why `admin_set_setting()` is still the
// only path this codebase's own admin UI actually uses).

/** Every event the outbox triggers write (001_outbox.sql + 004_notification_events_v2.sql). */
export type NotificationEvent =
  | 'order_placed'
  | 'order_status'
  | 'service_booked'
  | 'service_status'
  | 'estimate_ready'
  | 'estimate_decided'
  | 'service_rescheduled'
  | 'enquiry_received'
  | 'product_query_received'
  | 'query_reply'
  | 'review_reply'
  | 'payment_received'
  | 'payment_refunded'
  | 'payment_refund_required'
  | 'welcome';

/** Why a row was skipped (phase-05/004, widened by phase-11/001). NULL on rows written before phase-05/004, which were
 * only ever skipped for a missing email. */
export type NotificationSkipReason =
  | 'no_recipient'
  | 'invalid_recipient'
  | 'throttled'
  | 'blocked_recipient'
  | 'guest_recipient_limit'
  | 'guest_phone_limit'
  | 'guest_source_limit'
  | 'guest_global_limit'
  | 'guest_subject_suppressed';

/** A row of `notification_outbox`. SELECT is admin-only. */
export interface NotificationOutboxRow {
  id: string;
  event: NotificationEvent;
  /** NULL means there was no email on file for this audience (the row is skipped). */
  recipient: string | null;
  audience: 'customer' | 'store' | null;
  /** The order, service request, enquiry, product query or review this notification is about. */
  subject_ref: string | null;
  payload: Record<string, unknown>;
  dedupe_key: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
  /** Set by 004 for skipped rows. Optional because rows read from a database without 004 lack the column. */
  skip_reason?: NotificationSkipReason | null;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  provider_id: string | null;
  created_at: string;
  sent_at: string | null;
  /** email-delivery/004: 'test' = delivered to the owner's TEST inbox only (the recipient did NOT get it). */
  sent_mode?: 'test' | 'production' | null;
  /** email-delivery/001: latest Resend delivery event for this row. */
  delivery_status?: string | null;
  /** phase-11/001: true when a client request triggered this email to an untrusted (guest) recipient and it was
   * counted against the guest limits. */
  guest_limited?: boolean;
}

/** A row of notification_outbox_hold (email-delivery/003): never claimed until the owner releases it. */
export interface NotificationHoldRow {
  outbox_id: string;
  reason: string;
  held_at: string;
}

/** The keys `admin_set_setting()` accepts (004 adds the last two). */
export type AppSettingKey = 'store_notify_email' | 'store_name' | 'customer_email_hourly_limit' | 'notification_retention_days';

/** A row of `app_settings`. Admin SELECT only; written only through `admin_set_setting()`. */
export interface AppSetting {
  key: AppSettingKey | string;
  value: string;
  updated_at: string;
}

// ---- Phase 8 types (Slices B and C: event registrations, accounting export) ----
// See docs/orchestration/phase-08-contract.md. `event_registrations` is read-only from the client (own rows or
// admin); writes go through register_for_event / cancel_event_registration. admin_accounting_export is read-only.

/** A row of `event_registrations`. SELECT is your own row, or admin. */
export interface EventRegistration {
  id: string;
  event_id: string;
  user_id: string;
  status: 'registered' | 'cancelled';
  created_at: string;
  updated_at: string;
}

/** The `jsonb` shape `register_for_event()` / `cancel_event_registration()` return. */
export interface EventRegistrationResult {
  event_id: string;
  status: 'registered' | 'cancelled';
}

/** A row of `admin_event_registrations(p_event_id)`. */
export interface AdminEventRegistrationRow {
  registration_id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
  status: 'registered' | 'cancelled';
  registered_at: string;
}

/** A row of `admin_accounting_export(p_from, p_to)`. Columns that don't apply to a given `kind`
 * are `null` (see supabase/sql/phase-08/README.md "Assumptions and deviations"). */
export interface AccountingExportRow {
  kind: 'order_line' | 'service';
  doc_number: string;
  doc_date: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string;
  payment_method: string | null;
  payment_status: string | null;
  item_name: string;
  variant: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  doc_total: number;
}

/** The participant shape the admin events screen renders (same as the RPC row; ORCH alias at integration). */
export type EventRegistrationParticipant = AdminEventRegistrationRow;


