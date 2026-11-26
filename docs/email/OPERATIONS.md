# ProBikers email: operations runbook

Applies to the live setup (`email-delivery/004` and `005` applied and the matching functions deployed on 2026-11-24). All SQL below runs in the Supabase SQL editor (the owner). The service-role functions are **not**
callable from the admin website.

## 1. Held notifications (audit H2)

A row on `notification_outbox_hold` is never claimed or sent. Holding a row changes nothing on it.

- **See them:** Admin, Notifications shows a purple **Held** badge and the reason, with no Retry button. Retry on a held row
  is refused by the database (`notification_held`). For full review data:
  `SELECT * FROM admin_list_held_notifications();` (admin) returns the masked recipient, the order's current status, and
  `stale_reasons`.
- **Hold another row (admin):** `SELECT admin_hold_notification('<id>', '<reason>');`. Refused for sent rows and rows in flight.
- **Release (owner only, after review):**
  1. Look at the order in Admin, Orders. Does the email still make sense today?
  2. Run `SELECT * FROM admin_list_held_notifications();`. Note `review->>'order_status_now'` (or `order_missing`) and `stale_reasons`.
  3. `SELECT release_notification_hold('<id>', '<current order status, or order_missing>', '<what you checked and why>', <true only if stale_reasons is not empty and you still want to send it>);`

  The release is refused without a note, when the typed order status does not match the database (`order_review_mismatch`), or when
  the notification is stale and `p_acknowledge_stale` is false. Stale means older than 72 h, or the order is gone, or it has moved
  past `placed`, or the order status differs from the email's. Every hold and release is written to `notification_admin_log`.
- **Never** release the 7 historical rows (listed in `DEPLOYMENT_READINESS.md`) without the owner's explicit decision. Five of them
  refer to orders that no longer exist; sending them in production would confuse customers.
- In **test** mode a released row goes to the owner's test inbox, not to the customer.

## 2. Test mode to production (audit H1, L5)

While `EMAIL_MODE=test`, a row marked `sent` went to the **owner's test inbox only**. With `004`, such rows carry `sent_mode = 'test'`
and the admin screen shows **"sent (test inbox)"**. Rows sent by the earlier build were backfilled to `test` (everything sent since
2026-11-24 was in test mode). In the owner's copy, the banner shows the intended recipient **masked** (`a***@gmail.com`).

Activation checklist, in this order:
1. Pause sending: `SELECT cron.unschedule('send-notifications');`
2. Review: `SELECT * FROM admin_test_mode_customer_sends();`. These are customer emails the customer **never received**.
   `is_synthetic_test = true` marks the e2e rows (`e2etest-…`, `@example.com`); ignore those. Nothing is requeued automatically.
3. Set the production secrets: `supabase secrets set NOTIFY_FROM="ProBikers <orders@probikers.in>" NOTIFY_REPLY_TO=<zoho inbox> NOTIFY_SITE_URL=https://probikers.in EMAIL_MODE=production`.
4. Resume: re-run the `send-notifications` block of `supabase/sql/phase-05/003_schedule.sql` (with the project ref).
5. Only if a specific customer should still get a specific email (decide per row; most are stale):
   `SELECT requeue_test_mode_send('<id>', '<why>', true);`. The last argument asserts that production mode is active. The function
   is service-role only, refuses held rows and is logged.

**Idempotency across the switch (L5).** Resend keeps an Idempotency-Key for 24 h. Test-mode requests use the key `test:<dedupe_key>`
and production uses `<dedupe_key>`, so a requeued row is a new request and really sends, and a test send can never be replayed in place
of a production send. Within one mode a retry reuses the same key, so a timeout or a lost completion never sends twice (inside 24 h;
the whole retry window is about 1.4 h).

## 3. Retries and provider errors (audit L1, M1, M4)

| Outcome | Handling |
|---|---|
| Resend 400 / 422, unknown event, no recipient | `failed` at once (permanent). Admin can retry after fixing the cause |
| Resend 401 / 403 (key, account, sender) | The **batch stops**. This row and all unsent rows go back to `pending` in 15 min, with **no attempt consumed** (`defer_notifications`) |
| Resend 429 (rate limit / quota) | The batch stops. Rows are deferred by `Retry-After` (default 60 s; 1 h for a daily quota), with no attempt consumed |
| 409, 5xx, network error, 10 s timeout | Temporary. Retried after 1, 5, 15, 60 min; **attempt 5 is final** (same cap as `claim_notifications`) |

A 401/403 or quota error never fails rows, so it must be noticed from the logs or `last_error` (`resend_error_401` …) in Admin, Notifications.

## 4. How 004 was deployed (2026-11-24; repeat this for any similar change)

1. Back up: snapshot `notification_outbox`, `notification_outbox_hold`, `app_settings` and the definitions of `complete_notification`,
   `admin_retry_notification` and `record_email_event`.
2. Apply `004_audit_remediation.sql` in one transaction. Then check: one `complete_notification` with 6 arguments; the 7 held rows are
   unchanged; anon has no access to any new function.
3. Deploy: `supabase functions deploy send-notifications --no-verify-jwt` and `supabase functions deploy resend-webhook --no-verify-jwt`.
   The old function build works against `004` (`p_mode` defaults to NULL), so the order is safe.
4. Ship the frontend (Admin, Notifications held and test-inbox badges) with the next Vercel deploy.

## 5. Retention (audit L2)

- `notification_outbox`: `purge_notification_outbox()` deletes sent, skipped and failed rows older than `notification_retention_days`
  (90). It is **not scheduled**; schedule it with the `purge-notification-outbox` block of `phase-05/003_schedule.sql` when wanted.
  Held and pending rows are never purged.
- `email_webhook_events`: purged daily at 21:30 UTC for rows older than 30 days (`005`, live). These rows hold no address or
  content, and replays happen within about a day.
- `notification_admin_log`: kept (it is the audit trail; small).

## Guest emails and abuse limits (phase-11/001, proposed 2026-11-26)

Applies once `supabase/sql/phase-11/001_guest_email_hardening.sql` is applied. Full design: `docs/security/sprint-2026-11-26-review.md` §2.

- A customer email is **full** only when it goes to the confirmed email of the account that owns the order/booking. Every other
  customer email (guest bookings and orders, someone else's address, replies to product questions and reviews) carries **fixed
  content**: reference, package, date, slot, price, status and a neutral greeting. The store copy always has every detail.
- Skip reasons in Admin -> Notifications: `blocked_recipient` (system mailbox or disposable domain; final), `guest_recipient_limit`,
  `guest_phone_limit`, `guest_source_limit`, `guest_global_limit`, `guest_subject_suppressed` (all retriable by an admin when the
  booking looks genuine). The booking itself is never refused because of email.
- Retry refuses stale rows (`stale_notification:...`): older than 72 h, order gone or moved on, payment status changed (phase-11/002).
- Tuning (SQL editor): `UPDATE app_settings SET value = '<n>' WHERE key = '<key>';` with `guest_email_recipient_daily_limit` (3),
  `guest_email_phone_daily_limit` (3), `guest_email_source_hourly_limit` (5), `guest_email_hourly_limit` (30),
  `store_email_hourly_limit` (60, now per family: inbound messages vs. orders/bookings), `blocked_email_domains` (comma list).
