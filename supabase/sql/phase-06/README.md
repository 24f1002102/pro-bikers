# Phase 6 SQL - service status machine, estimates, customer cancel/reschedule

These files implement `docs/orchestration/phase-04-06-07-contract.md`, "Phase 6: Service
management": the 8-value service status model (`received`, `diagnosing`,
`awaiting-approval`, `in-service`, `ready`, `delivered`, `denied`, `cancelled`),
append-only `service_status_history`, the `service_estimates` table and estimate
workflow, and customer self-service cancel/reschedule with the 24-hour rule.

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement below was proved against PGlite (`src/test/sql/phase06.test.ts`), a local,
in-process Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002, applied together, back to back, in one uninterrupted sitting**, exactly the
reasoning `supabase/sql/phase-03/README.md` ("Apply order") gives for Phase 3:
`002_service_rpcs.sql` references `service_status_history` and the new `service_requests`
columns that only `001_service_status.sql` creates, and `001`'s guard trigger
(`service_requests_guard_status`) blocks **any** direct UPDATE of
`status`/schedule/`approved_estimate_total` - including the still-deployed Phase 2 admin
UI's `.update({status: ...})` call - from the moment it is created. Between `001`
committing and `002` committing (and the Phase 6 frontend going live), the admin "Update
Service Status" dropdown would hit `service_change_via_rpc_only` instead of working. So:

1. **Back up** (Dashboard -> Database -> Backups, or `pg_dump`).
2. **Deploy the Phase 6 frontend** (Agent3's `ServicesManagement.tsx` / service section of
   `UserDashboard.tsx` / `src/components/services/*` changes, which call
   `admin_set_service_status` / `admin_create_estimate` / `customer_decide_estimate` /
   `customer_cancel_service` / `customer_reschedule_service` instead of a direct
   `.update()`).
3. **Immediately** apply `001` -> `002`, together, as one script.

Until step 3 finishes, the new frontend's RPC calls to functions that do not exist yet
simply fail (a 404-shaped PostgREST error, not data corruption) - the same documented gap
Phase 3's rollout accepts.

## Assumptions and deviations from the contract (flagged for the owner/ORCH)

- **`invalid_transition:<from>->estimate`** - the contract says `admin_create_estimate()`
  raises `invalid_transition:...` when the request isn't `received`/`diagnosing`/
  `awaiting-approval`, without spelling out the `<to>` side (there is no literal "next
  status" here, only "create an estimate"). `estimate` is used as the `<to>` token.
- **`cannot_reschedule:<status>`** - the contract states the condition (`customer_
  reschedule_service` requires status `received`) but, unlike `customer_cancel_service`'s
  explicit `cannot_cancel:<status>`, does not name an error code for the rejection. This
  file reuses the same `cannot_<verb>:<status>` shape for consistency.
- **Shared error codes across phases** - the contract explicitly has
  `customer_cancel_service` reuse `cannot_cancel:<status>` and `admin_set_service_status`
  reuse `invalid_transition:<from>-><to>`, the exact same code strings Phase 3 already
  uses for orders. `src/lib/cart.ts`'s `parseRpcError` is keyed only by the code, shared
  across both domains, so a disallowed service cancel/transition currently surfaces Phase
  3's order-worded message ("This order can no longer be cancelled." / "That order can't
  move..."). This file does not edit Phase 3's existing `case` lines (out of this task's
  ownership, and a duplicate `case` label would be an ESLint error); the mismatch is
  cosmetic (the UI already hides the button/action for a disallowed move, so the toast
  only fires on a race or a stale page) and is flagged here for ORCH to generalise the
  wording during integration.
- **"estimate rejected - bike ready for collection"** - taken verbatim from the contract's
  own "(ORCH assumption, flagged for the owner)" note; reproduced unchanged as the history
  note `customer_decide_estimate()` writes on a rejection.
- **Reschedule capacity** excludes the request's own row (`AND id <> p_request_id`) from
  the destination slot's count, so moving within the same (date, slot) - or back onto a
  slot this request itself already occupies - never double-counts against capacity.

## Verifying

`src/test/sql/phase06.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2 (`001`-`005`), Phase 3 (`001`-`003`), then Phase 6 `001` ->
`002` as one combined script against PGlite, a real Postgres engine, and then re-applies
the whole Phase 6 set a second time to prove every statement is idempotent. It covers every
allowed admin transition and at least 4 disallowed ones, the estimate flow (create,
supersede, approve, reject, and a non-owner trying to decide it), cancel and reschedule
both inside and outside the 24-hour window (built relative to the database's own `now()`,
not the wall clock, so the suite never depends on today's date), reschedule capacity,
legacy rows with no `scheduled_date`, the guard trigger, `service_status_history` RLS, and
weekday-only booking.

## Rollout note: Phase 3 is a prerequisite in this tree

Phase 6 was written on top of `integration/P03` (per the task), so Phase 3's order
lifecycle files are already applied ahead of these two. Phase 6 does not touch `orders` or
any Phase 3 object; it only reuses the same `set_config('probikers.allow_<x>_change', ...)`
/ guard-trigger / history-table pattern Phase 3 established, applied to `service_requests`
instead.

## Smoke tests (after applying to any project)

- `select conname, convalidated from pg_constraint where conname = 'service_requests_status_check';`
  expect one row, `convalidated = true`.
- As a signed-in non-admin: `select admin_set_service_status('<any id>', 'in-service');`
  should raise `not_authorized`.
- As an admin, on a `received` request: `select admin_set_service_status('<id>', 'awaiting-approval');`
  should raise `use_estimate`.
- `update service_requests set status = 'in-service' where id = '<any id>';` run directly
  (bypassing the RPCs, as an admin) should raise `service_change_via_rpc_only`.
- As the owning customer, on a `received` request whose slot starts in >24h:
  `select customer_cancel_service('<id>', 'test');` should succeed; re-running it should
  raise `cannot_cancel:cancelled`.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To
fully revert Phase 6, run the rollback sections in the **reverse** of the apply order:
`002` -> `001`. `service_status_history` rows are never deleted by any rollback section;
only `001`'s rollback drops the table itself, which cascades.
