# Phase 9 SQL (Slice S) — security-fix contract, database half

These files implement Slice S of `docs/orchestration/phase-09-fix-contract.md`, the database half
of the Phase 9 security fixes described in `docs/security/phase-09-security-review.md`
(findings P9-01, P9-02, P9-03, P9-06, P9-07, P9-08, P9-09, P9-10, P9-11, P9-13, P9-14). Slice F
(frontend fixes P9-04/05/09-UI/12/16) is a separate slice owned by Agent1.

The live database already has Phases 2-8. Every file here is a new, idempotent file that
`CREATE OR REPLACE`s a function, adds a column with `IF NOT EXISTS`, or replaces a policy with
`DROP POLICY IF EXISTS` + `CREATE POLICY` - **the reviewed phase-02..08 files are not edited.**

**Only the project owner applies any of this**, and only after ORCH review (`CLAUDE.md` SS5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement was proved against PGlite (`src/test/sql/phase09.test.ts`), a local, in-process
Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002 -> 004 -> 005 -> 006 -> 007**, on top of an already-applied Phase 2, Phase 3
(001-003), Phase 4 (001-003), Phase 6 (001-002), Phase 7 (001-003), Phase 5 (001, 002, 004) and
Phase 8 (001-002) - i.e. the same stack `src/test/sql/functionGrants.test.ts` builds, in the same
order (**02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08**), with this phase's files added on top.

`003_schedule.sql` is numbered to match where it sits conceptually (immediately after
`002_notification_relay.sql`, the same position Phase 5's own `003_schedule.sql` has relative to
its outbox files), but it is **applied last, separately, by the owner**, after `004_orders.sql`
has already created the function it schedules (`expire_unconfirmed_orders`) - exactly the pattern
`supabase/sql/phase-05/003_schedule.sql` already uses for `purge_notification_outbox`. It is
**excluded** from `supabase/sql/PHASE_9_ALL_IN_ONE.sql` for the same reason: PGlite does not ship
`pg_cron`, so it cannot be proved against the test harness at all.

- `001_helpers_and_settings.sql`: `normalize_phone()`, `auth_confirmed_email()`, and
  `admin_set_setting()`'s whitelist extended with four new keys. Needed by every later file.
- `002_notification_relay.sql`: closes the open email relay (P9-01). Needs `001` (for
  `auth_confirmed_email()` and the new settings) and the full Phase 5 v2 outbox already applied.
- `003_schedule.sql`: owner-applied only (see above).
- `004_orders.sql`: `create_order()` v4 and the new `expire_unconfirmed_orders()` (P9-03, P9-08,
  P9-11). Needs `001` and Phase 7's `create_order()`.
- `005_service_requests.sql`: `create_service_request()` v2, `customer_decide_estimate()` v2,
  `admin_set_service_status()` v2 (P9-02, P9-03, P9-06, P9-08, P9-11). Needs `001` and Phase 2/6.
- `006_reviews_and_rls.sql`: review moderation (P9-09), enquiries RLS (P9-07), verified
  registration email (P9-10). Needs `001` and Phase 2/8.
- `007_trigger_grants.sql`: trigger-function EXECUTE revokes (P9-14). Needs Phase 4.

## What each finding's fix is, and where

| ID | Fix | File |
|---|---|---|
| P9-01 | Enquiry customer acks only for a confirmed, matching account; never carry subject/message; global hourly caps on guest customer email and on store email | `002_notification_relay.sql` |
| P9-02 | `customer_decide_estimate` requires `awaiting-approval`; `admin_set_service_status` supersedes pending estimates | `005_service_requests.sql` |
| P9-03 | `normalize_phone()` used for storage/limits in both booking RPCs; `expire_unconfirmed_orders()` cron | `001_helpers_and_settings.sql`, `004_orders.sql`, `005_service_requests.sql`, `003_schedule.sql` |
| P9-06 | Booking horizon + per-phone open-booking cap in `create_service_request` | `005_service_requests.sql` |
| P9-07 | `auth_confirmed_email()` helper; `enquiries_select` policy uses it | `001_helpers_and_settings.sql`, `006_reviews_and_rls.sql` |
| P9-08 | Idempotency replay bound to the caller (`user_id` + normalised phone) in both booking RPCs | `004_orders.sql`, `005_service_requests.sql` |
| P9-09 | `product_reviews.is_approved`, backfilled once; `product_reviews_public` filters on it | `006_reviews_and_rls.sql` |
| P9-10 | `admin_event_registrations` returns `auth.users.email`, not `profiles.email` | `006_reviews_and_rls.sql` |
| P9-11 | Length caps: order line `size`/`color`/`variant_key`; booking `bike_brand`/`bike_model` | `004_orders.sql`, `005_service_requests.sql` |
| P9-13 | Edge Function imports `npm:@supabase/supabase-js@2.97.0` instead of `esm.sh` | `supabase/functions/send-notifications/index.ts` (+ its own `README.md`) |
| P9-14 | `REVOKE ... FROM PUBLIC, anon, authenticated` on the two Phase 4 trigger functions | `007_trigger_grants.sql` |

## New/changed `app_settings` keys (all whitelisted in `001_helpers_and_settings.sql`)

| Key | Default | Range | Used by |
|---|---|---|---|
| `guest_email_hourly_limit` | 30 | 1-10000 | `_notify_enqueue` (P9-01c) |
| `store_email_hourly_limit` | 60 | 1-10000 | `_notify_enqueue` (P9-01d) |
| `unconfirmed_order_ttl_hours` | 24 | 1-720 | `expire_unconfirmed_orders` (P9-03b) |
| `service_booking_horizon_days` | 60 | 1-3650 | `create_service_request` (P9-06a) |

## New RPC error codes (handled by `src/lib/cart.ts`'s `parseRpcError`)

- `too_many_open_bookings` - `create_service_request`, P9-06(b).
- `idempotency_conflict` - `create_order` and `create_service_request`, P9-08.
- `invalid_request:size` / `:color` / `:variant_key` / `:bike_brand` / `:bike_model` - already
  handled by the existing generic `invalid_request` case (P9-11).

No RPC, column, table or policy that a client could already call/read gained new capability; the
only new client-reachable surface is `auth_confirmed_email()` (authenticated only - see below).

## Function grants

- `auth_confirmed_email()`: granted to `authenticated` only, not `anon` (P9-07's contract line is
  explicit about this). `src/test/sql/functionGrants.test.ts` was updated to assert this
  asymmetry explicitly, rather than folding it into the single `CLIENT_CALLABLE` list both roles
  are compared against.
- Every other new function (`normalize_phone`, `expire_unconfirmed_orders`) is revoked from
  `PUBLIC, anon, authenticated`; `expire_unconfirmed_orders` is granted to `service_role` only.
  **No new client-callable function was added.**

## Owner steps after applying 001 -> 002 -> 004 -> 005 -> 006 -> 007

1. **Back up first** (Dashboard -> Database -> Backups, or `pg_dump`) - same rule as every prior
   phase.
2. Apply the six files above, in order, as one sitting.
3. Separately, apply `003_schedule.sql` (requires `pg_cron`; enables it if not already enabled by
   Phase 5's schedule) to start hourly auto-expiry of unconfirmed orders.
4. Review the four new settings' defaults above and adjust with `admin_set_setting()` if the
   store's actual volume/patience differs (for example a lower `guest_email_hourly_limit` while
   watching Resend's dashboard after rollout, or a shorter `unconfirmed_order_ttl_hours` for a
   store that wants faster inventory release).
5. Confirm Supabase Auth's "Confirm email" is **ON** (this was already a documented dependency of
   P9-07/P9-12 before Phase 9; `auth_confirmed_email()` and the new enquiry-ack rule both rely on
   `email_confirmed_at` being meaningful).

## Verifying

`src/test/sql/phase09.test.ts` (run with `npx vitest run src/test/sql`) applies the full stack in
rollout order (02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08 -> 09, this phase's six files as one combined
script), re-applies it a second time to prove idempotency, then runs one test per `(test)` finding
in the contract, each reproducing the original PoC from `docs/security/phase-09-security-review.md`
and asserting it no longer works.

`src/test/sql/functionGrants.test.ts`, `src/test/sql/bundles.test.ts` and
`src/test/sql/bundlesSchema.test.ts` were all extended to cover Phase 9 (new STACK/PER_PHASE entry,
the `auth_confirmed_email` allowlist adjustment, and `PHASE_9_ALL_IN_ONE.sql` as the final bundle
step) and must stay green alongside every Phase 2-8 test, which this phase does not touch.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To fully
revert Phase 9, run the rollback sections in the **reverse** of the apply order: `007` -> `006` ->
`005` -> `004` -> `002` -> `001` (and `cron.unschedule('expire-unconfirmed-orders')` first, if
`003_schedule.sql` was applied).
