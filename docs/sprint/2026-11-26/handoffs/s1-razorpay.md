# S1 (Razorpay / payments) handoff, sprint 2026-11-26

Branch `sprint/s1-razorpay`, base `15bc418`. Worktree `C:/Users/HP/Desktop/pro-bikers-sprint/s1-razorpay`.
Nothing pushed, merged or deployed. No SQL run against any live database. No Razorpay call, no `.env` read, no secret
touched, no live transaction. The OD-2 key-check script was written but **not run**.

## 1. Result per brief item

| Item | Status | Fix (where) | Evidence |
|---|---|---|---|
| **R-M1** late payment after expiry | **Fixed** | (a) `razorpay_begin_checkout` (new, `005`) is called by `handleCreateOrder` on every checkout, first or retry, after the already-paid check. It refuses `order_expiring` once `now() >= created_at + live TTL - 30 min` (database clock, live `unconfirmed_order_ttl_hours`) and stamps `orders.razorpay_checkout_at`. (b) `payForOrder` passes Razorpay `timeout` (server value, default 900 s, clamped 60–900), reports `timed_out` for a timeout dismissal, and has a safety timer at timeout + 30 s. (c) `expire_unconfirmed_orders` v3 skips a `razorpay` order with an attached Razorpay order whose checkout opened < 30 min ago. The rule is justified in the `005` header: it never fires in the normal flow and is bounded to 30 min after the last allowed checkout. | `phase10LatePayment.test.ts` (PGlite, live chain, applied ×2); `sprintFixes.test.ts` "R-M1"; `razorpayClient.test.ts` "R-M1(b)"; e2e: timeout = 900 s, timeout screen at 390/1440, `order_expiring` message without opening checkout |
| **R-M2** refunds outside the app, partial refunds | **Fixed** | `razorpay_record_refund` v2 (`006`, same signature) decides "fully refunded" from the **sum** of the order's own payment's non-failed refunds, settles pending → processed/failed, and moves *refunded* back to *paid* with a "refund it" store email if a counted refund fails. `razorpay_sync_refunds` (new) records refunds reported by Razorpay. Sync paths: `handleRefund` (fetches `GET /payments/:id/refunds` when `amount_refunded > 0` or status `refunded`, syncs, then refunds only the remainder or answers `{status:'synced'}`); reconcile (`scanPaidOrder`, paid ≤ 48 h + "Refund due" ≤ 60 days); webhook `refund.processed` / `refund.failed`. Customer "refund issued" email: still only on paid → refunded, with dedupe key `payment_refunded:<order>:customer`, so it fires **exactly once** per order even across fail/re-issue and redeliveries. | `phase10RefundSync.test.ts` (8 cases: Dashboard full, partial + app remainder, two partials, pending → processed, late pending ignored, failed → revert + one store email + still one customer email, extra payment ledger-only, 004 behaviour unchanged, malformed/unknown harmless); `sprintFixes.test.ts` "R-M2"; `entry.test.ts` refund/reconcile/webhook wiring; admin e2e "R-M2" at 390/1440 |
| **R-WH** webhook | **Hardened, tested, documented** (owner enables) | Raw-body HMAC re-verified (constant time, re-serialised body rejected). Added a 512 KB body cap (413), refund events, a length-capped event-id fallback, and tolerance of non-object JSON. Replay and duplicates are harmless (all transitions idempotent and monotonic; analysis in the setup doc §5). Event list: `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed` (pinned by a unit test). | `edge.test.ts`, `sprintFixes.test.ts` "webhook", `entry.test.ts` "razorpay-webhook wiring"; `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md` |
| **R-L4** runtime tests for `index.ts` | **Fixed** | Each `razorpay-*/index.ts` is one `Deno.serve(makeXxxHandler(...))` line. The wiring (method/secret/JWT checks, `user_roles` admin lookup, every RPC name and parameter name, PostgREST filters) moved into the exported factories at the end of `_shared/razorpay.ts`, with the Supabase client and `fetch` injected. | `entry.test.ts` (26 tests, recording fake client + mocked fetch; asserts RPC names/params match the SQL, that no secret appears in logs or replies, and that Razorpay is never reached when it must not be) |
| **R-L6** Pay now when off; payment-status rate limit | **Fixed** | `canPayOrderOnline(order, available)` in `orderStatus.ts`. `UserDashboard` fetches `online_payments_status()` and fails closed. `razorpay_rate_limit_hit` (`007`): 20 Razorpay lookups / user / 5 min. Over the limit, the answer comes from the DB only. Fails **open** if `007` is missing. | `orderStatus.test.ts`, `sprintFixes.test.ts` "R-L6", `entry.test.ts`, `phase10LatePayment.test.ts` "007"; e2e: no Pay now while off at 390/1440 |
| **OD-2** test-key check | **Written, not run** | `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md` + `docs/deployment/razorpay-test-key-check.mjs`. The `razorpay-reconcile` probe authenticates with its own `x-probe-auth: <CRON_SECRET>` header, so a pre-probe deployment answers 401 instead of running reconcile. It never touches the DB. `config` makes no Razorpay call; `api` makes one read-only `GET /payments?count=1`. The reply holds only mode / `test`-`live` / ok / error codes. The live-key refusal is unchanged. No live-mode step was added (the README's old "Go live" step was replaced by an out-of-scope note). | `sprintFixes.test.ts` "OD-2", `entry.test.ts` probe tests (no key in reply, no DB client created, exactly one GET) |
| **R-L1** README apply order | **Fixed** | `phase-10/README.md`: `send-notifications` is deployed **before** `002`; 001 → 002 → 004 in one sitting; the 2026-11-25 rollout status is recorded; a new "apply 005/006/007" section covers pre-checks, verification queries, the function redeploy list and rollback. | file |

### Lifecycle audit (no defect found beyond the above)
- **Amount:** the amount always comes from `orders.total_amount` (create-order, verify `expectedPaise`, reconcile).
  `razorpay_mark_paid` re-checks it, and a mismatch is recorded, never marked paid.
- **Paid state:** a failed attempt never overwrites *paid* (`razorpay_mark_failed` only moves pending → failed). The
  browser never marks anything paid.
- **Signatures:** the checkout signature is HMAC(key_secret, `order|payment`); the webhook signature is HMAC(webhook_secret, raw body).
  Both are compared in constant time. The webhook is disabled when its secret equals the key secret.
- **Idempotency:** `razorpay_attach_order` (first writer wins), `mark_paid` (`already_paid` / `duplicate_payment` noted
  once per payment), `record_refund` / `sync_refunds` (keyed on `rfnd_`), outbox dedupe keys.
- **Failure handling:** verify / payment-status answer *pending*, never *failed*, on errors. The webhook returns 5xx only
  for retryable DB errors. Reconcile isolates per-order failures.

## 2. Commits (`git log --oneline 15bc418..sprint/s1-razorpay`)

```
99cd0a1 refactor(payments): keep the Edge Function wiring inside the S1-owned _shared/razorpay.ts
e862f07 docs(payments): phase-10 README - corrected apply order (L-1), apply/rollback for 005-007
c8995b1 docs(payments): webhook setup and owner-run test-key check (R-WH, OD-2)
317803c test(e2e): checkout timeout, Pay now hidden when off, order_expiring, synced Dashboard refund
8dcc866 feat(payments): checkout timeout, Pay now gated on online payments, synced refunds in admin (R-M1b, R-L6, R-M2)
cf6c95d refactor(payments): thin Edge Function entry points with runtime-tested wiring (R-L4)
9f3a214 feat(payments): refund sync, expiry guard, webhook refund events, status limiter (shared logic)
fdf0af5 feat(payments): SQL for late-payment guard, refund sync, status rate limit (R-M1, R-M2, R-L6)
```
plus the commit that adds this handoff file.

## 3. Files (all on the S1 list, README §6)

`supabase/sql/phase-10/005_late_payment_guard.sql`, `006_refund_sync.sql`, `007_status_rate_limit.sql`, `README.md`;
`supabase/functions/_shared/razorpay.ts`; `supabase/functions/razorpay-{create-order,verify-payment,payment-status,refund,reconcile,webhook}/index.ts`;
`src/lib/razorpay.ts`, `src/lib/orderStatus.ts`; `src/components/CheckoutModal.tsx`, `src/components/admin/OrdersManagement.tsx`,
`src/pages/UserDashboard.tsx`; `src/test/razorpay/{edge,reconcile,refund,razorpayClient}.test.ts` (updated),
`src/test/razorpay/{sprintFixes,entry}.test.ts` (new), `src/test/orderStatus.test.ts`,
`src/test/sql/phase10LatePayment.test.ts`, `phase10RefundSync.test.ts` (new); `tests/e2e/razorpay-checkout.e2e.mjs`,
`razorpay-admin.e2e.mjs`; `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md`, `RAZORPAY_TEST_KEY_CHECK.md`, `razorpay-test-key-check.mjs`.
This handoff file. (A transient `_shared/razorpay_entry.ts` was folded back into `_shared/razorpay.ts` to stay on the list.)

## 4. Test evidence (run in this worktree, Node 24, Windows)

All numbers are from code head `99cd0a1` (the handoff commit changes only this file).

| Check | Command | Result | Baseline (`15bc418`) |
|---|---|---|---|
| Unit + PGlite | `npx vitest run` | **71 files, 1011/1011 passed** | 67 files, 921 |
| Types | `npx tsc -p tsconfig.app.json --noEmit` | **pass** | pass |
| Lint | `npx eslint .` | **0 errors, 10 warnings** (delta 0 / 0) | 0 / 10 |
| Build | `npx vite build` | **pass** | pass |
| e2e checkout | `node tests/e2e/razorpay-checkout.e2e.mjs` | **43 passed, 0 failed** (30 existing + 13 new) | 30 |
| e2e admin | `node tests/e2e/razorpay-admin.e2e.mjs` | **40 passed, 0 failed** (32 existing + 8 new) | 32 |
| Secret scan | `src/test/security/noCommittedSecrets.test.ts` (in the vitest run) | pass | pass |

e2e env: `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8157`
(a private port, so another session's dev server is never reused).

**390 / 1440 evidence**, as e2e assertions plus screenshots in `tests/e2e/lib/tmp/` (not committed):
- `razorpay-timed-out-{390,1440}.png`: "The payment window timed out" plus a retry, no overflow.
- `razorpay-my-orders-off-{390,1440}.png`: order card without "Pay now".
- `razorpay-admin-refund-synced-{390,1440}.png`: after a synced Dashboard refund, "Refund due" is gone.

New S1 tests: `sprintFixes.test.ts` 39, `entry.test.ts` 26, `phase10LatePayment.test.ts` 11, `phase10RefundSync.test.ts` 8,
`razorpayClient.test.ts` +6, `orderStatus.test.ts` +2, plus updated existing cases.
The 2 now-wrong refusal cases in `refund.test.ts` (a payment already refunded in Razorpay → 409) were replaced by sync tests.

## 5. SQL apply order and rollback (owner only)

Full steps: `supabase/sql/phase-10/README.md` → "Sprint 2026-11-26: apply 005, 006, 007".

1. Back up. Pre-check the live `expire_unconfirmed_orders` (001 §5) and `razorpay_record_refund` (004 §5) definitions.
2. One sitting: **`005_late_payment_guard.sql` → `006_refund_sync.sql` → `007_status_rate_limit.sql`**. Each file is
   idempotent and service_role-only, and modifies no existing row.
3. Verify (read-only queries in the README section).
4. **Rollback** (reverse order; exact statements at the bottom of each file): first redeploy the six functions from
   `15bc418`, then 007 (drop function + table), 006 (drop `razorpay_sync_refunds`, re-run only the
   `razorpay_record_refund` and `notify_online_payment_fn` blocks of 004), 005 (re-run only the
   `expire_unconfirmed_orders` block of 001 and the `orders_guard_payment_columns_fn` block of 004, drop
   `razorpay_begin_checkout`, drop the column). Never re-run 001/004 whole.

## 6. Edge Functions to redeploy (owner, after the SQL, from the integrated branch)

| Function | Flag | Needs |
|---|---|---|
| `razorpay-create-order` | JWT on | 005 (**without it, checkout answers 502**: apply SQL first) |
| `razorpay-refund` | JWT on | 006 |
| `razorpay-reconcile` | `--no-verify-jwt` | 006 (also carries the OD-2 probe) |
| `razorpay-webhook` | `--no-verify-jwt` | 006 for refund events |
| `razorpay-payment-status` | JWT on | 007 (fails open without it) |
| `razorpay-verify-payment` | JWT on | none (wiring refactor) |

`send-notifications` does not need redeploying. Frontend: deploy from the integrated branch. The old frontend keeps
working against the new functions; it shows a generic message for `order_expiring` and has no 15-min `timeout`.

## 7. Owner actions

1. Apply 005 → 006 → 007, then redeploy the functions (above).
2. Optional, recommended before any wider test: run `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md` (read-only).
3. Enable the webhook per `docs/deployment/RAZORPAY_WEBHOOK_SETUP.md` (Test Mode, five events). Until then, refund via
   **Admin › Orders › Refund via Razorpay** rather than the Dashboard (see §8 risk 1).
4. Test-mode run: the README / audit §6 cases plus the new rows in `RAZORPAY_WEBHOOK_SETUP.md` §4 (Dashboard full and
   partial refund, redelivery).

## 8. Requests to other sessions (not edited by S1)

| To | File | Exact change | Why |
|---|---|---|---|
| **S2** | `src/test/sql/functionGrants.test.ts` | Append `["phase-10/005_late_payment_guard.sql", "phase-10/006_refund_sync.sql", "phase-10/007_status_rate_limit.sql"]` to `STACK` after the 002/004 entry. `CLIENT_CALLABLE` stays **unchanged** (the three new functions are service_role only). | Keeps the closed-by-default grant guard covering the new files. S1's own PGlite tests already assert anon/customer/admin get `permission denied` on all three. |
| **S2** | `supabase/functions/send-notifications/templates.ts` | In `REFUND_REASON_LABELS` add `refund_failed: "A refund failed - the customer has NOT been refunded; refund again"`. The event is `payment_refund_required` with payload keys unchanged (`refund_reason`, `razorpay_payment_id`, `payment_mode`, `note`). | Until then the store email shows the raw code `refund_failed` (still delivered, still clear). |
| **S2** (FYI, E-L2) | `admin_retry_notification` / `_notification_release_review` | No S1 change. New refund paths reuse the existing `payment_refunded` / `payment_refund_required` events. | Coordination only |
| **S3** (FYI) | — | No harness change was needed. The two Razorpay e2e files use only existing `rpcHandlers` / `functionHandlers` / `restHandlers`. Screenshots go to `tests/e2e/lib/tmp/` (not committed). | — |

## 9. Remaining go-live risks

1. **Webhook still disabled** (owner action). Without it, a Dashboard refund of an order that is neither paid in the
   last 48 h nor cancelled/returned within 60 days (e.g. a delivered order refunded later) reaches the order only when
   an admin clicks **Refund via Razorpay** on it.
2. **A bank-delayed capture beyond the 30-min grace** can still land on an expired order. This is unchanged and already
   safe: it is recorded on the cancelled order with "refund it", the store is emailed, reconcile watches cancelled orders
   for 7 days, and no oversell is possible. It should now be rare.
3. **A refund that fails after counting** (pending → failed) reverts the order to *paid* and emails the **store**. The
   customer has already had the one "refund issued" email and gets no correction (no template for it; S2 could add one).
4. **Partial refunds** leave the order *paid* (there is no `partially_refunded` status: the phase-02 CHECK allows 4 values).
   The running total is visible in order history and in `razorpay_refunds`. The accounting export shows `paid` until
   the total is covered.
5. The reconcile PostgREST `or` filter (`paid_at.gte."<ts>",order_status.in.(cancelled,returned)`) is unit-tested for
   shape only. The first live reconcile run after deploy should be checked in the function logs (`refund_syncs`,
   `errors: 0`).
6. Live mode is out of scope (OD-2). The server still refuses live keys unless `RAZORPAY_MODE=live`.

---

## Review 1 rework (ORCH `orch-review-1.md`, 2026-11-26)

### D-7 CORS: accepted-low, not changed (ORCH instruction)
`Access-Control-Allow-Origin: *` stays on the four browser-called functions (create-order, verify-payment,
payment-status, refund). Risk is low:
- every one of them requires a Supabase JWT bearer (an `Authorization` header a foreign page can't obtain);
- no cookies are used, so `*` grants no ambient credentials;
- the amount, ownership and admin role are decided server-side.

Restricting the origin today could break Vercel preview testing. Revisit with the preview-origin list (ORCH SW-8).

### Payment failures, cancellations and verification: coverage matrix
New file `src/test/sql/phase10PaymentScenarios.test.ts` (11 tests) runs each scenario **end to end** through the real
handlers in `_shared/razorpay.ts` against PGlite (live chain + 005–007). Only the Razorpay API is faked.

| # | Scenario | End-to-end (new) | Also covered by |
|---|---|---|---|
| 1 | Checkout dismissed by the user | ✔ order stays pending, checkout stamped | `razorpayClient.test.ts` "dismissed"; e2e dismiss at 390/1440 |
| 2 | payment.failed, then a retry that succeeds | ✔ failed → paid; a late failure never downgrades | `phase10.test.ts` "a retry can still succeed"; `reconcile.test.ts` |
| 3 | Tampered checkout signature | ✔ 400, Razorpay not even asked, nothing paid | `edge.test.ts`, `entry.test.ts` |
| 4 | payment_id of a different order | ✔ 400 `payment_order_mismatch`, both orders untouched | `edge.test.ts`; `refund.test.ts` |
| 5 | Amount mismatch | ✔ verify 409 + webhook recorded, store email once, not paid | `phase10Hardening.test.ts` M2 |
| 6 | Duplicate verify call | ✔ ×3, one history row, one `payment_received` pair | `phase10.test.ts` "exactly once" |
| 7 | Verify and webhook in either order | ✔ both orders, paid once | — (new) |
| 8 | Reconcile picks up a payment the browser never reported | ✔ paid with source verify; next run `already_paid` | `reconcile.test.ts` |
| 9 | Refund on a non-cancelled order refused | ✔ 409, nothing refunded or ledgered; after cancel it succeeds | `refund.test.ts` |
| 10 | Refund by a non-admin refused | ✔ 403 (customer) / 401 (signed out), Razorpay never called | `refund.test.ts`, `entry.test.ts` |

### Owner test-mode runbook
`docs/deployment/RAZORPAY_TEST_MODE_RUNBOOK.md`:
- test cards and UPI handles;
- Part A checks today's live deployment (001–004);
- Part B checks the sprint fixes (after 005–007);
- each step lists the expected UI and the expected DB state as read-only SELECTs (orders, history, `razorpay_refunds`,
  `notification_outbox`, webhook events);
- only two clearly marked, self-restoring setting toggles (kill switch, TTL);
- includes a results sheet.

### Evidence (rework commit `d50d924`, before any merge)
`npx vitest run` on the S1 suites (`src/test/razorpay`, the three `phase10*` S1 files, `src/test/security`): **13 files,
202/202 passed**. `tsc` pass. eslint clean on the new files. The full suite and e2e were last run on `99cd0a1`
(1011/1011, 43/40). The changes since are test and doc additions only.

### D-6: BLOCKED, waiting for the user's approval of the merge
ORCH announced `sprint/integration = e5f5895` and asked S1 to `git merge e5f5895`, then switch
`phase10LatePayment` / `phase10RefundSync` (and the new `phase10PaymentScenarios`) to S2's `createLiveDb()`. The merge
into `sprint/s1-razorpay` was **refused by this session's permission system**: the user's original instruction says
"do not merge", and a peer's request doesn't override that. Nothing was merged and no workaround was tried.

D-6 is ready to do as soon as the user allows the merge: replace each file's copied chain with `createLiveDb()` plus the
phase-10/005–007 files, then re-run everything.

---

## Review 2: adversarial reviews and U1–U4 (2026-11-26)

### Reviews delivered (read-only; scratchpad tests, no repo edits)
- **OD-1 guest-email fix (S2):** findings F1 (Medium: trust laundering via `claim_guest_orders` auto-claim), F2/F3
  (DoS through per-recipient limits, the global cap and subject suppression) and F4 (payment emails suppressed). After
  S2's fix (`77d6902`), F1–F4 were re-tested and **all fixed**. New Low finding **N1**: the cron expiry cancellation is
  now outside the guest limits, bounded only by the 10/h per-recipient throttle. N3/N4 are informational (IPv6 /64
  grouping; a genuine claimed order gets fixed content). Routed to S2 by ORCH.
- **Customer payment UI:** findings U1–U4 below. Passed: real double-clicks, refresh after success, back during
  Razorpay, and the `order_expiring` toast (visible, aria-live).

### U1–U4 (implemented; merged by ORCH into `sprint/integration` = `9e8ba9d`)
| # | Fix | Files |
|---|---|---|
| U3 (Low-Medium) | The `create_order` idempotency key is persisted in sessionStorage (`pb_checkout_attempt_v1`: key, cartHash, paymentMethod, createdAt) **before** the call. It is reused for 30 min while the fingerprint matches: cart lines + payment method + user id + last 10 phone digits, hashed with FNV, so the raw phone is not stored. It is cleared on success and on a definitive SQLSTATE refusal, and kept on network errors, timeouts and 5xx. Every storage access is guarded. **Replay is safe:** phase-09/004 P9-08 (kept in phase-10/001, including the `unique_violation` race path) returns the original order only for the same `auth.uid()` and normalised phone, otherwise `idempotency_conflict`. That's why the phone and account are in the fingerprint. | `src/lib/cart.ts`, `CheckoutModal.tsx` |
| U4 (a11y) | The payment-result and success screens are `role="status" aria-live="polite"`, and focus moves to their heading (`tabIndex=-1`) when the step or result changes | `CheckoutModal.tsx` |
| U1 | `getOnlinePaymentsStatus` flags `unavailable` on error, throw, a malformed reply or an 8 s timeout. Only then does checkout say "Online payment is temporarily unavailable. You can still order with Cash on Delivery." A deliberate `off` stays silent | `src/lib/razorpay.ts`, `CheckoutModal.tsx` |
| U2 | `useRef` in-flight guard in `handlePayNow` and an in-flight `Map<orderId, Promise>` in `payForOrder` | `UserDashboard.tsx`, `src/lib/razorpay.ts` |

Commits: `0ab380b` (fix + unit/component tests), `772c276` (e2e checks, per-scenario error reporting,
EBUSY-tolerant browser close).

### Evidence (honest status)
- vitest on the touched suites (`cart`, `src/test/razorpay/**` including the new `checkoutModalPayment.test.tsx`,
  `checkoutModal.guard`, `orderStatus`): **13 files, 280/280 passed**. tsc pass. eslint clean on every touched file.
- `razorpay-checkout.e2e.mjs`, **partial run** (killed by the OS memory reaper, not a test failure). Passing:
  - all 43 earlier checks;
  - U2 same-task double click → 1 call;
  - U4 live region + heading focus at **390 and 1440**;
  - U1 note at 390;
  - U3 at **390**: lost response → refresh → resubmit sends the **same** key; the attempt is cleared after success; a
    changed cart gets a **new** key.
- **Not run by S1:** U3 at **1440**, `razorpay-admin.e2e`, `checkout.e2e` and the full vitest. On ORCH's instruction
  these are covered by the single integration regression on `9e8ba9d` (S3: all e2e sequentially; ORCH: full vitest).
  S1 did not restart them.
- `src/test/sql/phase10*.test.ts` were not touched (ORCH's D-6 version lives on integration). No merge into this branch.
