# Phase 4 SQL - inventory ledger, stock adjustments, guard

These files implement the "Phase 4" section plus the "Shared rules" section of
`docs/orchestration/phase-04-06-07-contract.md`: an append-only `stock_movements` ledger,
an idempotent opening backfill, triggers that log sale and release movements automatically,
the admin-only `admin_adjust_stock()` RPC, and a guard trigger that forces every
`stock_quantity` / `variant_stock` change through a SECURITY DEFINER RPC.

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement below was proved against PGlite (`src/test/sql/phase04.test.ts`), a local,
in-process Postgres, never a live or staging Supabase database.

## Apply order

**Phase 2 (001-005) -> Phase 3 (001-003) -> Phase 4 (001-003)**, each phase applied as one
script, in this sequence. Within Phase 4 itself, `001 -> 002 -> 003`:

- `001_stock_movements.sql` creates the `stock_movements` table (and its RLS) that every
  later file writes to, and backfills opening rows for every product that already exists.
- `002_stock_triggers.sql` adds the triggers that read/write `stock_movements` and
  `db_products` from now on. It must run after `001` (the table it inserts into) and after
  Phase 3's `001_order_status.sql`/`002_order_rpcs.sql` (the `orders.user_id` column and
  `order_items` table it reads from already exist from Phase 2, so this constraint is really
  "after Phase 2", but Phase 4 as a whole only ever runs after Phase 3 per the rollout below).
- `003_admin_adjust_stock.sql` `CREATE OR REPLACE`s `_release_order_stock()` (which must
  already exist - Phase 3's `002_order_rpcs.sql`) and adds `admin_adjust_stock()`.

Unlike Phase 3's `001`/`003`, there is **no unsafe window** here: `_release_order_stock()`
is being replaced by a strict superset of its previous body (same behaviour, plus new
`INSERT`s into a brand-new table), so a caller invoking the *old* version between `001`/`002`
committing and `003` committing simply runs without logging a ledger row yet - no constraint
is violated and no data is corrupted either way.

## Ledger consistency

For every product, at all times:

```
stock_quantity = COALESCE(opening_delta, 0) + SUM(delta) over every non-opening movement
```

where:
- `opening_delta` is the single **product-level** opening movement for that product
  (`variant_key IS NULL AND reason = 'opening'`) - 0 if the product had `stock_quantity = 0`
  when its opening row would have been written (no row exists in that case);
- the `SUM(delta)` is taken over **every** row with `reason <> 'opening'`, regardless of
  whether `variant_key` is NULL (a non-variant product's sale/release/adjustment) or set (a
  variant product's) - both kinds move `stock_quantity` 1:1 by the same `delta`, so both
  count.

The **per-variant opening rows** (`variant_key = '<key>' AND reason = 'opening'`) are
deliberately excluded from the sum: they exist only to document the starting split across
variants (informational per-variant history, as the contract puts it), and the quantity they
describe is already fully accounted for by the single product-level opening row. Counting
them again would double-count the starting balance for any variant product.

`src/test/sql/phase04.test.ts`'s `"ledger consistency"` describe block asserts this formula
holds, for both a non-variant and a variant product, after a realistic mix of a sale, a
cancellation release and two `admin_adjust_stock()` calls.

## The guard trigger and `current_user`

`db_products_guard_stock_fn()` (in `002_stock_triggers.sql`) is deliberately **not**
`SECURITY DEFINER`, for the same reason `orders_guard_status_payment_fn()` in Phase 3 is not:
it needs to see the *real* calling role.
- A direct `supabase.from('db_products').update(...)` from the browser runs as `current_user
  = 'anon'` or `'authenticated'` - the guard raises `stock_change_via_rpc_only`.
- `create_order()`, `_release_order_stock()` and `admin_adjust_stock()` are all `SECURITY
  DEFINER`, which changes `current_user` to the function-owner role for the *entire*
  duration of the call (including every statement and trigger fired synchronously inside
  it) - so the `UPDATE db_products ...` they each issue internally sees `current_user` as
  the owner, not `anon`/`authenticated`, and passes.
- A migration run directly in the Supabase SQL editor runs as the table owner (`postgres`),
  which also passes.

If this trigger function were marked `SECURITY DEFINER`, `current_user` would change to its
*own* owner the moment the trigger body starts running, making the `IN ('anon',
'authenticated')` check always false regardless of who actually issued the `UPDATE` -
silently disabling the guard. The two triggers that *do* need `SECURITY DEFINER`
(`stock_movements_sale_fn`, `db_products_opening_fn`) are the ones writing into
`stock_movements`, which has no client write policy at all - they need the elevation to get
past that table's RLS, and neither of them reads `current_user` to make a security decision.

## Verifying

`src/test/sql/phase04.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2 (`001`-`005`), Phase 3 (`001`-`003`), then Phase 4
(`001`-`003`) against PGlite, and re-applies the whole Phase 4 set a second time to prove
idempotency. It has a dedicated case for:
- the opening backfill (product-level + per-variant rows, zero-stock products skipped,
  re-running it does not duplicate rows);
- the new-product trigger firing the moment an admin inserts a row;
- sale movements via `create_order()` (guest vs. customer actor, backorder lines skipped);
- cancellation release movements logged exactly once, including a direct second call to
  `_release_order_stock()`;
- a `returned`-status release logging `'return'` instead of `'cancel_release'` (simulated -
  see the comment at that test for why it needs a disposable, constraint-relaxed db);
- `admin_adjust_stock()`'s happy paths (`receipt`, `damage`, `correction`, variant + product
  moving together, `stock_status` recompute) and every error code (`not_authorized`,
  `invalid_reason`, `invalid_delta` including the `damage`-must-be-negative rule,
  `variant_required`, `invalid_variant`, `negative_stock` at both the product and variant
  level, `product_not_found`);
- the guard trigger (blocks a direct stock `UPDATE`, allows a price-only one);
- `stock_movements` RLS (admin can read, nobody else can read or write);
- ledger consistency, per the formula above.

Before applying to any real project: re-run `supabase/sql/phase-02/000_preflight_readonly.sql`'s
queries first to confirm `db_products`/`orders`/`order_items` still look the way this phase
assumes (unchanged in shape since Phase 3).

## Rollout (frontend / database coupling)

`ProductsManagement.tsx`'s edit-save payload stops sending `stock_quantity` and
`variant_stock` once this phase's frontend ships (the guard would reject them anyway), and
gains the "Adjust stock" dialog (`admin_adjust_stock()`), "Stock history" view and "Low
stock" filter. Until the SQL is applied, those new UI pieces simply fail their RPC calls (a
404-shaped PostgREST error for the not-yet-existing function, or a stock-history view with no
rows) - no data corruption, same documented gap as Phase 3's rollout. So:

1. **Back up** (Dashboard -> Database -> Backups, or `pg_dump`).
2. **Deploy the frontend** (this phase's `ProductsManagement.tsx`).
3. **Immediately** apply `001` -> `002` -> `003`, as one script, per "Apply order" above.

## Smoke tests (after applying to any project)

- `select count(*) from stock_movements where reason = 'opening';` - expect one row per
  product with `stock_quantity > 0`, plus one per product/variant pair with a positive
  `variant_stock` value.
- As an admin: `select admin_adjust_stock('<a product id>', null, 5, 'receipt');` - should
  increase that product's `stock_quantity` by 5 and insert a matching `stock_movements` row.
- `update db_products set stock_quantity = 999 where id = '<any product>';` run directly
  (bypassing the RPC, as an admin) should raise `stock_change_via_rpc_only`.
- Place and then cancel a test order; confirm exactly one `cancel_release` row per line in
  `stock_movements`, and that a second cancel attempt is rejected by Phase 3's state machine
  before it ever reaches `_release_order_stock()` again.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To
fully revert Phase 4, run the rollback sections in the **reverse** of the apply order: `003`
-> `002` -> `001`. `003`'s rollback restores Phase 3's `_release_order_stock()` body (without
ledger rows) - do this together with `001`'s rollback, since the restored body no longer
tries to insert into a table that no longer exists. `stock_movements` rows are never
preserved by any rollback section; only `001`'s rollback drops the table itself.
