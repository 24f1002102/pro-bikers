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
