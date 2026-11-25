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
- Refunds stay manual: refund in the Razorpay Dashboard, then set the order to *refunded* in the admin panel
  (`admin_set_payment_status`). The admin order view shows the Razorpay payment id. Cases that need a refund are
  written to the order history with a note ending "refund it": a second payment on an already-paid order, or a
  payment that arrived after the order was cancelled.

## Running without the webhook (current stage)

Only `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are configured. That is enough for checkout:

| Situation | What happens (API key only, server-side) |
|---|---|
| Customer pays | `razorpay-verify-payment` checks the checkout signature with the key secret, **fetches the payment from Razorpay**, captures it if only authorized, and `razorpay_mark_paid` re-checks the amount against the order total. Only then is the order *paid*. |
| Delayed payment (bank still processing) | Verify answers *pending*. The browser asks `razorpay-payment-status` again after 2, 4 and 8 s; it asks Razorpay (`GET /orders/:id/payments`) and records the payment once captured. My Orders re-checks recent unpaid online orders when it loads. `razorpay-reconcile` (every 10 min, once scheduled) catches anything left. |
| Failed payment | Razorpay keeps its window open for a retry. If every attempt failed, a status check / reconcile marks the payment *failed*; the customer can retry from **My Orders → Pay now** (the same Razorpay order is reused). A failed attempt never overrides *paid*. |
| Abandoned checkout | Nothing changes; the order stays *pending* with a "Pay now" button and is auto-cancelled after `unconfirmed_order_ttl_hours` (24 h). Money that still arrives later is recorded as paid with a "refund it" note and a store email (002). |
| Retry after a delayed payment | `razorpay-create-order` first asks Razorpay whether the existing Razorpay order was already paid; if so it records it and refuses to open checkout again, so a customer is never charged twice. |

**Needs `RAZORPAY_WEBHOOK_SECRET` (currently disabled):**
- `razorpay-webhook` (instant push of `payment.captured`, `order.paid`, `payment.failed`). Until its own secret is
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

## Setup, in this order

1. **Back up the database**, then apply `001_razorpay_payments.sql` in the SQL editor (it is idempotent).
   It needs Phases 2–9 already applied. Rollback steps are at the bottom of the file.
2. **Razorpay Dashboard (Test Mode)** → Account & Settings → API Keys → generate a `rzp_test_` key pair.
   Payment capture: leave **automatic capture** on (the verify function also captures `authorized` payments if it is off).
3. **Set the Edge Function secrets** (names in `supabase/functions/razorpay-webhook/.env.example`) in the
   Supabase Dashboard (Edge Functions -> Secrets) or from your own terminal. Never paste them into a chat,
   a file in this repository or a commit. `RAZORPAY_MODE` can stay unset (test).
   ```sh
   supabase secrets set RAZORPAY_KEY_ID=rzp_test_... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=<a long random string>
   ```
4. **Deploy the functions:**
   > **Do NOT deploy `send-notifications` from this branch on its own.** The live function comes from the
   > `email-automation` branch (EMAIL_MODE test-mode redirect, welcome email, delivery tracking); this branch
   > predates it, and deploying it would remove the test-mode safety. Deploy `send-notifications` only from a
   > branch that contains **both** `email-automation` and this change (the payment templates in `templates.ts`).
   ```sh
   supabase functions deploy razorpay-payment-status
   supabase functions deploy razorpay-reconcile --no-verify-jwt
   supabase functions deploy razorpay-create-order
   supabase functions deploy razorpay-verify-payment
   supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
   `--no-verify-jwt` is required for the webhook only: Razorpay authenticates with its signature, not a
   Supabase JWT. create-order and verify-payment keep JWT verification on.
   Then apply **`002_payment_safeguards.sql`**, but only after a `send-notifications` that knows the payment
   templates is live (see the note above); an older function marks the new payment emails as failed.
   Then (optional but recommended while there is no webhook) apply `003_reconcile_schedule.sql` with your
   project ref filled in locally: it runs `razorpay-reconcile` every 10 minutes.
5. **LATER - only once `RAZORPAY_WEBHOOK_SECRET` is set. Register the webhook (after step 4, never before).** Razorpay Dashboard → Webhooks → Add:
   URL `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, secret = the same
   `RAZORPAY_WEBHOOK_SECRET`, events: **payment.captured, order.paid, payment.failed**. Razorpay disables a
   webhook that keeps failing for ~24h, so it must be live first.
6. **Deploy the site** (the `vercel.json` CSP now allows `checkout.razorpay.com` and `api.razorpay.com`).
7. **Test-mode run:** place an order with Pay Online and pay with a Razorpay test card or `success@razorpay` UPI.
   You'll know it worked when the order shows *Paid online* in My Orders, the admin view shows `razorpay · paid`
   with a `pay_...` id, and Razorpay Dashboard → Webhooks shows a 200 delivery. Also try closing the window,
   then paying from My Orders.
8. **Go live:** complete Razorpay KYC/activation, generate **live** keys, `supabase secrets set` the live
   `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` **and `RAZORPAY_MODE=live`** (a live key is refused without it), create a **new** webhook in Live Mode (live and test webhooks are
   separate) and set its secret. Redeploying the functions is not needed; secrets are read per request.
