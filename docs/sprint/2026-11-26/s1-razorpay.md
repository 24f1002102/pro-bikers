# S1: Razorpay and payments (Sonnet)

Worktree `C:/Users/HP/Desktop/pro-bikers-sprint/s1-razorpay`, branch `sprint/s1-razorpay`, base `15bc418`.
Read first: `docs/sprint/2026-11-26/README.md` (rules, ownership §6–§9), `docs/deployment/RAZORPAY_FINAL_DEPLOYMENT_AUDIT.md`,
`supabase/sql/phase-10/README.md`, `supabase/functions/_shared/razorpay.ts`.

Goal: make online payment correct for go-live, so that no customer is charged for an order that can't be fulfilled and every refund
is reflected in the order. **Test-mode logic only.** There are no keys in this environment, and no Razorpay API calls may be made (mock `fetch`).

## Tasks (in order)
1. **R-M1: late payment after expiry.**
   - (a) `handleCreateOrder` refuses with `order_expiring` when the order is older than `unconfirmed_order_ttl_hours` minus 30 min.
   - (b) `src/lib/razorpay.ts` passes Razorpay checkout `timeout` (900 s) and handles the timeout dismissal.
   - (c) A new `supabase/sql/phase-10/005_late_payment_guard.sql`: `expire_unconfirmed_orders` skips a `razorpay` order with an
     attached Razorpay order touched in the last 30 min, or another safe rule. Justify the rule in the file header.
2. **R-M2: refunds outside the app.**
   - When Razorpay reports `refunded` or `partially_refunded`, fetch `GET /payments/:id/refunds` and ledger each `rfnd_` idempotently.
   - Decide "fully refunded" from the **sum** of refunds.
   - Handle the `refund.processed` / `refund.failed` webhook events.
   - Reconcile should also pick these up.
   - Any SQL change goes in `phase-10/006_*.sql`.
   - The customer "refund issued" email must fire exactly once.
3. **R-WH: webhook.**
   - Re-verify raw-body HMAC, replay/duplicate handling and the event coverage list.
   - Write the owner's setup steps (secret, events to subscribe, test-mode verification) in `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`.
4. **R-L4: runtime tests.** Make the `index.ts` handlers testable (thin entry + exported handler) and unit-test the RPC names,
   parameters, auth and admin checks with a mocked Supabase client.
5. **R-L6:**
   - Hide "Pay now" in `UserDashboard.tsx` when `online_payments_status` is off.
   - Add a light per-user rate limit or cooldown to `razorpay-payment-status`.
6. **OD-2: test-mode credential check (owner-run).** The sprint ends in **TEST MODE**. Write an owner-run, read-only local procedure
   `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md`, plus a script if one is useful (the script lives under `docs/deployment/` or `supabase/functions/_shared/`, not `scripts/`). It must:
   - prove that the deployed key is `rzp_test_` **without printing, logging or storing any key value**, for example by an authenticated
     status probe that returns only a mode or "ok" result;
   - make no orders, payments, refunds or secret changes.

   **You never run it, and no session runs it.** Keep the server-side refusal of live keys unless `RAZORPAY_MODE=live`. Do not
   add or document any step that switches to live mode.
7. **R-L1:** fix the apply order in `phase-10/README.md`, and add a final "apply 005/006" section with rollback.

## Constraints specific to S1
- `phase-10/001–004` are **live and immutable**. Changes go in new files only, each with Requires/ROLLBACK/data-impact sections,
  idempotent, and proven in PGlite on the full live chain (copy the apply list from `phase10Hardening.test.ts`), applied twice.
- Function ownership: README §7. Payment **email templates are S2-owned** (`send-notifications/templates.ts`). If you need a
  new or changed template, file a REQUEST with the exact event name and payload keys. Don't edit it.
- `tests/e2e/lib/harness.mjs` is S3-owned. Request changes, don't edit it.
- `src/lib/supabase.ts` types are S2-owned. Request type additions.
- Never mark an order paid in the browser. The amount always comes from the database. A failed attempt must never overwrite `paid`.

## Done means
- vitest all green (count ≥ 921 plus your new tests), tsc pass, eslint 0 errors and no new warnings, build pass.
- `node tests/e2e/razorpay-checkout.e2e.mjs` and `razorpay-admin.e2e.mjs` pass, with 390 and 1440 evidence. Env:
  `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key`.
- Handoff appended to `docs/sprint/2026-11-26/handoffs/s1-razorpay.md`: commits, test output, SQL apply order and rollback,
  Edge Functions to redeploy (owner), and remaining go-live risks. Then stop.
