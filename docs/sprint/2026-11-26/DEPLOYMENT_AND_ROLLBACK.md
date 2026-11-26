# ProBikers: deployment and rollback (sprint 2026-11-26), **owner only**

Prepared by ORCH. **Nothing in this file has been executed.** Every step is for the project owner. Agents never apply SQL, deploy,
set secrets or merge to `main`. Payments stay in **Razorpay TEST MODE** (OD-2). Email stays in `EMAIL_MODE=test` until the
separate production switch (§6).

Source branch: `sprint/integration` (the final SHA is in `FINAL_REPORT.md`). Live project: `yeejxvxyabrmnpdnziek`.

## 0. Before you start

1. **Back up.** The free tier has no platform backups. Export the schema and the critical tables (`orders`, `order_status_history`,
   `stock_movements`, `notification_outbox`, `notification_outbox_hold`, `razorpay_*`, `service_requests`, `app_settings`) with
   `pg_dump` or the dashboard, and store the copy **outside** the repository.
2. **Kill switch ready:** `UPDATE app_settings SET value = 'off', updated_at = now() WHERE key = 'online_payments';`
   This stops online payments immediately; Cash on Delivery is unaffected.
3. **The 7 held outbox rows:** nothing below sends, releases, deletes or fails them. Phase 11 is proven not to touch them.
4. Do it all in one sitting and in a quiet hour. The cron jobs keep running throughout.

## 1. Drift check: confirm the live database is what the repo thinks it is (read-only)

Run `supabase/sql/phase-11/000_preflight_readonly.sql` in the SQL editor and export the result as CSV. Then, locally:
`DRIFT_LIVE_FILE=<csv> npx vitest run src/test/sql/driftCheck.test.ts` (compares against `expected/live-chain.json`).
**Stop and investigate any difference that isn't `format-only`.** Details: `docs/security/sprint-2026-11-26-review.md` §3.

Also run the read-only header check from that review's §2, to see whether `cf-connecting-ip` reaches Postgres. If it doesn't, the per-IP
guest-email limit stays inactive and the other limits still apply.

## 2. SQL, in this exact order (each file is idempotent; each has a ROLLBACK section)

| Step | File | What it does |
|---|---|---|
| 2a | `supabase/sql/phase-10/005_late_payment_guard.sql` | Checkout refused 30 min before expiry. Expiry waits for a checkout opened < 30 min ago |
| 2b | `supabase/sql/phase-10/006_refund_sync.sql` | Refunds made in the Razorpay Dashboard and partial refunds are synced. "Fully refunded" is decided from the sum of refunds |
| 2c | `supabase/sql/phase-10/007_status_rate_limit.sql` | Payment-status lookups limited to 20 per user per 5 min |
| — | drift check again, `DRIFT_EXPECTED=phase10` | must match `expected/after-phase-10-005-007.json` |
| 2d | `supabase/sql/phase-11/001_guest_email_hardening.sql` | OD-1: guest emails carry fixed content only, plus recipient checks and layered limits. Claimed orders are never trusted |
| 2e | `supabase/sql/phase-11/002_release_review_payments.sql` | Stale-email refusal for payment emails on retry and release |
| — | drift check again, `DRIFT_EXPECTED=after` | must match `expected/after-phase-11.json` |

Read-only verification queries: `supabase/sql/phase-10/README.md` ("Sprint 2026-11-26: apply 005, 006, 007") and the header of each phase-11 file.
Data impact: new columns and tables only (`orders.razorpay_checkout_at`, `orders/service_requests.claimed_at`,
`razorpay_refunds.source/updated_at`, `razorpay_rate_limits`, 3 outbox columns), a widened CHECK, and new `app_settings` keys. **No existing row
is changed.**

## 3. Edge Functions (after §2; the functions call the new RPCs)

```sh
supabase functions deploy razorpay-create-order          # needs 005, or checkout answers 502
supabase functions deploy razorpay-verify-payment
supabase functions deploy razorpay-payment-status        # needs 007 (fails open without it)
supabase functions deploy razorpay-refund                # needs 006
supabase functions deploy razorpay-reconcile --no-verify-jwt
supabase functions deploy razorpay-webhook   --no-verify-jwt
supabase functions deploy send-notifications --no-verify-jwt   # templates: fixed-content defence, refund_failed label
```
`resend-webhook`: unchanged, no redeploy needed. Secrets: **no change** (see §5).

## 4. Frontend

Production (`pro-bikers.vercel.app`) builds from `main`, so deploying it needs your approval to merge `sprint/integration` into `main` (ORCH
can prepare that merge but will not perform it). Recommended: first push `sprint/integration` and test the **Vercel Preview** with the
`RAZORPAY_TEST_MODE_RUNBOOK.md` (`docs/deployment/`), then merge. The old frontend keeps working against the new backend.

## 5. Environment and configuration (names only; values never in the repo)

| Where | Name | Required value or state |
|---|---|---|
| Vercel (all envs) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_PUBLISHABLE_KEY`) | live project URL and its anon/publishable key. Remove any leftover `VITE_EMAILJS_*` |
| Edge secrets | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | an `rzp_test_` pair (verify with `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md`, read-only) |
| Edge secrets | `RAZORPAY_MODE` | **unset** (test). `live` is out of scope |
| Edge secrets | `RAZORPAY_WEBHOOK_SECRET` | unset today (webhook answers 503). To enable: `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md` (Test Mode, 5 events) |
| Edge secrets | `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `CRON_SECRET`, `EMAIL_MODE=test`, `EMAIL_TEST_RECIPIENT` | already set (2026-11-24). Unchanged |
| Edge secrets (production email only) | `NOTIFY_FROM`, `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` | verified sending domain (see §6) |
| Vault | `cron_secret` | already present (used by the email + reconcile cron jobs) |
| `app_settings` | `online_payments` | `test` (admins and `payment_testers` only). `off` is the kill switch |
| `app_settings` (new, phase 11) | guest email limits | defaults seeded by 001. Tunable: `docs/email/OPERATIONS.md` |

## 6. Production email (separate decision; not part of today's deploy)

Follow `docs/email/PRODUCTION_SWITCH.md`. **Do not switch before phase 11 is live.** It needs a verified domain, the
`NOTIFY_*` secrets and `EMAIL_MODE=production`, plus the Auth SMTP decision. The 7 held rows stay held.

## 7. Rollback (reverse order; stop at the step that restores service)

1. `online_payments = 'off'` (instant).
2. Frontend: Vercel → Deployments → promote the previous production deployment.
3. Edge Functions: redeploy each changed function from `15bc418` (pre-sprint): `git worktree add ../rollback 15bc418`, then
   run the deploy commands from §3 in that folder.
4. SQL, newest first, each using its own ROLLBACK section: `phase-11/002` → `phase-11/001` → `phase-10/007` → `006` → `005`.
   **Never re-run a whole applied file**, only the function blocks each ROLLBACK names.
5. Restore from the §0 backup only if data was damaged (no step above deletes data).
