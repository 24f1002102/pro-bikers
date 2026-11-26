# Razorpay final pre-deployment audit: `integration/razorpay-email` @ `15bc418`

- **Date:** 2026-11-25
- **Scope:** Razorpay checkout, verification, refunds, webhook, reconciliation; migrations `phase-10/001`–`004`;
  deployment instructions; Edge Functions and secret names; secrets exposure; frontend; tests.
- **Mode:** read-only. Nothing was merged, pushed, deployed, applied or enabled. No production data or secret was
  touched. This document is the only file created, and it is **not committed**.
- **Limits:** nothing here was checked against the live Supabase project or a Razorpay account. Live state (which
  migrations are applied, the Vault `cron_secret`, `EMAIL_MODE`) is taken from the repository docs and must be confirmed
  by the owner (see "Owner pre-checks").

## Verdict: **READY FOR STAGING**, with conditions

"Staging" here means the owner-run **Razorpay test-mode** run on the production project with
`online_payments = 'test'` (admins and `payment_testers` only), because no separate staging project exists
(CLAUDE.md §3).

This review found no Critical or High issue. Online payment is **off by default** after the migrations, test keys can't
take real money, and live keys are refused in test mode.

The two Medium findings (M-1 and M-2) concern *refund operations*, not payment security. They must be fixed, or accepted
in writing, before **go-live**, not before the test-mode run. Run the owner steps in the order given in
**§6 of this document**, which corrects the order in the phase-10 README (see L-1).

**NOT ready for live payments** until M-1 and M-2 are fixed, the webhook is configured, and the test-mode run in §6
step 9 has passed.

---

## 1. Branches (verified)

| Ref | SHA | Last moved | Status |
|---|---|---|---|
| `main` (local) | `a19ad5c` | 2026-11-23 ("Reset to origin/main") | untouched |
| `origin/main` | `49e4ca7` | CLAUDE.md docs commit | untouched; **not yet in** the integration branch |
| `email-automation` / `origin/email-automation` | `536aec5` | 2026-11-24 | untouched, identical |
| `feature/razorpay-checkout` / origin | `3b02305` | audit hardening | identical |
| `integration/razorpay-email` / origin | `15bc418` | merge of the two above | identical, clean working tree |

Evidence: `git rev-parse`, `git reflog show main|email-automation`. A trial merge
`git merge-tree --write-tree origin/main integration/razorpay-email` **has no conflicts**. The only commit on
`origin/main` that is missing here is `49e4ca7` (CLAUDE.md docs only).

## 2. Test results (run locally on `15bc418`)

| Check | Command | Result |
|---|---|---|
| Unit + PGlite SQL tests | `npx vitest run` | **921 / 921 passed** (67 files) |
| App type-check | `npx tsc -p tsconfig.app.json --noEmit` | **pass** |
| Edge Function type-check (new) | strict `tsc` over the 6 `razorpay-*/index.ts`, with `npm:@supabase/supabase-js@2.97.0` mapped to the installed 2.97.0 | **pass** (0 errors) |
| Lint | `npx eslint .` | **0 errors**, 10 warnings (no change from before) |
| Production build | `vite build` (to a scratch dir) | **pass** |
| Bundle secret scan | grep for `rzp_test_/rzp_live_` values, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `service_role`, `RESEND_API_KEY`, `CRON_SECRET` | **none found** |
| e2e (fake Supabase, 390 + 1440 px) | `node tests/e2e/{razorpay-checkout,razorpay-admin,notifications-admin}.e2e.mjs` | **checkout 30/30, admin 32/32, notifications-admin 35/35**. The first checkout run failed at browser shutdown with a Windows `EBUSY` on Puppeteer's temp profile (no result printed); the re-run passed 30/30 with exit 0. |

e2e needs `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key`. The harness answers
every Supabase request locally and refuses writes.

The SQL tests apply email-delivery `001`–`004` (already live) **before** phase-10, which is the real apply order.
The 004 suite (`src/test/sql/phase10Hardening.test.ts`) applies the file twice to prove it can be re-run safely.

## 3. Security review (verified in code)

| Area | Implementation verified | Evidence |
|---|---|---|
| Checkout signature | HMAC-SHA256(key_secret, `order_id\|payment_id`), constant-time compare. The payment is re-fetched from Razorpay and `payment.order_id` must match. | `_shared/razorpay.ts` `verifyPaymentSignature`, `handleVerifyPayment` |
| Webhook signature | HMAC over the **raw** body with its own secret. The function is disabled (503) if the secret is unset or equals the key secret. | `razorpay-webhook/index.ts`, `handleWebhook` |
| Amount | Always `orders.total_amount` × 100, from the database. `razorpay_mark_paid` checks it again under `FOR UPDATE`. A mismatch is **recorded** (history note + one store email) and never marked paid. An authorization for a different amount is never captured. | `004` §4, `handleVerifyPayment` + `expectedPaise` |
| Who can pay online | `online_payments` = `off` (seeded default) / `test` (admins + `payment_testers`) / `live`. Enforced by a BEFORE INSERT trigger on `orders` (so it covers `create_order`), again in `razorpay-create-order`, and shown in the UI. Guests are always refused. | `004` §2, `handleCreateOrder`, `CheckoutModal.tsx` |
| Test vs live | `orders.payment_mode` is stamped at insert and must equal the key mode (`payment_mode_mismatch`). Live keys are refused unless `RAZORPAY_MODE=live`. The admin panel shows a "Test payment" badge, and emails carry a `[TEST - no real money]` tag. | `resolveRazorpayConfig`, `004` gate trigger, e2e |
| Manual payment changes | `admin_set_payment_status` refuses `razorpay` orders, and the UI has no payment buttons for them. | `004` §6, e2e "no manual Mark Payment buttons" |
| Payment columns | A trigger blocks direct changes to total, subtotal, method, mode, Razorpay ids and `paid_at` outside the RPCs. Every SQL function that UPDATEs `orders` was checked: none writes these columns without the allow flag. | `004` §3, PGlite M4 test |
| Duplicates / delays | The row lock serialises verify, webhook and reconcile. A second payment is noted once per payment id. Reconcile re-scans orders paid in the last 48 h. A failed attempt never overwrites a paid order. | `004` §4, `scanPaidOrderForExtraPayments` |
| Refunds | Admin role checked server-side (`user_roles`, service_role). The amount comes from Razorpay. The refund is recorded only after Razorpay returns `rfnd_…`. The order's own payment needs the order cancelled or returned. Ledger: `razorpay_refunds`. | `handleRefund`, `004` §5 |
| Grants | Client-callable functions are exactly the allowlist plus `online_payments_status`. All `razorpay_*` functions and `online_payments_allowed_for` are service_role only. | `functionGrants.test.ts` |
| Frontend | The browser never sends an amount (e2e). Only the public `key_id` reaches the browser. CSP allows only `checkout.razorpay.com`, `api.razorpay.com` and `lumberjack.razorpay.com`. Availability fails **closed** if the RPC errors or 004 is missing. | e2e, `vercel.json`, `getOnlinePaymentsStatus` |

## 4. Findings

### Critical: none
### High: none

### M-1: A payment can still arrive after the order has auto-expired. *Medium; go-live blocker; not a staging blocker.*

**Evidence**
- `src/lib/razorpay.ts` opens checkout with no `timeout` option.
- `handleCreateOrder` checks `order_status === 'placed'` but not the order's age.
- `expire_unconfirmed_orders` cancels unpaid `placed` orders after `unconfirmed_order_ttl_hours`. The default is 24, but admins can set it to anything from 1 to 720 (`phase-09/001`).
- A Razorpay order has no expiry, and a UPI collect request can be approved hours later.
- So a customer who clicks *Pay now* at 23 h 59 m can pay after the order is cancelled.

**What happens (verified):**
- `razorpay_mark_paid` records `paid` on the cancelled order with a note ending "refund it".
- The customer gets a "payment received for a cancelled order, we'll refund" email, and the store gets a refund email.
- The admin panel shows **Refund due** and **Refund via Razorpay**. The order is cancelled, so the refund is allowed (PGlite and unit tests).
- Reconcile still checks cancelled orders for 7 days, so this is caught even without the webhook.

**Stock already resold:** no oversell is possible.
- `cancelled` is terminal: `admin_set_order_status` has no transition out of it (`phase-07/002`, `ELSE false -- cancelled, returned: terminal`).
- The stock released at expiry stays released, and the late-paid order is never fulfilled.
- The consequence is a charge followed by a full refund, not a double sale.

**Impact:** the customer is charged and then has to wait 5–7 days for the refund. The store has to do a manual refund
for each case, which hurts trust.

**Fix:**
- (a) In `razorpay-create-order`, refuse to open checkout when the order is older than TTL − 30 min (`order_expiring`).
- (b) Pass Razorpay checkout `timeout` (for example 900 s).
- (c) In `expire_unconfirmed_orders`, skip a `razorpay` order that has a Razorpay order attached and was touched in the last 30 min, or reconcile it first.

### M-2: Refunds made outside the app leave the order permanently "paid". *Medium; go-live blocker; staging: avoid it (see §6).*

**Evidence**
- If a payment is refunded in the **Razorpay Dashboard**, `handleRefund` stops at `payment.status === 'refunded'` → `409 already_refunded` (`_shared/razorpay.ts` ~705) and records nothing.
- `admin_set_payment_status` refuses online orders (004 §6), so no app path can mark the order refunded.
- No `refund.*` webhook event is handled.
- Partial case: a partial Dashboard refund followed by the remainder through the app fails `v_full` (`p_amount_paise = total`, `004` line ~372). The refund is ledgered as an "extra payment" and the order stays `paid`.
- The phase-10 README no longer tells admins *not* to refund in the Dashboard.

**Impact:**
- The order shows **Refund due** forever.
- The customer never gets the "refund issued" email.
- `admin_accounting_export` (`phase-08/002`) exports its `payment_status` as `paid`.
- Fixing it needs owner SQL (with `probikers.allow_order_change`).

**Fix:**
- When Razorpay reports refunded or partially refunded, fetch `GET /payments/:id/refunds`, record each `rfnd_` into the ledger, and decide "fully refunded" from the **sum** of refunds.
- Optionally handle the `refund.processed` webhook.
- Until then, document "refund only via Admin › Orders › Refund via Razorpay".

### L-1: README apply order contradicts 002's own prerequisite. *Low; corrected order in §6.*

**Evidence**
- `002_payment_safeguards.sql` lines 32–34 say the `send-notifications` that knows the payment templates must be deployed **before** 002 is applied, or payment emails are marked permanently failed.
- `phase-10/README.md` step 2 applies 001 → 002 → 004, and only step 5 deploys `send-notifications`.

**Risk:** in practice it's close to nil. Payment events need a paid online order, and that needs the Razorpay functions,
which are deployed later. But the order is wrong.

**Verified:** `send-notifications` on this branch differs from the live `email-automation` version **only** in
`templates.ts`: the three payment templates are added, and the online-order wording changes (`git diff email-automation
integration/razorpay-email -- supabase/functions/send-notifications`). So deploying it first is safe.

### L-2: Stale emails can be re-sent from the admin panel. *Low.*

**Evidence**
- Releasing a **held** email is *not* possible from the admin panel: `release_notification_hold` and `requeue_test_mode_send` are service_role only (`email-delivery/004` lines 323 and 437).
- Admins **can** call `admin_retry_notification` (granted to anon and authenticated, with an `is_admin()` check) on any `failed` or throttled/`skipped` row.
- That retry has no staleness check. A days-old `payment_received`, `payment_refunded` or `payment_refund_required` email can be re-sent after the order has changed.
- The owner-only release review (`_notification_release_review`) recognises only `order_placed`/`order_status` as order emails, so a held `payment_*` email gets no "order changed" warning (also noted in the README).

**Impact:** a confusing or outdated payment email. No money moves.

**Fix:** extend `_notification_release_review` and `admin_retry_notification` to treat `payment_*` as order events and
refuse rows older than 72 h, or whose order's `payment_status` no longer matches the email.

### L-3: Brief ungated window while the SQL is applied. *Low.*

Between applying `001` (which lets `create_order` accept `'razorpay'`) and `004` (which adds the gate), anyone calling
the RPC directly could create online orders. Those orders **can't be paid**, because the functions aren't deployed, but
they reserve stock until expiry. Apply 001, 002 and 004 in one sitting (§6).

### L-4: Edge Function entry points have no runtime tests. *Low.*

The `index.ts` wiring (RPC names, parameter names, the `user_roles` admin lookup) isn't exercised by any test. Mitigated
here: the strict type-check passes against the real supabase-js 2.97.0 types, and every RPC name and parameter was checked
against the SQL definitions (`online_payments_allowed_for(p_user)`, `razorpay_record_refund(p_order_id, p_payment_id,
p_refund_id, p_amount_paise, p_status, p_actor, p_reason)`, and so on). The §6 test-mode run is the runtime check.

### L-5: Hard-coded Supabase **anon** keys in 17 `scripts/*.mjs` files. *Low; existed before this branch.*

Decoded `role` claims: `anon` for `yeejxvxyabrmnpdnziek` (live) and `anon` for `iceqsvlfblehkislxhbw` (older project).
**No `service_role` key** is in the tree. None were added by this branch (`git log origin/main..integration -- scripts`
is empty). Anon keys are public by design, but this belongs to the known CLAUDE.md P0 credential-rotation item.

### L-6: Other notes. *Low or informational.*

- `razorpay-payment-status` has no rate limit, so a signed-in user can trigger repeated Razorpay API lookups.
- The webhook stays disabled until `RAZORPAY_WEBHOOK_SECRET` is set. Without it, a double charge is caught only by the 48 h paid-order re-scan.
- `integration/razorpay-email` doesn't yet contain `origin/main` `49e4ca7` (docs only; the merge is clean).
- The browser's "Pay now" on My Orders is shown even when online payments are off. The server refuses it with a clear message.

## 5. Edge Functions and secret names (verified)

| Function | JWT | Secrets read (besides the injected `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) | Needs |
|---|---|---|---|
| `razorpay-create-order` | on | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_MODE`? | 004 |
| `razorpay-verify-payment` | on | same | 001 (004 recommended) |
| `razorpay-payment-status` | on | same | 004 (selects `payment_mode`) |
| `razorpay-refund` | on | same | 004 |
| `razorpay-reconcile` | `--no-verify-jwt` | same + `CRON_SECRET` | 001; paid re-scan needs 004 |
| `razorpay-webhook` | `--no-verify-jwt` | `RAZORPAY_WEBHOOK_SECRET` (+ `RAZORPAY_KEY_SECRET`, compared only) | 001 |
| `send-notifications` | (unchanged) | `RESEND_API_KEY`, `CRON_SECRET`, `EMAIL_MODE`, `EMAIL_TEST_RECIPIENT`, `NOTIFY_FROM`, `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL` | payment templates |
| `resend-webhook` | (unchanged) | `RESEND_WEBHOOK_SECRET` | none |

The names match `supabase/functions/razorpay-webhook/.env.example` and `send-notifications/.env.example`.
`003_reconcile_schedule.sql` uses the same Vault secret name (`cron_secret`) as the live email schedule
(`email-delivery/006`, `phase-05/003`). Frontend env: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` /
`VITE_SUPABASE_PUBLISHABLE_KEY` only. No Razorpay variable is needed in Vercel.

## 6. Owner deployment steps (corrected order; owner only)

**Owner pre-checks** (read-only, in the SQL editor):
- `email-delivery/006` is applied, and the `send-notifications` cron job exists.
- `SELECT name FROM vault.secrets WHERE name = 'cron_secret';` returns one row.
- The `EMAIL_MODE` Edge secret is `test`.
- `SELECT pg_get_functiondef('create_order(jsonb,jsonb,text,uuid,numeric)'::regprocedure);` matches `phase-09/004`.

**Steps**
1. **Back up** the database.
2. **Deploy `send-notifications` first** from `integration/razorpay-email`. The only difference from the live version is the added templates, so the `EMAIL_MODE=test` redirect stays.
3. **Apply in one sitting:** `001_razorpay_payments.sql` → `002_payment_safeguards.sql` → `004_payment_hardening.sql`.
   - Then check that `SELECT value FROM app_settings WHERE key = 'online_payments';` returns `off`.
4. **Set the Edge secrets yourself:** `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from a **`rzp_test_`** key pair.
   - Leave `RAZORPAY_MODE` unset.
   - Do not set `RAZORPAY_WEBHOOK_SECRET` yet.
5. **Deploy the functions** from `integration/razorpay-email`:
   ```sh
   supabase functions deploy razorpay-create-order
   supabase functions deploy razorpay-verify-payment
   supabase functions deploy razorpay-payment-status
   supabase functions deploy razorpay-refund
   supabase functions deploy razorpay-reconcile --no-verify-jwt
   supabase functions deploy razorpay-webhook --no-verify-jwt   # stays 503 until its secret is set
   ```
6. **Schedule reconcile:** apply `003_reconcile_schedule.sql` with the project ref filled in locally.
7. **Deploy the frontend** from `integration/razorpay-email`. Customers see no change while `online_payments = 'off'`.
8. **Add testers, then enable test mode:**
   ```sql
   INSERT INTO payment_testers (user_id, note) SELECT id, 'QA' FROM auth.users WHERE email = '<tester email>';
   UPDATE app_settings SET value = 'test', updated_at = now() WHERE key = 'online_payments';
   ```
9. **Test-mode run** (testers or admins only). **Refund only through Admin › Orders › Refund via Razorpay, never in the Razorpay Dashboard** (M-2). Cover each case:
   - successful payment (test card or `success@razorpay`);
   - failed payment (`failure@razorpay`);
   - close the window, then pay from My Orders;
   - a delayed payment;
   - cancel a paid order, then refund it;
   - a non-tester account sees Cash on Delivery only.

   Expected results:
   - My Orders shows *Paid online*.
   - Admin shows `razorpay · paid` with the **Test payment** badge and a `pay_…` id.
   - Emails arrive with the `[TEST - no real money]` tag (redirected by `EMAIL_MODE=test`).
   - Rows appear in `razorpay_refunds`.
10. **Kill switch at any time:** `UPDATE app_settings SET value = 'off' WHERE key = 'online_payments';`.
11. **Before live (not part of staging):**
    - Fix M-1 and M-2.
    - Set the webhook secret, then register the webhook.
    - Use live keys with `RAZORPAY_MODE=live` and a Live-mode webhook.
    - Set `online_payments = 'live'`.
    - Merge to `main` only with owner approval.

**Rollback order:** set `online_payments` to `off` → roll back 004 → 002 → 001 (each file's rollback section) →
`cron.unschedule('razorpay-reconcile')` → redeploy the previous functions and frontend.

## 7. Outstanding blockers

| # | Blocks | Item |
|---|---|---|
| 1 | staging | Owner pre-checks above, and following the §6 order (deploy `send-notifications` before applying 002). |
| 2 | go-live | M-1: late payments after expiry (age guard, checkout timeout, expiry skip). |
| 3 | go-live | M-2: refunds made outside the app (sync refunds from Razorpay; sum-based full-refund check). |
| 4 | go-live | Webhook secret and registration; a successful test-mode run (§6 step 9) with evidence. |
| 5 | go-live | Owner approval to merge `integration/razorpay-email` → `main` (clean trial merge with `origin/main`). |
| 6 | recommended | L-2 stale payment-email retry/release checks; L-5 rotation of the hard-coded anon keys in `scripts/`. |
