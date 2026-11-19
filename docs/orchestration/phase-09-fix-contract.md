# Phase 9 security-fix contract (ORCH, 2026-11-19)

Source: `docs/security/phase-09-security-review.md` (findings P9-01…P9-17, each proven on PGlite).
The live database already has Phases 2-8, so **fixes ship as new idempotent files in `supabase/sql/phase-09/`**. These are `CREATE OR REPLACE`, `DROP POLICY IF EXISTS` + `CREATE POLICY`, and `ADD COLUMN IF NOT EXISTS`, each with a ROLLBACK section. The reviewed phase files 02-08 are **not** edited.
Every finding marked with **(test)** gets a regression test that reproduces the original PoC and now fails to exploit it.
If something is impossible as written, record it in the handoff; do not invent a different interface.

## Slice S, SQL (Agent2): `supabase/sql/phase-09/`
| ID | Fix |
|---|---|
| **P9-01** (test) | Open email relay. (a) An `enquiry_received` **customer** acknowledgement is created only when the enquiry is submitted by an authenticated user whose **confirmed** account email equals the enquiry email. The trigger checks `auth.uid()` and `auth.users.email_confirmed_at`. Otherwise only the store copy is created. (b) No customer email anywhere includes the enquiry's free-text `subject` or `message`. (c) A **global hourly cap** on customer emails to recipients that are not a confirmed account: setting `guest_email_hourly_limit` (default 30), counted over `notification_outbox` rows with audience `customer` created in the last hour for non-account recipients. Over the cap, rows are inserted with `status 'skipped'` and `last_error 'rate_limited'`. (d) A cap on store copies: setting `store_email_hourly_limit` (default 60), same mechanism. Add both keys to the `admin_set_setting` whitelist with validation (integer 1-10000). Read the existing Phase 5 v2 (`phase-05/004_notification_events_v2.sql`) and extend its mechanism; don't build a parallel one. |
| **P9-02** (test) | `customer_decide_estimate` requires `service_requests.status = 'awaiting-approval'`, else `estimate_not_pending`. `admin_set_service_status` marks every `pending` estimate of that request `superseded` whenever the new status is not `awaiting-approval`. |
| **P9-03** (test) | (a) Phone normalisation: one SQL function `normalize_phone(text)` that keeps digits only and strips a leading `91` from 12 digits or `0` from 11. Use it in `create_order` for storage and for the per-phone limit, and in `create_service_request`. (b) **Auto-expiry of unconfirmed orders.** `expire_unconfirmed_orders()` is service_role only. It cancels orders still `placed` and older than setting `unconfirmed_order_ttl_hours` (default 24), with `cancel_reason 'expired: not confirmed in time'` and `actor_role 'system'`, releasing stock through `_release_order_stock`. Add it to the cron in a new `phase-09/003_schedule.sql`, hourly, same style as `phase-05/003_schedule.sql`. Add the setting to the whitelist (integer 1-720). |
| **P9-06** (test) | `create_service_request`: (a) the date must be at most `service_booking_horizon_days` ahead (setting, default 60; error `invalid_date`); (b) at most 2 open bookings (`received`, `diagnosing`, `awaiting-approval`) per normalised phone (error `too_many_open_bookings`). |
| **P9-07** (test) | The `enquiries` SELECT policy uses a SECURITY DEFINER helper `auth_confirmed_email()`, which returns the caller's email only when `email_confirmed_at IS NOT NULL`. Revoke it from PUBLIC; grant it to authenticated only. |
| **P9-08** (test) | Idempotency is tied to the caller. On replay, `create_order` returns the existing order only if `user_id IS NOT DISTINCT FROM auth.uid()` **and** the normalised phone matches. Otherwise it raises `idempotency_conflict`. Apply the same rule in `create_service_request`. |
| **P9-09** (test) | Review moderation: `product_reviews.is_approved boolean NOT NULL DEFAULT false`. Backfill existing rows to `true` so current reviews stay visible. `product_reviews_public` shows only approved rows. Admin approves through the existing admin UPDATE policy. |
| **P9-10** (test) | `admin_event_registrations` returns `auth.users.email`, the verified login email, not `profiles.email`. |
| **P9-11** (test) | Length caps: order line `size`/`color` at most 50, `variant_key` at most 100 (`invalid_quantity` is not right here, so use `invalid_request:<field>` in create_order); booking `bike_brand`/`bike_model` at most 100. |
| **P9-14** | Revoke EXECUTE on all trigger functions from PUBLIC, anon and authenticated. |
| P9-13 | Edge Function: import `npm:@supabase/supabase-js@2.97.0` instead of esm.sh. Note in the README that `deno.lock` is generated at deploy time (`supabase functions deploy` with `--import-map` if needed). |

Also required:
- `supabase/sql/PHASE_9_ALL_IN_ONE.sql` contains the phase-09 files verbatim and in order, **excluding** `003_schedule.sql`, which stays owner-applied like Phase 5's. Add it to `src/test/sql/bundles.test.ts` and to both paths in `bundlesSchema.test.ts` (as a final step).
- `functionGrants.test.ts`: add phase-09 to the STACK. **New client-callable functions: none expected.** `auth_confirmed_email` is authenticated-only, so only adjust the allowlist assertion for that one function, and test it explicitly.
- `src/test/sql/phase09.test.ts`: applies the full stack (02→03→04→06→07→05→08→09), then applies it **again** (idempotency), then runs one test per (test) finding.
- `supabase/sql/phase-09/README.md`: the apply order (one script, after Phase 8, safe while the current frontend is live) and owner steps (schedule, settings).
- `src/lib/cart.ts` `parseRpcError`: add `too_many_open_bookings` and `idempotency_conflict`, with tests.

**Ownership:** `supabase/sql/phase-09/**`, `supabase/sql/PHASE_9_ALL_IN_ONE.sql`, `supabase/functions/send-notifications/**`, `src/test/sql/**` (new phase09 test; additions only in bundles, bundlesSchema and functionGrants), `src/lib/cart.ts`, `src/test/cart.test.ts`.

## Slice F, frontend (Agent1)
| ID | Fix |
|---|---|
| **P9-04** (test) | A new pure `src/lib/safeRedirect.ts`: `safeRedirect(raw, fallback = "/dashboard")` returns `raw` only if it starts with a single `/`, not `//` or `/\`, and contains no scheme. Use it in `Auth.tsx` everywhere `redirect` is read. Unit-test `//evil.example`, `/\evil`, `https://evil`, `javascript:` and `/dashboard?x=1`. |
| **P9-05** | `ProductsManagement.tsx`: replace the embedded storage-setup SQL with a short notice pointing to `supabase/sql/phase-02/004_storage.sql`, or embed exactly that file's policy statements. **No syntax errors.** Add a unit test that the embedded text (if any) contains no `FOR UPDATE USING` after a `DROP POLICY`. |
| **P9-09 UI** | ReviewSection: after submitting, show "Thanks! Your review will appear after moderation." ReviewsManagement: an "Approve" or "Hide" toggle that updates `is_approved` (a direct admin update, which RLS allows), a "Pending" filter, and a pending count. |
| **P9-12** | Sign-up shows a neutral message ("If this email can be used, you'll receive a confirmation email shortly"), never "already exists". Update `src/test/auth.test.tsx`. |
| **P9-16** | `ServicesManagement.tsx`: legacy `data:` URLs open only if the media type is `image/png`, `image/jpeg`, `image/webp` or `application/pdf`. Other types show "Unsupported legacy file". Put this in a pure helper with a unit test. |
| Errors | Show the new RPC errors (`too_many_open_bookings`, `idempotency_conflict`) through `parseRpcError`. Agent2 adds the messages, so you only need to make sure the booking flow surfaces them. |

**Ownership:** `src/lib/safeRedirect.ts` with its test, `src/pages/Auth.tsx`, `src/test/auth.test.tsx`, `src/components/admin/ProductsManagement.tsx`, `src/components/ReviewSection.tsx`, `src/components/admin/ReviewsManagement.tsx`, `src/components/admin/ServicesManagement.tsx`, a new `src/lib/legacyMedia.ts` with its test, and `tests/e2e/*` (a new `security-fixes.e2e.mjs`; existing suites only where they assert the old behaviour).

## Rules (both)
- Never connect to Supabase, never read `.env`, and don't change package, lock or tsconfig files.
- Lint must stay at **0 errors**. All tests and e2e must stay green.
- e2e: use `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:<port>`, in the foreground, with `timeout 600`. Ports: Agent2 **8261**, Agent1 **8271**. Kill vite on your port if a run crashes.
