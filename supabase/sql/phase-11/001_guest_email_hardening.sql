-- ============================================================
-- Phase 11 - 001: GUEST EMAIL HARDENING (E-G1, residual relay; sibling of P9-01)
-- ============================================================
-- STATUS: PROPOSED (sprint 2026-11-26, S2). NOT applied anywhere. Only the owner applies it, after ORCH review.
--
-- Requires (apply order): the full live chain - phase-02..09 (incl. phase-09/002 _notify_enqueue v2 and
-- phase-09/001 normalize_phone/auth_confirmed_email), email-delivery/001-006, phase-10/001-004.
-- Then this file, then phase-11/002_release_review_payments.sql.
--
-- Problem (E-G1). create_service_request() is callable by anon with ANY customer_email, and the service_booked
-- trigger sent that address an email carrying the submitter's own customer_name. The same shape exists for guest
-- orders (create_order, anon): order_placed carried customer_name and the item size/colour strings the submitter
-- typed. The only limit was phase-09's GLOBAL 30/h cap on guest email, which also let one attacker use up the cap and
-- starve every legitimate guest. Owner decision OD-1: keep guest booking, no account needed; guest emails carry
-- fixed, trusted content only, with recipient validation, rate limiting and abuse prevention.
--
-- What this file does (every customer email goes through _notify_enqueue, so the rule is enforced in ONE place and
-- also covers the S1-owned notify_online_payment_fn without redefining it):
--   1. TRUST. A customer email is "trusted" only when its recipient is the CONFIRMED email of the account that owns
--      the subject (order / service request owner, the welcome user itself, or - for an enquiry ack - the signed-in
--      confirmed submitter, which phase-09/002 already requires). Everything else (guest bookings and orders, a
--      signed-in user who typed somebody else's address, product-question / review replies, which have no owner) is
--      UNTRUSTED.
--   2. FIXED CONTENT. An untrusted email's payload is rebuilt from a per-event allowlist of server-derived values
--      (store name, order number / booking reference, package name re-read from service_packages, date, slot label,
--      price, status, product names from db_products, admin-authored replies/estimates/tracking). customer_name,
--      bike_brand/model, problem_description, notes, size/colour, the original question/review text and anything
--      else the submitter typed never reaches the payload. It is stamped content_policy = 'fixed'; a trusted payload
--      is stamped 'full'. send-notifications/templates.ts renders any customer row that is not 'full' with the same
--      allowlist (defence in depth) and a neutral greeting.
--   3. RECIPIENT VALIDATION. Stricter syntax (no empty labels / leading, trailing or double dots, local part <= 64,
--      total <= 254) for every audience. Untrusted recipients that are role/system mailboxes (postmaster, abuse,
--      noreply, ...) or on app_settings.blocked_email_domains (disposable domains) are skipped: 'blocked_recipient'.
--   4. ABUSE LIMITS, applied only to untrusted emails triggered by a client request (anon or a non-admin signed-in
--      user - i.e. the requests an attacker controls). Admin actions, cron jobs and service_role (payments) are not
--      limited here, so an attacker can never block the store's own updates to a guest. In this order:
--        - per recipient:   app_settings.guest_email_recipient_daily_limit (default 3 / 24 h) -> 'guest_recipient_limit'
--        - per phone:       guest_email_phone_daily_limit (default 3 / 24 h; normalised phone of the order/booking,
--                           stored only as an md5)                                             -> 'guest_phone_limit'
--        - per source:      guest_email_source_hourly_limit (default 5 / h; client IP from the PostgREST request
--                           header cf-connecting-ip ONLY, which Cloudflare overwrites; x-forwarded-for / x-real-ip
--                           are client-controllable and ignored; no usable header -> layer inactive; IPv6 is
--                           grouped by /48; stored only as an md5)                              -> 'guest_source_limit'
--        - global backstop: the existing guest_email_hourly_limit (default 30 / h)               -> 'guest_global_limit'
--      Skipped rows never count toward any limit, and the per-source limit is checked BEFORE the global one, so a
--      single source contributes at most 5 rows/hour to the global window: one attacker can no longer fill it.
--      A CLIENT- or SYSTEM-triggered (cron expiry; N1) follow-up about a subject whose first guest email was skipped as
--      blocked_recipient or by the per-recipient / phone / source limit is also skipped ('guest_subject_suppressed').
--      Never because of the global cap, and never for admin-triggered or service_role payment emails (status changes,
--      payments, refunds): those always go out, with fixed content when the recipient is untrusted
--      (F2/F3/F4, S1 adversarial review). Admins can retry any guest-limit skip (phase-11/002).
--      Claiming (claim_guest_orders v2 below stamps claimed_at) never makes a guest subject trusted (F1).
--   5. The BOOKING / ORDER ITSELF ALWAYS SUCCEEDS. Nothing here raises: email checks only change the outbox row's
--      status. The STORE copy (_notify_store, unchanged) keeps the full details and goes only to store_notify_email.
--      The phase-09 store cap (store_email_hourly_limit) is now counted separately for anonymous inbound messages
--      (enquiry_received, product_query_received) and for transactional copies, so flooding the contact or product
--      question forms cannot suppress the store copy of a real booking/order.
--   6. One guest confirmation per booking/order: the existing UNIQUE dedupe keys ('service_booked:<id>:customer',
--      'order_placed:<id>:customer'), unchanged.
--
-- Settings (owner-managed in the SQL editor; admin_set_setting is deliberately not widened): seeded below with
-- ON CONFLICT DO NOTHING, so a value the owner already set is kept.
--
-- Data impact: adds 3 nullable/defaulted columns + 3 partial indexes to notification_outbox, one nullable column
-- claimed_at to orders and to service_requests (no existing row written), widens the skip_reason
-- CHECK (superset - every existing row still passes), seeds 4 app_settings keys. CREATE OR REPLACEs _notify_enqueue
-- and claim_guest_orders (same signature and grants) and adds 9 internal helpers (no client grants). Existing outbox rows - including the 7 held rows in
-- notification_outbox_hold - are NOT read, changed, released or sent by this file.
-- The constraint swap takes a brief ACCESS EXCLUSIVE lock on notification_outbox (milliseconds on this table size).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, DROP/ADD CONSTRAINT, ON CONFLICT DO NOTHING,
-- CREATE OR REPLACE FUNCTION, REVOKE. Safe to run twice.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Columns, indexes, skip reasons, settings
-- ------------------------------------------------------------
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS guest_limited boolean NOT NULL DEFAULT false;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS guest_phone_hash text;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS guest_source_hash text;

-- F1 (S1 adversarial review): when a guest order / booking is claimed by an account (claim_guest_orders, run on
-- every sign-in), the stamp records that the account did NOT place it, so claiming never confers email trust.
-- Neither column is guarded by orders_guard_payment_columns_fn (phase-10/005, S1), which checks named payment
-- columns only.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

CREATE INDEX IF NOT EXISTS notification_outbox_guest_created_idx
  ON notification_outbox (created_at) WHERE guest_limited;
CREATE INDEX IF NOT EXISTS notification_outbox_guest_phone_idx
  ON notification_outbox (guest_phone_hash, created_at) WHERE guest_limited;
CREATE INDEX IF NOT EXISTS notification_outbox_guest_source_idx
  ON notification_outbox (guest_source_hash, created_at) WHERE guest_limited;

ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_skip_reason_check;
ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_skip_reason_check
  CHECK (skip_reason IS NULL OR skip_reason IN (
    'no_recipient', 'invalid_recipient', 'throttled',
    'blocked_recipient', 'guest_recipient_limit', 'guest_phone_limit', 'guest_source_limit', 'guest_global_limit',
    'guest_subject_suppressed'
  ));

INSERT INTO app_settings (key, value) VALUES
  ('guest_email_recipient_daily_limit', '3'),
  ('guest_email_phone_daily_limit', '3'),
  ('guest_email_source_hourly_limit', '5'),
  ('blocked_email_domains',
   'mailinator.com,guerrillamail.com,guerrillamail.net,sharklasers.com,10minutemail.com,yopmail.com,tempmail.com,temp-mail.org,trashmail.com,getnada.com,dispostable.com,maildrop.cc,throwawaymail.com,fakeinbox.com')
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------
-- 2. Internal helpers (granted to nobody; called only from SECURITY DEFINER code)
-- ------------------------------------------------------------

-- Strict address syntax. Pure: no table access.
CREATE OR REPLACE FUNCTION _notification_email_valid(p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT coalesce(
    length(p_email) BETWEEN 6 AND 254
    AND length(split_part(p_email, '@', 1)) BETWEEN 1 AND 64
    AND p_email ~ '^[A-Za-z0-9_%+-]+(\.[A-Za-z0-9_%+-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$',
    false);
$$;
REVOKE EXECUTE ON FUNCTION _notification_email_valid(text) FROM PUBLIC, anon, authenticated;

-- Role/system mailboxes and blocked (disposable) domains, including their subdomains.
CREATE OR REPLACE FUNCTION _notification_recipient_blocked(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH a AS (
    SELECT lower(split_part(p_email, '@', 1)) AS local_part, lower(split_part(p_email, '@', 2)) AS domain
  )
  SELECT a.local_part IN ('postmaster', 'abuse', 'mailer-daemon', 'hostmaster', 'noreply', 'no-reply',
                          'donotreply', 'do-not-reply', 'root', 'nobody', 'devnull')
      OR EXISTS (
        SELECT 1
        FROM unnest(string_to_array(lower(coalesce((SELECT value FROM app_settings WHERE key = 'blocked_email_domains'), '')), ',')) AS d(x)
        WHERE btrim(d.x) <> '' AND (a.domain = btrim(d.x) OR a.domain LIKE '%.' || btrim(d.x))
      )
  FROM a;
$$;
REVOKE EXECUTE ON FUNCTION _notification_recipient_blocked(text) FROM PUBLIC, anon, authenticated;

-- The account that PLACED a notification's subject, or NULL (guest subject, a guest subject later claimed by an
-- account, or an event with no owner). A claimed subject (claimed_at set by claim_guest_orders v2 below) has no
-- trusted owner: its customer_name / items were typed by whoever placed it as a guest, possibly an attacker who
-- used the victim's address (F1). Subjects claimed before this file was applied have no stamp and keep their owner.
CREATE OR REPLACE FUNCTION _notification_subject_owner(p_event text, p_subject_ref uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_subject_ref IS NULL THEN NULL
    WHEN p_event = 'welcome' THEN p_subject_ref
    WHEN p_event IN ('order_placed', 'order_status', 'payment_received', 'payment_refunded')
      THEN (SELECT o.user_id FROM orders o WHERE o.id = p_subject_ref AND o.claimed_at IS NULL)
    WHEN p_event IN ('service_booked', 'service_status', 'service_rescheduled', 'estimate_ready')
      THEN (SELECT r.user_id FROM service_requests r WHERE r.id = p_subject_ref AND r.claimed_at IS NULL)
    ELSE NULL
  END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_subject_owner(text, uuid) FROM PUBLIC, anon, authenticated;

-- TRUE only when the recipient is the confirmed email of the subject's owner (or, for an enquiry ack, of the
-- signed-in confirmed submitter - phase-09/002 only enqueues that ack in exactly that case).
CREATE OR REPLACE FUNCTION _notification_recipient_trusted(p_event text, p_subject_ref uuid, p_recipient text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner uuid;
BEGIN
  IF p_recipient IS NULL THEN
    RETURN false;
  END IF;
  v_owner := _notification_subject_owner(p_event, p_subject_ref);
  IF v_owner IS NOT NULL THEN
    RETURN EXISTS (
      SELECT 1 FROM auth.users u
      WHERE u.id = v_owner AND u.email_confirmed_at IS NOT NULL AND lower(u.email) = lower(p_recipient)
    );
  END IF;
  IF p_event = 'enquiry_received' THEN
    RETURN lower(coalesce(auth_confirmed_email(), '')) = lower(p_recipient);
  END IF;
  RETURN false;
END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_recipient_trusted(text, uuid, text) FROM PUBLIC, anon, authenticated;

-- The fixed-content payload for an untrusted recipient: an allowlist of server-derived keys per event, with the
-- values that could have been typed by the submitter re-read from trusted tables (store name, package name, product
-- name) or reduced (order items keep only name/quantity/line_total; name comes from db_products via create_order).
CREATE OR REPLACE FUNCTION _notification_fixed_payload(p_event text, p_subject_ref uuid, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_keys text[];
  v_out jsonb;
  v_name text;
BEGIN
  v_keys := CASE
    WHEN p_event = 'order_placed' THEN
      ARRAY['order_number', 'placed_at', 'payment_method', 'delivery_preference', 'delivery_method', 'total_amount', 'has_account']
    WHEN p_event = 'order_status' THEN
      ARRAY['order_number', 'new_status', 'payment_method', 'delivery_method', 'total_amount', 'courier_name',
            'tracking_number', 'tracking_url', 'has_account']
    WHEN p_event = 'payment_received' THEN
      ARRAY['order_number', 'total_amount', 'payment_method', 'razorpay_payment_id', 'paid_at', 'payment_mode',
            'order_cancelled', 'has_account']
    WHEN p_event = 'payment_refunded' THEN
      ARRAY['order_number', 'total_amount', 'razorpay_payment_id', 'payment_mode', 'has_account']
    WHEN p_event IN ('service_booked', 'service_status', 'service_rescheduled') THEN
      ARRAY['reference', 'service_date', 'service_time_slot', 'service_time_label', 'total_price', 'new_status', 'has_account']
    WHEN p_event = 'estimate_ready' THEN
      -- items / total / note are written by the admin (admin_create_estimate), not by the submitter.
      ARRAY['reference', 'service_date', 'service_time_slot', 'service_time_label', 'estimate_id', 'items', 'total',
            'note', 'has_account']
    WHEN p_event IN ('query_reply', 'review_reply') THEN
      ARRAY['reply_message'] -- the admin's reply; the original question/review text is NOT echoed
    WHEN p_event = 'enquiry_received' THEN
      ARRAY['received_at']
    ELSE ARRAY[]::text[]
  END;

  SELECT coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO v_out
  FROM jsonb_each(v_payload) e
  WHERE e.key = ANY (v_keys);

  IF p_event IN ('order_placed', 'payment_received') AND jsonb_typeof(v_payload -> 'items') = 'array' THEN
    v_out := v_out || jsonb_build_object('items', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'name', i -> 'name', 'quantity', i -> 'quantity', 'line_total', i -> 'line_total')), '[]'::jsonb)
      FROM jsonb_array_elements(v_payload -> 'items') i
    ));
  END IF;

  IF p_event IN ('service_booked', 'service_status', 'service_rescheduled', 'estimate_ready') THEN
    SELECT sp.name INTO v_name
    FROM service_requests r JOIN service_packages sp ON sp.id = r.package_id
    WHERE r.id = p_subject_ref;
    IF v_name IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('package_name', v_name);
    END IF;
  ELSIF p_event = 'query_reply' THEN
    SELECT p.name INTO v_name FROM product_queries q JOIN db_products p ON p.id::text = q.product_id WHERE q.id = p_subject_ref;
    IF v_name IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('product_name', v_name);
    END IF;
  ELSIF p_event = 'review_reply' THEN
    SELECT p.name INTO v_name FROM product_reviews q JOIN db_products p ON p.id::text = q.product_id WHERE q.id = p_subject_ref;
    IF v_name IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('product_name', v_name);
    END IF;
  END IF;

  RETURN v_out || jsonb_build_object('store_name', _notification_store_name(), 'content_policy', 'fixed');
END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_fixed_payload(text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- md5 of the normalised phone of the order / booking a notification is about (NULL when there is none).
CREATE OR REPLACE FUNCTION _notification_subject_phone_hash(p_event text, p_subject_ref uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT md5('phone:' || p)
  FROM (
    SELECT nullif(normalize_phone(CASE
      WHEN p_event IN ('order_placed', 'order_status', 'payment_received', 'payment_refunded')
        THEN (SELECT o.customer_phone FROM orders o WHERE o.id = p_subject_ref)
      WHEN p_event IN ('service_booked', 'service_status', 'service_rescheduled', 'estimate_ready')
        THEN (SELECT r.customer_phone FROM service_requests r WHERE r.id = p_subject_ref)
    END), '') AS p
  ) s
  WHERE p IS NOT NULL;
$$;
REVOKE EXECUTE ON FUNCTION _notification_subject_phone_hash(text, uuid) FROM PUBLIC, anon, authenticated;

-- md5 of the calling client's IP (PostgREST request.headers), IPv6 grouped by /48. NULL outside a client request
-- (cron, SQL editor) or when no usable header is present. Never raises.
-- Only cf-connecting-ip is trusted: Cloudflare (in front of every Supabase project) sets it and overwrites any value
-- the client sent. x-forwarded-for is NOT used: its left-most entry is whatever the client wrote, so an attacker could
-- rotate it to bypass this limit (ORCH review 1, D-5); its right-most entry is a proxy address shared by many users,
-- which would let one attacker exhaust other guests' allowance. x-real-ip is not used for the same reason. A missing,
-- multi-valued or unparseable value returns NULL: the per-source layer is then inactive and the per-recipient,
-- per-phone and global layers still apply.
CREATE OR REPLACE FUNCTION _notification_request_source_hash()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
  v_inet inet;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
  IF v_headers IS NULL OR jsonb_typeof(v_headers) <> 'object' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(v_headers -> 'cf-connecting-ip') IS DISTINCT FROM 'string' THEN
    RETURN NULL;
  END IF;
  v_ip := nullif(btrim(v_headers ->> 'cf-connecting-ip'), '');
  IF v_ip IS NULL OR length(v_ip) > 64 OR v_ip ~ '[,[:space:]/]' THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_inet := v_ip::inet;
    IF family(v_inet) = 6 THEN
      -- /48: the usual allocation to one customer site, so rotating addresses (or /64s) inside it is one source (N3).
      v_inet := set_masklen(v_inet, 48);
    ELSE
      v_inet := set_masklen(v_inet, 32);
    END IF;
    RETURN md5('src:' || host(network(v_inet)));
  EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
  END;
END;
$$;
REVOKE EXECUTE ON FUNCTION _notification_request_source_hash() FROM PUBLIC, anon, authenticated;

-- TRUE when the current transaction is a client request an outsider can make: anon, or a signed-in non-admin.
-- Admin RPCs, cron jobs / SQL editor (no JWT) and service_role (Edge Functions) are FALSE.
CREATE OR REPLACE FUNCTION _notification_is_client_request()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(auth.jwt() ->> 'role', '') IN ('anon', 'authenticated') AND NOT coalesce(is_admin(), false);
$$;
REVOKE EXECUTE ON FUNCTION _notification_is_client_request() FROM PUBLIC, anon, authenticated;

-- TRUE when this email is caused by an automatic SYSTEM job rather than a person (N1, S1 re-test). Today the only such
-- customer email outside payments is the order expiry cancellation: expire_unconfirmed_orders (pg_cron) writes an
-- order_status_history row with kind 'status' and actor_role 'system' in the SAME transaction, just before the trigger
-- enqueues the order_status email. created_at defaults to now() (the transaction start), so ">= now()" matches only
-- rows written by this transaction. Clients cannot write history rows (no INSERT policy); admin RPCs write 'admin';
-- payment rows are kind 'payment' and payment events are excluded by the event check. Independent of how the job
-- connects (pg_cron as postgres, or service_role).
CREATE OR REPLACE FUNCTION _notification_system_triggered(p_event text, p_subject_ref uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_event = 'order_status' AND p_subject_ref IS NOT NULL AND EXISTS (
    SELECT 1 FROM order_status_history h
    WHERE h.order_id = p_subject_ref AND h.kind = 'status' AND h.actor_role = 'system' AND h.created_at >= now()
  );
$$;
REVOKE EXECUTE ON FUNCTION _notification_system_triggered(text, uuid) FROM PUBLIC, anon, authenticated;

-- claim_guest_orders v2 - CREATE OR REPLACE from phase-02/002 (same name, signature, return value and grants; the
-- grants are kept by CREATE OR REPLACE). Unchanged: only a confirmed account claims, only unowned rows with its
-- email. New: claimed rows get claimed_at = now(), so _notification_subject_owner never treats the claimer as the
-- trusted owner (F1). The UPDATE runs as the function owner (SECURITY DEFINER) and touches none of the payment
-- columns orders_guard_payment_columns_fn guards.
CREATE OR REPLACE FUNCTION claim_guest_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_orders_claimed int := 0;
  v_services_claimed int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN 0;
  END IF;

  SELECT email, email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users WHERE id = v_uid;

  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE orders
  SET user_id = v_uid, claimed_at = now()
  WHERE user_id IS NULL AND customer_email IS NOT NULL AND lower(customer_email) = lower(v_email);
  GET DIAGNOSTICS v_orders_claimed = ROW_COUNT;

  UPDATE service_requests
  SET user_id = v_uid, claimed_at = now()
  WHERE user_id IS NULL AND customer_email IS NOT NULL AND lower(customer_email) = lower(v_email);
  GET DIAGNOSTICS v_services_claimed = ROW_COUNT;

  RETURN v_orders_claimed + v_services_claimed;
END;
$$;

-- ------------------------------------------------------------
-- 3. _notify_enqueue v3 - CREATE OR REPLACE from phase-09/002 (same signature)
-- ------------------------------------------------------------
-- Unchanged from phase-09/002: no_recipient, per-recipient hourly 'throttled' for every customer email, the store
-- cap's setting and skip marker (last_error 'rate_limited'; now one window per family), ON CONFLICT DO NOTHING.
-- Replaced: phase-09's recipient-agnostic guest global cap (which counted every untrusted row, including the
-- store's own admin-driven updates, and let one attacker fill it) by the trust / fixed-content / layered limits
-- described in the header.
CREATE OR REPLACE FUNCTION _notify_enqueue(
  p_event text,
  p_audience text,
  p_recipient text,
  p_subject_ref uuid,
  p_payload jsonb,
  p_dedupe_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient text := nullif(btrim(coalesce(p_recipient, '')), '');
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_status text := 'pending';
  v_reason text;
  v_rate_limited boolean := false;
  v_limit int;
  v_recent int;
  v_trusted boolean := false;
  v_guest_limited boolean := false;
  v_phone_hash text;
  v_source_hash text;
BEGIN
  IF v_recipient IS NULL THEN
    v_status := 'skipped';
    v_reason := 'no_recipient';
  ELSIF NOT _notification_email_valid(v_recipient) THEN
    v_status := 'skipped';
    v_reason := 'invalid_recipient';
  ELSIF p_audience = 'customer' THEN
    v_trusted := _notification_recipient_trusted(p_event, p_subject_ref, v_recipient);
    IF v_trusted THEN
      v_payload := v_payload || jsonb_build_object('content_policy', 'full');
    ELSE
      v_payload := _notification_fixed_payload(p_event, p_subject_ref, v_payload);
    END IF;

    -- Per-recipient hourly throttle (Phase 5 v2), unchanged, for every customer email.
    v_limit := greatest(_notification_int_setting('customer_email_hourly_limit', 10), 1);
    PERFORM pg_advisory_xact_lock(hashtext('notify-recipient:' || lower(v_recipient)));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'customer'
      AND lower(recipient) = lower(v_recipient)
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped';
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_reason := 'throttled';
    END IF;

    -- Untrusted recipient. Address validation (role/system mailbox, blocked domain) applies to every untrusted email,
    -- like invalid_recipient. Abuse limits and subject suppression apply ONLY to client-triggered emails (anon or a
    -- signed-in non-admin: the requests an attacker controls). Admin actions, cron jobs and service_role (payments,
    -- refunds, expiry) are never limited or suppressed: they only get the fixed content above (F2/F3/F4, S1
    -- adversarial review).
    IF v_status = 'pending' AND NOT v_trusted THEN
      IF _notification_recipient_blocked(v_recipient) THEN
        v_status := 'skipped';
        v_reason := 'blocked_recipient';

      ELSIF (_notification_is_client_request() OR _notification_system_triggered(p_event, p_subject_ref))
        AND p_subject_ref IS NOT NULL AND EXISTS (
        SELECT 1 FROM notification_outbox o
        WHERE o.subject_ref = p_subject_ref AND o.audience = 'customer'
          AND o.status = 'skipped'
          AND o.skip_reason IN ('blocked_recipient', 'guest_recipient_limit', 'guest_phone_limit', 'guest_source_limit')
      ) THEN
        -- A client-triggered or SYSTEM-triggered (cron expiry, N1) follow-up about a subject whose first guest email
        -- was held back as targeted abuse (blocked address or a per-recipient / phone / source limit), i.e. that
        -- address was never sent a confirmation, stays suppressed: otherwise decoy orders would each produce an
        -- expiry email 24 h later. Never because of the global cap (that would let a distributed flood silence other
        -- guests' later emails), and never for ADMIN-triggered or service_role PAYMENT emails (F2-F4).
        v_status := 'skipped';
        v_reason := 'guest_subject_suppressed';

      ELSIF _notification_is_client_request() THEN
        v_guest_limited := true;
        v_phone_hash := _notification_subject_phone_hash(p_event, p_subject_ref);
        v_source_hash := _notification_request_source_hash();

        -- (a) per recipient, rolling 24 h. The per-recipient advisory lock is already held.
        v_limit := greatest(_notification_int_setting('guest_email_recipient_daily_limit', 3), 1);
        SELECT count(*) INTO v_recent
        FROM notification_outbox
        WHERE guest_limited AND lower(recipient) = lower(v_recipient)
          AND created_at > now() - interval '24 hours' AND status <> 'skipped';
        IF v_recent >= v_limit THEN
          v_status := 'skipped';
          v_reason := 'guest_recipient_limit';
        END IF;

        -- (b) per normalised phone, rolling 24 h.
        IF v_status = 'pending' AND v_phone_hash IS NOT NULL THEN
          v_limit := greatest(_notification_int_setting('guest_email_phone_daily_limit', 3), 1);
          PERFORM pg_advisory_xact_lock(hashtext('notify-guest-phone:' || v_phone_hash));
          SELECT count(*) INTO v_recent
          FROM notification_outbox
          WHERE guest_limited AND guest_phone_hash = v_phone_hash
            AND created_at > now() - interval '24 hours' AND status <> 'skipped';
          IF v_recent >= v_limit THEN
            v_status := 'skipped';
            v_reason := 'guest_phone_limit';
          END IF;
        END IF;

        -- (c) per client source (IP), rolling hour. Checked before the global cap so one source cannot fill it.
        IF v_status = 'pending' AND v_source_hash IS NOT NULL THEN
          v_limit := greatest(_notification_int_setting('guest_email_source_hourly_limit', 5), 1);
          PERFORM pg_advisory_xact_lock(hashtext('notify-guest-source:' || v_source_hash));
          SELECT count(*) INTO v_recent
          FROM notification_outbox
          WHERE guest_limited AND guest_source_hash = v_source_hash
            AND created_at > now() - interval '1 hour' AND status <> 'skipped';
          IF v_recent >= v_limit THEN
            v_status := 'skipped';
            v_reason := 'guest_source_limit';
          END IF;
        END IF;

        -- (d) global backstop over client-triggered guest email only (phase-09's setting, same default).
        IF v_status = 'pending' THEN
          v_limit := greatest(_notification_int_setting('guest_email_hourly_limit', 30), 1);
          PERFORM pg_advisory_xact_lock(hashtext('notify-guest-global'));
          SELECT count(*) INTO v_recent
          FROM notification_outbox
          WHERE guest_limited AND created_at > now() - interval '1 hour' AND status <> 'skipped';
          IF v_recent >= v_limit THEN
            v_status := 'skipped';
            v_reason := 'guest_global_limit';
          END IF;
        END IF;
      END IF;
    END IF;

  ELSIF p_audience = 'store' THEN
    -- P9-01(d) store cap, now counted per family: anonymous inbound messages (enquiries, product questions - free
    -- INSERTs anyone can make) and transactional copies (orders, bookings, payments, estimates - bounded by stock,
    -- slot capacity and per-phone limits) each get their own store_email_hourly_limit window, so an enquiry flood can
    -- no longer silence the store copy of a real guest booking or order.
    v_limit := greatest(_notification_int_setting('store_email_hourly_limit', 60), 1);
    PERFORM pg_advisory_xact_lock(hashtext('notify-store-global'));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'store'
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped'
      AND (event IN ('enquiry_received', 'product_query_received'))
          = (p_event IN ('enquiry_received', 'product_query_received'));
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_rate_limited := true;
    END IF;
  END IF;

  INSERT INTO notification_outbox (
    event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, last_error,
    guest_limited, guest_phone_hash, guest_source_hash
  )
  VALUES (
    p_event, v_recipient, p_audience, p_subject_ref, v_payload, p_dedupe_key, v_status, v_reason,
    CASE WHEN v_rate_limited THEN 'rate_limited' END,
    v_guest_limited, v_phone_hash, v_source_hash
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_enqueue(text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order; roll back phase-11/002 first)
-- ============================================================
-- 1. Restore _notify_enqueue: re-run the "_notify_enqueue(...)" CREATE OR REPLACE + REVOKE block of
--    supabase/sql/phase-09/002_notification_relay.sql (the live v2 body).
-- 2. Rows written while this file was live may carry the new skip reasons; map them back before restoring the
--    old CHECK (they stay skipped; only the label changes):
--    UPDATE notification_outbox SET skip_reason = 'throttled', last_error = coalesce(last_error, 'rate_limited')
--     WHERE skip_reason IN ('guest_recipient_limit', 'guest_phone_limit', 'guest_source_limit', 'guest_global_limit',
--                           'guest_subject_suppressed');
--    UPDATE notification_outbox SET skip_reason = 'invalid_recipient' WHERE skip_reason = 'blocked_recipient';
--    ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_skip_reason_check;
--    ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_skip_reason_check
--      CHECK (skip_reason IS NULL OR skip_reason IN ('no_recipient', 'invalid_recipient', 'throttled'));
-- 3. DROP FUNCTION IF EXISTS _notification_system_triggered(text, uuid), _notification_is_client_request(), _notification_request_source_hash(),
--      _notification_subject_phone_hash(text, uuid), _notification_fixed_payload(text, uuid, jsonb),
--      _notification_recipient_trusted(text, uuid, text), _notification_subject_owner(text, uuid),
--      _notification_recipient_blocked(text), _notification_email_valid(text);
-- 3b. Restore claim_guest_orders: re-run its CREATE OR REPLACE block from supabase/sql/phase-02/002_orders_rpc.sql
--     (grants are unchanged). The claimed_at columns may stay (nothing else reads them) or:
--     ALTER TABLE orders DROP COLUMN IF EXISTS claimed_at; ALTER TABLE service_requests DROP COLUMN IF EXISTS claimed_at;
-- 4. Optional (columns are harmless if left): DROP INDEX IF EXISTS notification_outbox_guest_created_idx,
--      notification_outbox_guest_phone_idx, notification_outbox_guest_source_idx;
--    ALTER TABLE notification_outbox DROP COLUMN IF EXISTS guest_source_hash, DROP COLUMN IF EXISTS guest_phone_hash,
--      DROP COLUMN IF EXISTS guest_limited;
--    DELETE FROM app_settings WHERE key IN ('guest_email_recipient_daily_limit', 'guest_email_phone_daily_limit',
--      'guest_email_source_hourly_limit', 'blocked_email_domains');
-- Templates: the Edge Function renders any customer row without content_policy = 'full' in fixed mode, so if this
-- SQL is rolled back but the function is not, customer emails stay safe (neutral greeting, no submitter text).
