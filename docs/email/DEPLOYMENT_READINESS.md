# ProBikers email: deployment readiness report (test mode first)

Prepared 2026-11-24 on `integration/P03`. Companion to `RESEND_SETUP.md`. Sections 1 to 11 below are the original read-only
preparation; **section 0 records what was actually deployed and supersedes them where they differ.**

## 0. Live deployment status (2026-11-24, branch `email-automation`, test mode)

Project `yeejxvxyabrmnpdnziek` (probikers ecomm). Applied with owner authorization:

| Item | State | Verified by |
|---|---|---|
| Backup | Platform has **no backups** (free tier, PITR off). Targeted snapshot (outbox rows, app_settings, all public function defs, auth.users triggers, extensions) saved **outside the repo** before any write | `supabase backups list`; snapshot files |
| `email-delivery/001_delivery_status.sql` | applied | table, RPC, 3 columns exist; anon/authenticated have no access |
| `email-delivery/003_outbox_hold.sql` (new) | applied, guarded to abort unless exactly the 7 known ids were held | 7 held rows identical to the backup in every column |
| `email-delivery/002_welcome_email.sql` | applied after the function deploy | trigger on `auth.users`; no backfill |
| Edge Functions | `send-notifications`, `resend-webhook` ACTIVE, `verify_jwt=false` | no/wrong bearer -> 401; forged Svix signature -> 401 |
| Function secrets (names) | `RESEND_API_KEY`, `CRON_SECRET`, `EMAIL_MODE=test`, `EMAIL_TEST_RECIPIENT`, `RESEND_WEBHOOK_SECRET`. `NOTIFY_FROM`, `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` not set | `supabase secrets list` |
| Resend webhook | 6 events (`email.sent/delivered/delivery_delayed/bounced/complained/failed`) to `/functions/v1/resend-webhook` | real signed events recorded; a replayed event acknowledged 200 and stored once |
| Scheduler | `pg_cron` + `pg_net` enabled; Vault secret `cron_secret`; cron job `send-notifications` every minute. **`purge-notification-outbox` not scheduled** (owner decision) | `cron.job_run_details` succeeded; `net._http_response` 200 |
| Supabase Auth mail | **unchanged**: custom SMTP deliberately NOT configured with the restricted test sender; Auth mail stays separate from the outbox | (owner instruction) |

Historical rows: the 7 customer rows stuck in `sending` are on `notification_outbox_hold` and are **never claimed**; status,
attempts and lease are unchanged. Releasing, failing or deleting them needs the owner's explicit approval
(`DELETE FROM notification_outbox_hold WHERE outbox_id = '...'` releases one). Finding 3 and the "7-email burst" note in section 1 no
longer apply: test mode now ignores `NOTIFY_FROM` in code, and the hold stops the burst.

End-to-end (live): 16 notifications covering every event type, with customer and store copies, were enqueued through `_notify_enqueue`
with `@example.com` (reserved, undeliverable) recipients. All 16 went `sent` with `delivery_status=delivered`. An invalid recipient was
`skipped`, a duplicate dedupe key created no row, and an unknown event `failed` permanently after 1 attempt. Resend's full account history
(18 emails) shows **every** message addressed only to the owner's test inbox. The owner confirmed that the two direct test
emails arrived in the Gmail inbox. The test rows use the dedupe key prefix `e2etest-20261124:`.

Section 8 step 4 (Auth SMTP with `onboarding@resend.dev`) is **withdrawn**: do not point live customer Auth mail at the restricted test sender.

## 1. Verified current state

| Item | Result | How verified |
|---|---|---|
| Branch | `integration/P03` @ `a19ad5c`, plus uncommitted email work (14 modified/new paths, listed by `git status`) | git |
| Local gates | 718 tests, tsc, lint (0 errors) and build pass | run last turn |
| Email SQL vs the **full** Phase 2 to 9 stack | `email-delivery/001` and `002` pass 16 tests on the complete stack, including Phase 9's `_notify_enqueue` caps and `008` claim guard | run this turn (the earlier tests used only Phase 5) |
| Welcome email vs Phase 9 caps | Welcome goes to a confirmed account email, so it is **exempt** from the Phase 9 guest cap, and only the per-address limit (10/h) applies | read `phase-09/002`; covered by the test above |
| Test mode config | Code default is `EMAIL_MODE=test`; sender defaults to `ProBikers <onboarding@resend.dev>`; **every** email is redirected to `EMAIL_TEST_RECIPIENT` as the last step before sending; bad or missing config fails closed; production rejects a `resend.dev` sender | `config.ts`, `index.ts`, 15 tests in `config.test.ts` |
| Live Supabase migration state | **Verified read-only on 2026-11-24** (project `probikers ecomm`, via Supabase CLI `db query --read-only`): Phases 2 to 9 are applied, including Phase 5 `004`, Phase 9 `002` relay caps and `008` claim guard. `email-delivery/001` and `002` are **not** applied | see "Live verification" below |
| Live Supabase secrets | **Verified: none set.** No Edge Function secrets and **no functions deployed** | `supabase secrets list`, `supabase functions list` |
| Resend account | Authenticated via MCP; **no domains**. Webhooks, API keys and the account's owner address were not inspected | `list-domains` last turn |

Documents disagree about what is live: `PHASE_2_3_COMPLETED_STATUS...md` says Phases 2 to 8 are live, `PRODUCTION_GO_LIVE.md` tells you to detect it, and Phase 9 (relay caps, claim guard) is not recorded anywhere as applied. Treat all as unknown until section 3.

### Live verification (2026-11-24, read-only)

- CLI v3.3.0 installed and logged in; linked to `probikers ecomm` (`yeejxvxyabrmnpdnziek`, ACTIVE_HEALTHY). The app's `.env` points at the same project. Linking created an untracked `supabase/.temp/` folder (suggest adding it to `.gitignore`).
- Secrets: **empty**. Functions: **none**. So finding 5 below does not apply (no old function or schedule), and finding 3 is moot for now.
- Scheduling: `pg_cron` and `pg_net` are **not enabled** (`cron.job` does not exist) and Vault has **no `cron_secret`**. Only `supabase_vault` is installed. Nothing sends email today.
- `app_settings`: `store_notify_email` is **not set** (so no store copies exist); `customer_email_hourly_limit`, `notification_retention_days`, `store_name` are set.
- Outbox: 7 customer rows (5 `order_placed`, 2 `order_status`, 2026-11-19 to 2026-11-23) are stuck in `sending` with `attempts = 1`, no error, no provider id, lease expired. Something claimed them once and never completed them. 5 of the 7 are addressed to confirmed accounts. They will be reclaimed the first time the function runs; in test mode they are redirected to your inbox (a 7-email burst, and that doubles as the first delivery test).
- Data: 16 orders (latest 2026-11-23), 7 auth users (6 confirmed), 1 admin role. The shop is in use, which makes finding 6 (test mode swallowing real customer email) real.

## 2. Findings that change the plan

1. **Phase 9 is part of the notification stack.** `phase-09/002` replaces `_notify_enqueue` and `notify_enquiry_fn`; `008` replaces `claim_notifications`. The full order is Phase 2, 3, 4, 6, 7, 5 (001, 002, 004), 8, 9 (001, 002, 004 to 008), then the hotfix, then `email-delivery/001`, `002`. `RESEND_SETUP.md` only mentioned Phase 5.
2. **Retry cap is 5 attempts, not 6, once Phase 9 `008` is applied.** `RESEND_SETUP.md` has been corrected.
3. **`NOTIFY_FROM` overrides the test sender.** In test mode the sender is `NOTIFY_FROM` if that secret exists, else `onboarding@resend.dev`. If an earlier setup left `NOTIFY_FROM` set to an unverified domain, every test send fails with 422. Unset it for test mode: `supabase secrets unset NOTIFY_FROM`. (I can make test mode ignore `NOTIFY_FROM` in code if you prefer. Not changed without your approval.)
4. **Your local `.env` uses different names** from the Edge Functions: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `EMAIL_TEST_MODE`, `EMAIL_TEST_RECIPIENT` (names only; I did not read values). The functions read `EMAIL_MODE` and `NOTIFY_FROM`, never `EMAIL_TEST_MODE` or `RESEND_FROM_EMAIL`, and `.env` is not shipped to Supabase. Do not upload `.env` with `--env-file`; use the dedicated file in section 4. The same `.env` still holds `VITE_ADMIN_*` and `VITE_EMAILJS_*`; go-live step 7 says these must not exist in Vercel.
5. **An older function and schedule may already be live.** If `send-notifications` and the cron job were deployed earlier, they keep running until replaced. Section 3 query C and `supabase functions list` show this.
6. **Test mode swallows real customers' mail.** While `EMAIL_MODE=test`, a real customer's order or welcome email is redirected to you and marked `sent`; the customer never gets it. Keep test mode only while testing, or while no real customers use the site.
7. **Supabase Auth mail is separate from `EMAIL_MODE`.** Signup confirmation and password reset use Supabase's mailer. The built-in one only delivers to project team addresses and is heavily rate limited. To test Auth mail safely, set custom SMTP to Resend with sender `onboarding@resend.dev` (Resend only delivers that sender to the account owner, so it cannot reach anyone else).

## 3. Step 1: find out what is live (read-only SQL editor queries)

Run **A**, then **B** only if `p5_outbox` is not null, then **C**. They only read. Do not paste outputs containing secrets (none do).

```sql
-- A. catalog only, always safe
SELECT
  to_regclass('public.user_roles')                                            AS p2,
  to_regclass('public.order_status_history')                                  AS p3,
  to_regclass('public.stock_movements')                                       AS p4,
  to_regclass('public.notification_outbox')                                   AS p5_outbox,
  to_regprocedure('public.complete_notification(uuid,boolean,text,text,boolean)') AS p5_004_complete_v2,
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('notify_enquiry','notify_product_query','notify_query_reply','notify_review_reply')) AS p5_004_triggers_expect_4,
  to_regclass('public.service_estimates')                                     AS p6,
  (SELECT count(*) FROM information_schema.columns WHERE table_name='orders' AND column_name='delivery_method') AS p7,
  to_regclass('public.event_registrations')                                   AS p8,
  to_regprocedure('public.auth_confirmed_email()')                            AS p9_001,
  (SELECT bool_or(prosrc LIKE '%guest_email_hourly_limit%') FROM pg_proc WHERE proname='_notify_enqueue')   AS p9_002_relay_caps,
  to_regprocedure('public.expire_unconfirmed_orders()')                       AS p9_004,
  (SELECT bool_or(prosrc LIKE '%max_attempts_exceeded%') FROM pg_proc WHERE proname='claim_notifications')  AS p9_008_claim_guard,
  to_regclass('public.email_webhook_events')                                  AS email_001_applied,
  (SELECT count(*) FROM pg_trigger WHERE tgname='notify_welcome')             AS email_002_applied;

-- B. only if p5_outbox is not null
SELECT key, (value IS NOT NULL AND btrim(value) <> '') AS is_set FROM app_settings ORDER BY key;   -- shows names, not values
SELECT status, count(*) FROM notification_outbox GROUP BY status;                                    -- anything 'pending' now?

-- C. scheduling and vault (names/counts only)
SELECT extname FROM pg_extension WHERE extname IN ('pg_cron','pg_net');
SELECT jobname, schedule, active FROM cron.job;
SELECT count(*) AS cron_secret_in_vault FROM vault.decrypted_secrets WHERE name = 'cron_secret';
```

Read the result: a `null`/`0` in A means that piece is missing. `p9_*` and `email_*` all null/false/0 is the likely "Phase 5 only" state.

## 4. Step 2: secrets (Supabase CLI is not installed)

Install: `scoop bucket add supabase https://github.com/supabase/scoop-bucket.git` then `scoop install supabase` (or prefix every command below with `npx supabase@latest`). Then:

```bash
supabase login
supabase link --project-ref <project-ref>
supabase secrets list           # shows NAMES and digests only, never values
supabase functions list         # is an older send-notifications already deployed?
```

| Secret | Needed for test mode | Check |
|---|---|---|
| `RESEND_API_KEY` | yes | present in list? (create a **new** key in Resend for this; never paste it in chat) |
| `CRON_SECRET` | yes | present? Same value must go into Vault as `cron_secret` |
| `EMAIL_MODE` | `test` (or leave unset) | |
| `EMAIL_TEST_RECIPIENT` | yes, **must be the address your Resend account was created with** | I could not confirm which address that is |
| `NOTIFY_FROM` | **must be absent** in test mode (finding 3) | `supabase secrets unset NOTIFY_FROM` if present |
| `RESEND_WEBHOOK_SECRET` | yes, but only exists after the webhook is created (step 6) | |
| `NOTIFY_SITE_URL` | optional, adds links to emails | `https://...` |
| `NOTIFY_REPLY_TO` | optional | |

Set the missing ones from a git-ignored file so nothing lands in shell history or the repo:

```bash
# create supabase/functions/.env (git-ignored) containing only the NAME=value lines you need, then:
supabase secrets set --env-file supabase/functions/.env
# generate CRON_SECRET with:   openssl rand -hex 32
```

## 5. Step 3: SQL, exact order

Back up first (go-live runbook step 1). All files are idempotent. Paste each as one SQL-editor run. Skip anything section 3 shows as already applied. Missing earlier phases: follow `PRODUCTION_GO_LIVE.md` section 6 (bundles) and do not improvise.

| # | Run | Only if | Why this position |
|---|---|---|---|
| 1 | Phases 2, 3, 4, 6, 7, 5 (001, 002, **004**), 8 | missing per query A | Foundation. `004` must precede the function deploy (it adds `complete_notification(..., p_permanent)`) |
| 2 | `phase-09/001`, `002`, `004` to `008` (or `PHASE_9_ALL_IN_ONE.sql`) | `p9_*` missing | Relay caps and claim guard. `002` redefines `_notify_enqueue` that the welcome email uses |
| 3 | `hotfix/2026-11-18_revoke_internal_functions.sql` | always (harmless) | Last grant sweep. Final SELECT must be all `false / false` |
| 4 | `email-delivery/001_delivery_status.sql` | `email_001_applied` is null | Needed **before** the webhook is registered, else the webhook returns 500 |
| 5 | Deploy functions and secrets (section 6) | | The `welcome` template must be live before step 6 |
| 6 | `email-delivery/002_welcome_email.sql` | `email_002_applied` = 0 | Trigger on `auth.users`. If the editor reports a permission error, stop and tell me |
| 7 | `phase-05/003_schedule.sql` with `<project-ref>` replaced in your local copy | no `send-notifications` job in query C | Starts the once-a-minute sender. Needs the function, `CRON_SECRET` and the Vault secret `cron_secret` first |
| 8 | `phase-09/003_schedule.sql` | no `expire-unconfirmed-orders` job | Hourly expiry of unconfirmed orders; independent of email |

After step 3, run the grants query from `supabase/sql/phase-05/README.md` ("Verify the grants on live"): every row `false / false`.

Rollbacks are at the bottom of each file. To pause email at any time: `SELECT cron.unschedule('send-notifications');`.

## 6. Step 4: Edge Function deployment

```bash
supabase functions deploy send-notifications --no-verify-jwt
supabase functions deploy resend-webhook --no-verify-jwt
```
`--no-verify-jwt` is required for both (cron uses `CRON_SECRET`; Resend uses a Svix signature). Checks: `supabase functions list` shows both ACTIVE; then
```bash
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/send-notifications     # expect 401
curl -i -X POST https://<project-ref>.supabase.co/functions/v1/resend-webhook -d '{}' # expect 401 (or 500 missing_configuration before the secret exists)
```

## 7. Step 5: Resend webhook (you do this in the dashboard; I will not create it)

1. Resend Dashboard, Webhooks, Add Webhook.
2. Endpoint: `https://<project-ref>.supabase.co/functions/v1/resend-webhook`
3. Events: `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`.
4. Copy the signing secret (`whsec_...`) and run `supabase secrets set RESEND_WEBHOOK_SECRET=whsec_...` straight away.
5. Verify: send one test email (section 9, test 4), then in Resend, Webhooks, the endpoint's attempts show `200`; `notification_outbox.delivery_status` becomes `delivered`.
Unverified assumption: Resend delivers webhook events for mail sent from `onboarding@resend.dev`. Confirm in test 4.

## 8. Step 6: Supabase Auth configuration (Dashboard, Authentication)

1. **Sign In / Providers, Email:** "Confirm email" **ON**.
2. **URL Configuration:**
   - Site URL: the live https site (the templates currently hard-code `https://pro-bikers.vercel.app`; the real live URL is still **[Pending Verification]**).
   - Redirect URLs: `https://<live-host>/**` and, for local testing, `http://localhost:8080/**`. (The reset flow redirects to `<origin>/auth?type=recovery`; if it is not allow-listed Supabase silently falls back to the Site URL and the reset form never opens.)
3. **Email Templates:**
   - Confirm signup: subject `Confirm your Pro-Bikers account`, body = contents of `docs/email-templates/confirm-signup.html`.
   - Reset password: subject `Reset your Pro-Bikers password`, body = `docs/email-templates/reset-password.html`.
4. **SMTP Settings (test mode):** enable custom SMTP, host `smtp.resend.com`, port `465`, username `resend`, password = a Resend API key, sender email `onboarding@resend.dev`, sender name `ProBikers`. Resend will only deliver this sender to your own address, which is the safe test behaviour.

## 9. Test plan (all with your own address; outbox rows show the *intended* recipient, the inbox shows the redirect)

Prerequisites: sections 3 to 8 done, `EMAIL_MODE=test`, Admin, Notifications, store notification email set to your address.
Check after each test:
```sql
SELECT created_at, event, audience, status, skip_reason, attempts, left(last_error,80) AS err, delivery_status
FROM notification_outbox ORDER BY created_at DESC LIMIT 20;
```
Expected for every email that arrives: subject starts `[TEST]`, a yellow banner names the intended recipient, sender `ProBikers <onboarding@resend.dev>`, within about 1 to 2 minutes, outbox `pending` then `sent` with a provider id, then `delivered` once the webhook works.

| # | Flow | Action | Expected |
|---|---|---|---|
| 1 | Signup confirmation | Sign up on `/auth` with your Resend-account address and a name | Neutral on-screen message. Auth email arrives (branded, via Resend SMTP). Login before confirming says confirm first |
| 2 | Welcome | Click the confirmation link | Logged in; exactly **one** `welcome` row (customer, `welcome:<user id>`) then one `[TEST] Welcome to Pro Bikers` email. Click the link again and log in/out: still one row (`SELECT count(*) FROM notification_outbox WHERE event='welcome'` unchanged) |
| 3 | Password reset | Forgot password with that address; also with an unknown address | Known: reset email arrives, link opens the reset form on `/auth`, new password works, lands on dashboard. Unknown: same neutral message, **no** email, no outbox row |
| 4 | Order placed | Guest COD order with your address, then one while signed in | `order_placed` customer + store rows, two emails, dashboard link only for the signed-in order |
| 5 | Order status | Admin: confirm, pack, ship (courier + AWB), deliver; separately customer-cancel a `placed` order | One `order_status` email per customer-visible change; cancellation notifies customer and store; stock behaves per smoke-test table in `PRODUCTION_GO_LIVE.md` |
| 6 | Enquiry | Contact form (a) signed in with your confirmed email, (b) as a guest | (a) customer acknowledgement + store row. (b) store row only (Phase 9 closes the relay). No message text in the customer copy |
| 7 | Product question and replies | Ask a product question; admin replies; admin replies to a review | `product_query_received` (store), `query_reply` and `review_reply` (customer) |
| 8 | Service | Book a service; admin sets status; admin sends estimate; approve it; reschedule >24 h ahead | `service_booked`, `service_status`, `estimate_ready`, `estimate_decided`, `service_rescheduled`, customer and store copies as designed; reschedule within 24 h refused |
| 9 | Admin notifications screen | Open Admin, Notifications; set `customer_email_hourly_limit` to `1`, trigger two customer emails to the same address; then restore `10` and Retry the throttled row | Second row `skipped` with reason "Held back by the hourly limit"; Retry requeues it and it sends. A row with no address shows "No email address on file" and is not retriable |
| 10 | Delivery tracking | After any send | `delivery_status` goes `sent` then `delivered`. A replayed webhook changes nothing |
| 11 | Safety | Bad webhook signature; missing bearer on `send-notifications` | Both 401. No email ever reaches an address other than yours |
| 12 | Audit | Ask me to run read-only Resend MCP `list-emails` afterwards | Every `to` is your address and `from` is `onboarding@resend.dev` |

Clean up between runs: delete the test user (Dashboard, Authentication, Users) to repeat 1 to 3, cancel test orders (restocks), delete test bookings.

## 10. Risks and open issues

1. **Live state unknown** until section 3 is run; every "apply if missing" step depends on it.
2. **Existing `pending` outbox rows**, if any (section 3 query B), will be sent (redirected to you) the first time the new function runs. Safe, but expect a burst.
3. **Older function/schedule may already be live** (finding 5).
4. **`NOTIFY_FROM` left set** breaks test mode with 422 (finding 3).
5. **Real customers during test mode lose their email** (finding 6).
6. **No staging**: the SQL goes straight to production, hence the backup step and idempotent files.
7. **Trigger on `auth.users`** needs the SQL editor's `postgres` role; it failing would not affect login, but welcome emails would not work.
8. **Resend webhook behaviour for `onboarding@resend.dev`** not yet confirmed (test 10).
9. **Admin UI does not display `delivery_status`**; use SQL until a follow-up.
10. **`bun.lock` / branch divergence**: `integration/P03` is not merged to `main`; deploying functions does not need a merge, but the frontend labels (`welcome`) only ship with the next frontend deploy.
11. Production switch later is configuration only: verify the domain in Resend, then `supabase secrets set NOTIFY_FROM="ProBikers <orders@<domain>>" EMAIL_MODE=production NOTIFY_SITE_URL=https://<domain>`, change the Auth SMTP sender to that domain, update the logo URL in the two templates, repeat tests 1 to 8 with a second address you own.

## 11. What I need from you to continue

- **Approval to proceed**, and which of these you want:
  - (a) You run the section 3 queries and paste results back (no secrets in them). Safest.
  - (b) You authenticate the Supabase MCP (`/mcp`, claude.ai Supabase) so I can run section 3 read-only myself. That grants account access, so tell me explicitly to stay read-only.
- Whether to make test mode ignore `NOTIFY_FROM` in code (finding 3).
- Confirm which address your Resend account was created with (it must equal `EMAIL_TEST_RECIPIENT`).
