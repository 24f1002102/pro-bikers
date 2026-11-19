-- ============================================================
-- PRO-BIKERS PHASE 5 CONSOLIDATED ALL-IN-ONE SQL SCRIPT
-- Phase 5: Notification Outbox & Trigger Functions
-- Safe, idempotent, run directly in Supabase SQL Editor.
-- Apply only after Phases 6 and 7. Rollout order: 02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08 -> 09.
-- (docs/testing/phase-09-code-review.md R-11: this bundle's own functions reference columns and
-- tables Phase 6/7 add - applying it out of order fails safely, inside one transaction, but confuses
-- the owner. See PHASE_4_THROUGH_8_MASTER.sql / PHASE_REMAINING_6_7_5_8.sql, which already apply the
-- phases in this order.)
-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/001_outbox.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 001: NOTIFICATION OUTBOX (app_settings, notification_outbox, event triggers)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md. Implements the transactional outbox: every
-- notification-worthy event (order placed, order status change, service booked, service
-- status change, estimate ready, service rescheduled) is recorded by an AFTER INSERT
-- trigger, inside the same transaction as the event itself, as a row in
-- `notification_outbox`. Nothing in this file sends an email - sending happens later,
-- outside this transaction, by the Edge Function (`supabase/functions/send-notifications/`)
-- via the RPCs in 002_notification_rpcs.sql.
--
-- Affects: adds two new tables (app_settings, notification_outbox), four new trigger
-- functions + triggers (on order_status_history, service_requests, service_status_history,
-- service_estimates), and two small internal helper functions. Touches no existing data -
-- these are AFTER INSERT triggers, so they only fire on rows written from this point
-- forward; nothing already in order_status_history / service_status_history is backfilled
-- into the outbox (and the backfill rows those tables already carry, from Phase 3's and
-- Phase 6's own migrations, are explicitly excluded below even if re-inserted by hand).
--
-- Idempotent: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS, the seed INSERT uses
-- ON CONFLICT DO NOTHING, CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS before CREATE
-- TRIGGER, DROP POLICY IF EXISTS before CREATE POLICY.
--
-- Requires supabase/sql/phase-03/001_order_status.sql (order_status_history) and
-- supabase/sql/phase-06/001_service_status.sql / 002_service_rpcs.sql (service_status_history,
-- service_estimates) to already be applied.
--
-- APPLY ORDER: 001 -> 002, applied together, back to back, in one sitting (same reasoning as
-- every other phase's README "Apply order" - 002_notification_rpcs.sql's claim/complete
-- RPCs operate on the table this file creates, though unlike Phase 3/6 there is no guard
-- trigger here that would reject anything in between: these triggers only ever INSERT, so
-- applying 001 alone is harmless, it just means outbox rows pile up with nothing yet able
-- to claim them until 002 is applied too).
-- ============================================================

-- ------------------------------------------------------------
-- app_settings
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO app_settings (key, value)
VALUES ('store_notify_email', ''), ('store_name', 'Pro Bikers')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;

-- SELECT and UPDATE to admin only, per the contract. In practice every write also goes
-- through `admin_set_setting()` (002_notification_rpcs.sql), which whitelists the key and
-- validates the value before writing; this policy additionally allows an admin's direct
-- `.from('app_settings').update(...)` to succeed (the contract's literal instruction -
-- unlike notification_outbox, which has no client write policy at all). No INSERT/DELETE
-- policy: the two rows above are seeded once by this migration; there is no product need
-- to add or remove a setting from the client.
DROP POLICY IF EXISTS "app_settings_select" ON app_settings;
CREATE POLICY "app_settings_select" ON app_settings
  FOR SELECT
  USING (is_admin());

-- ORCH (integration): no client UPDATE policy. admin_set_setting() is the only writer, so its
-- whitelist and email validation cannot be bypassed with a direct PostgREST update.
DROP POLICY IF EXISTS "app_settings_update" ON app_settings;

-- ------------------------------------------------------------
-- notification_outbox
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  recipient text, -- NULL means skipped (no email on file for this audience)
  audience text CHECK (audience IN ('customer', 'store')),
  subject_ref uuid, -- the order or service request id
  payload jsonb NOT NULL,
  dedupe_key text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int NOT NULL DEFAULT 0,
  -- Doubles as "claimable not before this time" for BOTH 'pending' and 'sending' rows: a
  -- freshly-inserted pending row defaults to now() (claimable immediately); claim_notifications
  -- pushes it forward by 10 minutes while 'sending' (so a crashed worker's claim is retried,
  -- not retried every second); complete_notification pushes it forward again on a retriable
  -- failure, per the backoff schedule.
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS notification_outbox_status_next_attempt_idx
  ON notification_outbox (status, next_attempt_at);

ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;

-- SELECT to admin only. No INSERT/UPDATE/DELETE policy at all: rows are written exclusively
-- by the triggers below (SECURITY DEFINER, not subject to RLS) and by the service-role-only
-- RPCs in 002_notification_rpcs.sql (also SECURITY DEFINER). No client, admin or otherwise,
-- can write this table directly.
DROP POLICY IF EXISTS "notification_outbox_select" ON notification_outbox;
CREATE POLICY "notification_outbox_select" ON notification_outbox
  FOR SELECT
  USING (is_admin());

-- ------------------------------------------------------------
-- Internal helpers (not granted to anyone; called only from the SECURITY DEFINER trigger
-- functions below, which run with their owner's privileges and so need no EXECUTE grant of
-- their own on these, the same pattern as Phase 4's _release_order_stock()).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION _notification_store_name()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT value FROM app_settings WHERE key = 'store_name'), 'Pro Bikers');
$$;

REVOKE EXECUTE ON FUNCTION _notification_store_name() FROM PUBLIC, anon, authenticated;

-- The payload shared by `order_placed` and `order_status`: order number, customer name, the
-- items snapshot (already carries name/size/color/quantity/price/line_total - see
-- create_order()'s v_items_snapshot), the total, and tracking info when present. Carrying
-- everything the template needs means the Edge Function does no extra reads (contract).
CREATE OR REPLACE FUNCTION _notification_order_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'order_number', p_order.order_number,
    'customer_name', p_order.customer_name,
    'items', coalesce(p_order.items, '[]'::jsonb),
    'total_amount', p_order.total_amount,
    'delivery_preference', p_order.delivery_preference,
    'delivery_method', p_order.delivery_method,
    'courier_name', p_order.courier_name,
    'tracking_number', p_order.tracking_number,
    'tracking_url', p_order.tracking_url
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_payload(orders) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Event: order_placed, order_status (source: order_status_history)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_order_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
  v_customer_email text;
  v_store_email text;
  v_payload jsonb;
BEGIN
  -- Only 'status' history rows notify. 'payment' rows (admin_set_payment_status, Phase 3)
  -- are not in the contract's event table.
  IF NEW.kind <> 'status' THEN
    RETURN NEW;
  END IF;

  -- Backfilled rows (Phase 3's own migration, or any future hand-run backfill written the
  -- same way) must never create outbox rows.
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; order_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_order.customer_email, '')), '');

  IF NEW.from_value IS NULL AND NEW.to_value = 'placed' THEN
    v_payload := _notification_order_payload(v_order);

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'order_placed', v_customer_email, 'customer', v_order.id, v_payload,
      'order_placed:' || v_order.id || ':customer',
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
    IF v_store_email IS NOT NULL THEN
      INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
      VALUES (
        'order_placed', v_store_email, 'store', v_order.id, v_payload,
        'order_placed:' || v_order.id || ':store', 'pending'
      )
      ON CONFLICT (dedupe_key) DO NOTHING;
    END IF;

  -- `admin_set_dispatch` also inserts a 'status' history row, but with from_value =
  -- to_value (the order's status did not change) - IS DISTINCT FROM is false for that row,
  -- so it is correctly excluded here without a separate check.
  ELSIF NEW.from_value IS DISTINCT FROM NEW.to_value
        AND NEW.to_value IN ('confirmed', 'shipped', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'delivery_failed', 'cancelled', 'returned') THEN
    v_payload := _notification_order_payload(v_order) || jsonb_build_object('new_status', NEW.to_value);

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'order_status', v_customer_email, 'customer', v_order.id, v_payload,
      'order_status:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_order_status_history_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
CREATE TRIGGER notify_order_status_history
  AFTER INSERT ON order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_order_status_history_fn();

-- ------------------------------------------------------------
-- Event: service_booked (source: AFTER INSERT on service_requests)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_booked_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_email text;
  v_store_email text;
  v_payload jsonb;
BEGIN
  v_customer_email := nullif(btrim(coalesce(NEW.customer_email, '')), '');
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(NEW.reference, NEW.id::text),
    'customer_name', NEW.customer_name,
    'package_name', NEW.package_name,
    'service_date', NEW.service_date,
    'service_time_slot', NEW.service_time_slot,
    'total_price', NEW.total_price
  );

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
  VALUES (
    'service_booked', v_customer_email, 'customer', NEW.id, v_payload,
    'service_booked:' || NEW.id || ':customer',
    CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
  IF v_store_email IS NOT NULL THEN
    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_booked', v_store_email, 'store', NEW.id, v_payload,
      'service_booked:' || NEW.id || ':store', 'pending'
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_booked_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
CREATE TRIGGER notify_service_booked
  AFTER INSERT ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_booked_fn();

-- ------------------------------------------------------------
-- Events: service_status, service_rescheduled (source: service_status_history)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_customer_email text;
  v_payload jsonb;
BEGIN
  -- Backfilled rows (Phase 6's own migration) must never create outbox rows. Phase 6's
  -- backfill only ever writes kind = 'status', but the check is kept general in case a
  -- future hand-run backfill writes some other kind the same way.
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; service_request_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_req.customer_email, '')), '');

  IF NEW.kind = 'status' AND NEW.to_value IN ('in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    v_payload := jsonb_build_object(
      'store_name', _notification_store_name(),
      'reference', coalesce(v_req.reference, v_req.id::text),
      'customer_name', v_req.customer_name,
      'package_name', v_req.package_name,
      'new_status', NEW.to_value
    );

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_status', v_customer_email, 'customer', v_req.id, v_payload,
      'service_status:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

  ELSIF NEW.kind = 'schedule' THEN
    -- v_req was read after this request's own UPDATE (same function call, earlier
    -- statement in the RPC) already committed within this transaction, so it already
    -- carries the NEW schedule, not the old one - exactly what the customer needs to see.
    v_payload := jsonb_build_object(
      'store_name', _notification_store_name(),
      'reference', coalesce(v_req.reference, v_req.id::text),
      'customer_name', v_req.customer_name,
      'package_name', v_req.package_name,
      'service_date', v_req.service_date,
      'service_time_slot', v_req.service_time_slot
    );

    INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
    VALUES (
      'service_rescheduled', v_customer_email, 'customer', v_req.id, v_payload,
      'service_rescheduled:' || NEW.id,
      CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_status_history_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
CREATE TRIGGER notify_service_status_history
  AFTER INSERT ON service_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_status_history_fn();

-- ------------------------------------------------------------
-- Event: estimate_ready (source: INSERT on service_estimates with status 'pending')
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_estimate_ready_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_customer_email text;
  v_payload jsonb;
BEGIN
  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW; -- defensive; service_request_id is a FK, this should never happen
  END IF;

  v_customer_email := nullif(btrim(coalesce(v_req.customer_email, '')), '');
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(v_req.reference, v_req.id::text),
    'customer_name', v_req.customer_name,
    'package_name', v_req.package_name,
    'items', NEW.items,
    'total', NEW.total
  );

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status)
  VALUES (
    'estimate_ready', v_customer_email, 'customer', NEW.service_request_id, v_payload,
    'estimate_ready:' || NEW.id,
    CASE WHEN v_customer_email IS NULL THEN 'skipped' ELSE 'pending' END
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_estimate_ready_fn() FROM PUBLIC;

DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
CREATE TRIGGER notify_estimate_ready
  AFTER INSERT ON service_estimates
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION notify_estimate_ready_fn();

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 5 must be reverted)
-- ============================================================
-- DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
-- DROP FUNCTION IF EXISTS notify_estimate_ready_fn();
-- DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
-- DROP FUNCTION IF EXISTS notify_service_status_history_fn();
-- DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
-- DROP FUNCTION IF EXISTS notify_service_booked_fn();
-- DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
-- DROP FUNCTION IF EXISTS notify_order_status_history_fn();
-- DROP FUNCTION IF EXISTS _notification_order_payload(orders);
-- DROP FUNCTION IF EXISTS _notification_store_name();
-- DROP POLICY IF EXISTS "notification_outbox_select" ON notification_outbox;
-- DROP TABLE IF EXISTS notification_outbox;
-- DROP POLICY IF EXISTS "app_settings_update" ON app_settings;
-- DROP POLICY IF EXISTS "app_settings_select" ON app_settings;
-- DROP TABLE IF EXISTS app_settings;
-- -- Run 002's rollback BEFORE this one: the RPCs there operate on notification_outbox/app_settings.


-- ============================================================

-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/002_notification_rpcs.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 002: NOTIFICATION RPCs (claim, complete, admin retry, admin settings)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md "RPCs". Requires 001_outbox.sql to already be
-- applied (notification_outbox, app_settings).
--
-- Affects: adds four new functions. Touches no existing data by itself.
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- Service-role-only functions: `claim_notifications` and `complete_notification` are
-- REVOKEd from PUBLIC, `anon` and `authenticated` explicitly, and GRANTed only to
-- `service_role`. PGlite (src/test/sql/phase05.test.ts) has no `service_role` JWT path to exercise through
-- `sb.as(...)`; the contract's own instruction is to call these as the superuser instead
-- (`sb.db.query(...)` / `sb.admin(...)`, which PGlite's harness never assigns a role to -
-- see src/test/sql/supabaseDb.ts). PostgreSQL superusers bypass every privilege check,
-- including a function's EXECUTE grant, so that path succeeds regardless of the GRANT
-- below; `sb.as({role: 'anon', ...}, ...)` / `sb.as({role: 'authenticated', ...}, ...)` on
-- the same call correctly hits "permission denied for function ..." because neither role
-- was ever granted EXECUTE. This mirrors exactly how Supabase itself enforces this in
-- production: PostgREST (anon/authenticated) and the Edge Function's service-role client
-- are different Postgres roles, and only service_role holds this GRANT.
-- ============================================================

-- ------------------------------------------------------------
-- claim_notifications(p_limit int DEFAULT 20) RETURNS SETOF notification_outbox
-- ------------------------------------------------------------
-- Claims up to p_limit rows that are 'pending' with next_attempt_at <= now(), or 'sending'
-- and stale (next_attempt_at <= now(), which claim_notifications itself always sets 10
-- minutes into the future when it claims a row - see the comment on that column in
-- 001_outbox.sql - so a 'sending' row only becomes claimable again once a worker has held
-- it past that window without ever calling complete_notification). FOR UPDATE SKIP LOCKED
-- so two concurrent callers never claim the same row.
CREATE OR REPLACE FUNCTION claim_notifications(p_limit int DEFAULT 20)
RETURNS SETOF notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE notification_outbox o
  SET status = 'sending',
      attempts = o.attempts + 1,
      next_attempt_at = now() + interval '10 minutes'
  WHERE o.id IN (
    SELECT id FROM notification_outbox
    WHERE status IN ('pending', 'sending') AND next_attempt_at <= now()
    ORDER BY next_attempt_at
    LIMIT greatest(coalesce(p_limit, 20), 0)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING o.*;
END;
$$;

-- REVOKE FROM PUBLIC alone is not enough here, unlike every admin_*/customer_* RPC
-- elsewhere in this codebase: Supabase's own default grants (and this repo's PGlite stub,
-- see src/test/sql/supabaseDb.ts's `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON FUNCTIONS TO
-- anon, authenticated, service_role`) give anon and authenticated EXECUTE on every new
-- function as a specific-role grant, not merely via PUBLIC - revoking PUBLIC's grant never
-- touches that. anon/authenticated must be revoked explicitly for a function to be truly
-- service_role-only.
REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_notifications(int) TO service_role;

-- ------------------------------------------------------------
-- complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
-- ------------------------------------------------------------
-- On success: 'sent', with sent_at and provider_id set. On failure: back to 'pending' with
-- the next backoff delay (1, 5, 15 or 60 minutes, keyed off the attempt count
-- claim_notifications already incremented) while attempts < 5, otherwise 'failed'.
CREATE OR REPLACE FUNCTION complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL
    WHERE id = p_id;
  ELSIF v_row.attempts < 5 THEN
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = p_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          WHEN 4 THEN interval '60 minutes'
          ELSE interval '240 minutes'
        END)
    WHERE id = p_id;
  ELSE
    UPDATE notification_outbox
    SET status = 'failed', last_error = p_error
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) TO service_role;

-- ------------------------------------------------------------
-- admin_retry_notification(p_id uuid) RETURNS jsonb
-- ------------------------------------------------------------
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

  IF v_row.status <> 'failed' THEN
    RAISE EXCEPTION 'invalid_transition:%->pending', v_row.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE notification_outbox
  SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL
  WHERE id = p_id;

  RETURN jsonb_build_object('id', p_id, 'status', 'pending');
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_retry_notification(uuid) TO anon, authenticated;
-- Granted broadly, like every other admin_* RPC in this codebase: is_admin() is the real gate.

-- ------------------------------------------------------------
-- admin_set_setting(p_key text, p_value text) RETURNS jsonb
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION admin_set_setting(p_key text, p_value text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_value text := coalesce(p_value, '');
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_key NOT IN ('store_notify_email', 'store_name') THEN
    RAISE EXCEPTION 'invalid_setting' USING ERRCODE = 'P0001';
  END IF;

  IF p_key = 'store_notify_email' AND btrim(v_value) <> ''
     AND v_value !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_setting:store_notify_email' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 5 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_set_setting(text, text);
-- REVOKE EXECUTE ON FUNCTION admin_retry_notification(uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_retry_notification(uuid);
-- REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text) FROM service_role;
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);
-- REVOKE EXECUTE ON FUNCTION claim_notifications(int) FROM service_role;
-- DROP FUNCTION IF EXISTS claim_notifications(int);
-- -- Run this file's rollback BEFORE 001's: these functions operate on the tables 001 adds.


-- ------------------------------------------------------------
-- File: supabase/sql/phase-05/004_notification_events_v2.sql
-- ------------------------------------------------------------
-- ============================================================
-- Phase 5 - 004: NOTIFICATION EVENTS v2 (store copies, enquiries, product queries, review
-- replies, per-recipient rate limit, permanent failures, corrected backoff, retention)
-- ============================================================
-- See docs/orchestration/phase-05-contract.md, section "v2 (feature/email-notifications)".
--
-- Requires 001_outbox.sql and 002_notification_rpcs.sql to already be applied, plus the
-- Phase 3/6/7 objects they depend on. APPLY ORDER: 001 -> 002 -> 004. On a database that
-- already has 001 + 002, apply THIS FILE ONLY. 004 replaces (CREATE OR REPLACE) the four
-- trigger functions from 001 and redefines three RPCs from 002. If 002 is ever re-run
-- after 004, re-run 004 afterwards too: 002 would restore the v1 RPC bodies.
--
-- What changes:
--   1. notification_outbox gains `skip_reason` ('no_recipient' | 'invalid_recipient' |
--      'throttled') and a recipient/created_at index used by the rate limit.
--   2. Every trigger now enqueues through `_notify_enqueue()`, which:
--        - skips (skip_reason 'no_recipient') when there is no email;
--        - skips (skip_reason 'invalid_recipient') when the address is not a valid email;
--        - for CUSTOMER emails only, skips (skip_reason 'throttled') once that address has had
--          `customer_email_hourly_limit` (app_settings, default 10) non-skipped emails in the
--          last hour. This limits how far guest checkout/booking/contact forms (which accept
--          any typed address) can be used to send mail to a third party.
--      Store emails go through `_notify_store()` (store_notify_email; never throttled).
--   3. New events:
--        order_status (store copy)       when a CUSTOMER cancels an order
--        service_status (store copy)     when a CUSTOMER cancels a service
--        service_rescheduled (store)     when a CUSTOMER reschedules
--        estimate_decided (store)        when a CUSTOMER approves or rejects an estimate
--        enquiry_received (customer + store)   new row in `enquiries` (Contact page, cart enquiry)
--        product_query_received (store)        new row in `product_queries`
--        query_reply (customer)                admin sets/changes product_queries.admin_reply
--        review_reply (customer)               admin sets/changes product_reviews.admin_reply
--   4. Store payloads carry what the store needs to act (phone, email, address, payment
--      method, delivery preference, bike and problem details); customer payloads do not.
--      Payloads also carry `placed_at`, slot labels, and `has_account` (drives dashboard links).
--   5. complete_notification(..., p_permanent boolean DEFAULT false): a permanent failure
--      (e.g. the provider rejected the address) is marked 'failed' at once, instead of being
--      retried. The backoff now matches the published schedule: 1 initial attempt + 5 retries
--      after 1, 5, 15, 60 and 240 minutes; 'failed' after the 6th failed attempt. A completion
--      for a row that is no longer 'sending' is ignored, so a late duplicate cannot overwrite
--      a newer state.
--   6. admin_retry_notification also re-queues 'throttled' skipped rows.
--   7. admin_set_setting whitelists two new keys: customer_email_hourly_limit (1-1000) and
--      notification_retention_days (7-3650). store_name must be 1-100 characters.
--   8. purge_notification_outbox(p_days int DEFAULT NULL), service_role only: deletes sent,
--      skipped and failed rows older than the retention period (app_settings
--      notification_retention_days, default 90). Scheduled daily in 003_schedule.sql.
--
-- Affects data: adds one nullable column and seeds two app_settings rows (ON CONFLICT DO
-- NOTHING). Existing outbox rows are untouched. The new triggers are AFTER INSERT / AFTER
-- UPDATE and only fire for rows written from now on; nothing is backfilled, so applying this
-- file sends no email for past enquiries, queries or replies.
--
-- Idempotent: ADD COLUMN / CREATE INDEX IF NOT EXISTS, ON CONFLICT DO NOTHING, CREATE OR
-- REPLACE FUNCTION, DROP FUNCTION IF EXISTS (old complete_notification signature), DROP
-- TRIGGER IF EXISTS before CREATE TRIGGER. Rollback section at the end.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Schema additions and settings
-- ------------------------------------------------------------
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS skip_reason text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_outbox_skip_reason_check') THEN
    ALTER TABLE notification_outbox ADD CONSTRAINT notification_outbox_skip_reason_check
      CHECK (skip_reason IS NULL OR skip_reason IN ('no_recipient', 'invalid_recipient', 'throttled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS notification_outbox_customer_recipient_created_idx
  ON notification_outbox (lower(recipient), created_at)
  WHERE audience = 'customer';

CREATE INDEX IF NOT EXISTS notification_outbox_created_at_idx
  ON notification_outbox (created_at);

INSERT INTO app_settings (key, value)
VALUES ('customer_email_hourly_limit', '10'), ('notification_retention_days', '90')
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------
-- 2. Internal helpers (granted to nobody; called only from SECURITY DEFINER triggers/RPCs)
-- ------------------------------------------------------------

-- Reads a whole-number setting defensively: a malformed value can never break the business
-- transaction that fired the trigger (admin_set_setting also validates before writing).
CREATE OR REPLACE FUNCTION _notification_int_setting(p_key text, p_default int)
RETURNS int
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    (SELECT CASE WHEN btrim(value) ~ '^[0-9]{1,6}$' THEN btrim(value)::int END FROM app_settings WHERE key = p_key),
    p_default
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_int_setting(text, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION _notification_slot_label(p_slot text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT label FROM service_slots WHERE id = p_slot), p_slot);
$$;

REVOKE EXECUTE ON FUNCTION _notification_slot_label(text) FROM PUBLIC, anon, authenticated;

-- The single write path into notification_outbox for every trigger.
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
  v_limit int;
  v_recent int;
BEGIN
  IF v_recipient IS NULL THEN
    v_status := 'skipped';
    v_reason := 'no_recipient';
  ELSIF length(v_recipient) > 254 OR v_recipient !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    v_status := 'skipped';
    v_reason := 'invalid_recipient';
  ELSIF p_audience = 'customer' THEN
    v_limit := greatest(_notification_int_setting('customer_email_hourly_limit', 10), 1);
    -- Serialise concurrent inserts for the same address so the count below is exact.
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
  END IF;

  INSERT INTO notification_outbox (event, recipient, audience, subject_ref, payload, dedupe_key, status, skip_reason)
  VALUES (p_event, v_recipient, p_audience, p_subject_ref, p_payload, p_dedupe_key, v_status, v_reason)
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_enqueue(text, text, text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- A store copy, only when store_notify_email is set. Never rate limited.
CREATE OR REPLACE FUNCTION _notify_store(p_event text, p_subject_ref uuid, p_payload jsonb, p_dedupe_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_store_email text;
BEGIN
  SELECT nullif(btrim(value), '') INTO v_store_email FROM app_settings WHERE key = 'store_notify_email';
  IF v_store_email IS NULL THEN
    RETURN;
  END IF;
  PERFORM _notify_enqueue(p_event, 'store', v_store_email, p_subject_ref, p_payload, p_dedupe_key);
END;
$$;

REVOKE EXECUTE ON FUNCTION _notify_store(text, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;

-- Customer-facing order payload (same signature as 001; now also placed_at, payment_method
-- and has_account).
CREATE OR REPLACE FUNCTION _notification_order_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'order_number', p_order.order_number,
    'customer_name', p_order.customer_name,
    'items', coalesce(p_order.items, '[]'::jsonb),
    'total_amount', p_order.total_amount,
    'payment_method', p_order.payment_method,
    'delivery_preference', p_order.delivery_preference,
    'delivery_method', p_order.delivery_method,
    'courier_name', p_order.courier_name,
    'tracking_number', p_order.tracking_number,
    'tracking_url', p_order.tracking_url,
    'placed_at', p_order.created_at,
    'has_account', p_order.user_id IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_payload(orders) FROM PUBLIC, anon, authenticated;

-- Store-facing order payload: the customer payload plus the details needed to fulfil it.
CREATE OR REPLACE FUNCTION _notification_order_store_payload(p_order orders)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _notification_order_payload(p_order) || jsonb_build_object(
    'customer_phone', p_order.customer_phone,
    'customer_email', p_order.customer_email,
    'delivery_address', p_order.delivery_address,
    'payment_status', p_order.payment_status
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_order_store_payload(orders) FROM PUBLIC, anon, authenticated;

-- Customer-facing service payload.
CREATE OR REPLACE FUNCTION _notification_service_payload(p_req service_requests)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'store_name', _notification_store_name(),
    'reference', coalesce(p_req.reference, p_req.id::text),
    'customer_name', p_req.customer_name,
    'package_name', p_req.package_name,
    'service_date', coalesce(p_req.scheduled_date::text, p_req.service_date),
    'service_time_slot', p_req.service_time_slot,
    'service_time_label', _notification_slot_label(p_req.service_time_slot),
    'total_price', p_req.total_price,
    'has_account', p_req.user_id IS NOT NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_service_payload(service_requests) FROM PUBLIC, anon, authenticated;

-- Store-facing service payload.
CREATE OR REPLACE FUNCTION _notification_service_store_payload(p_req service_requests)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _notification_service_payload(p_req) || jsonb_build_object(
    'customer_phone', p_req.customer_phone,
    'customer_email', p_req.customer_email,
    'bike_brand', p_req.bike_brand,
    'bike_model', p_req.bike_model,
    'problem_description', left(coalesce(p_req.problem_description, ''), 1000),
    'priority_booking', p_req.priority_booking,
    'pickup_delivery', p_req.pickup_delivery
  );
$$;

REVOKE EXECUTE ON FUNCTION _notification_service_store_payload(service_requests) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 3. Order events (source: order_status_history) - replaces 001's function body
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_order_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders;
BEGIN
  IF NEW.kind <> 'status' THEN
    RETURN NEW;
  END IF;

  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = NEW.order_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.from_value IS NULL AND NEW.to_value = 'placed' THEN
    PERFORM _notify_enqueue('order_placed', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order), 'order_placed:' || v_order.id || ':customer');
    PERFORM _notify_store('order_placed', v_order.id,
      _notification_order_store_payload(v_order), 'order_placed:' || v_order.id || ':store');

  ELSIF NEW.from_value IS DISTINCT FROM NEW.to_value
        AND NEW.to_value IN ('confirmed', 'shipped', 'out_for_delivery', 'ready_for_pickup', 'delivered', 'delivery_failed', 'cancelled', 'returned') THEN
    PERFORM _notify_enqueue('order_status', 'customer', v_order.customer_email, v_order.id,
      _notification_order_payload(v_order) || jsonb_build_object('new_status', NEW.to_value),
      'order_status:' || NEW.id);

    -- The store already knows about changes an admin makes; it needs to hear about a
    -- cancellation the customer made themselves.
    IF NEW.actor_role = 'customer' AND NEW.to_value = 'cancelled' THEN
      PERFORM _notify_store('order_status', v_order.id,
        _notification_order_store_payload(v_order) || jsonb_build_object(
          'new_status', NEW.to_value,
          'previous_status', NEW.from_value,
          'cancel_reason', left(coalesce(NEW.note, ''), 1000),
          'actor_role', NEW.actor_role
        ),
        'order_status:' || NEW.id || ':store');
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_order_status_history_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_order_status_history ON order_status_history;
CREATE TRIGGER notify_order_status_history
  AFTER INSERT ON order_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_order_status_history_fn();

-- ------------------------------------------------------------
-- 4. Service events - replaces 001's function bodies
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_service_booked_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('service_booked', 'customer', NEW.customer_email, NEW.id,
    _notification_service_payload(NEW), 'service_booked:' || NEW.id || ':customer');
  PERFORM _notify_store('service_booked', NEW.id,
    _notification_service_store_payload(NEW), 'service_booked:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_booked_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_service_booked ON service_requests;
CREATE TRIGGER notify_service_booked
  AFTER INSERT ON service_requests
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_booked_fn();

CREATE OR REPLACE FUNCTION notify_service_status_history_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
  v_estimate service_estimates;
BEGIN
  IF NEW.actor_role = 'system' AND coalesce(NEW.note, '') LIKE 'backfill%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.kind = 'status' AND NEW.to_value IN ('in-service', 'ready', 'delivered', 'denied', 'cancelled') THEN
    PERFORM _notify_enqueue('service_status', 'customer', v_req.customer_email, v_req.id,
      _notification_service_payload(v_req) || jsonb_build_object('new_status', NEW.to_value),
      'service_status:' || NEW.id);

    IF NEW.actor_role = 'customer' AND NEW.to_value = 'cancelled' THEN
      PERFORM _notify_store('service_status', v_req.id,
        _notification_service_store_payload(v_req) || jsonb_build_object(
          'new_status', NEW.to_value,
          'previous_status', NEW.from_value,
          'cancel_reason', left(coalesce(NEW.note, ''), 1000),
          'actor_role', NEW.actor_role
        ),
        'service_status:' || NEW.id || ':store');
    END IF;

  ELSIF NEW.kind = 'schedule' THEN
    -- v_req already carries the new schedule (the RPC updates the row before writing history).
    PERFORM _notify_enqueue('service_rescheduled', 'customer', v_req.customer_email, v_req.id,
      _notification_service_payload(v_req), 'service_rescheduled:' || NEW.id);

    IF NEW.actor_role = 'customer' THEN
      PERFORM _notify_store('service_rescheduled', v_req.id,
        _notification_service_store_payload(v_req) || jsonb_build_object(
          'previous_schedule', NEW.from_value,
          'actor_role', NEW.actor_role
        ),
        'service_rescheduled:' || NEW.id || ':store');
    END IF;

  ELSIF NEW.kind = 'estimate' AND NEW.to_value IN ('approved', 'rejected') AND NEW.actor_role = 'customer' THEN
    SELECT * INTO v_estimate
    FROM service_estimates
    WHERE service_request_id = v_req.id AND status = NEW.to_value
    ORDER BY decided_at DESC NULLS LAST, created_at DESC
    LIMIT 1;

    PERFORM _notify_store('estimate_decided', v_req.id,
      _notification_service_store_payload(v_req) || jsonb_build_object(
        'decision', NEW.to_value,
        'estimate_total', v_estimate.total,
        'estimate_items', coalesce(v_estimate.items, '[]'::jsonb),
        'decision_note', left(coalesce(NEW.note, ''), 1000)
      ),
      'estimate_decided:' || NEW.id || ':store');
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_service_status_history_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_service_status_history ON service_status_history;
CREATE TRIGGER notify_service_status_history
  AFTER INSERT ON service_status_history
  FOR EACH ROW
  EXECUTE FUNCTION notify_service_status_history_fn();

CREATE OR REPLACE FUNCTION notify_estimate_ready_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req service_requests;
BEGIN
  SELECT * INTO v_req FROM service_requests WHERE id = NEW.service_request_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  PERFORM _notify_enqueue('estimate_ready', 'customer', v_req.customer_email, NEW.service_request_id,
    _notification_service_payload(v_req) || jsonb_build_object(
      'estimate_id', NEW.id,
      'items', NEW.items,
      'total', NEW.total,
      'note', left(coalesce(NEW.note, ''), 1000)
    ),
    'estimate_ready:' || NEW.id);

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_estimate_ready_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_estimate_ready ON service_estimates;
CREATE TRIGGER notify_estimate_ready
  AFTER INSERT ON service_estimates
  FOR EACH ROW
  WHEN (NEW.status = 'pending')
  EXECUTE FUNCTION notify_estimate_ready_fn();

-- ------------------------------------------------------------
-- 5. Enquiries, product queries, review replies (new)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION notify_enquiry_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  v_payload := jsonb_build_object(
    'store_name', _notification_store_name(),
    'customer_name', left(coalesce(NEW.name, ''), 200),
    'subject', left(coalesce(NEW.subject, ''), 200),
    'message', left(coalesce(NEW.message, ''), 4000),
    'received_at', NEW.created_at
  );

  PERFORM _notify_enqueue('enquiry_received', 'customer', NEW.email, NEW.id,
    v_payload, 'enquiry_received:' || NEW.id || ':customer');
  PERFORM _notify_store('enquiry_received', NEW.id,
    v_payload || jsonb_build_object('customer_email', NEW.email),
    'enquiry_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_enquiry_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_enquiry ON enquiries;
CREATE TRIGGER notify_enquiry
  AFTER INSERT ON enquiries
  FOR EACH ROW
  EXECUTE FUNCTION notify_enquiry_fn();

CREATE OR REPLACE FUNCTION notify_product_query_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_store('product_query_received', NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'customer_email', NEW.customer_email,
      'query_message', left(coalesce(NEW.query_message, ''), 4000),
      'received_at', NEW.created_at
    ),
    'product_query_received:' || NEW.id || ':store');
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_product_query_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_product_query ON product_queries;
CREATE TRIGGER notify_product_query
  AFTER INSERT ON product_queries
  FOR EACH ROW
  EXECUTE FUNCTION notify_product_query_fn();

-- A reply email is sent each time the admin sets a NEW reply text. The dedupe key includes a
-- hash of the reply, so re-saving the same text never sends twice, while a corrected reply
-- does send.
CREATE OR REPLACE FUNCTION notify_query_reply_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('query_reply', 'customer', NEW.customer_email, NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'query_message', left(coalesce(NEW.query_message, ''), 4000),
      'reply_message', left(NEW.admin_reply, 4000)
    ),
    'query_reply:' || NEW.id || ':' || md5(NEW.admin_reply));
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_query_reply_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_query_reply ON product_queries;
CREATE TRIGGER notify_query_reply
  AFTER UPDATE OF admin_reply ON product_queries
  FOR EACH ROW
  WHEN (NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND btrim(coalesce(NEW.admin_reply, '')) <> '')
  EXECUTE FUNCTION notify_query_reply_fn();

CREATE OR REPLACE FUNCTION notify_review_reply_fn()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM _notify_enqueue('review_reply', 'customer', NEW.customer_email, NEW.id,
    jsonb_build_object(
      'store_name', _notification_store_name(),
      'product_name', left(coalesce(NEW.product_name, ''), 200),
      'customer_name', left(coalesce(NEW.customer_name, ''), 200),
      'rating', NEW.rating,
      'review_text', left(coalesce(NEW.review_text, ''), 4000),
      'reply_message', left(NEW.admin_reply, 4000)
    ),
    'review_reply:' || NEW.id || ':' || md5(NEW.admin_reply));
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION notify_review_reply_fn() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_review_reply ON product_reviews;
CREATE TRIGGER notify_review_reply
  AFTER UPDATE OF admin_reply ON product_reviews
  FOR EACH ROW
  WHEN (NEW.admin_reply IS DISTINCT FROM OLD.admin_reply AND btrim(coalesce(NEW.admin_reply, '')) <> '')
  EXECUTE FUNCTION notify_review_reply_fn();

-- ------------------------------------------------------------
-- 6. RPCs (redefined from 002, plus purge)
-- ------------------------------------------------------------

-- The v1 signature (uuid, boolean, text, text) is replaced by one with p_permanent. Dropping it
-- first avoids leaving two overloads that PostgREST could not choose between.
DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text);

CREATE OR REPLACE FUNCTION complete_notification(
  p_id uuid,
  p_ok boolean,
  p_error text DEFAULT NULL,
  p_provider_id text DEFAULT NULL,
  p_permanent boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row notification_outbox;
  v_error text := left(p_error, 1000);
BEGIN
  SELECT * INTO v_row FROM notification_outbox WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notification_not_found' USING ERRCODE = 'P0001';
  END IF;

  -- Only a row this worker claimed can be completed. A late or duplicate completion (the row
  -- was already reclaimed and completed, or retried by an admin) changes nothing.
  IF v_row.status <> 'sending' THEN
    RETURN;
  END IF;

  IF p_ok THEN
    UPDATE notification_outbox
    SET status = 'sent', sent_at = now(), provider_id = p_provider_id, last_error = NULL
    WHERE id = p_id;
  ELSIF coalesce(p_permanent, false) OR v_row.attempts >= 6 THEN
    UPDATE notification_outbox
    SET status = 'failed', last_error = v_error
    WHERE id = p_id;
  ELSE
    -- attempts was already incremented by claim_notifications: after attempt N fails, wait
    -- 1, 5, 15, 60, 240 minutes (N = 1..5). The 6th failure is final (branch above).
    UPDATE notification_outbox
    SET status = 'pending',
        last_error = v_error,
        next_attempt_at = now() + (CASE v_row.attempts
          WHEN 1 THEN interval '1 minute'
          WHEN 2 THEN interval '5 minutes'
          WHEN 3 THEN interval '15 minutes'
          WHEN 4 THEN interval '60 minutes'
          ELSE interval '240 minutes'
        END)
    WHERE id = p_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION complete_notification(uuid, boolean, text, text, boolean) TO service_role;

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

  -- Retriable: a failed send, or a customer email held back by the rate limit. A row skipped
  -- for having no (or an invalid) address can never be sent, so it is not retriable.
  IF NOT (v_row.status = 'failed'
          OR (v_row.status = 'skipped' AND v_row.skip_reason = 'throttled' AND v_row.recipient IS NOT NULL)) THEN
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

  IF p_key IS NULL OR p_key NOT IN ('store_notify_email', 'store_name', 'customer_email_hourly_limit', 'notification_retention_days') THEN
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

  INSERT INTO app_settings (key, value, updated_at)
  VALUES (p_key, v_value, now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_value);
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_set_setting(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_setting(text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION purge_notification_outbox(p_days int DEFAULT NULL)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days int := coalesce(p_days, _notification_int_setting('notification_retention_days', 90));
  v_deleted int;
BEGIN
  IF v_days < 7 THEN
    RAISE EXCEPTION 'invalid_retention' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM notification_outbox
  WHERE status IN ('sent', 'skipped', 'failed')
    AND created_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE EXECUTE ON FUNCTION purge_notification_outbox(int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION purge_notification_outbox(int) TO service_role;

-- ============================================================
-- ROLLBACK (run manually, in this order, to return to the 001 + 002 behaviour)
-- ============================================================
-- DROP FUNCTION IF EXISTS purge_notification_outbox(int);
-- DROP TRIGGER IF EXISTS notify_review_reply ON product_reviews;
-- DROP FUNCTION IF EXISTS notify_review_reply_fn();
-- DROP TRIGGER IF EXISTS notify_query_reply ON product_queries;
-- DROP FUNCTION IF EXISTS notify_query_reply_fn();
-- DROP TRIGGER IF EXISTS notify_product_query ON product_queries;
-- DROP FUNCTION IF EXISTS notify_product_query_fn();
-- DROP TRIGGER IF EXISTS notify_enquiry ON enquiries;
-- DROP FUNCTION IF EXISTS notify_enquiry_fn();
-- DROP FUNCTION IF EXISTS complete_notification(uuid, boolean, text, text, boolean);
-- -- Then re-run 001_outbox.sql and 002_notification_rpcs.sql (restores the v1 trigger
-- -- bodies, complete_notification(uuid, boolean, text, text), admin_retry_notification and
-- -- admin_set_setting), and IMMEDIATELY redeploy the v1 Edge Function, which does not send
-- -- p_permanent. Then:
-- DROP FUNCTION IF EXISTS _notification_service_store_payload(service_requests);
-- DROP FUNCTION IF EXISTS _notification_service_payload(service_requests);
-- DROP FUNCTION IF EXISTS _notification_order_store_payload(orders);
-- DROP FUNCTION IF EXISTS _notify_store(text, uuid, jsonb, text);
-- DROP FUNCTION IF EXISTS _notify_enqueue(text, text, text, uuid, jsonb, text);
-- DROP FUNCTION IF EXISTS _notification_slot_label(text);
-- DROP FUNCTION IF EXISTS _notification_int_setting(text, int);
-- DROP INDEX IF EXISTS notification_outbox_created_at_idx;
-- DROP INDEX IF EXISTS notification_outbox_customer_recipient_created_idx;
-- ALTER TABLE notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_skip_reason_check;
-- ALTER TABLE notification_outbox DROP COLUMN IF EXISTS skip_reason;
-- DELETE FROM app_settings WHERE key IN ('customer_email_hourly_limit', 'notification_retention_days');
-- -- Note: re-running 001 re-defines _notification_order_payload with the v1 payload shape.
