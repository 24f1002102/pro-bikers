# ProBikers email: Resend setup, test mode and go-live

Written for the project owner. Email runs on the existing architecture: Postgres triggers write to
`notification_outbox`, the `send-notifications` Edge Function sends through Resend, and the `resend-webhook`
Edge Function records delivery status. There is no Node server, and the browser never sees the API key.

Last reviewed: 2026-11-24 on branch `integration/P03`. **Nothing in this document has been deployed or applied.**

## 1. Current state: test mode (no domain yet)

`EMAIL_MODE=test` is the default. In this mode:

- The sender is always `ProBikers <onboarding@resend.dev>`; a `NOTIFY_FROM` secret is **ignored** in test mode.
- The Resend Idempotency-Key is prefixed `test:` so a test send can never be replayed in place of a later production send.
- **Every** email, customer and store, is redirected to `EMAIL_TEST_RECIPIENT`. The subject gets a `[TEST]` prefix and a
  banner names who it would have gone to. The redirect is applied last, in `config.ts`, so no workflow or template can bypass it.
- A missing/invalid recipient or unknown `EMAIL_MODE` stops the function with `missing_configuration`. It never falls back to production.
- Resend only delivers `onboarding@resend.dev` mail to the address that owns the Resend account, so use that address as `EMAIL_TEST_RECIPIENT`.

Resend account check (read-only, via the Resend MCP on 2026-11-24): the connection is authenticated and the account
has **no domains** yet. Until one is added and verified, production mode cannot work (the function rejects a `resend.dev` sender
in production by design).

### Secrets (names only; see `supabase/functions/send-notifications/.env.example`)

| Secret | Test mode | Production |
|---|---|---|
| `RESEND_API_KEY` | required | required |
| `CRON_SECRET` | required | required |
| `EMAIL_MODE` | `test` (or unset) | `production` |
| `EMAIL_TEST_RECIPIENT` | required (your address) | ignored |
| `NOTIFY_FROM` | optional | **required**, verified domain; `resend.dev` rejected |
| `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` | optional | optional (`NOTIFY_SITE_URL` adds links to emails) |
| `RESEND_WEBHOOK_SECRET` | for `resend-webhook` | for `resend-webhook` |

Set them with `supabase secrets set NAME=value`. For local serving use `supabase/functions/.env` (git-ignored). Never commit values.

## 2. Deploy order (reference; for what is actually live see `DEPLOYMENT_READINESS.md`)

Prerequisite: the Phase 5 outbox SQL (`supabase/sql/phase-05/001`, `002`, `004`) and Phase 9 (`phase-09/001`, `002`, `004` to `008`) must
already be applied live. Which migrations are live is still **[Pending Verification]**. The exact read-only check queries, the full
execution order, secrets, webhook, Auth settings and test plan are in `docs/email/DEPLOYMENT_READINESS.md`.

1. Review and apply, in order, in the SQL editor (both idempotent, rollback at the bottom of each):
   1. `supabase/sql/email-delivery/001_delivery_status.sql` (delivery columns, webhook replay table, `record_email_event`).
   2. `supabase/sql/email-delivery/002_welcome_email.sql` (welcome email trigger on `auth.users`; see section 6).
2. `supabase secrets set ...` for the table above.
3. `supabase functions deploy send-notifications --no-verify-jwt`
4. `supabase functions deploy resend-webhook --no-verify-jwt` (the Svix signature is the only gate, so `--no-verify-jwt` is required).
5. In Resend, Webhooks, add `https://<project-ref>.supabase.co/functions/v1/resend-webhook` with events `email.sent`,
   `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`. Copy the `whsec_...` value into `RESEND_WEBHOOK_SECRET`.
6. Redeploy `send-notifications` after any code change (it now paces sends and renders `welcome`). Until it is redeployed, a `welcome`
   row would fail permanently with `unknown_event:welcome` (it can be retried from the admin screen afterwards), so **deploy the
   function before applying 002**.

## 3. Switching to production (after you own a domain)

1. Add and verify the domain in Resend (SPF and DKIM records).
2. `supabase secrets set NOTIFY_FROM="ProBikers <orders@your-domain>" EMAIL_MODE=production NOTIFY_REPLY_TO=... NOTIFY_SITE_URL=https://...`
3. Redeploy nothing; secrets apply on the next invocation. Place one real order with a trusted address and confirm delivery
   plus a `delivered` row in `notification_outbox.delivery_status`.

**Do not treat email as production-ready until step 3 has been done with real delivery.**

## 4. Auth emails (signup confirmation, password reset)

These are sent by **Supabase Auth**, not the outbox. The code was reviewed and needs no change:

- `Auth.tsx` signup calls `signUp` with no `emailRedirectTo`, so the confirmation link returns to the Supabase **Site URL**.
- Password reset uses `redirectTo: <origin>/auth?type=recovery`; `Auth.tsx` shows the reset form only when a recovery session exists.
- Both flows show a neutral message whether or not the address exists (no account enumeration). Tests: `src/test/auth.test.tsx`.

Branded templates are in `docs/email-templates/` (`confirm-signup.html`, `reset-password.html`; they use `{{ .ConfirmationURL }}`,
`{{ .Email }}`, `{{ .SiteURL }}`, `{{ .Token }}`). The logo is loaded from `https://pro-bikers.vercel.app/probikers-logo.png`, a
hard-coded host: update it if the live URL changes.

Manual Supabase Dashboard steps (cannot be done from code):

1. Authentication, URL Configuration: set **Site URL** to the live site, and add `<site>/auth` (and `<site>/**` if you prefer a wildcard) to **Redirect URLs**.
   If the Site URL is still `localhost`, confirmation links will not work for real customers; if the redirect is not allow-listed,
   Supabase silently falls back to the Site URL and the reset form will not open.
2. Authentication, Email Templates: paste the two templates (Confirm signup, Reset password).
3. Authentication, SMTP Settings (optional until you have a domain): host `smtp.resend.com`, port 465, username `resend`, password = a Resend API key,
   sender = an address on your verified domain. Without custom SMTP, Supabase's built-in mailer is heavily rate limited and only suitable for testing.
4. Authentication, Providers, Email: keep "Confirm email" **on**. The welcome email is sent on first confirmation.

Note: Auth mail sent through Resend SMTP also produces webhook events. `resend-webhook` acknowledges them and stores them in
`email_webhook_events` (they match no outbox row). Use `purge_email_webhook_events(30)` now and then (service role) to trim that table.

## 5. Workflow status

| Workflow | Status |
|---|---|
| Order confirmation, status updates (customer + store) | Implemented (outbox); redirected in test mode. Covered by `phase05*.test.ts`, `templates.test.ts` |
| Service booked / status / estimate / reschedule | Implemented |
| Enquiry acknowledgement (fixed template, confirmed-account match only) + store notification | Implemented (P9-01) |
| Product query, query reply, review reply | Implemented |
| Admin notifications screen (list, retry failed/throttled, store address setting) | Implemented; now labels `welcome` |
| Dedupe, per-address throttling, retry with backoff, Resend idempotency key | Implemented |
| Test/production mode and sender in one config | Implemented (`config.ts`) |
| Send pacing (600 ms between provider calls, under Resend's 2 req/s default) | **New** (`process.ts`, `index.ts`) |
| Webhook signature verification and delivery status | Code and SQL ready; **SQL not applied, function not deployed** |
| Welcome email after email confirmation | **New**: SQL trigger + template; **SQL not applied, function not redeployed** |
| Signup confirmation, password reset | Supabase Auth mailer; needs the dashboard steps in section 4 |
| Live delivery tests, domain verification | **Pending** (needs API key in Supabase secrets and a domain) |

## 6. Welcome email

- **Trigger:** `notify_welcome` on `auth.users` (`002_welcome_email.sql`) fires when `email_confirmed_at` first becomes non-null,
  or when a user is inserted already confirmed (OAuth, or confirmations switched off). It enqueues one customer row, event `welcome`,
  and the normal worker sends it. In test mode it goes to `EMAIL_TEST_RECIPIENT` like everything else.
- **No duplicate sends**, three layers: (1) the trigger ignores every update except the first confirmation; (2) `dedupe_key = 'welcome:<user id>'`
  is unique in the outbox, so even clearing and re-setting `email_confirmed_at` cannot queue a second one; (3) the key is also Resend's Idempotency-Key.
  Tested in `src/test/sql/welcomeEmail.test.ts`.
- **Cannot block signup:** the trigger body catches every error and downgrades it to a warning.
- **No backfill:** accounts confirmed before the trigger is applied are not emailed.
- **Also true:** an admin-created or invited user that gets confirmed receives a welcome, and a recovery link on a never-confirmed account confirms it and so
  also triggers one. Both are intended.
- **Rollback:** see the bottom of the SQL file. Pending welcome rows can be left or deleted.

## 7. Delivery tracking, security and retry review (2026-11-24)

What was checked and what changed:

| Area | Finding | Action |
|---|---|---|
| Webhook auth | Svix HMAC over the raw body, 5 minute tolerance, constant-time compare, multiple signatures for rotation, only gate (`--no-verify-jwt`) | OK. Added an early `Content-Length` rejection (256 KB cap) |
| Webhook replay | `svix_id` primary key makes replays no-ops | OK |
| **Race: event before provider id** | `email.sent` / `delivered` can arrive before `complete_notification` stores `provider_id`; the old code recorded the event as processed and lost the status | **Fixed** in `001`: events are kept with their detail, and a `BEFORE UPDATE OF provider_id` trigger applies the best stored status. Tested |
| Status ordering | `sent < delayed < delivered < bounced/complained/failed`, never moves backwards | OK |
| RLS and grants | `email_webhook_events` has RLS on and no policies, all client privileges revoked; `record_email_event`, `purge_email_webhook_events` and helpers executable by `service_role` only; `notification_outbox` stays admin-read-only | OK. Tested against `anon` and `authenticated` |
| Table growth | Replay table also stores events for non-outbox mail | **Added** `purge_email_webhook_events(days)` (minimum 7) |
| Provider rate limit | 20 sequential sends could exceed 2 req/s, turn into 429s and burn retry attempts | **Fixed**: 600 ms pacing between provider calls (not before the first, not for rows that never reach Resend) |
| Retry handling | 400/422 permanent. 401/403/429 stop the batch and defer the rows without consuming an attempt (15 min / `Retry-After`). 409, 5xx, network errors and 10 s timeouts are retried after 1, 5, 15, 60 minutes; **attempt 5 is final** (`email-delivery/004` aligns `complete_notification` with the `claim_notifications` cap). The whole window (about 1.4 h) is inside Resend's 24 h idempotency window | Updated by `004` (see `OPERATIONS.md` section 3) |
| Test-mode caveat | A 403 from Resend (recipient not the account owner) is treated as temporary and retried six times before failing | Left as is; fix `EMAIL_TEST_RECIPIENT` and use Retry in the admin screen |
| Logging | Ids and status only; no recipient, body or key | OK |
| Admin UI | Does not show `delivery_status` yet (the columns do not exist until `001` is applied) | Follow-up after the SQL is live |

## 8. Verification record

Run on 2026-11-24 against `integration/P03` (working tree, nothing committed):

- `npm test`: 49 files, 718 tests passed.
- `npx tsc -p tsconfig.app.json --noEmit`: clean.
- `npm run lint`: 0 errors (10 pre-existing warnings, none in changed files).
- `npm run build`: succeeds.
- Resend MCP, read-only: authenticated; `list-domains` returned no domains. No email was sent and no account setting changed.
- Not verified (needs live access): SQL applied live, Edge Function deployment, webhook delivery, real mail delivery, Supabase Auth dashboard settings.

## 9. Manual steps still required (owner)

1. Confirm which Phase 5 SQL is applied live; apply `email-delivery/001`, then deploy functions, then apply `002` (section 2).
2. Set Edge Function secrets (section 1). Create the Resend webhook and set `RESEND_WEBHOOK_SECRET`.
3. Supabase dashboard: Site URL, Redirect URLs, email templates, "Confirm email" on (section 4).
4. In test mode, send one order and one signup through a non-production flow and check the `[TEST]` message arrives at your own address.
5. Buy or choose a domain, verify it in Resend, then follow section 3.
