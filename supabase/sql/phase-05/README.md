# Phase 5 SQL - notifications outbox, Edge Function RPCs, admin settings

These files implement `docs/orchestration/phase-05-contract.md`: a transactional outbox
(`notification_outbox`) fed by AFTER INSERT triggers on `order_status_history`,
`service_requests`, `service_status_history` and `service_estimates`; two service-role-only
RPCs the Edge Function uses to claim and complete rows; and two admin-only RPCs
(`admin_retry_notification`, `admin_set_setting`).

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5).
Nothing here was run against any real Supabase project by the agent that wrote it - every
statement in `001` and `002` was proved against PGlite (`src/test/sql/phase05.test.ts`), a
local, in-process Postgres, never a live or staging Supabase database. `003_schedule.sql`
cannot be proved against PGlite at all (see its own header) and is reviewed as plain SQL.

## Apply order

**001 -> 002, applied together**, same sitting. Unlike Phase 3/6, there is no guard trigger
here that rejects anything in the gap between them - `001`'s triggers only ever `INSERT`
into `notification_outbox`, so applying `001` alone is harmless by itself (it would just
mean outbox rows accumulate with nothing yet able to claim them, since `002`'s
`claim_notifications` wouldn't exist yet). Applying them together avoids that gap entirely
and is the rollout plan below.

`003_schedule.sql` is applied **separately**, after the function is deployed and its
secrets are set (see "Rollout" below) - applying it before the function exists would just
mean the first several cron ticks hit a 404, which is harmless but pointless.

## Assumptions and deviations from the contract (flagged for the owner/ORCH)

- **Backoff schedule vs. the 5-attempt cap.** The contract lists five backoff delays (1, 5,
  15, 60, 240 minutes) for "up to 5 attempts." Read literally, 5 total attempts only ever
  produces 4 waits *between* them (wait after attempt 1 fails, after 2, after 3, after 4;
  attempt 5 failing goes straight to `failed`, per "After that the status becomes
  failed" - there is no attempt 6 to wait 240 minutes for). `complete_notification` applies
  exactly that: on a failed send with `attempts` (already incremented by
  `claim_notifications`) equal to 1/2/3/4, the next wait is 1/5/15/60 minutes; at 5, the row
  goes to `failed` immediately. The `240 minutes` branch exists in the `CASE` (for
  `attempts >= 6`, which the 5-attempt cap means can never actually happen) purely so the
  five contract values are all literally present in the code; it is unreachable in normal
  operation. Flagged for ORCH/the owner in case the intended reading was six total attempts
  (five waits, then `failed`) instead - that would be a one-line change (drop the `< 5`
  guard to `< 6`, or equivalently, use the `attempts` count before increment).
- **`app_settings` RLS vs. `notification_outbox` RLS.** The contract literally gives
  `app_settings` both a SELECT *and* an UPDATE policy for admin (`001_outbox.sql`
  implements both), unlike `notification_outbox` and every other Phase-5 table pattern in
  this codebase, which gives admin SELECT only and routes every write through a SECURITY
  DEFINER RPC. This means an admin's direct `.from('app_settings').update(...)` would
  succeed via RLS alone, bypassing `admin_set_setting()`'s key whitelist and email
  validation. The admin UI (`NotificationsManagement.tsx`) only ever calls
  `admin_set_setting()`, never a direct `.update()`, so this gap is not exercised from the
  shipped frontend - flagged here because it is a real, if narrow, deviation from this
  codebase's "RPC is the only writer" convention elsewhere.
- **`notification_not_found`** is not a code the contract names explicitly for
  `complete_notification`/`admin_retry_notification` calling a missing/already-decided
  row; it is used here for the same reason Phase 3/6/7 each invent one unnamed code for an
  analogous gap (e.g. Phase 7's `dispatch_not_allowed:<status>`), named consistently with
  this codebase's `<noun>_not_found` convention (`order_not_found`, `request_not_found`,
  `product_not_found`).
- **`invalid_setting` vs `invalid_setting:store_notify_email`.** The contract says "the
  keys are whitelisted... anything else raises `invalid_setting`" and separately
  "`store_notify_email` must be empty or a valid email (`invalid_setting:store_notify_email`)" -
  implemented exactly as two distinct codes: a bare `invalid_setting` for an unknown key,
  and the `:store_notify_email` detail only for that key's own validation failure.

## Verifying

`src/test/sql/phase05.test.ts` (run with `npx vitest run src/test/sql`) applies
`supabase_schema.sql`, Phase 2 (`001`-`005`), Phase 3/4/6/7 (as `src/test/sql/combined.test.ts`
does), then Phase 5 `001` -> `002` as one combined script against PGlite, a real Postgres
engine, and then re-applies the whole Phase 5 set a second time to prove every statement is
idempotent. It covers: `order_placed` creating 1 or 2 rows depending on
`store_notify_email`; one `order_status` row per notifying transition and none for
non-notifying ones (including `admin_set_dispatch`'s own no-op history row); deduplication
of a repeated trigger fire; a `NULL` customer email producing `skipped`; backfill rows
creating nothing; `service_booked`/`estimate_ready`/`service_status`/`service_rescheduled`
all firing correctly; `claim_notifications`/`complete_notification` success, the backoff
schedule up to `failed`, and stale `sending` rows being reclaimed; `admin_retry_notification`
working for admins and rejecting everyone else; the `admin_set_setting` whitelist and email
validation; and that `anon`/`authenticated` cannot read `notification_outbox` or
`app_settings`, or call either service-role-only RPC (see the comment above
`claim_notifications` in `002_notification_rpcs.sql` for exactly how the service-role check
is proved without a PGlite JWT path for that role).

`src/test/notifications/*.test.ts` (run with `npx vitest run src/test/notifications`) tests
`supabase/functions/send-notifications/templates.ts` (rendering for every event, including
HTML-escaping a `<script>` tag in a customer name) and `process.ts` (`processBatch`'s
success/provider-error/thrown-exception/mixed-batch behaviour), by importing both files
directly - no Deno runtime, no network, no Supabase client involved.

## Rollout

1. **Create a Resend account and verify the sending domain** (DNS records) - an owner
   action; no agent can do this.
2. **Apply `001` and `002` as one script.** Safe at any time: the triggers only insert
   outbox rows, and nothing sends until the function is deployed and scheduled.
3. **Deploy the function**: `supabase functions deploy send-notifications --no-verify-jwt`,
   then set its secrets: `RESEND_API_KEY`, `NOTIFY_FROM` (e.g. `"Pro Bikers <orders@yourdomain.com>"`,
   using the domain verified in step 1) and `CRON_SECRET` (a long random value).
4. **Store `CRON_SECRET` in Supabase Vault** under the same name `003_schedule.sql`'s SQL
   reads (`cron_secret`), then apply `003_schedule.sql` (with `<project-ref>` filled in).
5. **Set the store notification email** in Admin -> Notifications (`NotificationsManagement.tsx`,
   which calls `admin_set_setting('store_notify_email', ...)`). Until this is set, every
   `order_placed`/`service_booked` event still creates the customer's own row as usual; only
   the store's copy is skipped (the trigger logic never inserts a `store` row when
   `store_notify_email` is empty).
6. **Smoke test**: place a test order (or book a test service) and confirm the email
   arrives, and that the row shows `sent` in Admin -> Notifications with a `provider_id` set.

## Smoke tests (after applying `001`+`002` to any project)

- `select count(*) from notification_outbox;` right after placing one test order with
  `store_notify_email` unset: expect exactly 1 row, `event = 'order_placed'`,
  `audience = 'customer'`, `status = 'pending'` (or `'skipped'` if that order has no email).
- As a signed-in non-admin: `select * from notification_outbox limit 1;` should return zero
  rows (RLS - not an error, PostgREST/`select` simply sees nothing).
- As a signed-in non-admin: `select claim_notifications();` should raise a permission error
  (`permission denied for function claim_notifications`), never return rows.
- As an admin, on a row that is not `failed`: `select admin_retry_notification('<id>');`
  should raise `invalid_transition:<status>->pending`.
- `select admin_set_setting('not_a_real_key', 'x');` should raise `invalid_setting`.
- `select admin_set_setting('store_notify_email', 'not-an-email');` should raise
  `invalid_setting:store_notify_email`.

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed automatically. To
fully revert Phase 5, run the rollback sections in the **reverse** of the apply order: `002`
-> `001` (and, separately, `003`'s `cron.unschedule(...)` first, before touching `001`/`002`,
if the schedule was ever applied - a scheduled cron job calling a now-missing function would
otherwise just fail loudly in the function's logs, which is harmless but noisy). No rollback
section deletes any `notification_outbox` row; only `001`'s rollback drops the table itself,
which cascades.
