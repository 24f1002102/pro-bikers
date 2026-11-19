# Phase 5 contract: Notifications (ORCH, 2026-11-18)

Owner decision: use "the most reliable option". ORCH chose **server-side email through a transactional outbox, sent by a Supabase Edge
Function via Resend**, with retries, duplicate prevention and an admin-visible log. WhatsApp and SMS are out of scope, because no provider has been approved. EmailJS stays only for the
contact-form auto-replies it already sends.

Base: the `integration/P03` tip, which already contains Phases 2, 3, 4, 6 and 7. One vertical-slice agent (Agent2).
If something here is wrong or impossible, record it in the handoff; do not invent a different interface.

## Reliability rules
1. **A business transaction never depends on email.** Outbox rows are inserted by triggers inside the same transaction as the event. Sending happens later, outside that transaction.
2. **Exactly one email per event.** `notification_outbox.dedupe_key` is UNIQUE, and triggers insert with `ON CONFLICT (dedupe_key) DO NOTHING`.
3. **Retries:** up to 5 attempts with exponential backoff (1, 5, 15, 60 and 240 minutes). After that the status becomes `failed`, which is visible to admin, and admin can retry it.
4. **Safe concurrency:** a claim uses `FOR UPDATE SKIP LOCKED`, and a row in `sending` for more than 10 minutes is treated as claimable again.
5. **Secrets live only in Supabase Function secrets** (`RESEND_API_KEY`, `NOTIFY_FROM`), never in the frontend or the repository.

## SQL: `supabase/sql/phase-05/`
- **`app_settings(key text PK, value text NOT NULL, updated_at timestamptz)`**: RLS gives SELECT and UPDATE to admin only. Seed it with `('store_notify_email','')` and `('store_name','Pro Bikers')` using ON CONFLICT DO NOTHING.
- **`notification_outbox`**:
  - columns: `id uuid PK`, `event text NOT NULL`, `recipient text NULL` (NULL means skipped), `audience text CHECK IN ('customer','store')`, `subject_ref uuid` (order or service request id), `payload jsonb NOT NULL`, `dedupe_key text UNIQUE NOT NULL`, `status text CHECK IN ('pending','sending','sent','failed','skipped') DEFAULT 'pending'`, `attempts int DEFAULT 0`, `next_attempt_at timestamptz DEFAULT now()`, `last_error text`, `provider_id text`, `created_at`, `sent_at`;
  - an index on `(status, next_attempt_at)`;
  - RLS gives SELECT to admin only, with no client writes.
- **Events.** Each is created by an AFTER INSERT trigger and is SECURITY DEFINER. The customer email comes from the order's `customer_email` or the service request's `customer_email`. If that email is NULL or empty, the row is inserted with `status 'skipped'`.

  | Event | Source | Audience | dedupe_key |
  |---|---|---|---|
  | `order_placed` | `order_status_history` row with `kind 'status'`, `from_value IS NULL`, `to_value 'placed'` | customer, **and** store (if `store_notify_email` is set) | `order_placed:<order_id>:<audience>` |
  | `order_status` | `order_status_history` with `kind 'status'` and `to_value` in (`confirmed`,`shipped`,`out_for_delivery`,`ready_for_pickup`,`delivered`,`delivery_failed`,`cancelled`,`returned`) and `from_value IS DISTINCT FROM to_value` | customer | `order_status:<history_id>` |
  | `service_booked` | AFTER INSERT on `service_requests` | customer and store | `service_booked:<id>:<audience>` |
  | `service_status` | `service_status_history` with `kind 'status'` and `to_value` in (`in-service`,`ready`,`delivered`,`denied`,`cancelled`) | customer | `service_status:<history_id>` |
  | `estimate_ready` | INSERT on `service_estimates` with `status 'pending'` | customer | `estimate_ready:<estimate_id>` |
  | `service_rescheduled` | `service_status_history` with `kind 'schedule'` | customer | `service_rescheduled:<history_id>` |

  Backfilled history rows (`actor_role 'system'` with a note starting with `backfill`) must **not** create outbox rows. The payload carries everything the template needs, so the sender does no extra reads: order number or reference, the customer's name, the items with their quantities and line totals plus the total (for `order_placed`), the new status label, tracking info (courier, AWB, URL) when present, the service date and slot label, and estimate items with the total.
- RPCs. All of them are SECURITY DEFINER with `search_path = public`.
  - **`claim_notifications(p_limit int DEFAULT 20) RETURNS SETOF notification_outbox`** is executable **only by `service_role`**. It selects up to `p_limit` rows that are `pending` with `next_attempt_at <= now()`, or `sending` and older than 10 minutes. It locks them with `FOR UPDATE SKIP LOCKED`, sets them to `sending`, increments `attempts`, and returns them.
  - **`complete_notification(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_provider_id text DEFAULT NULL)`** is `service_role` only.
    - On success: `sent`, with `sent_at` and `provider_id` set.
    - On failure with `attempts < 5`: back to `pending`, with `next_attempt_at` per the backoff schedule and `last_error` set.
    - On failure otherwise: `failed`.
  - **`admin_retry_notification(p_id uuid)`** is admin-only (`not_authorized`). It works only from `failed` (`invalid_transition:<status>->pending`), and resets the row to `pending` with `attempts 0` and `next_attempt_at now()`.
  - **`admin_set_setting(p_key text, p_value text)`** is admin-only. The keys are whitelisted to `store_notify_email` and `store_name`; anything else raises `invalid_setting`. `store_notify_email` must be empty or a valid email (`invalid_setting:store_notify_email`).
- **Scheduling (`003_schedule.sql`, separate and owner-applied, documented):** enable `pg_cron` and `pg_net`, then use `cron.schedule('send-notifications', '* * * * *', ...)` with `net.http_post` to the function URL, authenticated with a secret stored in **Supabase Vault** (`vault.decrypted_secrets`). The README gives the exact dashboard steps. PGlite cannot run this file, so test only the other files, and keep this file to a few clearly reviewable lines.

## Edge Function: `supabase/functions/send-notifications/`
- `index.ts` is Deno, using `Deno.serve`. It verifies an `Authorization: Bearer <CRON_SECRET>` header, then creates a supabase-js client with `SUPABASE_SERVICE_ROLE_KEY` (Supabase injects this into the Function environment, so it never goes to the browser). It calls `claim_notifications`, sends each row via the Resend REST API (`POST https://api.resend.com/emails`, with an `Idempotency-Key` header equal to the outbox `dedupe_key`), and calls `complete_notification`. It returns a JSON summary.
- `templates.ts` and `process.ts` are **pure, Deno-free TypeScript**: `renderEmail(row) -> {subject, html, text}` and `processBatch(rows, deps) -> summary` with an injected `send` and `complete`. All customer data must be HTML-escaped. Templates have plain, friendly copy that includes the store name and support contact, and contain no marketing content.
- Unit tests live in `src/test/notifications/*.test.ts`. They import `templates.ts` and `process.ts` by relative path. Cover rendering for every event (including escaping `<script>` in a customer name) and `processBatch` behaviour (success, provider error, thrown exception, mixed batch).

## UI
- New `src/components/admin/NotificationsManagement.tsx`:
  - a table of the latest 200 outbox rows (event, recipient, status, attempts, last error, created and sent times);
  - filter tabs All / Pending / Failed / Sent / Skipped;
  - a Retry button on failed rows;
  - a "Store notification email" setting field calling `admin_set_setting`.
- `src/pages/AdminDashboard.tsx` gets a new section `notifications` ("Notifications") next to "Activity Logs", which renders the component. This is the only change to that file.
- `src/lib/cart.ts` `parseRpcError` gets its own block with `invalid_setting`.

## Tests (must pass in PGlite: `src/test/sql/phase05.test.ts`)
- Apply PHASE_02, then each of Phases 3, 4, 6 and 7 as one script (see `src/test/sql/combined.test.ts`), then Phase 5 `001` and `002`. Then apply everything again.
- **The PGlite stub has no `service_role` JWT path.** Test the service-role-only functions as the superuser, and assert that `anon` and `authenticated` get a permission error calling them.
- Assert:
  - `order_placed` creates exactly 2 rows (customer and store) when `store_notify_email` is set, and 1 when it is empty;
  - each order status change creates one `order_status` row, and none for non-notifying statuses;
  - a duplicate trigger fire is deduplicated;
  - a NULL customer email gives `skipped`;
  - backfill rows create nothing;
  - service booking, estimate, status and reschedule events create their rows;
  - claim and complete success;
  - failure backoff up to `failed` after 5 attempts;
  - stale `sending` rows are reclaimed;
  - admin retry works, and non-admins are rejected;
  - the settings whitelist and validation;
  - anon and customers can't read the outbox or settings.

## Ownership
`supabase/sql/phase-05/**`, `supabase/functions/send-notifications/**`, `src/test/sql/phase05.test.ts`, `src/test/notifications/**`,
`src/components/admin/NotificationsManagement.tsx`, `src/pages/AdminDashboard.tsx` (new section only), `src/lib/cart.ts` and
`src/test/cart.test.ts` (own block), `src/lib/supabase.ts` (own section), new `tests/e2e/notifications-admin.e2e.mjs`.
`tsconfig.app.json` must **not** be changed. If the Deno file breaks `tsc`, exclude it by keeping `supabase/functions` outside `src`. The app's tsconfig only includes `src`, so verify that instead of editing configs.

## Rollout (the README must say this)
1. Create a Resend account and verify the sending domain (DNS records). This is an owner action.
2. Apply `001` and `002` as one script. This is safe at any time: the triggers only insert outbox rows, and nothing sends yet.
3. Deploy the function with `supabase functions deploy send-notifications --no-verify-jwt`, and set the secrets `RESEND_API_KEY`, `NOTIFY_FROM` and `CRON_SECRET`.
4. Store `CRON_SECRET` in Vault and apply `003_schedule.sql`.
5. Set the store notification email in Admin → Notifications.
6. Smoke test: place a test order and confirm the email arrives and the row shows `sent`.

---

## v2 (feature/email-notifications, 2026-11-19)

Completes the email feature on the same outbox. Base: `integration/P03` @ `17f6123`. SQL: `supabase/sql/phase-05/004_notification_events_v2.sql` (additive; on a database with `001`+`002` live, apply `004` only, before deploying the v2 function). Full detail: `supabase/sql/phase-05/README.md`.

- **New events.**
  - Store copies when the customer cancels an order, cancels a service, or reschedules.
  - `estimate_decided` (store).
  - `enquiry_received` (customer acknowledgement + store), fed by `enquiries` from the Contact page and the cart enquiry.
  - `product_query_received` (store).
  - `query_reply` and `review_reply` (customer). These fire on a new admin reply text; the dedupe key includes `md5(reply)`.
- **Payloads.**
  - Store copies carry phone, email, address, payment and fulfilment details (orders) and bike, problem, pickup and priority details (services). Customer copies do not.
  - All payloads carry `placed_at`/`received_at`, the slot label, and `has_account`, which decides whether to show a dashboard link.
- **Single enqueue path:** `_notify_enqueue()` / `_notify_store()`.
  - New column `skip_reason`: `no_recipient`, `invalid_recipient` or `throttled`.
  - Customer emails are rate-limited per address per hour (`app_settings.customer_email_hourly_limit`, default 10). Store copies are never limited.
- **Delivery.**
  - One initial attempt plus 5 retries (1/5/15/60/240 min), then `failed`. This resolves the v1 README's flagged reading.
  - `complete_notification(..., p_permanent)` fails a row at once. Resend 400/422, an unknown event and no recipient are permanent.
  - Completions for rows not in `sending` are ignored.
  - `admin_retry_notification` also releases `throttled` rows.
- **Retention:** `purge_notification_outbox()` (service_role only), run daily from `003_schedule.sql`. It keeps `notification_retention_days` (default 90, minimum 7).
- **Settings:** `admin_set_setting` whitelists `customer_email_hourly_limit` (1–1000) and `notification_retention_days` (7–3650). `store_name` must be 1–100 characters.
- **Edge Function.**
  - supabase-js pinned to `2.97.0`, the same as the app.
  - Optional secrets `NOTIFY_REPLY_TO` and `NOTIFY_SITE_URL`.
  - Constant-time secret comparison.
  - `resend.ts` builds the request and classifies failures.
  - Templates:
    - the customer subject for a new order is "We've received your order …" (not "confirmed");
    - INR digit grouping and IST dates/times;
    - slot labels instead of slot ids;
    - an estimate approval link, plus instructions for guests;
    - no customer-support footer on store emails;
    - CR/LF stripped from subjects.
- **Frontend.**
  - `Contact.tsx`, `CartDrawer.tsx`, `QueriesManagement.tsx` and `ReviewsManagement.tsx` no longer send email from the browser. They only write the row, and the database queues the email.
  - The admin reply screens report a failed (including 0-row) update instead of a false "sent".
  - EmailJS (`@emailjs/browser`, `src/lib/emailjs.ts`, its env vars and its CSP origin) is removed. This closes the open-relay risk of a public EmailJS key.
- **Admin → Notifications:** an event-type filter, labels for all 11 events, a reason column for skipped and failed rows, Retry (failed) and Release (throttled), and settings for the store name, hourly limit and retention.
