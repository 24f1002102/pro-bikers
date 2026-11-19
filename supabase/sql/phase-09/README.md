# Phase 9 SQL (Slice S) — security-fix contract, database half

These files implement Slice S of `docs/orchestration/phase-09-fix-contract.md`, the database half
of the Phase 9 security fixes described in `docs/security/phase-09-security-review.md`
(findings P9-01, P9-02, P9-03, P9-06, P9-07, P9-08, P9-09, P9-10, P9-11, P9-13, P9-14), plus three
follow-up items from ORCH's code review of the merged Slice S/F work
(`docs/testing/phase-09-code-review.md` R-04 confirmation, R-05, and R-11, plus a related
`admin_retry_notification` extension). Slice F (frontend fixes P9-04/05/09-UI/12/16) is a separate
slice owned by Agent1.

The live database already has Phases 2-8. Every file here is a new, idempotent file that
`CREATE OR REPLACE`s a function, adds a column with `IF NOT EXISTS`, or replaces a policy with
`DROP POLICY IF EXISTS` + `CREATE POLICY` - **the reviewed phase-02..08 files are not edited.**

**Only the project owner applies any of this**, and only after ORCH review (`CLAUDE.md` SS5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement was proved against PGlite (`src/test/sql/phase09.test.ts`), a local, in-process
Postgres, never a live or staging Supabase database.

## Apply order

**001 -> 002 -> 004 -> 005 -> 006 -> 007 -> 008**, on top of an already-applied Phase 2, Phase 3
(001-003), Phase 4 (001-003), Phase 6 (001-002), Phase 7 (001-003), Phase 5 (001, 002, 004) and
Phase 8 (001-002) - i.e. the same stack `src/test/sql/functionGrants.test.ts` builds, in the same
order (**02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08**), with this phase's files added on top. Phase 5's
own bundle (`supabase/sql/PHASE_5_ALL_IN_ONE.sql`) and this phase's bundle both now carry the same
rollout-order note in their header comment (code review R-11), since Phase 5's files reference
columns Phase 6/7 add and fail (safely, inside one transaction) if pasted before them.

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
- `008_notification_claim.sql`: `claim_notifications()` safety net against an endless reclaim loop,
  plus a defense-in-depth re-drop of the old 4-argument `complete_notification` overload (code
  review R-05). Needs the full Phase 5 (001, 002, 004).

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
| R-04 (code review) | Confirmed: an enquiry ack is still created only for a confirmed, matching account (no customer row at all otherwise), and the global caps apply | `002_notification_relay.sql` (P9-01, no additional change) |
| R-05 (code review) | `claim_notifications()` never reclaims a row with `attempts >= 5` (marks it `failed`, `last_error='max_attempts_exceeded'` if empty); the old 4-argument `complete_notification` overload is re-dropped idempotently | `008_notification_claim.sql` |
| Code review item 3 | `admin_retry_notification` also requeues a `'skipped'` row whose `last_error = 'rate_limited'` | `002_notification_relay.sql` |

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
  `claim_notifications` (008's `CREATE OR REPLACE`) stays `service_role` only, exactly as it already
  was. **No new client-callable function was added.**

## `claim_notifications()` safety net (code review R-05)

`008_notification_claim.sql` adds an independent ceiling to `claim_notifications()` itself: a row
still `pending` or `sending` with `attempts >= 5` once it is past its `next_attempt_at` (a stale
`sending` row's 10-minute lease has expired) is marked `failed` right there, instead of being
reclaimed and handed to the Edge Function again. Previously, only `complete_notification` ever
looked at the attempt count - if it were ever missing, signature-mismatched, or simply never
reached (an Edge Function crash, a partial/out-of-order deploy), `claim_notifications` would keep
reclaiming and re-sending the same row forever, with `attempts` climbing with no cap.

**Trade-off, flagged for ORCH/the owner:** Phase 5 v2's documented schedule is "1 initial attempt +
5 retries ... `failed` after the 6th failed attempt" (`attempts` reaches 6 before
`complete_notification` marks it `failed`). This file's threshold (`attempts >= 5`) is reached one
retry earlier, so in exchange for closing the unbounded-reclaim gap, the real number of send
attempts is capped at 5 rather than 6. This is the deliberate value ORCH asked for, not an
accidental mismatch with 004's comment - called out here so the discrepancy in the two files'
comments doesn't read as a bug later.

`admin_retry_notification` (CREATE OR REPLACE in `002_notification_relay.sql`, code review item 3)
now also requeues a `'skipped'` row whose `last_error = 'rate_limited'` (one of this phase's own
global caps), the same way an existing `skip_reason = 'throttled'` row already was - so an admin can
resend a legitimate email a hungry cap caught, once they've confirmed it was not actually abuse.

## Owner steps after applying 001 -> 002 -> 004 -> 005 -> 006 -> 007 -> 008

1. **Back up first** (Dashboard -> Database -> Backups, or `pg_dump`) - same rule as every prior
   phase.
2. Apply the seven files above, in order, as one sitting.
3. Separately, apply `003_schedule.sql` (requires `pg_cron`; enables it if not already enabled by
   Phase 5's schedule) to start hourly auto-expiry of unconfirmed orders.
4. Review the four new settings' defaults above and adjust with `admin_set_setting()` if the
   store's actual volume/patience differs (for example a lower `guest_email_hourly_limit` while
   watching Resend's dashboard after rollout, or a shorter `unconfirmed_order_ttl_hours` for a
   store that wants faster inventory release).
5. Confirm Supabase Auth's "Confirm email" is **ON** (this was already a documented dependency of
   P9-07/P9-12 before Phase 9; `auth_confirmed_email()` and the new enquiry-ack rule both rely on
   `email_confirmed_at` being meaningful).
6. Confirm Phase 5's bundle (`supabase/sql/PHASE_5_ALL_IN_ONE.sql`) was (or will be) applied in the
   documented order (after Phases 6 and 7, per its own header note and this phase's) - it is not
   re-applied by this phase.

## Verifying

`src/test/sql/phase09.test.ts` (run with `npx vitest run src/test/sql`) applies the full stack in
rollout order (02 -> 03 -> 04 -> 06 -> 07 -> 05 -> 08 -> 09, this phase's seven files as one combined
script), re-applies it a second time to prove idempotency, then runs one test per `(test)` finding
in the contract, each reproducing the original PoC from `docs/security/phase-09-security-review.md`
and asserting it no longer works, plus a dedicated block per `docs/testing/phase-09-code-review.md`
follow-up item (R-04 confirmation, R-05's stale-row/attempt-cap cases and the dropped 4-argument
overload, and `admin_retry_notification`'s new `rate_limited` case).

`src/test/sql/functionGrants.test.ts`, `src/test/sql/bundles.test.ts` and
`src/test/sql/bundlesSchema.test.ts` were all extended to cover Phase 9 (new STACK/PER_PHASE entry,
the `auth_confirmed_email` allowlist adjustment, and `PHASE_9_ALL_IN_ONE.sql` as the final bundle
step) and must stay green alongside every Phase 2-8 test, which this phase does not touch.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To fully
revert Phase 9, run the rollback sections in the **reverse** of the apply order: `008` -> `007` ->
`006` -> `005` -> `004` -> `002` -> `001` (and `cron.unschedule('expire-unconfirmed-orders')` first,
if `003_schedule.sql` was applied).
