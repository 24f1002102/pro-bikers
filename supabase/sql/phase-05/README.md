# Phase 5 SQL - notification outbox, events, Edge Function RPCs, admin settings

These files implement `docs/orchestration/phase-05-contract.md` (v1 and the "v2" addendum): a
transactional outbox (`notification_outbox`) fed by database triggers, two service-role-only RPCs the
`send-notifications` Edge Function uses to claim and complete rows, and admin-only RPCs for retries and
settings.

| File | What it does |
|---|---|
| `001_outbox.sql` | `app_settings`, `notification_outbox`, v1 triggers on `order_status_history`, `service_requests`, `service_status_history`, `service_estimates` |
| `002_notification_rpcs.sql` | `claim_notifications`, `complete_notification`, `admin_retry_notification`, `admin_set_setting` (v1) |
| `003_schedule.sql` | pg_cron jobs: the sender every minute, and (v2) the daily retention purge. Owner-applied, not testable in PGlite |
| `004_notification_events_v2.sql` | v2: store copies, enquiry/product-question/reply events, per-recipient rate limit, `skip_reason`, permanent failures, corrected backoff, retention. Replaces the v1 trigger bodies and three v1 RPCs |

**Only the project owner applies any of this**, and only after ORCH review (CLAUDE.md §5). Nothing here
was run against any real Supabase project by the agents that wrote it. `001`, `002` and `004` are proved
against PGlite (a local, in-process Postgres); `003_schedule.sql` is reviewed as plain SQL.

## Events (after 004)

| Event | Trigger source | Customer | Store (`store_notify_email`) |
|---|---|---|---|
| `order_placed` | order created | ✔ | ✔ with phone, email, address, payment, fulfilment |
| `order_status` | confirmed, shipped, out_for_delivery, ready_for_pickup, delivered, delivery_failed, cancelled, returned | ✔ | ✔ only when the **customer** cancelled |
| `service_booked` | service request created | ✔ | ✔ with phone, bike, problem, pickup/priority |
| `service_status` | in-service, ready, delivered, denied, cancelled | ✔ | ✔ only when the **customer** cancelled |
| `service_rescheduled` | schedule change | ✔ | ✔ when the **customer** rescheduled |
| `estimate_ready` | pending estimate created | ✔ | - |
| `estimate_decided` | customer approved or rejected an estimate | - | ✔ |
| `enquiry_received` | row in `enquiries` (Contact page, cart enquiry) | ✔ acknowledgement | ✔ |
| `product_query_received` | row in `product_queries` | - | ✔ |
| `query_reply` | admin sets a new `product_queries.admin_reply` | ✔ | - |
| `review_reply` | admin sets a new `product_reviews.admin_reply` | ✔ | - |

Admin-made order/service changes do not send the store a copy (the store made them). A reply email is
sent once per distinct reply text: re-saving the same text sends nothing; a corrected reply sends again.

**Rate limit.** A customer address receives at most `customer_email_hourly_limit` (default 10) emails per
hour; extra ones are stored as `skipped` / `skip_reason = 'throttled'` and an admin can **Release** them in
Admin → Notifications. Store copies are never throttled. This limits how far the public forms (which
accept any typed address) can be used to email a third party.

**Skip reasons.** `no_recipient` (no email on file), `invalid_recipient` (not a valid address; stored for
visibility, never sent), `throttled`. Only `throttled` rows are retriable.

**Delivery.** (Superseded: since `email-delivery/004` attempt **5** is final, with backoff 1, 5, 15, 60 minutes, and Resend 401/403/429 defer rows without consuming an attempt; see `docs/email/OPERATIONS.md`.) Originally: one initial attempt plus up to 5 retries, after 1, 5, 15, 60 and 240 minutes; `failed` after
the 6th failed attempt. A **permanent** failure (Resend 400/422, an unknown event, no recipient) is marked
`failed` immediately. Temporary failures (network, 5xx, 429, 401/403, 409) are retried. Every send uses
Resend's `Idempotency-Key = dedupe_key`, so a retry or a reclaimed row never sends twice. An admin can
retry any `failed` row.

**Retention.** `purge_notification_outbox()` (service_role only, scheduled daily by `003_schedule.sql`)
deletes `sent`, `skipped` and `failed` rows older than `notification_retention_days` (default 90, minimum
7). `pending`/`sending` rows are never purged.

## Apply order

- **New database:** `001` → `002` → `004` as **one script** (the `PHASE_5_ALL_IN_ONE.sql` bundle does
  exactly this), then `003_schedule.sql` separately (see Rollout).
- **Database that already has `001` + `002` live:** apply **`004_notification_events_v2.sql` only**, then
  re-apply `003_schedule.sql` to add the purge job.
- **Order matters relative to the Edge Function:** apply `004` **before** deploying the v2 function. The v2
  function calls `complete_notification(..., p_permanent)`, which only exists after `004`. (Between
  applying `004` and redeploying, the v1 function keeps working: its 4-argument call resolves to the
  5-argument function through the `DEFAULT` on `p_permanent`.)
- If `002` is ever re-run after `004`, re-run `004` afterwards (002 would restore the v1 RPC bodies and the
  v1 `complete_notification` overload).

`supabase/sql/PHASE_5_ALL_IN_ONE.sql`, `PHASE_4_THROUGH_8_MASTER.sql` and `PHASE_REMAINING_6_7_5_8.sql` include
`004` immediately after `002`. `src/test/sql/bundles.test.ts` fails if any bundle stops matching its source
files verbatim.

## Verifying

- `src/test/sql/phase05.test.ts` - the v1 behaviour of `001` + `002`.
- `src/test/sql/phase05v2.test.ts` - `004`: every event row and payload (store copies carry contact details;
  customer copies do not), customer vs admin cancellations, reschedules, estimate decisions, anonymous
  enquiries and product questions, reply de-duplication, RLS on replies, `invalid_recipient`, the
  case-insensitive hourly limit and admin release, the 6-attempt backoff with 1/5/15/60/240-minute waits,
  permanent failures, ignored late completions, settings validation, a malformed setting never breaking
  the business transaction, the purge, and that `002`-after-`004` leaves exactly the v2 RPCs.
- `src/test/sql/functionGrants.test.ts` - after the full stack (including `004`), anon/authenticated can
  execute exactly the client allowlist; every v2 helper and `purge_notification_outbox` stay closed.
- `src/test/notifications/*.test.ts` - templates (every event and audience, INR and IST formatting, links,
  escaping, subject header-injection), batch processing (permanent vs temporary), the Resend request shape
  and status classification, and the admin screen's retry/reason helpers.

## Rollout (owner actions)

1. **Resend:** create the account and verify the sending domain (DNS SPF/DKIM).
2. **SQL:** apply as described in "Apply order" (staging first if one exists; otherwise take a backup).
3. **Function:** `supabase functions deploy send-notifications --no-verify-jwt` — the flag is required;
   without it the gateway rejects the cron call (it carries `CRON_SECRET`, not a Supabase JWT) and email
   silently stops. Set the secrets listed in `supabase/functions/send-notifications/.env.example`:
   `RESEND_API_KEY`, `NOTIFY_FROM` (on the verified domain), `CRON_SECRET`, and optionally
   `NOTIFY_REPLY_TO` (a monitored inbox for customer replies - recommended, since every customer email
   invites a reply) and `NOTIFY_SITE_URL` (public https URL; enables "View your order" / "Review your
   estimate" links).
4. **Schedule:** store the same `CRON_SECRET` value in Supabase Vault as `cron_secret`, fill in
   `<project-ref>` in `003_schedule.sql`, and apply it.
5. **Admin → Notifications:** set the store notification email, store name, hourly limit and retention.
6. **Smoke test** (below), then watch Admin → Notifications for `failed` rows during the first day.

## Smoke tests (after applying, on staging or with test addresses you own)

- Place a test order with your own email → a customer `order_placed` row (and a `store` row if the store
  email is set) appear as `pending`, then `sent` within about a minute with a `provider_id`.
- Submit the Contact form → `enquiry_received` customer + store rows; the acknowledgement arrives.
- Reply to a test product question in Admin → Queries → a `query_reply` row is sent.
- As a signed-in non-admin: `select * from notification_outbox limit 1;` returns zero rows, and
  `select claim_notifications();` / `select purge_notification_outbox();` raise permission errors.
- `select admin_set_setting('customer_email_hourly_limit', '0');` raises
  `invalid_setting:customer_email_hourly_limit`.
- Verify the grants on live:
  ```sql
  SELECT p.oid::regprocedure, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND (p.proname LIKE '\_%' OR p.proname IN ('claim_notifications', 'complete_notification', 'purge_notification_outbox'));
  ```
  Every row must show `false / false`.

## Rollback order

Each file's `-- ROLLBACK` section is commented SQL, never executed automatically. Unschedule the cron jobs
first (`003`), then follow `004`'s rollback (which ends by re-running `001` and `002` and redeploying the v1
function), then, to remove Phase 5 entirely, `002` → `001`. No rollback section deletes outbox rows except
`001`'s, which drops the table.
