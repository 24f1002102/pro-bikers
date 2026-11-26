-- ============================================================
-- Phase 10 - 007: per-user rate limit for razorpay-payment-status (sprint 2026-11-26, defect R-L6)
-- ============================================================
-- STATUS: NOT APPLIED anywhere. Only the project owner applies it (CLAUDE.md s5), in the Supabase SQL editor,
-- BEFORE deploying razorpay-payment-status from sprint/s1-razorpay.
--
-- Problem: razorpay-payment-status asks Razorpay (GET /orders/:id/payments, with our API key) every time a
--   signed-in customer calls it, so one user could make us hammer the Razorpay API.
-- Fix: razorpay_rate_limit_hit(user, bucket, max, window_seconds) - a fixed-window counter per (user, bucket),
--   atomic (INSERT ... ON CONFLICT DO UPDATE). razorpay-payment-status allows 20 Razorpay lookups per user per
--   5 minutes (normal use: 3 re-checks after a delayed payment + at most 3 on each My Orders load). Over the
--   limit it answers from OUR database only (paid/refunded/pending/failed) without calling Razorpay; the
--   scheduled razorpay-reconcile still settles the order. If this file is not applied the Edge Function fails
--   OPEN (logs and allows), so payments are never blocked by the limiter itself.
--
-- Requires: phase-10/001 (orders.razorpay_*). Independent of 005/006; apply after them for a simple order.
-- Data affected: one new table razorpay_rate_limits (one small row per user who checked a payment). No existing
--   row is modified.
-- Idempotent: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE FUNCTION. Proven twice in PGlite
--   (src/test/sql/phase10LatePayment.test.ts, "007" block).
-- Grants: service_role ONLY. The table has RLS on and no policies (clients can neither read nor write it).
-- ============================================================

CREATE TABLE IF NOT EXISTS razorpay_rate_limits (
  user_id uuid NOT NULL,
  bucket text NOT NULL CHECK (length(bucket) BETWEEN 1 AND 40),
  window_start timestamptz NOT NULL DEFAULT now(),
  hits int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, bucket)
);
ALTER TABLE razorpay_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON razorpay_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON razorpay_rate_limits TO service_role;

-- true = allowed (this hit counted), false = over the limit for the current window.
CREATE OR REPLACE FUNCTION razorpay_rate_limit_hit(p_user uuid, p_bucket text, p_max int, p_window_seconds int)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hits int;
  v_window interval;
BEGIN
  IF p_user IS NULL OR p_bucket IS NULL OR length(p_bucket) NOT BETWEEN 1 AND 40
     OR p_max IS NULL OR p_max < 1 OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'invalid_rate_limit' USING ERRCODE = 'P0001';
  END IF;
  v_window := make_interval(secs => p_window_seconds);

  INSERT INTO razorpay_rate_limits AS r (user_id, bucket, window_start, hits)
  VALUES (p_user, p_bucket, now(), 1)
  ON CONFLICT (user_id, bucket) DO UPDATE
    SET hits = CASE WHEN r.window_start <= now() - v_window THEN 1 ELSE r.hits + 1 END,
        window_start = CASE WHEN r.window_start <= now() - v_window THEN now() ELSE r.window_start END
  RETURNING hits INTO v_hits;

  RETURN v_hits <= p_max;
END;
$$;
REVOKE EXECUTE ON FUNCTION razorpay_rate_limit_hit(uuid, text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION razorpay_rate_limit_hit(uuid, text, int, int) TO service_role;

-- ============================================================
-- ROLLBACK (run manually). The payment-status function fails open without it, so the order does not matter.
-- ============================================================
-- DROP FUNCTION IF EXISTS razorpay_rate_limit_hit(uuid, text, int, int);
-- DROP TABLE IF EXISTS razorpay_rate_limits;
