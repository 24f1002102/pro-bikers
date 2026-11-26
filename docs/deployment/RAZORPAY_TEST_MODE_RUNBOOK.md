# Razorpay test-mode runbook (owner)

Requested in ORCH review 1, 2026-11-26. This is a step-by-step **Test Mode** run that checks the payment deployment
without guessing. Each step lists the expected **UI** state and the expected **database** state as **read-only
SELECTs**. **Owner only.** No agent runs it.

- Test Mode only (OD-2). No real money moves: Razorpay test keys, `online_payments = 'test'`, `EMAIL_MODE=test` (every
  email goes to the test recipient). There is no live-mode step in this document.
- Every SQL statement here is a `SELECT`, except the clearly marked **setting toggles** in B4 and B5. Those use the same
  admin setting the README already documents, and you restore them at the end of the step.
- **Part A** checks what is live today (the 2026-11-25 deployment: `phase-10/001–004`, the functions from
  `integration/razorpay-email`). **Part B** checks the sprint fixes, and only applies after `005`/`006`/`007` are applied
  and the functions are redeployed (`supabase/sql/phase-10/README.md`, "Sprint 2026-11-26").

## 0. Before you start

**Test payment methods (Razorpay Test Mode).** If one of these is declined, check Razorpay's current "Test card details"
documentation; Razorpay occasionally changes its test numbers.

| Method | Use | Result |
|---|---|---|
| Card (Visa) | `4111 1111 1111 1111`, any future expiry, any CVV, any name; on the mock bank page choose **Success** | captured |
| Card (Mastercard) | `5267 3181 8797 5449`, any future expiry, any CVV | captured |
| UPI (collect) | VPA `success@razorpay` | captured |
| UPI (collect) | VPA `failure@razorpay` | failed |
| Netbanking | any bank, then **Success** or **Failure** on the mock page | captured / failed |

**Who:** a tester account (`payment_testers`) or an admin, signed in. A second, ordinary customer account for A1.

**Read-only pre-checks:**

```sql
SELECT key, value FROM app_settings WHERE key IN ('online_payments', 'unconfirmed_order_ttl_hours');
-- expect online_payments = 'test'
SELECT u.email FROM payment_testers t JOIN auth.users u ON u.id = t.user_id;          -- your tester(s)
SELECT jobname, schedule, active FROM cron.job WHERE jobname IN ('razorpay-reconcile', 'send-notifications');
-- expect both active; razorpay-reconcile every 10 min (only if 003 was applied)
```

Optional, and recommended once: confirm the deployed key is a test key with `RAZORPAY_TEST_KEY_CHECK.md` (needs the
sprint `razorpay-reconcile`).

**Queries used below.** Replace `:order` with the order number shown in the UI, e.g. `'PB-261126-00012'`.

```sql
-- Q1 order
SELECT order_number, order_status, payment_method, payment_mode, payment_status,
       razorpay_order_id, razorpay_payment_id, paid_at, created_at
FROM orders WHERE order_number = :order;

-- Q2 payment / status history (newest last)
SELECT created_at, kind, from_value, to_value, actor_role, note
FROM order_status_history WHERE order_id = (SELECT id FROM orders WHERE order_number = :order) ORDER BY created_at;

-- Q3 refund ledger
SELECT refund_id, payment_id, amount_paise, status, requested_by IS NOT NULL AS by_admin, created_at
FROM razorpay_refunds WHERE order_id = (SELECT id FROM orders WHERE order_number = :order) ORDER BY created_at;
-- after 006 also: source ('app' | 'razorpay'), updated_at

-- Q4 emails for the order (all redirected by EMAIL_MODE=test)
SELECT created_at, event, audience, status, sent_mode, payload->>'refund_reason' AS refund_reason, dedupe_key
FROM notification_outbox WHERE subject_ref = (SELECT id FROM orders WHERE order_number = :order) ORDER BY created_at;

-- Q5 webhook deliveries (only once the webhook is enabled)
SELECT received_at, event_type, event_id FROM razorpay_webhook_events ORDER BY received_at DESC LIMIT 10;
```

In Q4, `status` moves `pending` → `sent` within about a minute (send-notifications cron). `sent_mode` should read `test`.

## Part A: today's live deployment (001–004)

### A1. A non-tester sees Cash on Delivery only
| Do | Expected UI | Expected DB |
|---|---|---|
| Sign in as an ordinary customer, add a product, open checkout | No **Pay Online** option. The button reads "Place Order" (COD) | None (no order unless you place one) |

### A2. Successful card payment
| Do | Expected UI | Expected DB |
|---|---|---|
| Tester: checkout → **Pay Online** (note "Test mode: no real money") → **Place Order & Pay** → Visa `4111…` → Success | "Payment received" with the order number. My Orders: **Paid online**. Admin › Orders: `razorpay · paid`, **Test payment** badge, `pay_…` id, "Mark Confirmed" enabled | **Q1**: `payment_status = 'paid'`, `payment_mode = 'test'`, `razorpay_order_id` and `razorpay_payment_id` set, `paid_at` set. **Q2**: one `payment pending→paid` row, note `razorpay verify: pay_…`. **Q4**: `payment_received` × 2 (customer + store), `order_placed` rows as usual |

### A3. Successful UPI payment
Same as A2 with UPI `success@razorpay`. The same expectations apply. If the UI says "Payment processing", wait. The
browser re-checks after 2, 4 and 8 s, and My Orders re-checks on load.

### A4. Failed payment, then a retry that succeeds
| Do | Expected UI | Expected DB |
|---|---|---|
| Tester: Pay Online → UPI `failure@razorpay` | Razorpay shows the failure and offers a retry in the same window | **Q1**: still `pending` (or `failed` once a status check / reconcile / webhook has seen it). Never `paid` |
| In the same window, pay with `success@razorpay` | "Payment received" | **Q1**: `paid`, `razorpay_payment_id` = the **successful** attempt. **Q2**: possibly `pending→failed`, then `failed→paid` (or `pending→paid`), one `→paid` row in total. A failed attempt never overwrites `paid` |

### A5. Close the window, pay later from My Orders
| Do | Expected UI | Expected DB |
|---|---|---|
| Tester: Pay Online, then close the Razorpay window (confirm the close) | "Payment not completed", order number shown, **Pay ₹… now** and "I'll pay later" | **Q1**: `payment_status = 'pending'`, `order_status = 'placed'`, `razorpay_order_id` set, no payment id |
| My Orders → **Pay now** → pay | "Payment received. Thank you!" toast, the button disappears | **Q1**: `paid`. The **same** `razorpay_order_id` as before (it is reused, never a second Razorpay order) |

### A6. Pay, then close the tab before the site confirms (browser never reports)
| Do | Expected UI | Expected DB |
|---|---|---|
| Tester: Pay Online → UPI `success@razorpay` → close the browser tab as soon as Razorpay says success | (tab gone) | Immediately: **Q1** may still be `pending` |
| Wait ≤ 10 min (reconcile), or sign in and open My Orders | My Orders: **Paid online** | **Q1**: `paid`. **Q2**: note `razorpay verify: pay_…` (reconcile records with source *verify*), or `razorpay webhook: …` if the webhook is on |

### A7. An unpaid online order cannot be fulfilled
| Do | Expected UI | Expected DB |
|---|---|---|
| Admin › Orders, on A5's order **before** paying (or any pending online order) | "Awaiting online payment" badge. **Mark Confirmed** disabled, with the reason on hover. **Cancel** available. No "Mark Payment" buttons on online orders | Unchanged |

### A8. Cancel a paid order and refund it through the app
| Do | Expected UI | Expected DB |
|---|---|---|
| Admin: on A2's order, **Refund via Razorpay** while the order is still active | Error toast "Cancel the order (or mark it returned) before refunding its payment." | **Q3**: no rows. **Q1**: still `paid` |
| Admin: cancel A2's order | **Refund due** badge, **Refund via Razorpay** button | **Q4**: one `payment_refund_required` (store, `refund_reason = paid_order_cancelled`) |
| Admin: **Refund via Razorpay** → **Issue Refund** | Toast "Refund rfnd_… issued through Razorpay (Rs …)". The badge changes to refunded | **Q1**: `payment_status = 'refunded'`. **Q3**: one row, `amount_paise` = total × 100, `by_admin = true`. **Q2**: `paid→refunded`, note `razorpay refund rfnd_… issued for pay_…`. **Q4**: exactly **one** `payment_refunded` (customer) |
| Razorpay Dashboard (Test Mode) → Payments → that payment | Status *refunded*, refund id matches Q3 | — |

**Today (before 006): do not refund in the Razorpay Dashboard.** Such a refund is not recorded and the order stays
"Refund due" (audit M-2). Part B fixes this.

## Part B: after 005/006/007 and the function redeploy

Read-only checks that the files are in:

```sql
SELECT proname FROM pg_proc WHERE proname IN ('razorpay_begin_checkout', 'razorpay_sync_refunds', 'razorpay_rate_limit_hit'); -- 3 rows
SELECT count(*) FROM information_schema.columns WHERE table_name = 'razorpay_refunds' AND column_name = 'source';          -- 1
```

Re-run A2, A4 and A5 once. Expected as in Part A, plus Q1 can now show `razorpay_checkout_at` (set each time checkout opens):

```sql
SELECT order_number, razorpay_checkout_at FROM orders WHERE order_number = :order;
```

### B1. Checkout window times out (R-M1)
| Do | Expected UI | Expected DB |
|---|---|---|
| Tester: Pay Online, then leave the Razorpay window open and untouched for 15 minutes | The window closes itself. "Payment not completed" now begins with **"The payment window timed out."** | **Q1**: `pending`, no payment id |

### B2. An order about to expire cannot be paid (R-M1). Optional; it takes 30+ minutes
| Do | Expected UI | Expected DB |
|---|---|---|
| **Setting toggle:** Admin settings `unconfirmed_order_ttl_hours = 1` (note the previous value from the pre-check). Tester places an online order and closes the window | "Payment not completed" | **Q1**: `pending` |
| After 31 minutes: My Orders → **Pay now** | Toast "This order is about to expire, so it can no longer be paid online. Please place a new order." The Razorpay window does **not** open | **Q1**: unchanged; `razorpay_checkout_at` unchanged |
| After 60+ minutes (the next expiry run) | My Orders: cancelled | **Q1**: `order_status = 'cancelled'`. **Q2**: `expired: not confirmed in time` |
| **Restore** the TTL to the previous value (normally 24) | — | `SELECT value FROM app_settings WHERE key = 'unconfirmed_order_ttl_hours';` = previous |

### B3. A full refund made in the Razorpay Dashboard is synced (R-M2)
| Do | Expected UI | Expected DB |
|---|---|---|
| Pay a new order (as A2) and cancel it (admin) | **Refund due** | **Q1** `paid`, `cancelled` |
| Razorpay Dashboard (Test Mode) → the payment → **Refund** → full amount | — | Immediately: **Q1** still `paid` (unless the webhook is on: then `refunded` within seconds) |
| Wait ≤ 10 min (reconcile) **or** click **Refund via Razorpay** in Admin › Orders | With the button: toast "Already refunded in Razorpay (Rs …). The refund has been recorded on this order." "Refund due" disappears | **Q1**: `refunded`. **Q3**: one row with `source = 'razorpay'`, `status = 'processed'`, `by_admin = false`. **Q2**: `paid→refunded`, note ends `[synced from Razorpay]`. **Q4**: exactly **one** `payment_refunded` (customer), even if both reconcile and the button ran |

### B4. A partial Dashboard refund, then the remainder through the app (R-M2)
| Do | Expected UI | Expected DB |
|---|---|---|
| Pay and cancel a new order. In the Razorpay Dashboard, refund **part** of it (e.g. ₹100) | — | — |
| Admin › Orders → **Refund via Razorpay** → **Issue Refund** | Toast "Refund rfnd_… issued through Razorpay (Rs <total − 100>)" | **Q3**: two rows, `source = 'razorpay'` (the ₹100) and `source = 'app'` (the rest). Their `amount_paise` add up to total × 100. **Q1**: `refunded`. **Q2**: a `razorpay partial refund … refunded 10000 of … paise` note, then `paid→refunded` with `(total refunded … of … paise)`. **Q4**: one `payment_refunded` |

### B5. "Pay now" hidden while online payments are off (R-L6)
| Do | Expected UI | Expected DB |
|---|---|---|
| **Setting toggle (kill switch):** `UPDATE app_settings SET value = 'off', updated_at = now() WHERE key = 'online_payments';` | Tester's My Orders: unpaid online orders show **no** "Pay now" (Cancel Order remains). Checkout offers Cash on Delivery only | — |
| **Restore:** `UPDATE app_settings SET value = 'test', updated_at = now() WHERE key = 'online_payments';` | "Pay now" is back | `SELECT value FROM app_settings WHERE key = 'online_payments';` = `test` |

### B6. Webhook (after `RAZORPAY_WEBHOOK_SETUP.md`)
Repeat A6 and B3. The order changes within seconds instead of ≤ 10 min. **Q5** shows `payment.captured` / `order.paid`
and `refund.processed`. In the Razorpay Dashboard, **resend** one delivery: **Q1**–**Q4** do not change, and no email is
duplicated.

## Results sheet

| Step | Pass/Fail | Order number | Notes |
|---|---|---|---|
| A1 | | | |
| A2 | | | |
| A3 | | | |
| A4 | | | |
| A5 | | | |
| A6 | | | |
| A7 | | | |
| A8 | | | |
| B1 | | | |
| B2 (optional) | | | |
| B3 | | | |
| B4 | | | |
| B5 | | | |
| B6 | | | |

**Cleanup:** cancel leftover unpaid test orders from Admin › Orders (unpaid ones also expire on their own). Test-mode
orders can never be paid with live keys (`payment_mode_mismatch`).

**If something does not match:**
- Note the order number and run Q1–Q4.
- Check the function logs for `razorpay-create-order`, `razorpay-verify-payment`, `razorpay-payment-status`,
  `razorpay-reconcile` and `razorpay-refund` (they carry error codes and Razorpay ids only, never keys).

These behaviours are also covered by automated tests: `src/test/sql/phase10PaymentScenarios.test.ts` runs ten of the
scenarios above end to end against a test database (PGlite).
