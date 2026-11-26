# Razorpay webhook: owner setup (TEST MODE)

Sprint 2026-11-26, item R-WH. **Owner only.** No agent sets secrets, registers webhooks or calls Razorpay. This
document covers **Test Mode only** (owner decision OD-2). It contains no step that switches to live mode.

Checkout already works without the webhook: `razorpay-verify-payment`, `razorpay-payment-status` and the scheduled
`razorpay-reconcile` confirm payments server-side with the API key. The webhook adds two things:

- **Instant confirmation** when the customer never returns to the site.
- **Refunds made in the Razorpay Dashboard** reach the order within seconds (`refund.processed` / `refund.failed`).
  Without the webhook, a Dashboard refund is picked up by reconcile only for orders paid in the last 48 h or marked
  "Refund due" within 60 days, or when an admin clicks **Refund via Razorpay** (see "Coverage without the webhook").

## 1. Prerequisites (check every box before touching the Razorpay Dashboard)

- [ ] SQL applied in order: `phase-10/001`, `002`, `004` (live already), then **`005`, `006`, `007`**
      (see `supabase/sql/phase-10/README.md`, "Sprint 2026-11-26").
- [ ] `razorpay-webhook` deployed from the integrated sprint branch **with `--no-verify-jwt`**:
      `supabase functions deploy razorpay-webhook --no-verify-jwt`
      Without that flag the Supabase gateway answers 401 and Razorpay disables the webhook after ~24 h of failures.
- [ ] The Razorpay Dashboard is switched to **Test Mode** (toggle at the top). Test-mode and live-mode webhooks are
      separate. Only create the Test Mode one.

## 2. Create the webhook secret (your own machine, never in a chat, file or commit)

The webhook secret is a **new random value**. It must **not** be the API key secret: the function refuses to run
(`503 webhook_disabled`) if the two are equal.

Generate it in your own terminal, for example `openssl rand -hex 32`, and keep it only in your password manager.

Set it as an Edge Function secret, preferably in the Supabase Dashboard (Project → Edge Functions → Secrets → Add
`RAZORPAY_WEBHOOK_SECRET`). This keeps it out of your shell history. If you use the CLI, clear the history line
afterwards.

**Check that the function is armed (no Razorpay involved).** Send an unsigned request:

```sh
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<project-ref>.supabase.co/functions/v1/razorpay-webhook -d '{}'
```

| Answer | Meaning |
|---|---|
| `400` | Armed: the secret is set and the unsigned body was rejected (`invalid_signature`). Continue. |
| `503` | The secret is missing, or it equals `RAZORPAY_KEY_SECRET`. Fix it and check again. |
| `401` | Deployed without `--no-verify-jwt`. Redeploy with the flag. |

## 3. Register the webhook in the Razorpay Dashboard (Test Mode)

Razorpay Dashboard (Test Mode) → **Account & Settings → Webhooks → Add New Webhook**:

| Field | Value |
|---|---|
| Webhook URL | `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook` |
| Secret | the value from step 2, exactly |
| Alert email | the store's operations inbox |
| Active events | **`payment.captured`**, **`order.paid`**, **`payment.failed`**, **`refund.processed`**, **`refund.failed`** |

Tick exactly these five events. They are `HANDLED_WEBHOOK_EVENTS` in `supabase/functions/_shared/razorpay.ts`, and a
unit test pins the list. Other events are acknowledged (2xx) and ignored, so ticking more is harmless but pointless.
`refund.created` is also accepted (recorded as a pending refund) but is not needed.

## 4. Verify in Test Mode (testers or admins only, `online_payments = 'test'`)

| # | Do | Expect |
|---|---|---|
| 1 | Pay a test order (test card or `success@razorpay`) and **close the tab right after paying** | Within seconds My Orders shows *Paid online*. The Razorpay Dashboard → Webhooks → the webhook → delivery log shows `200` for `payment.captured` and `order.paid`. `SELECT event_id, event_type, received_at FROM razorpay_webhook_events ORDER BY received_at DESC LIMIT 5;` shows them. |
| 2 | Fail a payment (`failure@razorpay`), then close the window | `payment.failed` → `200`. The order's payment becomes *failed* only if no other attempt succeeded. |
| 3 | Cancel a paid test order, then **refund it in the Razorpay Dashboard** (full amount) | `refund.processed` → `200`. The order becomes *Refunded*, "Refund due" disappears, a `razorpay_refunds` row has `source = 'razorpay'`, and the customer "refund issued" email is queued **once** (redirected by `EMAIL_MODE=test`). |
| 4 | Refund **part** of another paid, cancelled test order in the Dashboard, then click **Refund via Razorpay** in Admin › Orders | After the Dashboard refund the order stays *Paid* (history: "partial refund … refunded X of Y paise"). The admin refund then refunds **only the remainder**, and the order becomes *Refunded* (the sum of the refunds covers the total). |
| 5 | In the webhook's delivery log, **resend** one delivered event | `200` again. Nothing changes (all handlers are idempotent) and no email is sent twice. |

## 5. How the handler behaves (reviewed 2026-11-26)

| Topic | Behaviour |
|---|---|
| Signature | HMAC-SHA256 of the **raw request body** with `RAZORPAY_WEBHOOK_SECRET`, compared in constant time. The body is parsed only after it verifies. A re-serialised body does not verify (unit test). |
| Missing secret | `503 webhook_disabled` before the body is read. Verification is never skipped or weakened. |
| Body size | Bodies over 512 KB get `413` before the HMAC is computed. Real events are a few KB. |
| Duplicates and redeliveries | Every handler is idempotent. `razorpay_mark_paid` returns `already_paid`. `razorpay_mark_failed` only moves `pending → failed`. `razorpay_sync_refunds` is keyed on the `rfnd_` id. The event is logged in `razorpay_webhook_events` (keyed on `x-razorpay-event-id`, otherwise `<event>:<entity id>`). |
| Replay | Razorpay signatures carry no timestamp, so a captured genuine event could be replayed. This is harmless: every transition is idempotent and monotonic. *paid* is never downgraded by a failed attempt. A refund status never moves back from processed/failed. A replayed `refund.failed` can only re-assert the same failed state. |
| Out-of-order delivery | `payment.failed` after `payment.captured` leaves the order *paid*. A late `refund.created` (pending) after `refund.processed` changes nothing. |
| Errors | A database error answers `500` so Razorpay retries (for up to ~24 h). Anything retrying cannot fix answers `2xx` so the webhook is never disabled: an unknown order, an unhandled event, an amount mismatch, or a malformed refund. |
| Amount | Never trusted from the browser. A captured amount that differs from the order total is recorded for a refund and the order is **not** marked paid. |
| Refund total | The order becomes *refunded* when the **sum** of its own payment's non-failed refunds covers the order total. A refund that later fails moves it back to *paid* with a "refund it" note and one store email. |

## 6. Coverage without the webhook (until step 3 is done)

| Situation | Picked up by |
|---|---|
| Payment confirmed | verify (browser), payment-status (browser polls), reconcile (every 10 min, last 7 days) |
| Dashboard refund of an order **paid in the last 48 h** | reconcile |
| Dashboard refund of a **cancelled/returned** ("Refund due") order paid in the last 60 days | reconcile |
| Dashboard refund of any other order (e.g. delivered, paid > 48 h ago) | only when an admin clicks **Refund via Razorpay** on it (synced, nothing is refunded twice). **Enable the webhook to cover this.** |

Until the webhook is on, refund through **Admin › Orders › Refund via Razorpay** rather than the Razorpay Dashboard.

## 7. Turning it off

Deactivate the webhook in the Razorpay Dashboard first, then remove `RAZORPAY_WEBHOOK_SECRET` (the function then
answers `503`). Reconcile keeps confirming payments without it.
