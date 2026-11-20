# Phase 3 SQL - order status machine, cancellation, payment status, per-phone limit

These files implement `docs/orchestration/phase-03-contract.md`: the 7-value order status
model, append-only `order_status_history`, cancellation with exactly-once stock release,
admin payment-status transitions, and a per-phone open-order abuse limit on `create_order`.

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement below was proved against PGlite (`src/test/sql/phase03.test.ts`), a local,
in-process Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002 -> 003, applied together, back to back, in one uninterrupted sitting.**
That is the order the contract's SQL layout table specifies, and it is also the only order
that is dependency-safe: `002_order_rpcs.sql` and `003_create_order_v2.sql` both reference
`order_status_history` and the new `orders` columns that only `001_order_status.sql`
creates, so 001 cannot run after either of them. `src/test/sql/phase03.test.ts` applies
them in exactly this order (and does so twice, to prove idempotency - see "Verifying").

### The window the contract warns about, and why "same sitting" is the fix

`001_order_status.sql` adds `orders_order_status_check`, a CHECK constraint over the 7 new
status values. The still-deployed Phase 2 `create_order()` writes the legacy `'order
placed'`. From the moment the constraint is added, **every** new write (not just existing
rows - `NOT VALID` only skips PostgreSQL's initial scan of pre-existing rows; it does not
defer enforcement for new ones) is checked against it. `003_create_order_v2.sql` is what
replaces `create_order()` to write `'placed'` instead. Between 001 committing and 003
committing, any checkout call would hit the old function and get a constraint violation.

There is no SQL trick that removes this window while keeping the constraint in
`001` and the replacement in `003` (as the contract assigns them) - the only way to close
it is operationally: **apply 001, 002 and 003 with nothing else touching the database in
between.** Concretely:
- Paste all three files into one SQL editor tab and run them as a single script. PostgreSQL
  treats a multi-statement query sent in one message as one implicit transaction, so from
  any other session's point of view the constraint and the fixed `create_order()` appear
  **atomically**, at the same commit - there is no instant at which one exists without the
  other.
- Do not apply `001` alone and come back for `002`/`003` later, even "for just a minute."
- This is exactly the rollout the contract's "Rollout" section describes (back up, deploy
  the Phase 3 frontend, then immediately apply 001 -> 002 -> 003) - this file does not
  change that plan, it just spells out *why* the order is fixed and *why* "immediately"
  and "same sitting" are the actual safety mechanism, not merely good practice.

## Verifying

`src/test/sql/phase03.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2 (`001`-`005`), then Phase 3 `001` -> `002` -> `003` as one
combined script against PGlite, a real Postgres engine, and then re-applies the whole
Phase 3 set a second time to prove every statement is idempotent. It has a dedicated case
for the legacy-status mapping (including `NULL` and a genuinely unrecognised value, which
must leave `orders_order_status_check` `NOT VALID` with a `RAISE NOTICE` of the count) and
one case per RPC behaviour in the contract (transitions allowed/rejected, cancellation
restocking exactly once, backorder lines skipped, the guard trigger, payment transitions,
the per-phone limit, history actor roles, and history RLS).

There is no PGlite equivalent of `supabase/sql/phase-02/tests/phase02_checks.sql` for
Phase 3: the behaviours above are expressed directly as Vitest cases against the same
`createSupabaseDb()` harness, calling each RPC the way PostgREST would
(`sb.as({role, sub, email}, 'select function_name(...)', params)`), which gives assertable
return values and thrown errors instead of `RAISE NOTICE` text.

Before applying to any real project: re-run `000_preflight_readonly.sql`'s existing
queries first to confirm `orders`/`db_products` look the way these files assume
(unchanged from Phase 2 - this phase does not touch `db_products`'s shape at all).

## Rollout (frontend / database coupling)

The deployed frontend (`OrdersManagement.tsx`, Phase 2 code) still writes `order_status`
with a direct `.update()` call, using the old status names. Once `001` is applied, the
guard trigger (`orders_guard_status_payment`) rejects that write outright (`status_change_
via_rpc_only`), and the old UI would not recognise the new status names even if it could
write them. So:

1. **Back up** (Dashboard -> Database -> Backups, or `pg_dump`).
2. **Deploy the Phase 3 frontend** (Agent3's `OrdersManagement.tsx`/`UserDashboard.tsx`
   changes, which call `admin_set_order_status`/`customer_cancel_order`/
   `admin_set_payment_status` instead of updating `orders` directly).
3. **Immediately** apply `001` -> `002` -> `003`, together, per "Apply order" above.

Until step 3 finishes, the new frontend's RPC calls to functions that do not exist yet
simply fail (a 404-shaped PostgREST error, not data corruption) - that is the acceptable,
documented gap, and it is why step 3 says "immediately."

## Smoke tests (after applying to any project)

- `select conname, convalidated from pg_constraint where conname = 'orders_order_status_check';`
  - expect one row, `convalidated = true` (or `false` with a count of unmapped legacy rows
    noted during the apply - see "The window" above; if `false`, find and fix those rows,
    then run `alter table orders validate constraint orders_order_status_check;` by hand).
- As a signed-in non-admin: `select customer_cancel_order('<id of someone else's order>');`
  should raise `order_not_found`, never reveal the order exists.
- As an admin: `select admin_set_order_status('<a placed order>', 'shipped');` should raise
  `invalid_transition:placed->shipped`.
- `update orders set order_status = 'confirmed' where id = '<any order>';` run directly
  (bypassing the RPCs, as an admin) should raise `status_change_via_rpc_only`.
- Place two test orders from the same phone number (both should succeed, both land in
  `'placed'`), then a third from the same phone - it should raise `too_many_open_orders`.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To
fully revert Phase 3, run the rollback sections in the **reverse** of the apply order:
`003` -> `002` -> `001`. `003`'s rollback notes that restoring the Phase 2 `create_order()`
body only makes sense together with rolling back `001`'s CHECK constraint (otherwise the
restored body's `'order placed'` write is rejected immediately) - a partial rollback
re-creates exactly the window described above, just with the roles of old/new reversed.
`order_status_history` rows are never deleted by any rollback section; only `001`'s
rollback drops the table itself, which cascades.
