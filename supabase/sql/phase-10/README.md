# Phase 10: Razorpay online payments

Checkout offers **Cash on Delivery** and **Pay Online** (Razorpay: UPI, cards, netbanking, wallets). The old
manual "UPI ID" option is gone from the checkout; `create_order` still accepts `'upi'` so a browser tab on the
old bundle keeps working.

**Only the project owner applies or deploys any of this** (`CLAUDE.md` §5). Nothing here has been run against
any real Supabase project or any Razorpay account; it was proved against PGlite (`src/test/sql/phase10.test.ts`),
unit tests (`src/test/razorpay/`) and the fake-Supabase browser test (`tests/e2e/razorpay-checkout.e2e.mjs`).

## How it works

```
browser                         Edge Functions (service_role)              Razorpay
-------                         -----------------------------              --------
create_order(..., 'razorpay')  ─► order row: payment_status 'pending'
razorpay-create-order {order_id} ─► checks the order is the caller's,
                                   amount = orders.total_amount x 100  ───► POST /v1/orders
                                   razorpay_attach_order()             ◄─── order_xxx
checkout.js opens (key id only) ─────────────────────────────────────────► customer pays
handler → razorpay-verify-payment ─► HMAC(key_secret, order|payment) ok?
                                   GET /v1/payments/pay_xxx (amount, status) ─►
                                   razorpay_mark_paid() re-checks amount
                                ◄─ Razorpay webhook (payment.captured / order.paid / payment.failed)
                                   razorpay-webhook: HMAC(webhook_secret, raw body) ok?
                                   razorpay_mark_paid() / razorpay_mark_failed()
```

- The browser never sends an amount and cannot mark anything paid: the four `razorpay_*` RPCs are
  `service_role` only (`src/test/sql/functionGrants.test.ts` enforces this).
- Payment is always confirmed **server-side with Razorpay**, never on the browser's word. Without the webhook
  (see "Running without the webhook" below) this is done with the API key; once the webhook secret is set, the
  webhook confirms payments too. If the customer closes the tab after paying, the order still becomes paid.
- A customer who closes the payment window keeps a reserved order and can pay later from **My Orders → Pay now**.
  Unpaid orders are auto-cancelled after `unconfirmed_order_ttl_hours` (default 24) like any other unconfirmed
  order; **paid** orders are no longer auto-cancelled (see `001_razorpay_payments.sql` §5).
- Refunds go through Razorpay (004): **Admin > Orders > Refund via Razorpay** calls the `razorpay-refund` Edge
  Function, which checks the admin role server-side, refunds the remaining amount of one captured payment through
  the Razorpay Refunds API and only then records it (`razorpay_refunds` + `razorpay_record_refund`). The order's
  own payment can be refunded only after the order is cancelled/returned; an extra payment (duplicate or amount
  mismatch) can be refunded at any time and does not change the order. An admin can no longer set an online
  order's payment to paid/refunded by hand. Cases that need a refund are written to the order history with a note
  ending "refund it" and emailed to the store once per payment: a second payment on an already-paid order, a
  payment that arrived after cancellation, or an amount that did not match the order total.
- **Refunds made outside the app (006, sprint 2026-11-26):** a refund made in the Razorpay Dashboard is recorded from
  what Razorpay reports: the `refund.processed` / `refund.failed` webhook, the reconcile re-scan, or the admin's
  **Refund via Razorpay** click, which syncs first and refunds only the remainder. The order becomes *refunded* once the
  **sum** of its own payment's non-failed refunds covers the total. The customer "refund issued" email fires once.
- **No payment after expiry (005, sprint 2026-11-26):** checkout is refused in the last 30 min before an unpaid
  order auto-expires (`order_expiring`), checkout.js closes itself after 15 min, and expiry waits for a checkout opened in
  the last 30 min.

## Running without the webhook (current stage)

Only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are configured. That is enough for checkout:

| Situation | What happens (API key only, server-side) |
|---|---|
| Customer pays | `razorpay-verify-payment` checks the checkout signature with the key secret, **fetches the payment from Razorpay**, captures it if only authorized, and `razorpay_mark_paid` re-checks the amount against the order total. Only then is the order *paid*. |
| Delayed payment (bank still processing) | Verify answers *pending*. The browser asks `razorpay-payment-status` again after 2, 4 and 8 s; it asks Razorpay (`GET /orders/:id/payments`) and records the payment once captured. My Orders re-checks recent unpaid online orders when it loads. `razorpay-reconcile` (every 10 min, once scheduled) catches anything left. |
| Failed payment | Razorpay keeps its window open for a retry. If every attempt failed, a status check / reconcile marks the payment *failed*; the customer can retry from **My Orders → Pay now** (the same Razorpay order is reused). A failed attempt never overrides *paid*. |
| Abandoned checkout | Nothing changes; the order stays *pending* with a "Pay now" button and is auto-cancelled after `unconfirmed_order_ttl_hours` (24 h). From 005, "Pay now" is refused in the last 30 min before that (`order_expiring`). Money that still arrives later is recorded as paid with a "refund it" note and a store email (002). |
| Refund made in the Razorpay Dashboard (006) | Reconcile syncs it for orders paid in the last 48 h and for "Refund due" orders within 60 days; **Refund via Razorpay** syncs it for any order. Any other order needs the webhook (`refund.processed`). |
| Retry after a delayed payment | `razorpay-create-order` first asks Razorpay whether the existing Razorpay order was already paid; if so it records it and refuses to open checkout again, so a customer is never charged twice. |

**Needs `RAZORPAY_WEBHOOK_SECRET` (currently disabled):**
- `razorpay-webhook` (instant push of `payment.captured`, `order.paid`, `payment.failed`, and from 006
  `refund.processed`, `refund.failed`; setup: `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`). Until its own secret is
  set it answers `503 webhook_disabled` without reading the body; it is also disabled if the secret equals the API
  key secret. Signature verification is mandatory and is never skipped.
- What the webhook would add over the API-key path: instant confirmation even if the customer never returns to the
  site *and* `razorpay-reconcile` is not scheduled; and a record of failed attempts the moment they happen. With
  `razorpay-reconcile` scheduled, the gap is at most ~10 minutes.
- Do **not** register the webhook in the Razorpay Dashboard before the secret is set and the function deployed
  (Razorpay disables a webhook that keeps failing).

New functions for this stage (none deployed yet):
- `razorpay-payment-status` - JWT on; the signed-in customer's own order only; sends only the order id.
- `razorpay-reconcile` - `--no-verify-jwt`, authenticated with `CRON_SECRET`; scheduled by
  `003_reconcile_schedule.sql` (not applied).

## Safeguards and payment emails (`002_payment_safeguards.sql`)

Additive; nothing from 001 or earlier phases is redefined.

- **An unpaid online order can't be fulfilled.** `orders_require_online_payment` refuses to move a `razorpay`
  order out of *placed* (except to *cancelled*) until its payment is *paid*. The admin panel shows
  "Awaiting online payment" and disables the buttons with the reason. COD and legacy UPI orders are untouched.
- **Payment emails** through the existing outbox (test mode, throttling, retries and delivery tracking all apply):
  `payment_received` (customer + store), `payment_refunded` (customer, when an admin marks it refunded) and
  `payment_refund_required` (store: duplicate payment, payment after cancellation, or a paid order cancelled).
  The admin panel shows "Refund due" on paid online orders that were cancelled or returned. A failure in the
  email path never blocks recording a payment.
- The order-placed email no longer tells an online customer the order is complete before payment.

## Keeping the keys safe

- The keys live **only** in the Supabase Edge Function secrets. The code reads them with `Deno.env.get` at
  request time; they are never in the repository, in `.env`, in `VITE_*` variables or in the browser bundle.
  Only the public key id is sent to the browser (Razorpay requires it for checkout.js).
- `RAZORPAY_MODE` (optional secret, default `test`): in test mode a `rzp_live_` key is **refused**
  (`payments_not_configured`), so a live key can never take real money while the site is being tested. Set
  `RAZORPAY_MODE=live` only together with the live key pair.
- `src/test/security/noCommittedSecrets.test.ts` fails the test suite if a key-shaped value or a `.env` file is
  ever tracked by git.
- Function logs contain error codes and Razorpay ids only, never a key, secret or Authorization header.

## Audit hardening (`004_payment_hardening.sql`, 2026-11-25)

| Audit item | Fix |
|---|---|
| H1 test payments could pass for real ones | `app_settings.online_payments` = `off` (default) / `test` (admins + `payment_testers` only) / `live`. Enforced by a trigger on `create_order`'s INSERT and again in `razorpay-create-order`; every online order carries `payment_mode`, which must match the key mode. Admin panel badges **Test payment**; payment emails are tagged `[TEST - no real money]`. |
| H2 manual "paid" for online orders | `admin_set_payment_status` refuses `razorpay` orders; the admin panel shows no payment buttons for them. |
| M1 refund was only a flag | `razorpay-refund` Edge Function + `razorpay_refunds` ledger; the customer "refund issued" email fires only after Razorpay accepted a refund. |
| M2 amount mismatch left no trace | `razorpay_mark_paid` v2 records it (history + one store email) and returns `amount_mismatch`; verify never captures an authorization for a different amount. |
| M3 double charge undetected without webhook | `razorpay-reconcile` re-scans online orders paid in the last 48 h for extra captured payments; notes are written once per payment id. |
| M4 admin could rewrite payment columns | `orders_guard_payment_columns` trigger: total, method, mode, Razorpay ids and `paid_at` change only inside the payment RPCs. |
| M5 email-automation compatibility | Deploy only from `integration/razorpay-email` (this branch merged with `email-automation`). See below. |

### Merged with `email-automation` (this branch: `integration/razorpay-email`)
- Payment emails go through the same outbox, so `EMAIL_MODE=test` redirection, throttling, holds and delivery
  tracking apply to them unchanged. The phase-10 SQL tests run on top of `email-delivery/001-004` (the live stack).
- Known limitation: `_notification_release_review` (email-delivery/004, owner-only release of HELD emails) only
  recognises `order_placed`/`order_status` as order emails, so a held `payment_*` email gets no "order changed"
  staleness hint. Check the order before releasing a held payment email.

## Setup of 001–004, in the corrected order (owner only; record of the 2026-11-25 rollout)

> **Status (sprint README §2, 2026-11-26):** `001`–`004` are applied live and the six `razorpay-*` functions are
> deployed, with `online_payments = 'test'` (admins/testers only) and the webhook disabled (no secret). These files are
> **immutable**. Changes go in new files only (`005`+, below). This section keeps the corrected order for the record
> and for any rebuild. It replaces an earlier list that applied `002` *before* deploying `send-notifications` (audit L-1).

**Deploy from the integrated branch** (`integration/razorpay-email` then; `sprint/integration` after this sprint). It
contains both this work and the live `email-automation` `send-notifications` (the `EMAIL_MODE` test redirect). Deploying
`send-notifications` from a branch without `email-automation` would remove that safety.

1. **Back up the database.** Confirm the live `create_order` / `expire_unconfirmed_orders` are the phase-09/004
   versions, e.g. `SELECT pg_get_functiondef('create_order(jsonb,jsonb,text,uuid,numeric)'::regprocedure);`
2. **Deploy `send-notifications` FIRST** (it knows the payment templates). `002` requires this. An older function marks
   the unknown `payment_*` events as permanently failed (`002` header, lines 32–34).
3. **Apply in one sitting:** `001_razorpay_payments.sql` → `002_payment_safeguards.sql` → `004_payment_hardening.sql`.
   Applying them together closes the brief ungated window between 001 and 004 (audit L-3). After 004,
   `SELECT value FROM app_settings WHERE key = 'online_payments';` must return `off`.
4. **Razorpay Dashboard (Test Mode)** → Account & Settings → API Keys → generate a `rzp_test_` key pair. Leave
   automatic capture on.
5. **Set the Edge Function secrets yourself** (Dashboard → Edge Functions → Secrets; never in a chat, file or commit):
   `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`. Leave `RAZORPAY_MODE` unset (= test). `CRON_SECRET` is already set.
   `RAZORPAY_WEBHOOK_SECRET` is set only when you enable the webhook (`docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`).
6. **Deploy the payment functions:**
   ```sh
   supabase functions deploy razorpay-create-order
   supabase functions deploy razorpay-verify-payment
   supabase functions deploy razorpay-payment-status
   supabase functions deploy razorpay-refund
   supabase functions deploy razorpay-reconcile --no-verify-jwt
   supabase functions deploy razorpay-webhook --no-verify-jwt   # 503 until its own secret is set
   ```
7. **Schedule reconcile:** apply `003_reconcile_schedule.sql` with your project ref filled in locally.
8. **Deploy the site** (the `vercel.json` CSP allows `checkout.razorpay.com` / `api.razorpay.com`). Customers see no
   change while online payments are off.
9. **Test-mode run, testers only:**
   ```sql
   INSERT INTO payment_testers (user_id, note) SELECT id, 'QA' FROM auth.users WHERE email = '<tester email>';
   UPDATE app_settings SET value = 'test', updated_at = now() WHERE key = 'online_payments';
   ```
   Admins and listed testers see **Pay Online** with a "Test mode: no real money" note. Every other customer still sees
   Cash on Delivery only, and create_order refuses them server-side. Kill switch at any time:
   `UPDATE app_settings SET value = 'off' WHERE key = 'online_payments';`
10. **Webhook (recommended):** follow `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`. Tick the five events listed there.
    Never register it before the function and its secret exist (Razorpay disables failing webhooks).

Live mode is **out of scope** for this sprint (owner decision OD-2). It is not documented here. To prove the deployed
key is a test key, use `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md` (owner-run, read-only).

## Sprint 2026-11-26: apply 005, 006, 007 (owner only; NOT applied anywhere yet)

| File | Fixes | What it adds or replaces |
|---|---|---|
| `005_late_payment_guard.sql` | R-M1 / audit M-1: a payment arriving after the order auto-expired | column `orders.razorpay_checkout_at`; `razorpay_begin_checkout(uuid)` (service_role) refuses checkout in the last 30 min before expiry; `expire_unconfirmed_orders()` **v3** skips an online order whose checkout opened in the last 30 min; `orders_guard_payment_columns_fn()` **v2** guards the new column |
| `006_refund_sync.sql` | R-M2 / audit M-2: Dashboard refunds, partial refunds | `razorpay_refunds.source`, `.updated_at`; `razorpay_record_refund(...)` **v2** (same signature; "fully refunded" = SUM of non-failed refunds; pending→processed/failed; a failed refund reverts *refunded*→*paid* with a "refund it" note); `razorpay_sync_refunds(text, jsonb)` (service_role); `notify_online_payment_fn()` **v3** (refund_reason `refund_failed`) |
| `007_status_rate_limit.sql` | R-L6: no rate limit on `razorpay-payment-status` | table `razorpay_rate_limits`; `razorpay_rate_limit_hit(uuid, text, int, int)` (service_role) |

All three files are idempotent and add **no** anon/authenticated-callable function. Each states `Requires:`, its data
impact and its ROLLBACK. Each was applied twice in PGlite on top of the live chain
(`src/test/sql/phase10LatePayment.test.ts`, `phase10RefundSync.test.ts`). No existing row is modified by applying them.

**Order (one sitting, in the SQL editor), then redeploy the functions:**

1. Back up. Pre-check that the live versions are the ones these files replace:
   `SELECT pg_get_functiondef('expire_unconfirmed_orders()'::regprocedure);` (001 §5, with `payment_status <> 'paid'`) and
   `SELECT pg_get_functiondef('razorpay_record_refund(uuid,text,text,bigint,text,uuid,text)'::regprocedure);` (004 §5).
2. Apply `005_late_payment_guard.sql` → `006_refund_sync.sql` → `007_status_rate_limit.sql`.
3. Verify (read-only):
   ```sql
   SELECT proname FROM pg_proc WHERE proname IN ('razorpay_begin_checkout','razorpay_sync_refunds','razorpay_rate_limit_hit'); -- 3 rows
   SELECT column_name FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'razorpay_checkout_at'; -- 1 row
   SELECT has_function_privilege('anon', 'razorpay_sync_refunds(text,jsonb)', 'EXECUTE');           -- false
   SELECT has_function_privilege('authenticated', 'razorpay_begin_checkout(uuid)', 'EXECUTE');      -- false
   ```
4. **Redeploy from the integrated sprint branch** (the functions call the new RPCs, so the SQL goes first):
   ```sh
   supabase functions deploy razorpay-create-order            # needs 005
   supabase functions deploy razorpay-refund                  # needs 006
   supabase functions deploy razorpay-reconcile --no-verify-jwt   # needs 006; also the OD-2 key-check probe
   supabase functions deploy razorpay-webhook --no-verify-jwt     # needs 006 for refund.* events
   supabase functions deploy razorpay-payment-status          # uses 007 (fails open without it)
   supabase functions deploy razorpay-verify-payment          # wiring refactor only (R-L4)
   ```
   `send-notifications` does not need redeploying for these files. `refund_reason = 'refund_failed'` renders as the raw
   code until S2 adds a label (requested in the S1 handoff).
5. Deploy the frontend from the integrated branch (checkout `timeout`, "Pay now" hidden while online payments are off,
   synced-refund message in the admin panel). The old frontend keeps working against the new functions. Without a
   `timeout` it only lacks the 15-minute window (the 30-minute server cut-off still applies).

**Rollback (reverse order; each file's bottom section has the exact statements).** Roll the functions back first,
because they call the new RPCs:
1. Redeploy the six `razorpay-*` functions from the pre-sprint integration commit `15bc418`.
2. `007`: drop `razorpay_rate_limit_hit` and `razorpay_rate_limits`.
3. `006`: drop `razorpay_sync_refunds`. Re-run **only** the `razorpay_record_refund` (004 §5) and
   `notify_online_payment_fn` (004 §7) blocks from `004`. Optionally drop the two ledger columns (export first).
4. `005`: re-run **only** the `expire_unconfirmed_orders` (001 §5) and `orders_guard_payment_columns_fn` (004 §3) blocks.
   Drop `razorpay_begin_checkout`, then the `razorpay_checkout_at` column.

Never re-run 001 or 004 whole as a rollback: they would also reset other functions to older versions.
