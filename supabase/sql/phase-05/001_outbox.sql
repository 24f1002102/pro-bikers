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
