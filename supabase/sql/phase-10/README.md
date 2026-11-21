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
- The webhook is the source of truth. If the customer closes the tab after paying, the order still becomes paid.
- A customer who closes the payment window keeps a reserved order and can pay later from **My Orders → Pay now**.
  Unpaid orders are auto-cancelled after `unconfirmed_order_ttl_hours` (default 24) like any other unconfirmed
  order; **paid** orders are no longer auto-cancelled (see `001_razorpay_payments.sql` §5).
- Refunds stay manual: refund in the Razorpay Dashboard, then set the order to *refunded* in the admin panel
  (`admin_set_payment_status`). The admin order view shows the Razorpay payment id. Cases that need a refund are
  written to the order history with a note ending "refund it": a second payment on an already-paid order, or a
  payment that arrived after the order was cancelled.

## Setup, in this order

1. **Back up the database**, then apply `001_razorpay_payments.sql` in the SQL editor (it is idempotent).
   It needs Phases 2–9 already applied. Rollback steps are at the bottom of the file.
2. **Razorpay Dashboard (Test Mode)** → Account & Settings → API Keys → generate a `rzp_test_` key pair.
   Payment capture: leave **automatic capture** on (the verify function also captures `authorized` payments if it is off).
3. **Set the Edge Function secrets** (names in `supabase/functions/razorpay-webhook/.env.example`):
   ```sh
   supabase secrets set RAZORPAY_KEY_ID=rzp_test_... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=<a long random string>
   ```
4. **Deploy the functions:**
   ```sh
   supabase functions deploy razorpay-create-order
   supabase functions deploy razorpay-verify-payment
   supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
   `--no-verify-jwt` is required for the webhook only: Razorpay authenticates with its signature, not a Supabase JWT.
5. **Register the webhook (after step 4, never before).** Razorpay Dashboard → Webhooks → Add:
   URL `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, secret = the same
   `RAZORPAY_WEBHOOK_SECRET`, events: **payment.captured, order.paid, payment.failed**. Razorpay disables a
   webhook that keeps failing for ~24h, so it must be live first.
6. **Deploy the site** (the `vercel.json` CSP now allows `checkout.razorpay.com` and `api.razorpay.com`).
7. **Test-mode run:** place an order with Pay Online and pay with a Razorpay test card or `success@razorpay` UPI.
   You'll know it worked when the order shows *Paid online* in My Orders, the admin view shows `razorpay · paid`
   with a `pay_...` id, and Razorpay Dashboard → Webhooks shows a 200 delivery. Also try closing the window,
   then paying from My Orders.
8. **Go live:** complete Razorpay KYC/activation, generate **live** keys, `supabase secrets set` the live
   `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`, create a **new** webhook in Live Mode (live and test webhooks are
   separate) and set its secret. Redeploying the functions is not needed; secrets are read per request.
