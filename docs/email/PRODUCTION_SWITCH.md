# Email: switching from test mode to production (owner checklist)

Today (2026-11-26): `EMAIL_MODE=test`. Every email, customer or store, is delivered to `EMAIL_TEST_RECIPIENT` only, and
the admin screen shows such rows as "sent (test inbox)". Seven historical rows sit in `notification_outbox_hold`.
This checklist is for the **owner**. Agents never change secrets, run SQL on the live project, or call Resend.

Do the steps in order. Stop at the first one that does not check out.

## 0. Before you start

- [ ] `phase-11/001_guest_email_hardening.sql` and `002_release_review_payments.sql` are **applied** (after ORCH review) and the
      `send-notifications` function from the same branch is **deployed**. **Do not switch to production before this**: on the
      current live code a guest booking sends the submitter's own name to any address they type (finding E-G1).
      Order (orch-review-1 §6): run `000_preflight_readonly.sql` (save the export, diff against `live-chain`) -> apply
      `phase-10/005 -> 006 -> 007` -> apply `phase-11/001 -> 002` -> run 000 again and diff with `DRIFT_EXPECTED=after` ->
      deploy `send-notifications` (`--no-verify-jwt`). SQL first: the new function renders any customer
      row that the SQL has not marked `content_policy: 'full'` with fixed content only, so deploying it before the SQL is safe
      but every customer email would use the neutral fixed text.
- [ ] Drift check is clean (`docs/security/sprint-2026-11-26-review.md` §3).

## 1. Sending domain

- [ ] The domain (e.g. `probikers.in`) is **Verified** in Resend (SPF, DKIM; add DMARC `p=none` at least).
- [ ] The From address exists on that domain and replies reach a mailbox someone reads.

## 2. Function secrets (`supabase secrets set ...`, owner)

| Secret | Value | Notes |
|---|---|---|
| `NOTIFY_FROM` | `ProBikers <orders@probikers.in>` | Must be on the verified domain. Never `onboarding@resend.dev` in production |
| `NOTIFY_REPLY_TO` | the support inbox | Customer replies go here ("just reply to this email") |
| `NOTIFY_SITE_URL` | `https://<live site>` | https only; links are omitted when it is not a valid https URL |
| `EMAIL_MODE` | `production` | Set **last**, after step 3 |
| `EMAIL_TEST_RECIPIENT` | leave as is | Ignored in production |
| `RESEND_API_KEY` | unchanged unless rotated | A key with sending access to the verified domain |

## 3. Pause, review, switch, resume

1. Pause: `SELECT cron.unschedule('send-notifications');`
2. Review what customers never received while in test mode: `SELECT * FROM admin_test_mode_customer_sends();`
   (ignore `is_synthetic_test = true`). Nothing is resent automatically.
3. Set the secrets from §2, `EMAIL_MODE=production` last.
4. Resume: re-run the `send-notifications` block of `supabase/sql/email-delivery/006_scheduler_lock.sql` section "e" (it has
   the 60 s timeout; do **not** use the older phase-05/003 block).
5. Optional, per row only: `SELECT requeue_test_mode_send('<id>', '<why>', true);` for an email a customer should still get.
   Most are stale; `admin_retry_notification` now refuses anything older than 72 h or out of date.

## 4. The 7 held rows

**Untouched.** Do not release, retry, delete or fail them. They stay in `notification_outbox_hold`, are never claimed, and
`admin_retry_notification` refuses them (`notification_held`). Phase 11 does not read or change them (proven in
`src/test/sql/phase11.test.ts`). If the owner ever wants one sent, it goes through `release_notification_hold` with a
typed review (OPERATIONS.md §1), and it will be refused as stale unless explicitly acknowledged.

## 5. Supabase Auth email (sign-up confirmation, password reset)

Separate from the outbox. Decision for the owner:
- **Keep the built-in mailer** (heavily rate limited, generic sender) - acceptable only for very low volume; or
- **Custom SMTP via Resend** (recommended once the domain is verified): Auth -> SMTP settings, host `smtp.resend.com`,
  port 465, user `resend`, password = a Resend API key, sender on the verified domain. Never point it at `onboarding@resend.dev`.
Auth emails through Resend also produce webhook events; `resend-webhook` stores them without matching an outbox row (expected).

## 6. After the switch (first hour)

- [ ] Admin -> Notifications: new rows show `sent` (not "sent (test inbox)").
- [ ] A guest booking made by the owner to their own address arrives with **neutral** content ("Hi there", reference, package,
      date, price) - that is the intended fixed-content email. A signed-in, confirmed customer booking for their own address
      shows their name.
- [ ] Resend dashboard: no bounces/complaints spike. `delivery_status` fills in via the webhook.
- [ ] Guest limits look sane: `SELECT skip_reason, count(*) FROM notification_outbox WHERE created_at > now() - interval '1 hour' GROUP BY 1;`

## 7. Rollback

Set `EMAIL_MODE=test` again (`supabase secrets set EMAIL_MODE=test`). Takes effect on the next run; already-sent emails
cannot be recalled. The SQL does not depend on the mode.
