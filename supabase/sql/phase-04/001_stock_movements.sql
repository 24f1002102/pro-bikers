-- ============================================================
-- Phase 4 - 001: STOCK MOVEMENTS (ledger table + idempotent opening backfill)
-- ============================================================
-- Creates the append-only inventory ledger, `stock_movements`, that every
-- later Phase 4 file (and the admin UI) reads from or writes to, and
-- backfills one "opening" movement per existing product (and per existing
-- non-zero variant) so the ledger has a starting point that matches
-- `db_products.stock_quantity` as it stands today.
--
-- Affects: adds one new table (empty until the backfill INSERT below runs),
-- one index, and RLS policies on that table. The backfill INSERT writes
-- rows into the new table only - it does not touch `db_products` at all.
--
-- Idempotent: CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS,
-- DROP POLICY IF EXISTS before every CREATE POLICY, and the backfill
-- INSERTs are each guarded by a NOT EXISTS check keyed on (product_id,
-- variant_key, reason = 'opening') - see "Opening backfill" below for why
-- that key is safe to re-run.
-- ============================================================

-- ------------------------------------------------------------
-- stock_movements
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES db_products (id) ON DELETE CASCADE,
  variant_key text,
  delta int NOT NULL CHECK (delta <> 0),
  reason text NOT NULL CHECK (reason IN ('opening', 'receipt', 'sale', 'cancel_release', 'return', 'adjustment', 'damage', 'correction')),
  order_id uuid REFERENCES orders (id) ON DELETE SET NULL,
  note text,
  actor_role text NOT NULL CHECK (actor_role IN ('admin', 'customer', 'guest', 'system')),
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_movements_product_id_created_at_idx
  ON stock_movements (product_id, created_at);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;

-- SELECT for admin only. There is no INSERT/UPDATE/DELETE policy at all:
-- with RLS enabled and no permissive policy for those commands, every
-- client-side write attempt (including an admin's) is rejected by
-- Postgres itself. The ledger is written exclusively by: the backfill
-- statement below and the `db_products` AFTER INSERT trigger (both run as
-- the migration/table-owner role, which bypasses RLS entirely by default),
-- the `order_items` AFTER INSERT trigger and `_release_order_stock()`
-- (both reached only from inside a SECURITY DEFINER RPC, which runs as
-- that same owner role for the duration of the call), and
-- `admin_adjust_stock()` (SECURITY DEFINER, admin-gated internally). See
-- 002_stock_triggers.sql and 003_admin_adjust_stock.sql.
DROP POLICY IF EXISTS "stock_movements_select" ON stock_movements;
CREATE POLICY "stock_movements_select" ON stock_movements FOR SELECT USING (is_admin());

-- ------------------------------------------------------------
-- Opening backfill (idempotent)
-- ------------------------------------------------------------
-- Rule (restated in README.md "Ledger consistency"): the product's total
-- is always `stock_quantity`. Variant-level opening rows are informational
-- only - they document the starting per-variant split but are never
-- counted again on top of the product-level row, so running this twice
-- (or alongside the per-product AAFTER INSERT trigger for new rows) never
-- double-counts.
--
-- One product-level row (variant_key NULL) per product whose
-- stock_quantity is currently > 0:
INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
SELECT p.id, NULL, p.stock_quantity, 'opening', 'system', 'opening balance (phase 4)'
FROM db_products p
WHERE p.stock_quantity > 0
  AND NOT EXISTS (
    SELECT 1 FROM stock_movements m
    WHERE m.product_id = p.id AND m.variant_key IS NULL AND m.reason = 'opening'
  );

-- One row per (product, variant key) whose variant_stock value is
-- currently > 0:
INSERT INTO stock_movements (product_id, variant_key, delta, reason, actor_role, note)
SELECT p.id, kv.key, kv.value::int, 'opening', 'system', 'opening balance (phase 4)'
FROM db_products p
CROSS JOIN LATERAL jsonb_each_text(coalesce(p.variant_stock, '{}'::jsonb)) AS kv(key, value)
WHERE kv.value ~ '^-?[0-9]+$' AND kv.value::int > 0
  AND NOT EXISTS (
    SELECT 1 FROM stock_movements m
    WHERE m.product_id = p.id AND m.variant_key = kv.key AND m.reason = 'opening'
  );

-- ============================================================
-- ROLLBACK (run manually, in this order, if Phase 4 must be reverted)
-- ============================================================
-- DROP POLICY IF EXISTS "stock_movements_select" ON stock_movements;
-- DROP TABLE IF EXISTS stock_movements;
-- -- Dropping the table deletes the entire ledger history. There is no
-- -- way to recover it from db_products alone (db_products only ever
-- -- shows the current balance, never the history that produced it).
