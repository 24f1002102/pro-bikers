# Phase 7 SQL - delivery methods, dispatch, failed delivery, returns, pickup checkout

These files implement the "Phase 7" section of `docs/orchestration/phase-04-06-07-contract.md`:
the 10-value order status model (Phase 3's 7, plus `ready_for_pickup`, `delivery_failed` and
`returned`), the new `orders` delivery columns, `admin_set_dispatch`, and the
`admin_set_order_status` / `create_order` replacements that make the status machine and
checkout method-aware.

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement was proved against PGlite (`src/test/sql/phase07.test.ts`), a local, in-process
Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002 -> 003, applied together, back to back, in one uninterrupted sitting**, on top of
an already-applied Phase 3 (`supabase/sql/phase-03/001` -> `002` -> `003`). `002` and `003`
both reference the new `orders` columns and the 10-value `order_status` CHECK that only `001`
creates, and `003`'s `create_order()` would otherwise insert a row with `delivery_preference`
left out entirely (fine - it has a default - but the behavioural change the contract asks for,
optional address for pickup, needs the column and its CHECK already in place first). As with
Phase 3, paste all three files into one SQL editor tab and run them as a single script so
PostgreSQL treats them as one implicit transaction - no other session ever observes the new
10-value CHECK constraint without the replaced `admin_set_order_status`/`create_order` that
know about the extra statuses, or vice versa.

### Why this phase does not reopen Phase 3's "window"

Unlike Phase 3's `001_order_status.sql`, this phase's `001_delivery_columns.sql` replaces
`orders_order_status_check` with a **strict superset** of the Phase 3 constraint (it still
accepts every one of the 7 old values). That means the still-deployed Phase 3
`admin_set_order_status()`/`create_order()` keep working, unmodified, for every write they could
already make, for the whole time between `001` committing and `002`/`003` committing - there is
no equivalent of Phase 3's "old function, new constraint" conflict here. The "apply together"
rule above is still the right discipline (consistency with Phase 3's rollout, and because `002`
and `003` genuinely cannot run before `001`), but it is not closing a correctness gap the way
Phase 3's was.

## Verifying

`src/test/sql/phase07.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2, Phase 3 (`001`-`003`), then this phase's `001`-`003` as one
combined script against PGlite, a real Postgres engine, and then re-applies the whole Phase 7
set a second time to prove every statement is idempotent. It also applies Phase 3 alone first
and re-runs a handful of Phase 3's own assertions (the per-phone limit, exactly-once stock
release, and the `orders_guard_status_payment` trigger) with Phase 7 layered on top, to prove
Phase 7 does not regress them.

Before applying to any real project: re-run `supabase/sql/phase-02/000_preflight_readonly.sql`'s
existing queries first to confirm `orders` looks the way these files assume (as left by Phase 3 -
this phase does not touch `db_products`, `order_items` or `order_status_history`'s shape).

## Rollout (frontend / database coupling)

1. **Back up** (Dashboard -> Database -> Backups, or `pg_dump`).
2. **Deploy the Phase 7 frontend** (`OrdersManagement.tsx`'s dispatch dialog and method-aware
   status buttons, `UserDashboard.tsx`'s delivery/pickup orders section, `CheckoutModal.tsx`'s
   delivery/pickup choice). Before step 3 finishes, `admin_set_dispatch` does not exist yet, so
   any dispatch attempt fails with a 404-shaped PostgREST error (not data corruption) - the same
   documented gap Phase 3's rollout describes for its own RPCs.
3. **Immediately** apply `001` -> `002` -> `003`, together, per "Apply order" above.

## Smoke tests (after applying to any project)

- `select conname, convalidated from pg_constraint where conname = 'orders_order_status_check';`
  - expect one row, `convalidated = true` (every pre-Phase-7 status value is in the new list, so
    unlike Phase 3 there should be nothing left `NOT VALID` here - if there is, some row already
    held a value outside both the old and new sets and needs investigating by hand).
- As an admin, on a `packed` order with no dispatch info set:
  `select admin_set_order_status('<id>', 'shipped');` should raise `dispatch_details_required`.
- `select admin_set_dispatch('<id>', '{"method":"courier","courier_name":"BlueDart","tracking_number":"BD123"}'::jsonb);`
  then `select admin_set_order_status('<id>', 'shipped');` should now succeed.
- Place a pickup order (`p_customer` with `"delivery_preference":"pickup"` and no `address`, or
  a short placeholder one) - should succeed; the same call with `"delivery_preference":"delivery"`
  and no address should raise `invalid_customer:address`.
- `select admin_set_order_status('<a delivered order>', 'returned');` should restock the order's
  items exactly once (compare `db_products.stock_quantity` before/after, and confirm a second
  call raises `invalid_transition:returned->returned`).
- Place two test orders from the same phone number (both should succeed), then a third - it
  should still raise `too_many_open_orders` (Phase 3's limit, unchanged).

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To fully
revert Phase 7, run the rollback sections in the **reverse** of the apply order: `003` -> `002`
-> `001`. `001`'s rollback note explains the one real precondition: no order may currently hold
`ready_for_pickup`, `delivery_failed` or `returned` when restoring the 7-value CHECK, or that
file's `VALIDATE CONSTRAINT` step fails and those rows need triage first. `order_status_history`
rows written by `admin_set_dispatch` (the `from_value = to_value` dispatch-summary rows) are
never deleted by any rollback section.
