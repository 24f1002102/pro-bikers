-- ============================================================
-- PRO-BIKERS PHASE 9 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 9: Security fixes (Slice S) - see docs/orchestration/phase-09-fix-contract.md and
-- docs/security/phase-09-security-review.md. Safe, idempotent, run directly in the Supabase SQL
-- Editor, AFTER Phase 2-8 are already applied. 003_schedule.sql is NOT included here - it is
-- applied separately by the owner (see supabase/sql/phase-09/README.md).
-- Apply only after Phases 6 and 7. Rollout order: 02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08 -> 09.
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/001_helpers_and_settings.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 001: HELPERS (normalize_phone, auth_confirmed_email) + SETTINGS WHITELIST
-- ============================================================
-- See docs/orchestration/phase-09-fix-contract.md ("Slice S") and docs/security/phase-09-security-review.md
-- (P9-01, P9-03, P9-06, P9-07). The live database already has Phases 2-8; this ships as new,
-- idempotent files on top (CREATE OR REPLACE / DROP POLICY IF EXISTS + CREATE POLICY / ADD COLUMN
-- IF NOT EXISTS), each with its own rollback section. The reviewed phase-02..08 files are not edited.
--
-- This file adds two small helper functions used by later Phase 9 files, and extends
-- admin_set_setting()'s whitelist (CREATE OR REPLACE of the Phase 5 v2 function, keeping every existing
-- key and validation byte-for-byte) with the four new settings those files read.
--
-- APPLY ORDER: this file first (001), before every other phase-09 file, which is why it is 001.
--
-- Affects: adds two functions; CREATE OR REPLACEs one function (admin_set_setting - no data change by
-- itself). Touches no existing data.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

-- ------------------------------------------------------------
-- normalize_phone(p_phone text) RETURNS text
-- ------------------------------------------------------------
-- P9-03(a): keeps digits only, then strips a leading "91" from a 12-digit result or a leading "0"
-- from an 11-digit result (so "+91 9000000001", "919000000001", "09000000001" and "9000000001" all
-- normalise to the same "9000000001"). Used by create_order() and create_service_request() both for
-- the stored customer_phone and for the per-phone abuse limit, so the two no longer disagree on what
-- "the same phone number" means. Internal helper: not SECURITY DEFINER (no table access), but still
-- explicitly revoked from PUBLIC/anon/authenticated per this codebase's convention for helpers that
-- are only ever called from within another function's body (see e.g. _notification_slot_label).
CREATE OR REPLACE FUNCTION normalize_phone(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH digits AS (SELECT regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') AS d)
  SELECT CASE
    WHEN length(d) = 12 AND d LIKE '91%' THEN substring(d FROM 3)
    WHEN length(d) = 11 AND d LIKE '0%' THEN substring(d FROM 2)
    ELSE d
  END
  FROM digits;
$$;

REVOKE EXECUTE ON FUNCTION normalize_phone(text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- auth_confirmed_email() RETURNS text
-- ------------------------------------------------------------
-- P9-07: the caller's own email, but ONLY when their auth.users row has email_confirmed_at IS NOT
-- NULL; otherwise NULL. Mirrors is_admin()'s shape (SQL, STABLE, SECURITY DEFINER so it can read
-- auth.users regardless of the caller's own privileges) and claim_guest_orders()'s existing
-- email_confirmed_at check, just exposed as a reusable predicate for a policy/trigger to call instead
-- of trusting the raw auth.jwt() ->> 'email' claim (which says nothing about confirmation).
CREATE OR REPLACE FUNCTION auth_confirmed_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.email FROM auth.users u WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL;
$$;

-- Granted to authenticated only, per the contract ("Revoke it from PUBLIC; grant it to authenticated
-- only"). Supabase's default privileges grant EXECUTE on a new function to anon AND authenticated
-- directly (the same gotcha the 2026-11-18 hotfix closed for _release_order_stock), so REVOKE ...
-- FROM PUBLIC alone would leave anon still able to call it - anon is revoked explicitly too.
REVOKE EXECUTE ON FUNCTION auth_confirmed_email() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION auth_confirmed_email() TO authenticated;

-- ------------------------------------------------------------
-- admin_set_setting(p_key text, p_value text) RETURNS jsonb - CREATE OR REPLACE from phase-05/004
-- ------------------------------------------------------------
-- Identical to the Phase 5 v2 body, plus four new whitelisted keys:
--   guest_email_hourly_limit   (P9-01c) integer 1-10000, default 30
--   store_email_hourly_limit   (P9-01d) integer 1-10000, default 60
--   unconfirmed_order_ttl_hours (P9-03b) integer 1-720, default 24
--   service_booking_horizon_days (P9-06a) integer 1-3650, default 60
CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := btrim(coalesce(p_value, ''));
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key IS NULL OR p_key NOT IN (
    'store_notify_email', 'store_name', 'customer_email_hourly_limit', 'notification_retention_days',
    'guest_email_hourly_limit', 'store_email_hourly_limit', 'unconfirmed_order_ttl_hours',
    'service_booking_horizon_days'
  ) THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND v_value <> ''
     AND (length(v_value) > 254 OR v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_name' AND (v_value = '' OR length(v_value) > 100) THEN
    RAISE EXCEPTION 'invalid_setting:store_name' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'customer_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 1 OR v_value::int > 1000) THEN
    RAISE EXCEPTION 'invalid_setting:customer_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'notification_retention_days'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 7 OR v_value::int > 3650) THEN
    RAISE EXCEPTION 'invalid_setting:notification_retention_days' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'guest_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,5}$' OR v_value::int < 1 OR v_value::int > 10000) THEN
    RAISE EXCEPTION 'invalid_setting:guest_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_email_hourly_limit'
     AND (v_value !~ '^[0-9]{1,5}$' OR v_value::int < 1 OR v_value::int > 10000) THEN
    RAISE EXCEPTION 'invalid_setting:store_email_hourly_limit' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'unconfirmed_order_ttl_hours'
     AND (v_value !~ '^[0-9]{1,3}$' OR v_value::int < 1 OR v_value::int > 720) THEN
    RAISE EXCEPTION 'invalid_setting:unconfirmed_order_ttl_hours' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'service_booking_horizon_days'
     AND (v_value !~ '^[0-9]{1,4}$' OR v_value::int < 1 OR v_value::int > 3650) THEN
    RAISE EXCEPTION 'invalid_setting:service_booking_horizon_days' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC; is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted - only meaningful together
-- with rolling back every other phase-09 file that reads these settings)
-- ============================================================
-- -- Restores admin_set_setting() to the Phase 5 v2 whitelist (re-run supabase/sql/phase-05/004_notification_events_v2.sql's
-- -- admin_set_setting definition).
-- DELETE FROM app_settings WHERE key IN (
--   'guest_email_hourly_limit', 'store_email_hourly_limit', 'unconfirmed_order_ttl_hours', 'service_booking_horizon_days'
-- );
-- REVOKE EXECUTE ON FUNCTION auth_confirmed_email() FROM authenticated;
-- DROP FUNCTION IF EXISTS auth_confirmed_email();
-- DROP FUNCTION IF EXISTS normalize_phone(text);

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/002_notification_relay.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 002: CLOSE THE OPEN EMAIL RELAY (P9-01)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (auth_confirmed_email(), the new app_settings keys) and the
-- full Phase 5 v2 outbox (supabase/sql/phase-05/004_notification_events_v2.sql) to already be applied.
--
-- Extends Phase 5 v2's existing mechanism (_notify_enqueue, the single write path into
-- notification_outbox) instead of building a parallel one, per the contract:
--   (a)+(b) notify_enquiry_fn: a customer acknowledgement is enqueued only when the submitter is a
--       signed-in, email-confirmed user whose account email matches the enquiry's email (case-
--       insensitive) - auth_confirmed_email() is the exact source of truth for "confirmed account
--       email", so a spoofed or unconfirmed session never gets an ack. The store copy is unaffected
--       and is the only one that still carries the free-text subject/message; the customer payload
--       never includes them.
--   (c) _notify_enqueue: once the existing per-recipient 'throttled' check (unchanged) does not fire,
--       a CUSTOMER email to a recipient that is NOT a confirmed account's email (any guest checkout/
--       booking/contact-form address) also counts against a GLOBAL hourly cap
--       (app_settings.guest_email_hourly_limit, default 30) over ALL such rows in the last hour,
--       regardless of recipient. Over the cap: status 'skipped', last_error 'rate_limited' (skip_reason
--       is left NULL - it is CHECK-constrained to the three existing reasons and this is a distinct,
--       recipient-agnostic reason).
--   (d) _notify_enqueue: STORE emails (previously never throttled at all) now count against a global
--       hourly cap too (app_settings.store_email_hourly_limit, default 60), same mechanism.
--
-- Also (ORCH code-review follow-up item 3): admin_retry_notification is extended so an admin can
-- requeue a row this file's new global caps skipped (status 'skipped', last_error 'rate_limited'),
-- the same way an existing 'throttled' (skip_reason) row was already retriable.
--
-- Affects: CREATE OR REPLACEs three functions. Touches no existing data; adds one index used by
-- the new store-side cap.
--
-- Idempotent: CREATE INDEX IF NOT EXISTS, CREATE OR REPLACE FUNCTION, REVOKE EXECUTE.
-- ============================================================

CREATE INDEX IF NOT EXISTS notification_outbox_store_created_idx
  ON notification_outbox (created_at) WHERE audience = 'store';

-- ------------------------------------------------------------
-- _notify_enqueue(...) - CREATE OR REPLACE from phase-05/004 (adds (c) and (d))
-- ------------------------------------------------------------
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
  v_status text := 'pending';
  v_reason text;
  v_rate_limited boolean := false;
  v_limit int;
  v_recent int;
  v_is_account_recipient boolean;
BEGIN
  IF v_recipient IS NULL THEN
    v_status := 'skipped';
    v_reason := 'no_recipient';
  ELSIF length(v_recipient) > 254 OR v_recipient !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    v_status := 'skipped';
    v_reason := 'invalid_recipient';
  ELSIF p_audience = 'customer' THEN
    -- Existing per-recipient throttle (Phase 5 v2), unchanged.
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
    ELSE
      -- P9-01(c): a GLOBAL cap on customer email sent to an address that is not a confirmed
      -- account's email (the open-relay vector: any number of distinct throw-away recipients).
      v_is_account_recipient := EXISTS (
        SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(v_recipient) AND u.email_confirmed_at IS NOT NULL
      );
      IF NOT v_is_account_recipient THEN
        v_limit := greatest(_notification_int_setting('guest_email_hourly_limit', 30), 1);
        PERFORM pg_advisory_xact_lock(hashtext('notify-guest-global'));
        SELECT count(*) INTO v_recent
        FROM notification_outbox o
        WHERE o.audience = 'customer'
          AND o.created_at > now() - interval '1 hour'
          AND o.status <> 'skipped'
          AND NOT EXISTS (
            SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(o.recipient) AND u.email_confirmed_at IS NOT NULL
          );
        IF v_recent >= v_limit THEN
          v_status := 'skipped';
          v_rate_limited := true;
        END IF;
      END IF;
    END IF;
  ELSIF p_audience = 'store' THEN
    -- P9-01(d): store copies were never throttled before Phase 9. A GLOBAL cap on all store rows,
    -- regardless of event, closes the "flood the store inbox" half of the open-relay finding.
    v_limit := greatest(_notification_int_setting('store_email_hourly_limit', 60), 1);
    PERFORM pg_advisory_xact_lock(hashtext('notify-store-global'));
    SELECT count(*) INTO v_recent
    FROM notification_outbox
    WHERE audience = 'store'
      AND created_at > now() - interval '1 hour'
      AND status <> 'skipped';
    IF v_recent >= v_limit THEN
      v_status := 'skipped';
      v_rate_limited := true;
    END IF;
  END IF;

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason, last_error)
  VALUES (
    p_event, v_recipient, p_audience, p_subject_ref, p_payload, p_dedupe_key, v_status, v_reason,
    CASE WHEN v_rate_limited THEN 'rate_limited' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_enqueue(text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- notify_enquiry_fn() - CREATE OR REPLACE from phase-05/004 (P9-01 a+b)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_enquiry_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_payload jsonb;
  v_store_payload jsonb;
BEGIN
  -- The customer-facing payload NEVER carries the enquiry's free-text subject/message (P9-01b) -
  -- only the store needs that content to act on the enquiry.
  v_customer_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'customer_name', left(coalesce(NEW.name, ''), 200),
    'received_at', NEW.created_at
  );

  -- P9-01(a): a customer acknowledgement is created only when the submission can be tied to a
  -- signed-in, EMAIL-CONFIRMED account whose own email matches the enquiry's email. An anonymous
  -- submission, an unconfirmed account, or a confirmed account enquiring with someone else's address
  -- gets no customer-audience row at all (not even a skipped one) - only the store copy below.
  IF NEW.email IS NOT NULL AND lower(coalesce(auth_confirmed_email(), '')) = lower(NEW.email) THEN
    PERFORM _notify_enqueue('enquiry_received', 'customer', NEW.email, NEW.id,
      v_customer_payload, 'enquiry_received:' || NEW.id || ':customer');
  END IF;

  v_store_payload := v_customer_payload || jsonb_build_object(
    'subject', left(coalesce(NEW.subject, ''), 200),
    'message', left(coalesce(NEW.message, ''), 4000),
    'customer_email', NEW.email
  );
  PERFORM _notify_store('enquiry_received', NEW.id, v_store_payload, 'enquiry_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_enquiry_fn() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id uuid) - CREATE OR REPLACE from phase-05/004 (ORCH follow-up item 3)
-- ------------------------------------------------------------
-- Identical to the Phase 5 v2 body, plus one retriable case: a row this phase's new global caps
-- skipped (status = 'skipped', last_error = 'rate_limited') is now retriable too, the same way an
-- existing 'throttled' (skip_reason) row already was - an admin can requeue a legitimate email that
-- got caught by the hourly cap, once they've confirmed it was not actually abuse.
CREATE OR REPLACE FUNCTION admin_retry_notification(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Retriable: a failed send, a customer email held back by the per-recipient rate limit
  -- (skip_reason 'throttled'), or a customer/store email held back by one of Phase 9's global caps
  -- (last_error 'rate_limited'). A row skipped for having no (or an invalid) address can never be
  -- sent, so it is not retriable.
  IF NOT (v_row.status = 'failed'
          OR (v_row.status = 'skipped' AND v_row.recipient IS NOT NULL
              AND (v_row.skip_reason = 'throttled' OR v_row.last_error = 'rate_limited'))) THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, skip_reason = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC; is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually; restores the Phase 5 v2 bodies - only meaningful together with 001's
-- rollback, since this file's logic reads the settings 001 adds)
-- ============================================================
-- -- Re-run supabase/sql/phase-05/004_notification_events_v2.sql's _notify_enqueue,
-- -- notify_enquiry_fn and admin_retry_notification definitions to restore the pre-Phase-9 behaviour.
-- DROP INDEX IF EXISTS notification_outbox_store_created_idx;

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/004_orders.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 004: create_order() v4 (phone normalisation, bound idempotency, length caps,
-- auto-expiry of unconfirmed orders)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (normalize_phone(), the unconfirmed_order_ttl_hours setting)
-- and Phase 7 (supabase/sql/phase-07/003_create_order_v3.sql, the function this CREATE OR REPLACEs)
-- to already be applied.
--
-- CREATE OR REPLACE of create_order(): same name, same parameters, same return shape - callers on the
-- frontend do not change. Keeps every Phase 7 behaviour (delivery_preference, pickup address rule,
-- pricing, locking, stock decrement) byte-for-byte except:
--   P9-03(a) the stored phone and the per-phone open-order count both use normalize_phone(), so
--       "+91 9000000001", "919000000001" and "9000000001" are all the same number for the limit.
--   P9-08  idempotency replay is bound to the caller: a replayed key returns the cached order only
--       when `v_existing.user_id IS NOT DISTINCT FROM auth.uid()` AND the (normalised) phone matches;
--       otherwise `idempotency_conflict`. This moves the replay check to AFTER the phone is parsed and
--       normalised (it has to be, to compare it), so a malformed phone/name on a replay call is now
--       also validated rather than skipped - that is a strictly stricter check, not a behaviour used by
--       any legitimate caller (the frontend always sends the real customer details with every call,
--       replay or not).
--   P9-11  order line length caps: `size`/`color` at most 50 characters, `variant_key` at most 100.
--       `invalid_quantity` is the wrong code for this, so these use `invalid_request:<field>` (already
--       handled generically by src/lib/cart.ts's `invalid_request` case).
--
-- Also adds expire_unconfirmed_orders(), service_role only (P9-03b): cancels orders still 'placed' and
-- older than app_settings.unconfirmed_order_ttl_hours (default 24), releasing their stock through the
-- existing _release_order_stock() - the same exactly-once release every other cancellation path uses.
-- Scheduled hourly by the (owner-applied) 003_schedule.sql.
--
-- Affects: replaces one function, adds one function. Touches no existing data by itself - every data
-- change happens later, when a caller invokes create_order(), or the cron invokes
-- expire_unconfirmed_orders().
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

CREATE OR REPLACE FUNCTION create_order(
  p_items jsonb,
  p_customer jsonb,
  p_payment_method text,
  p_idempotency_key uuid,
  p_expected_total numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing orders;
  v_name text;
  v_phone text;
  v_address text;
  v_email text;
  v_delivery_preference text;
  v_item jsonb;
  v_pid_text text;
  v_pid uuid;
  v_qty int;
  v_size text;
  v_color text;
  v_variant_key text;
  v_product_ids uuid[];
  v_missing_id uuid;
  v_inactive_id uuid;
  v_line record;
  v_product record;
  v_variant_stock jsonb;
  v_current_variant_qty int;
  v_new_variant_stock jsonb;
  v_new_stock_qty int;
  v_new_stock_status text;
  v_backorder boolean;
  v_unit_price numeric;
  v_line_total numeric;
  v_subtotal numeric := 0;
  v_order_id uuid;
  v_order_number text;
  v_items_snapshot jsonb;
  v_open_orders_for_phone int;
BEGIN
  -- Step 2: validate the customer. Moved ahead of the idempotency replay check (originally Step 1):
  -- P9-08 needs the normalised phone to decide whether a replay belongs to the same caller.
  v_name := btrim(coalesce(p_customer->>'name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_customer:name' USING ERRCODE = 'P0001';
  END IF;

  -- P9-03(a): normalise before validating length and before using it for storage/the per-phone limit.
  v_phone := normalize_phone(p_customer->>'phone');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_customer:phone' USING ERRCODE = 'P0001';
  END IF;

  -- Step 1 (P9-08): idempotency replay, now bound to the caller. A replayed key returns the order
  -- created then ONLY if it belongs to this same caller (same auth.uid(), same normalised phone);
  -- otherwise this is someone else holding (or guessing) a leaked key, and the call is refused.
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
        RETURN jsonb_build_object(
          'order_id', v_existing.id,
          'order_number', v_existing.order_number,
          'total_amount', v_existing.total_amount,
          'created', false
        );
      END IF;
      RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- Phase 7: delivery vs pickup (contract "Owner decisions" -> "Delivery").
  v_delivery_preference := coalesce(p_customer->>'delivery_preference', 'delivery');
  IF v_delivery_preference NOT IN ('delivery', 'pickup') THEN
    RAISE EXCEPTION 'invalid_customer:delivery_preference' USING ERRCODE = 'P0001';
  END IF;

  -- Abuse limit (owner decision, Phase 3): at most 2 orders in status
  -- 'placed' per phone number. The advisory lock is per-phone and
  -- transaction-scoped (pg_advisory_xact_lock releases automatically at
  -- COMMIT/ROLLBACK), so a second concurrent create_order() call for the
  -- same phone waits here until the first one finishes, instead of both
  -- reading the same pre-insert count and both passing. Unchanged by
  -- Phase 7/9: still counted at order_status = 'placed' only, now on the
  -- normalised phone (P9-03a), which is what closes the "+91 prefix" bypass.
  PERFORM pg_advisory_xact_lock(hashtext('order-phone:' || v_phone));

  SELECT count(*) INTO v_open_orders_for_phone
  FROM orders
  WHERE customer_phone = v_phone AND order_status = 'placed';

  IF v_open_orders_for_phone >= 2 THEN
    RAISE EXCEPTION 'too_many_open_orders' USING ERRCODE = 'P0001';
  END IF;

  -- Phase 7: for 'pickup', the address is optional - an empty value, or
  -- 10-500 characters if the customer does give one. 'delivery' keeps
  -- the Phase 2/3 rule (always required, 10-500 characters).
  v_address := btrim(coalesce(p_customer->>'address', ''));
  IF v_delivery_preference = 'pickup' THEN
    IF v_address <> '' AND (length(v_address) < 10 OR length(v_address) > 500) THEN
      RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    IF length(v_address) < 10 OR length(v_address) > 500 THEN
      RAISE EXCEPTION 'invalid_customer:address' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_email := btrim(coalesce(p_customer->>'email', ''));
  IF v_email <> '' THEN
    IF v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
      RAISE EXCEPTION 'invalid_customer:email' USING ERRCODE = 'P0001';
    END IF;
  ELSIF auth.uid() IS NOT NULL THEN
    -- auth.jwt() is '{}'::jsonb for anon (never null itself), so ->> on a
    -- missing key returns NULL, which is what we want when there is no
    -- session-derived email either.
    v_email := auth.jwt() ->> 'email';
  ELSE
    v_email := NULL;
  END IF;

  -- Step 3: payment method.
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('cod', 'upi') THEN
    RAISE EXCEPTION 'invalid_payment_method' USING ERRCODE = 'P0001';
  END IF;

  -- Step 4: validate the item list shape, then merge duplicate
  -- (product_id, variant_key) lines into a temp table.
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'empty_cart' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'too_many_items' USING ERRCODE = 'P0001';
  END IF;

  -- Defensive: a plain RPC call is its own transaction, so these never
  -- exist yet. But a test harness (or any other caller) that invokes
  -- create_order() more than once inside one BEGIN/ROLLBACK transaction
  -- would otherwise hit "relation already exists", since ON COMMIT DROP
  -- only fires at transaction end, not at function return.
  DROP TABLE IF EXISTS _order_lines;
  DROP TABLE IF EXISTS _locked_products;

  CREATE TEMP TABLE _order_lines (
    product_id uuid NOT NULL,
    variant_key text NOT NULL DEFAULT '', -- '' is the "no variant" sentinel; never a real variant key
    size text,
    color text,
    quantity int NOT NULL,
    unit_price numeric,
    line_total numeric,
    backorder boolean NOT NULL DEFAULT false,
    product_name text,
    brand text,
    image text,
    PRIMARY KEY (product_id, variant_key)
  ) ON COMMIT DROP;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_pid_text := v_item ->> 'product_id';
    IF v_pid_text IS NULL OR v_pid_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'product_unavailable:%', coalesce(v_pid_text, 'null') USING ERRCODE = 'P0001';
    END IF;
    v_pid := v_pid_text::uuid;

    IF (v_item ->> 'quantity') IS NULL OR (v_item ->> 'quantity') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;
    v_qty := (v_item ->> 'quantity')::int;
    IF v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'invalid_quantity' USING ERRCODE = 'P0001';
    END IF;

    -- P9-11: length caps on free-text order line fields.
    v_size := v_item ->> 'size';
    IF v_size IS NOT NULL AND length(v_size) > 50 THEN
      RAISE EXCEPTION 'invalid_request:size' USING ERRCODE = 'P0001';
    END IF;
    v_color := v_item ->> 'color';
    IF v_color IS NOT NULL AND length(v_color) > 50 THEN
      RAISE EXCEPTION 'invalid_request:color' USING ERRCODE = 'P0001';
    END IF;

    v_variant_key := coalesce(v_item ->> 'variant_key', '');
    IF length(v_variant_key) > 100 THEN
      RAISE EXCEPTION 'invalid_request:variant_key' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO _order_lines (product_id, variant_key, size, color, quantity)
    VALUES (v_pid, v_variant_key, v_size, v_color, v_qty)
    ON CONFLICT (product_id, variant_key) DO UPDATE
      SET quantity = _order_lines.quantity + EXCLUDED.quantity,
          size = EXCLUDED.size,
          color = EXCLUDED.color;
  END LOOP;

  -- Step 5: lock the affected product rows, ordered by id, in one
  -- statement, before any per-line work. PERFORM-ing a SELECT ... FOR
  -- UPDATE acquires the locks (in id order) without needing to shape its
  -- result; the rows are then (already locked) read into the temp table
  -- by a second, ordinary SELECT. This two-step form is used instead of
  -- `CREATE TABLE ... AS SELECT ... FOR UPDATE` because the locking
  -- clause's interaction with CTAS is not something that can be verified
  -- without a live database, while PERFORM + a plain SELECT is a
  -- well-documented plpgsql idiom.
  SELECT array_agg(DISTINCT product_id) INTO v_product_ids FROM _order_lines;

  PERFORM 1 FROM db_products WHERE id = ANY (v_product_ids) ORDER BY id FOR UPDATE;

  CREATE TEMP TABLE _locked_products ON COMMIT DROP AS
  SELECT p.id, p.name, p.brand, p.images, p.price, p.stock_quantity, p.stock_status,
         coalesce(p.variant_stock, '{}'::jsonb) AS variant_stock, p.is_active
  FROM db_products p
  WHERE p.id = ANY (v_product_ids);

  IF (SELECT count(*) FROM _locked_products) < coalesce(array_length(v_product_ids, 1), 0) THEN
    SELECT ol.product_id INTO v_missing_id
    FROM _order_lines ol
    LEFT JOIN _locked_products lp ON lp.id = ol.product_id
    WHERE lp.id IS NULL
    LIMIT 1;
    RAISE EXCEPTION 'product_unavailable:%', v_missing_id USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_inactive_id FROM _locked_products WHERE is_active IS NOT TRUE LIMIT 1;
  IF v_inactive_id IS NOT NULL THEN
    RAISE EXCEPTION 'product_unavailable:%', v_inactive_id USING ERRCODE = 'P0001';
  END IF;

  -- Step 6 + 7: variant handling, stock decrement, stock_status recompute.
  -- Lines are processed in a stable order so that two lines for the same
  -- product (two different variants) both see the other's effect on
  -- stock_quantity via _locked_products, which we update after each line.
  FOR v_line IN SELECT * FROM _order_lines ORDER BY product_id, variant_key
  LOOP
    SELECT * INTO v_product FROM _locked_products WHERE id = v_line.product_id;

    v_unit_price := v_product.price;
    v_variant_stock := v_product.variant_stock;

    IF v_variant_stock IS NOT NULL AND v_variant_stock <> '{}'::jsonb THEN
      IF v_line.variant_key = '' THEN
        RAISE EXCEPTION 'variant_required:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;
      IF NOT (v_variant_stock ? v_line.variant_key) THEN
        RAISE EXCEPTION 'invalid_variant:%', v_line.product_id USING ERRCODE = 'P0001';
      END IF;

      v_current_variant_qty := (v_variant_stock ->> v_line.variant_key)::int;

      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_variant_stock := v_variant_stock;
        v_new_stock_qty := v_product.stock_quantity;
      ELSE
        IF v_current_variant_qty < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_variant_stock := jsonb_set(
          v_variant_stock,
          ARRAY[v_line.variant_key],
          to_jsonb(greatest(v_current_variant_qty - v_line.quantity, 0))
        );
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
      END IF;
    ELSE
      IF v_product.stock_status = 'Available on Order' THEN
        v_backorder := true;
        v_new_stock_qty := v_product.stock_quantity;
        v_new_variant_stock := v_variant_stock;
      ELSE
        IF v_product.stock_quantity < v_line.quantity THEN
          RAISE EXCEPTION 'insufficient_stock:%', v_line.product_id USING ERRCODE = 'P0001';
        END IF;
        v_backorder := false;
        v_new_stock_qty := greatest(v_product.stock_quantity - v_line.quantity, 0);
        v_new_variant_stock := v_variant_stock;
      END IF;
    END IF;

    -- Only recompute stock_status when the current value is one of the
    -- machine-managed ones. Anything else ('Arriving Soon', ...) is left
    -- exactly as it was, even if stock_quantity just hit 0.
    IF v_product.stock_status IN ('In Stock', 'Limited Stock', 'Out of Stock')
       OR v_product.stock_status ~ '^[0-9]+ left$' THEN
      v_new_stock_status := CASE
        WHEN v_new_stock_qty = 0 THEN 'Out of Stock'
        WHEN v_new_stock_qty <= 5 THEN 'Limited Stock'
        ELSE 'In Stock'
      END;
    ELSE
      v_new_stock_status := v_product.stock_status;
    END IF;

    UPDATE _locked_products
    SET stock_quantity = v_new_stock_qty,
        variant_stock = v_new_variant_stock,
        stock_status = v_new_stock_status
    WHERE id = v_line.product_id;

    v_line_total := v_unit_price * v_line.quantity;
    v_subtotal := v_subtotal + v_line_total;

    UPDATE _order_lines
    SET unit_price = v_unit_price,
        line_total = v_line_total,
        backorder = v_backorder,
        product_name = v_product.name,
        brand = v_product.brand,
        image = CASE WHEN v_product.images IS NOT NULL AND array_length(v_product.images, 1) > 0
                     THEN v_product.images[1] ELSE NULL END
    WHERE product_id = v_line.product_id AND variant_key = v_line.variant_key;
  END LOOP;

  -- Step 9/10: totals, and the price-tamper check.
  IF p_expected_total IS NOT NULL AND abs(p_expected_total - v_subtotal) > 0.01 THEN
    RAISE EXCEPTION 'price_changed' USING ERRCODE = 'P0001';
  END IF;

  -- Write the decremented stock back to db_products.
  UPDATE db_products p
  SET stock_quantity = lp.stock_quantity,
      variant_stock = lp.variant_stock,
      stock_status = lp.stock_status
  FROM _locked_products lp
  WHERE p.id = lp.id;

  -- Step 11: insert the order + order_items, in this same transaction.
  v_order_number := 'PB-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                    || '-' || lpad(nextval('order_number_seq')::text, 5, '0');

  SELECT jsonb_agg(jsonb_build_object(
    'product_id', product_id,
    'name', product_name,
    'brand', brand,
    'image', image,
    'size', size,
    'color', color,
    'variant_key', nullif(variant_key, ''),
    'quantity', quantity,
    'price', unit_price,
    'line_total', line_total
  )) INTO v_items_snapshot
  FROM _order_lines;

  INSERT INTO orders (
    user_id, customer_name, customer_email, customer_phone, delivery_address,
    delivery_preference, items, total_amount, subtotal, payment_method, payment_status,
    order_status, order_number, idempotency_key, created_at, updated_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone, v_address,
    v_delivery_preference, v_items_snapshot, v_subtotal, v_subtotal, p_payment_method, 'pending',
    'placed', v_order_number, p_idempotency_key, now(), now()
  )
  RETURNING id INTO v_order_id;

  INSERT INTO order_items (
    order_id, product_id, product_name, brand, image, size, color,
    variant_key, unit_price, quantity, line_total, backorder
  )
  SELECT v_order_id, product_id, product_name, brand, image, size, color,
         nullif(variant_key, ''), unit_price, quantity, line_total, backorder
  FROM _order_lines;

  -- Initial history row: 'guest' when there is no session, 'customer'
  -- when the order is linked to a signed-in account. Unchanged from Phase 3.
  INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    v_order_id, 'status', NULL, 'placed',
    CASE WHEN auth.uid() IS NOT NULL THEN 'customer' ELSE 'guest' END,
    auth.uid(), NULL
  );

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'total_amount', v_subtotal,
    'created', true
  );
EXCEPTION
  WHEN unique_violation THEN
    -- Covers a second, concurrent call with the same idempotency_key that
    -- raced past the Step-1 check before either had committed. Same P9-08
    -- ownership check as the main path above.
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM orders WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
          RETURN jsonb_build_object(
            'order_id', v_existing.id,
            'order_number', v_existing.order_number,
            'total_amount', v_existing.total_amount,
            'created', false
          );
        END IF;
        RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_order(jsonb, jsonb, text, uuid, numeric) TO anon, authenticated;

-- ------------------------------------------------------------
-- expire_unconfirmed_orders() RETURNS int - service_role only (P9-03b)
-- ------------------------------------------------------------
-- Cancels every order still 'placed' and older than app_settings.unconfirmed_order_ttl_hours (default
-- 24 hours), the same way admin_set_order_status(..., 'cancelled') does: sets cancelled_at/
-- cancel_reason, writes the history row, and releases stock through _release_order_stock() (exactly
-- once, via its own stock_released_at guard). actor_role is 'system' (not 'admin'/'customer'/'guest'):
-- this is an automatic consequence of time passing, not a decision a person made at this moment.
CREATE OR REPLACE FUNCTION expire_unconfirmed_orders()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ttl_hours int := greatest(_notification_int_setting('unconfirmed_order_ttl_hours', 24), 1);
  v_order record;
  v_count int := 0;
BEGIN
  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_order_change', 'on', true);

  FOR v_order IN
    SELECT id, order_status
    FROM orders
    WHERE order_status = 'placed' AND created_at < now() - make_interval(hours => v_ttl_hours)
    ORDER BY id
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE orders
    SET order_status = 'cancelled',
        updated_at = now(),
        cancelled_at = now(),
        cancel_reason = 'expired: not confirmed in time',
        cancelled_by = NULL
    WHERE id = v_order.id;

    INSERT INTO order_status_history (order_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_order.id, 'status', v_order.order_status, 'cancelled', 'system', NULL, 'expired: not confirmed in time');

    PERFORM _release_order_stock(v_order.id);

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon and authenticated directly, so revoking
-- from PUBLIC alone is not enough (same incident as the 2026-11-18 hotfix).
REVOKE EXECUTE ON FUNCTION expire_unconfirmed_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_unconfirmed_orders() TO service_role;

-- ============================================================
-- ROLLBACK
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION expire_unconfirmed_orders() FROM service_role;
-- DROP FUNCTION IF EXISTS expire_unconfirmed_orders();
-- -- There is no clean "rollback" for create_order()'s CREATE OR REPLACE: restoring the Phase 7 body
-- -- means re-running supabase/sql/phase-07/003_create_order_v3.sql's definition.

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/005_service_requests.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 005: create_service_request() v2, customer_decide_estimate() v2,
-- admin_set_service_status() v2
-- ============================================================
-- Requires 001_helpers_and_settings.sql (normalize_phone(), the service_booking_horizon_days setting)
-- and Phase 2 (supabase/sql/phase-02/003_service_requests_rpc.sql) / Phase 6
-- (supabase/sql/phase-06/002_service_rpcs.sql) to already be applied.
--
-- create_service_request(): CREATE OR REPLACE, same name/parameters/return shape. Keeps every
-- existing behaviour except:
--   P9-03(a) the stored phone and the per-phone open-booking count both use normalize_phone().
--   P9-06(a) the requested date must be at most app_settings.service_booking_horizon_days (default
--       60) ahead of today (Asia/Kolkata), else invalid_date - closes "fill every slot for months".
--   P9-06(b) at most 2 open bookings (status received/diagnosing/awaiting-approval) per normalised
--       phone, error too_many_open_bookings - same shape as create_order()'s too_many_open_orders.
--   P9-08  idempotency replay is bound to the caller (same rule as create_order(): user_id and
--       normalised phone must match, else idempotency_conflict).
--   P9-11  length caps on bike_brand/bike_model (100 chars) - invalid_request:<field>, already
--       handled generically by src/lib/cart.ts.
--
-- customer_decide_estimate(): CREATE OR REPLACE. Adds the missing status guard (P9-02): the owning
-- service_requests row must be 'awaiting-approval', else estimate_not_pending (the same code the
-- estimate-status check already raises - a decided/cancelled/moved-on request has no "pending
-- decision" either way, so one error code covers both).
--
-- admin_set_service_status(): CREATE OR REPLACE. Supersedes every pending estimate of the request
-- whenever the admin moves it to anything other than awaiting-approval (P9-02) - which, given the
-- function already refuses p_new_status = 'awaiting-approval' (use_estimate), is every successful
-- call. This is what keeps a pending estimate from outliving the request's own progress past it (an
-- admin skipping straight from awaiting-approval to in-service/cancelled without the customer ever
-- deciding), which is exactly what let a cancelled/delivered job still be approved or rejected later.
--
-- Affects: CREATE OR REPLACEs three functions. Touches no existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
-- ============================================================

-- ------------------------------------------------------------
-- create_service_request(p_request jsonb, p_idempotency_key uuid) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION create_service_request(
  p_request jsonb,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing service_requests;
  v_name text;
  v_email text;
  v_phone text;
  v_package_id text;
  v_package service_packages;
  v_date date;
  v_dow int;
  v_horizon_days int;
  v_slot_id text;
  v_slot service_slots;
  v_priority boolean;
  v_pickup boolean;
  v_bike_brand text;
  v_bike_model text;
  v_problem text;
  v_photos text[];
  v_photo text;
  v_invoice text;
  v_total numeric;
  v_addon_price numeric;
  v_lock_key bigint;
  v_taken int;
  v_id uuid;
  v_reference text;
  v_open_bookings_for_phone int;
BEGIN
  v_name := btrim(coalesce(p_request ->> 'customer_name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_request:customer_name' USING ERRCODE = 'P0001';
  END IF;

  -- P9-03(a): normalise before validating length and before using it for storage/the per-phone cap.
  v_phone := normalize_phone(p_request ->> 'customer_phone');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_request:customer_phone' USING ERRCODE = 'P0001';
  END IF;

  -- P9-08: idempotency replay bound to the caller, same rule as create_order().
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM service_requests WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
        RETURN jsonb_build_object(
          'id', v_existing.id,
          'reference', v_existing.reference,
          'total_price', v_existing.total_price,
          'created', false
        );
      END IF;
      RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- P9-06(b): at most 2 open bookings (received/diagnosing/awaiting-approval) per normalised phone.
  -- Advisory lock is per-phone and transaction-scoped, same reasoning as create_order()'s phone limit.
  PERFORM pg_advisory_xact_lock(hashtext('service-phone:' || v_phone));

  SELECT count(*) INTO v_open_bookings_for_phone
  FROM service_requests
  WHERE customer_phone = v_phone AND status IN ('received', 'diagnosing', 'awaiting-approval');

  IF v_open_bookings_for_phone >= 2 THEN
    RAISE EXCEPTION 'too_many_open_bookings' USING ERRCODE = 'P0001';
  END IF;

  v_email := btrim(coalesce(p_request ->> 'customer_email', ''));
  IF v_email = '' OR v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_request:customer_email' USING ERRCODE = 'P0001';
  END IF;

  v_package_id := p_request ->> 'package_id';
  SELECT * INTO v_package FROM service_packages WHERE id = v_package_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_package' USING ERRCODE = 'P0001';
  END IF;

  IF (p_request ->> 'date') IS NULL OR (p_request ->> 'date') !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;
  v_date := (p_request ->> 'date')::date;
  v_dow := extract(isodow FROM v_date)::int; -- 1=Mon ... 5=Fri, 6=Sat, 7=Sun
  IF v_date < (now() AT TIME ZONE 'Asia/Kolkata')::date OR v_dow > 5 THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;
  -- P9-06(a): booking horizon - no further ahead than app_settings.service_booking_horizon_days.
  v_horizon_days := greatest(_notification_int_setting('service_booking_horizon_days', 60), 1);
  IF v_date > (now() AT TIME ZONE 'Asia/Kolkata')::date + v_horizon_days THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = 'P0001';
  END IF;

  v_slot_id := p_request ->> 'slot_id';
  SELECT * INTO v_slot FROM service_slots WHERE id = v_slot_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = 'P0001';
  END IF;

  v_priority := coalesce((p_request ->> 'priority_booking')::boolean, false);
  v_pickup := coalesce((p_request ->> 'pickup_delivery')::boolean, false);

  -- P9-11: length caps on free-text bike fields.
  v_bike_brand := p_request ->> 'bike_brand';
  IF v_bike_brand IS NOT NULL AND length(v_bike_brand) > 100 THEN
    RAISE EXCEPTION 'invalid_request:bike_brand' USING ERRCODE = 'P0001';
  END IF;
  v_bike_model := p_request ->> 'bike_model';
  IF v_bike_model IS NOT NULL AND length(v_bike_model) > 100 THEN
    RAISE EXCEPTION 'invalid_request:bike_model' USING ERRCODE = 'P0001';
  END IF;

  v_problem := btrim(coalesce(p_request ->> 'problem_description', ''));
  IF v_problem = '' THEN
    RAISE EXCEPTION 'invalid_request:problem_description' USING ERRCODE = 'P0001';
  END IF;

  IF p_request -> 'bike_photos' IS NOT NULL AND jsonb_typeof(p_request -> 'bike_photos') = 'array' THEN
    SELECT array_agg(value) INTO v_photos FROM jsonb_array_elements_text(p_request -> 'bike_photos');
  END IF;
  IF v_photos IS NOT NULL THEN
    IF array_length(v_photos, 1) > 5 THEN
      RAISE EXCEPTION 'invalid_request:bike_photos' USING ERRCODE = 'P0001';
    END IF;
    FOREACH v_photo IN ARRAY v_photos LOOP
      IF v_photo NOT LIKE 'incoming/%' THEN
        RAISE EXCEPTION 'invalid_request:bike_photos' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  v_invoice := p_request ->> 'invoice_path';
  IF v_invoice IS NOT NULL AND v_invoice <> '' AND v_invoice NOT LIKE 'incoming/%' THEN
    RAISE EXCEPTION 'invalid_request:invoice_path' USING ERRCODE = 'P0001';
  END IF;

  -- Capacity check: take an advisory lock scoped to (date, slot) so two
  -- concurrent requests for the last place can't both pass the count
  -- below before either has inserted its row.
  v_lock_key := hashtext(v_date::text || v_slot_id)::bigint;
  PERFORM pg_advisory_xact_lock(v_lock_key);

  SELECT count(*) INTO v_taken
  FROM service_requests
  WHERE scheduled_date = v_date
    AND service_time_slot = v_slot_id
    AND status NOT IN ('denied', 'cancelled');

  IF v_taken >= v_slot.capacity THEN
    RAISE EXCEPTION 'slot_full:%', v_slot_id USING ERRCODE = 'P0001';
  END IF;

  v_total := v_package.price;
  IF v_pickup THEN
    SELECT price INTO v_addon_price FROM service_addons WHERE id = 'pickup_delivery';
    v_total := v_total + coalesce(v_addon_price, 0);
  END IF;
  IF v_priority THEN
    SELECT price INTO v_addon_price FROM service_addons WHERE id = 'priority';
    v_total := v_total + coalesce(v_addon_price, 0);
  END IF;

  v_reference := 'SR-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                 || '-' || lpad(nextval('service_reference_seq')::text, 5, '0');

  INSERT INTO service_requests (
    user_id, customer_name, customer_email, customer_phone,
    package_id, package_name, service_date, service_time_slot, scheduled_date,
    priority_booking, pickup_delivery, total_price, bike_brand, bike_model,
    problem_description, bike_photos, invoice_url, status, reference,
    idempotency_key, created_at
  ) VALUES (
    auth.uid(), v_name, v_email, v_phone,
    v_package_id, v_package.name, v_date::text, v_slot_id, v_date,
    v_priority, v_pickup, v_total, v_bike_brand, v_bike_model,
    v_problem, coalesce(v_photos, '{}'::text[]), v_invoice, 'received', v_reference,
    p_idempotency_key, now()
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id', v_id,
    'reference', v_reference,
    'total_price', v_total,
    'created', true
  );
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing FROM service_requests WHERE idempotency_key = p_idempotency_key;
      IF FOUND THEN
        IF v_existing.user_id IS NOT DISTINCT FROM auth.uid() AND v_existing.customer_phone = v_phone THEN
          RETURN jsonb_build_object(
            'id', v_existing.id,
            'reference', v_existing.reference,
            'total_price', v_existing.total_price,
            'created', false
          );
        END IF;
        RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_service_request(jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_service_request(jsonb, uuid) TO anon, authenticated;

-- ------------------------------------------------------------
-- customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION customer_decide_estimate(p_estimate_id uuid, p_decision text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_estimate service_estimates;
  v_req service_requests;
  v_new_status text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  -- Matching ownership in the same lookup means a wrong-owner estimate and a missing one produce the exact same
  -- NOT FOUND path below, the same way customer_cancel_order() hides another customer's order (Phase 3).
  SELECT e.* INTO v_estimate
  FROM service_estimates e
  JOIN service_requests sr ON sr.id = e.service_request_id
  WHERE e.id = p_estimate_id AND sr.user_id = v_uid
  FOR UPDATE OF e;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF v_estimate.status <> 'pending' THEN
    RAISE EXCEPTION 'estimate_not_pending' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'invalid_decision' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = v_estimate.service_request_id FOR UPDATE;

  -- P9-02: the request itself must still be awaiting this very decision. Without this, an admin who
  -- moved the request on (e.g. straight from awaiting-approval to in-service/cancelled, bypassing the
  -- customer) left the estimate 'pending' and this RPC would rewrite a finished/cancelled job.
  -- admin_set_service_status() now supersedes any pending estimate the moment it leaves
  -- awaiting-approval, so this check is normally redundant with the one above - it is kept as the
  -- authoritative guard in its own right, same error code (there is no "pending decision" either way).
  IF v_req.status <> 'awaiting-approval' THEN
    RAISE EXCEPTION 'estimate_not_pending' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_decision = 'approve' THEN
    UPDATE service_estimates
    SET status = 'approved', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    UPDATE service_requests SET status = 'in-service', approved_estimate_total = v_estimate.total WHERE id = v_req.id;
    v_new_status := 'in-service';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'approved', 'customer', v_uid, p_note);
  ELSE
    UPDATE service_estimates
    SET status = 'rejected', decided_at = now(), decided_by = v_uid, decision_note = p_note
    WHERE id = p_estimate_id;

    -- "estimate rejected - bike ready for collection" is an ORCH assumption (contract's Phase 6 section), flagged
    -- for the owner: a rejected estimate means the customer declined the proposed work, so the bike goes back to
    -- them as-is rather than staying in the workshop queue.
    UPDATE service_requests SET status = 'ready' WHERE id = v_req.id;
    v_new_status := 'ready';

    INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
    VALUES (v_req.id, 'estimate', 'pending', 'rejected', 'customer', v_uid, p_note);
  END IF;

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (
    v_req.id, 'status', v_req.status, v_new_status, 'customer', v_uid,
    CASE WHEN p_decision = 'reject' THEN 'estimate rejected - bike ready for collection' ELSE NULL END
  );

  RETURN jsonb_build_object('estimate_id', p_estimate_id, 'decision', p_decision, 'status', v_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION customer_decide_estimate(uuid, text, text) TO anon, authenticated;
-- anon is granted on purpose, same reasoning as Phase 3's customer_cancel_order(): an anon call always has
-- auth.uid() IS NULL and hits the not_authenticated branch above immediately.

-- ------------------------------------------------------------
-- admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_service_status(p_request_id uuid, p_new_status text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_previous text;
  v_allowed boolean;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_status NOT IN ('received', 'diagnosing', 'awaiting-approval', 'in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = 'P0001';
  END IF;

  -- "awaiting-approval" is reached only via admin_create_estimate(), never set directly.
  IF p_new_status = 'awaiting-approval' THEN
    RAISE EXCEPTION 'use_estimate' USING ERRCODE = 'P0001';
  END IF;

  v_previous := v_req.status;

  v_allowed := CASE v_previous
    WHEN 'received' THEN p_new_status IN ('diagnosing', 'in-service', 'denied', 'cancelled')
    WHEN 'diagnosing' THEN p_new_status IN ('in-service', 'denied', 'cancelled')
    WHEN 'awaiting-approval' THEN p_new_status IN ('in-service', 'cancelled')
    WHEN 'in-service' THEN p_new_status = 'ready'
    WHEN 'ready' THEN p_new_status = 'delivered'
    ELSE false
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid_transition:%->%', v_previous, p_new_status USING ERRCODE = 'P0001';
  END IF;

  -- Transaction-local: cleared automatically at COMMIT/ROLLBACK, never leaks into another request.
  PERFORM set_config('probikers.allow_service_change', 'on', true);

  IF p_new_status = 'cancelled' THEN
    UPDATE service_requests
    SET status = p_new_status, cancelled_at = now(), cancel_reason = p_note
    WHERE id = p_request_id;
  ELSE
    UPDATE service_requests SET status = p_new_status WHERE id = p_request_id;
  END IF;

  -- P9-02: supersede any pending estimate for this request. p_new_status can never be
  -- 'awaiting-approval' (guarded above), so this always applies - a pending estimate's "awaiting
  -- approval" window ends exactly when the admin moves the request anywhere else, whether or not the
  -- customer ever decided it.
  UPDATE service_estimates SET status = 'superseded' WHERE service_request_id = p_request_id AND status = 'pending';

  INSERT INTO service_status_history (service_request_id, kind, from_value, to_value, actor_role, actor_id, note)
  VALUES (p_request_id, 'status', v_previous, p_new_status, 'admin', auth.uid(), p_note);

  RETURN jsonb_build_object('request_id', p_request_id, 'previous_status', v_previous, 'status', p_new_status);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_set_service_status(uuid, text, text) TO anon, authenticated;
-- Granted broadly (like is_admin() itself); is_admin() is the real gate.

-- ============================================================
-- ROLLBACK
-- ============================================================
-- -- There is no clean "rollback" for a CREATE OR REPLACE: restoring the Phase 2/6 bodies means
-- -- re-running supabase/sql/phase-02/003_service_requests_rpc.sql's create_service_request() and
-- -- supabase/sql/phase-06/002_service_rpcs.sql's customer_decide_estimate()/admin_set_service_status()
-- -- definitions.

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/006_reviews_and_rls.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 006: REVIEW MODERATION (P9-09), ENQUIRIES RLS (P9-07), VERIFIED REGISTRATION EMAIL (P9-10)
-- ============================================================
-- Requires 001_helpers_and_settings.sql (auth_confirmed_email()) and Phase 2
-- (supabase/sql/phase-02/005_rls_lockdown.sql) / Phase 8 (supabase/sql/phase-08/001_event_registrations.sql)
-- to already be applied.
--
-- P9-09: product_reviews gains is_approved boolean NOT NULL DEFAULT false. Existing rows are backfilled
-- to true (so reviews already live stay visible) the FIRST time this file runs only - the backfill is
-- guarded by "did the column already exist", so a later re-run (idempotency, or the owner re-applying
-- this file) never re-approves a review an admin has since hidden. product_reviews_public now shows
-- only approved rows; the admin approves/hides through the EXISTING admin UPDATE policy on the base
-- table (no new RPC needed - product_reviews_update is already is_admin()-only).
--
-- P9-07: enquiries_select now checks auth_confirmed_email() (SECURITY DEFINER, only returns an email
-- when email_confirmed_at IS NOT NULL) instead of trusting the raw auth.jwt() ->> 'email' claim, which
-- says nothing about whether that email was ever confirmed.
--
-- P9-10: admin_event_registrations returns auth.users.email (the verified login email) instead of
-- preferring the client-writable profiles.email, which anyone can set to any string.
--
-- Affects: adds one column + one CHECK-free backfill to product_reviews (first run only); replaces one
-- view; replaces two policies (DROP POLICY IF EXISTS + CREATE POLICY, same names); CREATE OR REPLACEs
-- one function. Touches no existing orders/service data.
--
-- Idempotent: the column-add + backfill is wrapped in a DO block that only runs once (see above);
-- everything else (CREATE OR REPLACE VIEW/FUNCTION, DROP POLICY IF EXISTS + CREATE POLICY) is safe to
-- repeat as written.
-- ============================================================

-- ------------------------------------------------------------
-- product_reviews.is_approved (+ one-time backfill) and product_reviews_public
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'product_reviews' AND column_name = 'is_approved'
  ) THEN
    ALTER TABLE product_reviews ADD COLUMN is_approved boolean NOT NULL DEFAULT false;
    -- One-time backfill: reviews that were already live before this migration stay visible. Guarded by
    -- the IF above so a later re-run of this file never re-approves a review an admin has since hidden.
    UPDATE product_reviews SET is_approved = true;
  END IF;
END $$;

CREATE OR REPLACE VIEW product_reviews_public WITH (security_invoker = false) AS
SELECT id, product_id, product_name, customer_name, rating, review_text,
       admin_reply, replied_at, created_at
FROM product_reviews
WHERE is_approved = true;

GRANT SELECT ON product_reviews_public TO anon, authenticated;

-- ------------------------------------------------------------
-- enquiries_select (P9-07)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
CREATE POLICY "enquiries_select" ON enquiries
  FOR SELECT
  USING (lower(email) = lower(coalesce(auth_confirmed_email(), '')) OR is_admin());

-- ------------------------------------------------------------
-- admin_event_registrations(p_event_id uuid) - CREATE OR REPLACE from phase-08/001 (P9-10)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_event_registrations(p_event_id uuid)
RETURNS TABLE (
  registration_id uuid,
  user_id uuid,
  full_name text,
  email text,
  status text,
  registered_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  SELECT r.id, r.user_id, p.full_name, u.email, r.status, r.created_at
  FROM event_registrations r
  LEFT JOIN profiles p ON p.id = r.user_id
  LEFT JOIN auth.users u ON u.id = r.user_id
  WHERE r.event_id = p_event_id
  ORDER BY r.created_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_event_registrations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_event_registrations(uuid) TO anon, authenticated;
-- Granted broadly (like every other admin_* RPC in this codebase); is_admin() is the real gate.

-- ============================================================
-- ROLLBACK (run manually, in this order, if this file must be reverted)
-- ============================================================
-- -- Restores the Phase 8 body (profiles.email preferred over auth.users.email):
-- -- re-run supabase/sql/phase-08/001_event_registrations.sql's admin_event_registrations() definition.
-- DROP POLICY IF EXISTS "enquiries_select" ON enquiries;
-- CREATE POLICY "enquiries_select" ON enquiries
--   FOR SELECT
--   USING (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) OR is_admin());
-- CREATE OR REPLACE VIEW product_reviews_public WITH (security_invoker = false) AS
-- SELECT id, product_id, product_name, customer_name, rating, review_text,
--        admin_reply, replied_at, created_at
-- FROM product_reviews;
-- -- Leaves is_approved in place (dropping it is a separate, deliberate decision - existing reviews
-- -- would otherwise all need re-backfilling to stay visible under the restored, unfiltered view):
-- -- ALTER TABLE product_reviews DROP COLUMN IF EXISTS is_approved;

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/007_trigger_grants.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 007: TRIGGER FUNCTION GRANTS (P9-14)
-- ============================================================
-- Requires supabase/sql/phase-04/002_stock_triggers.sql to already be applied.
--
-- stock_movements_sale_fn() and db_products_opening_fn() are trigger functions (RETURNS trigger), so
-- Postgres refuses to call them directly outside a trigger context - they are not exploitable as-is,
-- and functionGrants.test.ts's allowlist already excludes every trigger-return-type function for
-- exactly that reason. They were only ever REVOKEd FROM PUBLIC (phase-04/002_stock_triggers.sql), not
-- also from anon/authenticated directly, which is the same gap the 2026-11-18 hotfix closed for
-- _release_order_stock(): Supabase's default privileges grant EXECUTE on a new function to anon and
-- authenticated directly, so revoking from PUBLIC alone is not enough. This file closes that gap for
-- these two, for defense-in-depth/consistency with every other function in this codebase.
--
-- Affects: revokes two EXECUTE grants. Touches no data, no behaviour (the triggers still fire exactly
-- as before - this only removes a privilege nothing could ever legitimately use).
--
-- Idempotent: REVOKE is safe to repeat.
-- ============================================================

REVOKE EXECUTE ON FUNCTION stock_movements_sale_fn() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION db_products_opening_fn() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, if this file must be reverted - restores the phase-04 grant state)
-- ============================================================
-- GRANT EXECUTE ON FUNCTION stock_movements_sale_fn() TO anon, authenticated;
-- GRANT EXECUTE ON FUNCTION db_products_opening_fn() TO anon, authenticated;

-- ------------------------------------------------------------
-- File: supabase/sql/phase-09/008_notification_claim.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 9 - 008: claim_notifications() safety net against an endless reclaim loop (R-05)
-- ============================================================
-- docs/testing/phase-09-code-review.md R-05: if complete_notification is ever missing, signature-
-- mismatched, or simply never reached (Edge Function crash, a partial/out-of-order deploy), a row
-- stuck in 'sending' is reclaimed every time its 10-minute lease (next_attempt_at) expires, with
-- `attempts` incremented and NO cap - only complete_notification ever looked at the attempt count, so
-- without it a row can be re-sent forever. This file closes that gap in claim_notifications() itself,
-- independently of whether complete_notification ever runs.
--
-- Requires the full Phase 5 (001, 002, 004) to already be applied - this is a CREATE OR REPLACE of
-- 002's claim_notifications() (untouched by 004) starting from its current body.
--
-- What changes:
--   1. claim_notifications() first marks every row with attempts >= 5 that is still 'pending' or
--      'sending' AND past its next_attempt_at (a stale 'sending' row's 10-minute lease has expired, by
--      construction of the SAME next_attempt_at this function sets) as 'failed', with
--      last_error = 'max_attempts_exceeded' only when last_error is empty (an existing error message
--      from the last real attempt is kept). Such rows are then excluded from the claim below, in the
--      same statement-set, so they can never be reclaimed and re-sent again.
--   2. Idempotently drops the old 4-argument complete_notification(uuid, boolean, text, text)
--      overload if it is still present, alongside the current 5-argument one (defense-in-depth: 004
--      already drops it before (re)creating the 5-argument version, but this re-asserts the invariant
--      at the end of the applied stack too, in case 002 is ever re-applied after 004 on a live
--      project - which would otherwise recreate the 4-argument overload next to the 5-argument one and
--      make PostgREST refuse to pick either, per the review's own note).
--
-- Interaction with complete_notification's own schedule: 004's documented backoff is "1 initial
-- attempt + 5 retries ... 'failed' after the 6th failed attempt" (attempts reaches 6 before
-- complete_notification marks it failed). This file's threshold (attempts >= 5) is reached one retry
-- earlier - a row that failed 5 times (attempts = 5, waiting out its 240-minute backoff) is now failed
-- by claim_notifications itself the next time it would otherwise be reclaimed for a 6th attempt,
-- instead of being handed to the Edge Function one more time. In exchange for closing the unbounded-
-- reclaim gap, this caps the real number of send attempts at 5 rather than 6. Flagged for ORCH/the
-- owner: this is the deliberate trade-off asked for (attempts >= 5), not an accidental one.
--
-- Affects: CREATE OR REPLACEs one function; DROP FUNCTION IF EXISTS on an overload that should already
-- be gone. Touches no existing data by itself - a 'sending' row already past its lease with
-- attempts >= 5 only gets marked 'failed' the next time claim_notifications() runs (the cron-scheduled
-- Edge Function invocation, roughly once a minute), not retroactively on apply.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE, DROP FUNCTION IF EXISTS.
-- ============================================================

CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- R-05 safety net: close out any row that has already used up 5 attempts and is still sitting
  -- 'pending' (waiting out its backoff) or 'sending' (its lease expired - next_attempt_at <= now(),
  -- the same column/comparison this function uses for staleness everywhere else) WITHOUT ever being
  -- completed. This never depends on complete_notification being called at all.
  UPDATE notification_outbox
  SET status = 'failed',
      last_error = coalesce(nullif(btrim(last_error), ''), 'max_attempts_exceeded')
  WHERE status IN ('pending', 'sending') AND attempts >= 5 AND next_attempt_at <= now();

  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT id FROM notification_outbox
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now() AND attempts < 5
    ORDER BY next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

-- Supabase grants EXECUTE on new/replaced public functions to anon and authenticated directly, so
-- revoking from PUBLIC alone is not enough (same 2026-11-18 hotfix gap). service_role only.
REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- Defense-in-depth re-assertion of 004's own drop (see the file header above).
DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);

-- ============================================================
-- ROLLBACK (run manually, if this file must be reverted - restores 002's claim_notifications body)
-- ============================================================
-- -- Re-run supabase/sql/phase-05/002_notification_rpcs.sql's claim_notifications() definition.
