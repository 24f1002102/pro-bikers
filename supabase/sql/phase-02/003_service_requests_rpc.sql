-- ============================================================
-- Phase 2 - 003: SERVICE BOOKING (packages/addons/slots, service_requests
-- columns, create_service_request(), get_slot_availability())
-- ============================================================
-- Pulls forward the same P0 class of fix for the service-booking flow:
-- total_price is currently computed and trusted on the client
-- (ScheduleAppointment.tsx), bookings aren't linked to user_id, and every
-- slot is hardcoded available:true with no capacity check.
--
-- Assumes `service_requests` already exists (created by supabase_schema.sql;
-- it is one of the 4 tables scripts/migration.sql does not define at all).
-- This file only adds columns to it. service_packages, service_addons and
-- service_slots are new tables.
--
-- Affects: adds columns to service_requests (nullable, so existing rows
-- are unaffected); adds and seeds 3 new reference tables; adds a sequence
-- and two functions.
-- ============================================================

-- ------------------------------------------------------------
-- service_requests: new columns
-- ------------------------------------------------------------
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS scheduled_date date;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS idempotency_key uuid;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS reference text;

CREATE UNIQUE INDEX IF NOT EXISTS service_requests_idempotency_key_key ON service_requests (idempotency_key);
CREATE UNIQUE INDEX IF NOT EXISTS service_requests_reference_key ON service_requests (reference);

CREATE SEQUENCE IF NOT EXISTS service_reference_seq;
-- The contract specifies the reference FORMAT ('SR-'||YYMMDD||'-'||5 digits)
-- but not how the 5 digits are generated. A monotonic sequence is used
-- instead of random digits so two bookings on the same day can never
-- collide and retry; this is an implementation detail, not a contract
-- deviation (the shape returned to the client is identical either way).

-- ------------------------------------------------------------
-- service_packages / service_addons / service_slots
-- ------------------------------------------------------------
-- Readable by everyone (visitors need prices before they sign in); only
-- admins can write. Self-contained here because the tables themselves are
-- introduced in this file, unlike the pre-existing tables whose legacy
-- "public all" policies are dropped in 005_rls_lockdown.sql.
CREATE TABLE IF NOT EXISTS service_packages (
  id text PRIMARY KEY,
  name text NOT NULL,
  price numeric NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE service_packages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_packages_select" ON service_packages;
CREATE POLICY "service_packages_select" ON service_packages FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_packages_insert" ON service_packages;
CREATE POLICY "service_packages_insert" ON service_packages FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_packages_update" ON service_packages;
CREATE POLICY "service_packages_update" ON service_packages FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_packages_delete" ON service_packages;
CREATE POLICY "service_packages_delete" ON service_packages FOR DELETE USING (is_admin());

CREATE TABLE IF NOT EXISTS service_addons (
  id text PRIMARY KEY,
  price numeric NOT NULL
);
ALTER TABLE service_addons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_addons_select" ON service_addons;
CREATE POLICY "service_addons_select" ON service_addons FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_addons_insert" ON service_addons;
CREATE POLICY "service_addons_insert" ON service_addons FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_addons_update" ON service_addons;
CREATE POLICY "service_addons_update" ON service_addons FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_addons_delete" ON service_addons;
CREATE POLICY "service_addons_delete" ON service_addons FOR DELETE USING (is_admin());

CREATE TABLE IF NOT EXISTS service_slots (
  id text PRIMARY KEY,
  start_time time NOT NULL,
  label text NOT NULL,
  capacity int NOT NULL DEFAULT 2,
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE service_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_slots_select" ON service_slots;
CREATE POLICY "service_slots_select" ON service_slots FOR SELECT USING (true);
DROP POLICY IF EXISTS "service_slots_insert" ON service_slots;
CREATE POLICY "service_slots_insert" ON service_slots FOR INSERT WITH CHECK (is_admin());
DROP POLICY IF EXISTS "service_slots_update" ON service_slots;
CREATE POLICY "service_slots_update" ON service_slots FOR UPDATE USING (is_admin());
DROP POLICY IF EXISTS "service_slots_delete" ON service_slots;
CREATE POLICY "service_slots_delete" ON service_slots FOR DELETE USING (is_admin());

-- Seed from src/data/services.ts (7 packages, 2026-11-18). On reconflict we
-- refresh name/price/is_active so re-running this file after a catalogue
-- edit in services.ts keeps the DB in sync; it does not touch any row an
-- admin added that isn't one of these 7 ids.
INSERT INTO service_packages (id, name, price, is_active) VALUES
  ('hybrid-safety-check', 'Safety Check (Hybrid / MTB)', 500, true),
  ('hybrid-performance-tune', 'Performance Tune (Hybrid / MTB)', 1000, true),
  ('hybrid-complete-overhaul', 'Complete Overhaul (Hybrid / MTB)', 2500, true),
  ('road-safety-check', 'Safety Check (Road)', 500, true),
  ('road-performance-tune', 'Performance Tune (Road)', 1200, true),
  ('road-precision-overhaul-alloy', 'Precision Overhaul - Alloy (Road)', 3500, true),
  ('road-precision-overhaul-carbon', 'Precision Overhaul - Carbon (Road)', 5000, true)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  price = EXCLUDED.price,
  is_active = true;

-- Pricing from BookingCalendar.tsx ("+ Rs.199" priority) and
-- ScheduleAppointment.tsx (Rs.299 pickup/delivery).
INSERT INTO service_addons (id, price) VALUES
  ('pickup_delivery', 299),
  ('priority', 199)
ON CONFLICT (id) DO UPDATE SET price = EXCLUDED.price;

-- From TimeSlotSelector.tsx's defaultTimeSlots. capacity defaults to 2 per
-- slot per day; this is an ORCH assumption pending the owner's
-- confirmation (master doc §12 Q10 - see README's open items). On
-- reconflict we refresh start_time/label only, so an admin's manual
-- capacity change for a specific slot survives re-running this file.
INSERT INTO service_slots (id, start_time, label, capacity, is_active) VALUES
  ('slot-1', '09:00', '9:00 AM', 2, true),
  ('slot-2', '11:00', '11:00 AM', 2, true),
  ('slot-3', '13:00', '1:00 PM', 2, true),
  ('slot-4', '15:00', '3:00 PM', 2, true),
  ('slot-5', '17:00', '5:00 PM', 2, true)
ON CONFLICT (id) DO UPDATE SET
  start_time = EXCLUDED.start_time,
  label = EXCLUDED.label;

-- ------------------------------------------------------------
-- create_service_request()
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
BEGIN
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM service_requests WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'id', v_existing.id,
        'reference', v_existing.reference,
        'total_price', v_existing.total_price,
        'created', false
      );
    END IF;
  END IF;

  v_name := btrim(coalesce(p_request ->> 'customer_name', ''));
  IF v_name = '' OR length(v_name) < 2 OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'invalid_request:customer_name' USING ERRCODE = 'P0001';
  END IF;

  v_email := btrim(coalesce(p_request ->> 'customer_email', ''));
  IF v_email = '' OR v_email !~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'invalid_request:customer_email' USING ERRCODE = 'P0001';
  END IF;

  v_phone := regexp_replace(coalesce(p_request ->> 'customer_phone', ''), '\D', '', 'g');
  IF length(v_phone) < 10 OR length(v_phone) > 15 THEN
    RAISE EXCEPTION 'invalid_request:customer_phone' USING ERRCODE = 'P0001';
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

  v_slot_id := p_request ->> 'slot_id';
  SELECT * INTO v_slot FROM service_slots WHERE id = v_slot_id AND is_active = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_slot' USING ERRCODE = 'P0001';
  END IF;

  v_priority := coalesce((p_request ->> 'priority_booking')::boolean, false);
  v_pickup := coalesce((p_request ->> 'pickup_delivery')::boolean, false);
  v_bike_brand := p_request ->> 'bike_brand';
  v_bike_model := p_request ->> 'bike_model';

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
        RETURN jsonb_build_object(
          'id', v_existing.id,
          'reference', v_existing.reference,
          'total_price', v_existing.total_price,
          'created', false
        );
      END IF;
    END IF;
    RAISE;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_service_request(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_service_request(jsonb, uuid) TO anon, authenticated;

-- ------------------------------------------------------------
-- get_slot_availability()
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_slot_availability(p_date date)
RETURNS TABLE (slot_id text, label text, remaining int)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT s.id AS slot_id, s.label,
         greatest(s.capacity - coalesce(t.taken, 0), 0) AS remaining
  FROM service_slots s
  LEFT JOIN (
    SELECT service_time_slot, count(*)::int AS taken
    FROM service_requests
    WHERE scheduled_date = p_date AND status NOT IN ('denied', 'cancelled')
    GROUP BY service_time_slot
  ) t ON t.service_time_slot = s.id
  WHERE s.is_active
  ORDER BY s.start_time;
END;
$$;

REVOKE EXECUTE ON FUNCTION get_slot_availability(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_slot_availability(date) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 2 must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION get_slot_availability(date) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS get_slot_availability(date);
-- REVOKE EXECUTE ON FUNCTION create_service_request(jsonb, uuid) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS create_service_request(jsonb, uuid);
-- DROP SEQUENCE IF EXISTS service_reference_seq;
-- DROP POLICY IF EXISTS "service_slots_delete" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_update" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_insert" ON service_slots;
-- DROP POLICY IF EXISTS "service_slots_select" ON service_slots;
-- DROP TABLE IF EXISTS service_slots;
-- DROP POLICY IF EXISTS "service_addons_delete" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_update" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_insert" ON service_addons;
-- DROP POLICY IF EXISTS "service_addons_select" ON service_addons;
-- DROP TABLE IF EXISTS service_addons;
-- DROP POLICY IF EXISTS "service_packages_delete" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_update" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_insert" ON service_packages;
-- DROP POLICY IF EXISTS "service_packages_select" ON service_packages;
-- DROP TABLE IF EXISTS service_packages;
-- DROP INDEX IF EXISTS service_requests_reference_key;
-- DROP INDEX IF EXISTS service_requests_idempotency_key_key;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS reference;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS idempotency_key;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS scheduled_date;
-- ALTER TABLE service_requests DROP COLUMN IF EXISTS user_id;
