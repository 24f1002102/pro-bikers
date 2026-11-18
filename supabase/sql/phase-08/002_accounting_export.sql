-- ============================================================
-- Phase 8 - 002: ACCOUNTING EXPORT (admin_accounting_export)
-- ============================================================
-- See docs/orchestration/phase-08-contract.md, "Slice C" item 2, and
-- docs/research/zoho-books-inventory-evaluation.md SS2.3 ("Data mapping").
-- Feeds the admin "Accounting export" CSV download (src/lib/accountingCsv.ts,
-- src/components/admin/AccountingExport.tsx) one row per invoiceable line:
-- one row per `order_items` line of every order that reached `delivered_at`
-- in the requested range, and one row per service request that reached
-- status `delivered` in the range.
--
-- Requires supabase/sql/phase-03 (order_status_history), supabase/sql/phase-06
-- (service_status_history, service_requests.approved_estimate_total) and
-- supabase/sql/phase-07 (orders.delivered_at) to already be applied.
--
-- Affects: adds one function. Touches no existing data (read-only).
--
-- Idempotent: CREATE OR REPLACE FUNCTION, REVOKE/GRANT EXECUTE.
--
-- Security: SECURITY DEFINER with REVOKE ... FROM PUBLIC, anon, authenticated
-- before granting (2026-11-18 incident - see the hotfix file for why
-- `REVOKE ... FROM PUBLIC` alone is not enough against Supabase's default
-- grants). is_admin() is the real gate; anon/authenticated are only
-- granted EXECUTE so PostgREST will route the call there at all.
-- ============================================================

-- ------------------------------------------------------------
-- admin_accounting_export(p_from date, p_to date)
-- ------------------------------------------------------------
-- `kind` is 'order_line' or 'service'. Columns that don't apply to a given
-- kind are NULL (e.g. payment_method/payment_status for a service row;
-- variant for a service row holds the add-on summary instead, since there
-- is no size/colour concept for a workshop job). GST/HSN/tax columns are
-- deliberately not part of this function's output at all - the evaluation
-- doc SS2.3 and SS1 Q2/Q3/Q9 note that data does not exist anywhere in this
-- schema; the CSV builder (src/lib/accountingCsv.ts) is what adds the
-- blank placeholder columns, with a header note, per the contract.
CREATE OR REPLACE FUNCTION admin_accounting_export(p_from date, p_to date)
RETURNS TABLE (
  kind text,
  doc_number text,
  doc_date date,
  customer_name text,
  customer_email text,
  customer_phone text,
  payment_method text,
  payment_status text,
  item_name text,
  variant text,
  quantity int,
  unit_price numeric,
  line_total numeric,
  doc_total numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = 'P0001';
  END IF;

  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = 'P0001';
  END IF;

  -- "at most 366 days" (contract): p_to - p_from is the number of days
  -- *between* the two dates, so an inclusive range of 366 calendar days
  -- (e.g. a leap-year year) is p_to - p_from = 365.
  IF (p_to - p_from) > 365 THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  -- One row per order_items line, for every order whose delivered_at (in
  -- Asia/Kolkata local date) falls inside [p_from, p_to]. Filtered by
  -- delivered_at itself, not by the order's *current* order_status: a
  -- delivered order that is later returned keeps its delivered_at, and
  -- the sale genuinely happened in this window (the return is a separate
  -- later event with its own stock_movements ledger row, per Phase 4).
  SELECT
    'order_line'::text AS kind,
    o.order_number AS doc_number,
    (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date AS doc_date,
    o.customer_name,
    o.customer_email,
    o.customer_phone,
    o.payment_method,
    o.payment_status,
    oi.product_name AS item_name,
    oi.variant_key AS variant,
    oi.quantity,
    oi.unit_price,
    oi.line_total,
    o.total_amount AS doc_total
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  WHERE o.delivered_at IS NOT NULL
    AND (o.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to

  UNION ALL

  -- One row per service request whose most recent transition into
  -- `delivered` (service_status_history has at most one, since `delivered`
  -- is a terminal state - see admin_set_service_status()'s transition
  -- table) falls inside [p_from, p_to].
  SELECT
    'service'::text AS kind,
    sr.reference AS doc_number,
    (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date AS doc_date,
    sr.customer_name,
    sr.customer_email,
    sr.customer_phone,
    NULL::text AS payment_method,
    NULL::text AS payment_status,
    sr.package_name AS item_name,
    nullif(
      concat_ws(', ', CASE WHEN sr.pickup_delivery THEN 'Pickup & delivery' END, CASE WHEN sr.priority_booking THEN 'Priority booking' END),
      ''
    ) AS variant,
    1 AS quantity,
    coalesce(sr.approved_estimate_total, sr.total_price) AS unit_price,
    coalesce(sr.approved_estimate_total, sr.total_price) AS line_total,
    coalesce(sr.approved_estimate_total, sr.total_price) AS doc_total
  FROM service_requests sr
  JOIN (
    SELECT DISTINCT ON (h.service_request_id) h.service_request_id, h.created_at AS delivered_at
    FROM service_status_history h
    WHERE h.kind = 'status' AND h.to_value = 'delivered'
    ORDER BY h.service_request_id, h.created_at DESC
  ) d ON d.service_request_id = sr.id
  WHERE sr.status = 'delivered'
    AND (d.delivered_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN p_from AND p_to

  ORDER BY 3, 1, 2;
END;
$$;

REVOKE EXECUTE ON FUNCTION admin_accounting_export(date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION admin_accounting_export(date, date) TO anon, authenticated;

-- ============================================================
-- ROLLBACK (run manually if this file must be reverted)
-- ============================================================
-- REVOKE EXECUTE ON FUNCTION admin_accounting_export(date, date) FROM anon, authenticated;
-- DROP FUNCTION IF EXISTS admin_accounting_export(date, date);
