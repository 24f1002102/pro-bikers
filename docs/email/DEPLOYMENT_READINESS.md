# ProBikers email: current live state

This document describes **only what is live now**. How to operate it (release held rows, go to production,
retries, retention) is in `OPERATIONS.md`. Setup reference: `RESEND_SETUP.md`. The pre-deployment preparation notes
are archived in `archive/2026-11-24_PREPARATION.md` (historical; do not follow them).

Project: `yeejxvxyabrmnpdnziek` (probikers ecomm). Mode: **TEST**. Branch: `email-automation`.

## 1. Live now (verified 2026-11-24)

| Item | State |
|---|---|
| Email mode | `EMAIL_MODE=test`. **Every** notification (customer and store) goes to the owner's test inbox, from `ProBikers <onboarding@resend.dev>`. **No customer receives notification email.** |
| SQL applied | Phases 2 to 9, then `email-delivery/001` (delivery status), `002` (welcome email), `003` (outbox hold) |
| SQL **not** applied | `email-delivery/004` (audit remediation) and `005` (webhook-event retention schedule): awaiting owner approval |
| Edge Functions | `send-notifications` and `resend-webhook` are ACTIVE with `verify_jwt=false`. A missing or wrong bearer token, or a bad Svix signature, gets 401. The deployed build is commit `19cde88`; the audit fixes are **not deployed yet** (they need `004` first) |
| Function secrets (names) | `RESEND_API_KEY`, `CRON_SECRET`, `EMAIL_MODE`, `EMAIL_TEST_RECIPIENT`, `RESEND_WEBHOOK_SECRET`. Not set: `NOTIFY_FROM`, `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` |
| Resend webhook | Endpoint `/functions/v1/resend-webhook`, 6 events (`email.sent/delivered/delivery_delayed/bounced/complained/failed`) |
| Scheduler | `pg_cron` + `pg_net` enabled; Vault secret `cron_secret`; job `send-notifications` every minute. Not scheduled: `purge-notification-outbox`, `purge-email-webhook-events` (`005`) |
| Supabase **Auth** email | **Unchanged and separate** from the notification outbox. Custom SMTP is **not** configured, and must **not** be pointed at `onboarding@resend.dev` (Resend delivers that sender only to the account owner) |
| Backups | The platform has none (free tier, PITR off). A targeted pre-change snapshot is kept outside the repo |

## 2. Held historical notifications (do not release without the owner)

7 customer rows (5 `order_placed`, 2 `order_status`, created 19 to 23 Nov) were stuck in `sending` before deployment. They are on
`notification_outbox_hold` and are never claimed. Status, attempts and lease are unchanged.

| id | event | order now (24 Nov) |
|---|---|---|
| `abc61315-089f-4986-b244-6ec5c628ef02` | order_placed | order no longer exists |
| `f9c17f2e-66ea-43d9-959d-78a8985c9bb7` | order_placed | order no longer exists |
| `acad063a-8bd1-447c-a7e6-8828d4d16cf6` | order_placed | order no longer exists |
| `7d509fd4-60e9-422d-926d-f9635ff684a0` | order_status (cancelled) | order no longer exists |
| `7f19ea3c-f189-4bd5-96c9-a04296503e87` | order_status (cancelled) | order no longer exists |
| `0b11bc65-d5de-4f0b-ae6d-099ed967f7ff` | order_placed | `placed` |
| `1ee9aa16-c02b-4834-a50b-893b0ad6c5b8` | order_placed | `placed` |

All 7 are older than 72 hours, so `004`'s release gate treats every one as **stale**. See `OPERATIONS.md` section 1.

## 3. Verification record (2026-11-24)

- Gmail: the owner confirmed that the two direct Resend test emails arrived in the inbox.
- End to end: 16 notifications covering every event type (customer and store copies) were enqueued through `_notify_enqueue` with
  reserved `@example.com` recipients (dedupe prefix `e2etest-20261124:`). All 16 were `sent` with `delivery_status=delivered`. An invalid
  recipient was `skipped`, a duplicate dedupe key created no row, and an unknown event `failed` permanently after 1 attempt.
- Resend's full account history (18 emails) was addressed **only** to the owner's test inbox.
- Webhook: real signed events were recorded; a replayed event got 200 and was stored once; forged signatures got 401.

## 4. Before production (blocking)

1. Verify a sending domain in Resend (`probikers.in`, whose DNS is at GoDaddy and whose MX is Zoho; Resend's DKIM and `send.` records do
   not conflict). Also: `probikers.in` itself currently serves a 503 from a non-Vercel host. See the domain notes the owner received.
2. Apply `004`, then deploy the audited function build (`OPERATIONS.md` section 4).
3. Run the pre-production review of test-mode customer sends (`OPERATIONS.md` section 2).
4. Decide on the 7 held rows (`OPERATIONS.md` section 1).
5. Switch the configuration (`OPERATIONS.md` section 2), and only then configure Auth SMTP on the verified domain.
