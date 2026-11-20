# Phase 8 SQL (Slice C) — event registrations + accounting export

These files implement the SQL half of Slice C in `docs/orchestration/phase-08-contract.md`
("Accounting CSV export and event-registration SQL", owned by Agent2). Slice A (storefront
hygiene) and Slice B (community/profile/admin UI) are separate Phase 8 slices owned by
Agent1/Agent3; this directory only covers Slice C's SQL.

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md SS5).
Nothing here was run against any real Supabase project by the agent that wrote it — every
statement was proved against PGlite (`src/test/sql/phase08.test.ts`), a local, in-process
Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002**, on top of an already-applied Phase 2, Phase 3 (001-003), Phase 6 (001-002) and
Phase 7 (001-003):

- `001_event_registrations.sql` only needs `community_events` (Phase 2/`supabase_schema.sql`)
  and `is_admin()` (Phase 2). It is otherwise self-contained.
- `002_accounting_export.sql` needs `order_items` (Phase 2), `orders.delivered_at` (Phase 7),
  and `service_status_history`/`service_requests.approved_estimate_total` (Phase 6).

Neither file depends on the other, so they can be applied in either order relative to each
other, but both need the phases above already in place first.

## What each file does

- **`001_event_registrations.sql`**: `event_registrations` (one row per user per event, upserted
  back to `'registered'` on re-registration, never deleted — cancelling just flips `status`), and
  three RPCs: `register_for_event`, `cancel_event_registration` (both customer-facing, auth-gated
  by `auth.uid()`), and `admin_event_registrations` (admin-only, joins `profiles`/`auth.users` for
  a name and email per participant — the columns `event_registrations` itself doesn't have).
- **`002_accounting_export.sql`**: `admin_accounting_export(p_from date, p_to date)`, admin-only,
  returns one row per `order_items` line for every order delivered in the range (by
  `orders.delivered_at`, Asia/Kolkata calendar date) plus one row per service request that
  reached `delivered` in the range (by its `service_status_history` entry, since
  `service_requests` has no `delivered_at` column of its own — see "Assumptions" below). Every
  GST/HSN/tax column from the evaluation doc's SS2.3 mapping is deliberately *not* part of this
  function's output; `src/lib/accountingCsv.ts` is what adds those as blank CSV columns with a
  header note, since the data doesn't exist anywhere in this schema yet (owner questions Q2/Q3/Q9).

## Assumptions and deviations (flagged for ORCH/the owner)

1. **Service "delivered" date source.** The contract says to read `delivered_at` from Phase 7
   for orders and "service statuses, approved_estimate_total" from Phase 6 for services, but
   Phase 6 never added a `delivered_at` column to `service_requests` — only `cancelled_at`.
   `admin_accounting_export` instead reads the request's own `service_status_history` row where
   `kind = 'status' AND to_value = 'delivered'` (there is always at most one, because
   `admin_set_service_status()`'s transition table makes `delivered` terminal). If ORCH/the owner
   would rather have a real `service_requests.delivered_at` column (symmetrical with `orders`),
   that's a one-line follow-up migration (`ALTER TABLE service_requests ADD COLUMN delivered_at
   timestamptz`, backfilled from the same history query, set going forward by
   `admin_set_service_status()`) — flagged here rather than made unilaterally, since it touches a
   Phase 6 file I don't own.
2. **Returned orders still count as "delivered" in the export.** An order delivered inside the
   range and *later* marked `returned` keeps its original `delivered_at`, so it still appears in
   the export for the period it was actually delivered in (the contract says "by `delivered_at`",
   not "by current `order_status`"). A `returned` order has its own `stock_movements` ledger entry
   (Phase 4) but this export does not currently flag or exclude it — an accountant reconciling the
   CSV against refunds would need to cross-reference `OrdersManagement.tsx`'s own status column.
   If ORCH/the owner wants returns excluded or flagged, that's a one-line addition
   (`AND o.order_status <> 'returned'`, or an extra boolean column) — not done unilaterally since
   the contract's wording reads as "delivered in the range" being about the event date, not the
   order's current state.
3. **Service row's "variant" column holds the add-on summary** (`"Pickup & delivery, Priority
   booking"`, or `NULL` if neither add-on was chosen) rather than a size/colour, since a service
   job has no such concept. This keeps the two `kind`s in one unified row shape instead of two
   differently-shaped result sets, which is what `src/lib/accountingCsv.ts`'s single CSV builder
   needs.
4. **`payment_method`/`payment_status` are always `NULL` for `kind = 'service'`** rows:
   `service_requests` has no payment tracking columns at all (nothing Phase 2/6 added one), so
   there is nothing to report.

## Verifying

`src/test/sql/phase08.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2, Phase 3 (001-003), Phase 6 (001-002), Phase 7 (001-003), then this
phase's two files as one combined script against PGlite, and re-applies the whole Phase 8 set a
second time to prove every statement is idempotent. It also proves `anon` is refused on both
admin-only RPCs (`admin_event_registrations`, `admin_accounting_export`) and on the two
customer-facing RPCs' auth checks, and that a non-admin `authenticated` caller is refused on the
two admin-only RPCs.

`src/test/sql/functionGrants.test.ts` (owned by ORCH; this task only adds its own STACK entry and
allowlist rows) proves the exact EXECUTE-grant allowlist holds across the whole stack including
this phase.

## Rollout

1. **Back up** (Dashboard -> Database -> Backups, or `pg_dump`).
2. Apply `001` then `002` (order between them doesn't matter, per "Apply order" above).
3. Deploy the Slice B frontend (event registration UI) and the Slice C frontend
   (`AccountingExport.tsx`) at the same time as, or after, this SQL — both call RPCs that don't
   exist until this file is applied.

## Smoke tests (after applying to any project)

- As a signed-in customer: `select register_for_event('<a real event id>');` should return
  `{"event_id": "...", "status": "registered"}`; calling it again should return the same shape
  (idempotent, not a duplicate-key error).
- `select cancel_event_registration('<that event id>');` should return
  `{"...", "status": "cancelled"}`; calling it a second time should raise `registration_not_found`.
- As an admin: `select * from admin_event_registrations('<that event id>');` should list the
  participant with their name/email and current status.
- As an admin: `select * from admin_accounting_export(current_date - 30, current_date);` should
  return rows for any order delivered, or service request completed, in the last 30 days.
- `select admin_accounting_export(current_date, current_date - 1);` should raise `invalid_range`
  (`p_from > p_to`). `select admin_accounting_export('2020-01-01', '2026-01-01');` should raise
  `invalid_range` (more than 366 days).

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To fully
revert Phase 8 Slice C, run the rollback sections in the **reverse** of the apply order: `002` ->
`001`.

## Zoho next steps

A **CSV export** (this phase) is the owner-approved bridge until the 12 questions in
`docs/research/zoho-books-inventory-evaluation.md` SS1 are answered. The automatic Zoho Books API
push described in that doc's SS2 is **not built** and should not be started until the owner
answers:

1. Which Zoho products/plan and data centre (`zoho.in` vs `zoho.com`)?
2. Is ProBikers GST-registered? Which GSTIN/state, composition or regular scheme?
3. Was aggregate annual turnover ever above Rs.5 crore (e-invoicing/IRN threshold)?
4. Do any online customers need a B2B invoice with their own GSTIN?
5. How are website orders/service jobs entered into Zoho Books today (by hand, per order, daily
   summary, or not at all)?
6. Is the in-store counter (POS) billed in Zoho Books, and does Books "track inventory" on those
   items?
7. Which system is the source of truth for stock: Supabase, Zoho, or the Google Sheet?
8. How many stock locations (shop floor, back store, warehouse)?
9. Are website prices GST-inclusive? What GST rate and HSN/SAC code applies per category
   (bicycles, parts, apparel, helmets, service labour)?
10. When should the invoice be raised: order placed, confirmed, dispatched, or
    delivered/paid? For service: on completion, or on estimate approval?
11. How are COD and UPI collections recorded in Books today (one receipt per order, or a daily
    deposit)?
12. Who owns the Zoho admin account and can authorise an API client (Zoho API Console)?

Until these are answered, the CSV export in this phase (`admin_accounting_export` +
`src/lib/accountingCsv.ts` + `AccountingExport.tsx`) is the only accounting integration that
exists; every GST/HSN/tax-ID column in the exported CSV is left blank with a header note for the
same reason.
