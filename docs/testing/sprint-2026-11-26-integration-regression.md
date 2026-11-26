# Sprint 2026-11-26: integration regression (S3)

- **Code under test:** `sprint/integration` = **`53465fc`** (code identical to `9e8ba9d`; the last commit is docs only). It contains S1 + S2 + S3, including S1's U1–U4.
- **Where:** read-only from `C:/Users/HP/Desktop/pro-bikers-sprint/integration`, port 8293, 2026-11-26 19:49–21:09. S1 and S2 were stopped, so the machine was used by this run only.
- **Env:** `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8293 E2E_CHROME_PIPE=1`.
  **Pipe mode**, per ORCH's rule: my verification run of route-sweep in pipe mode on `46e5de2` reached 74/74. No live Supabase, Resend or Razorpay contact.
- **Method:** all 21 `tests/e2e/*.e2e.mjs` suites, one at a time; a failing suite was re-run once. Before each suite the runner verified that nothing was listening on 8293, and the
  server the first suite started was confirmed to be the **integration** worktree's vite (see §4 for why).

## Result: 20 / 21 suites pass. 1 fails on a stale TEST expectation (not an app regression), fixed on the S3 branch

| # | Suite | Result | Passed / failed | Re-run? | Notes |
|---|---|---|---|---|---|
| 1 | accounting-export | PASS | 14 / 0 | no | |
| 2 | admin-orders-layout | PASS | 24 / 0 | no | |
| 3 | asset-loading | PASS | 32 / 0 | no | |
| 4 | brand-gallery | PASS | 22 / 0 | no | S3 suite (new) |
| 5 | checkout | **FAIL** | 17 / 1 | yes: 17 / 1 again (deterministic) | "The retry reuses the same idempotency key". Stale expectation, see §2. COD checkout itself passes (17 checks) |
| 6 | community | PASS | 13 / 0 | no | |
| 7 | delivery | PASS | 19 / 0 | no | |
| 8 | email-outbox-flows | PASS | 22 / 0 | no | |
| 9 | inventory-admin | PASS | 13 / 0 | no | |
| 10 | notifications-admin | PASS | 35 / 0 | no | |
| 11 | order-lifecycle | PASS | 9 / 0 | no | |
| 12 | razorpay-admin | PASS | 40 / 0 | no | includes refunds |
| 13 | razorpay-checkout | PASS | 56 / 0 | no | R-L6 and U1–U4, see §3 |
| 14 | responsive-a11y | PASS | 26 / 0 | no | S3 suite (new) |
| 15 | route-splitting | PASS | 22 / 0 | no | |
| 16 | route-sweep | PASS | 74 / 0 | no | 0 `NOTE` lines (the admin retry from `46e5de2` was not needed) |
| 17 | search-and-filters | PASS | 107 / 0 (+2 KNOWN D01/D02) | no | only the accepted catalogue-data items |
| 18 | security-fixes | PASS | 19 / 0 | no | |
| 19 | service-lifecycle | PASS | 14 / 0 | no | |
| 20 | storefront-hygiene | PASS | 19 / 0 | no | |
| 21 | unpublished-visibility | PASS | 18 / 0 | no | |

Totals (final runs): **615 checks passed, 1 failed** (the stale assertion), plus 2 accepted KNOWN items.
**`BROWSER-CRASH` lines: none** in any of the 22 runs (pipe mode, unloaded machine).

## 2. The checkout failure: a stale test expectation, not an app defect

- The suite's fake `create_order` answers the first submit with `price_changed` and SQLSTATE `P0001`. S1's U3 (`src/lib/cart.ts`
  `checkoutAttemptKey` / `isDefinitiveRpcRejection`, used in `CheckoutModal.tsx`) treats a SQLSTATE refusal as **definitive** (no order was created),
  clears the stored attempt, and therefore sends a **new** idempotency key on the retry. A lost response or 5xx **keeps** the key.
- This is S1's intended design. Their unit test `src/test/razorpay/checkoutModalPayment.test.tsx:127` reads "a definitive refusal (SQLSTATE) drops the
  attempt, so the next submit uses a new key". S1's handoff says they did not run `checkout.e2e`. The old assertion ("the retry reuses the same key")
  predates U3. The behaviour is also safe: a refused attempt created no order, so a new key cannot double-order.
- **Fix (S3-owned file, on `sprint/s3-frontend-qa`):** `tests/e2e/checkout.e2e.mjs` now asserts that after a definitive `price_changed` the retry starts a new
  attempt (two distinct UUID keys), and that the stored attempt (`pb_checkout_attempt_v1`) is cleared after success. The lost-response path (same key)
  stays covered by razorpay-checkout U3.
- **Verified against the integration code:** I ran the updated suite from my worktree against the integration worktree's vite on 8293 (server
  command line confirmed as `...\integration\node_modules\...\vite.js`). Result: **19 passed, 0 failed**. The keys were `89c5a78e-… / ce52753d-…` and the attempt was `null` after success.

## 3. Explicit confirmations requested by ORCH

| Item | Evidence (razorpay-checkout unless noted) | Result |
|---|---|---|
| **R-L6**: no "Pay now" while online payments are off | `[390px]` and `[1440px] Online payments OFF: My Orders shows the order but no 'Pay now'`; `… no payment function called, no page errors` | **PASS** |
| Checkout with online payments off: COD only | `Online payments OFF: 'Pay Online' is not offered`; `… the button places a COD order (Place Order · ₹3,795)`; `… no payment function was called` | **PASS** |
| **U1**: status check failure | `[390px] U1: a failing status check shows the 'temporarily unavailable' note, COD only`; `U1: no page errors` | **PASS** |
| **U2**: Pay-now in-flight guard | `U2: two 'Pay now' clicks in one task make exactly one razorpay-create-order call (calls=1)` | **PASS** |
| **U3**: idempotency key survives a refresh | `[390px]` and **`[1440px]`** `U3: response lost -> refresh -> resubmit sends the SAME idempotency key` (1440: `b528a3b3-… / b528a3b3-…`); `U3: the attempt is forgotten after the order is confirmed (null)`; `U3 control: a changed cart after the refresh sends a NEW key` | **PASS** |
| **U4**: payment result accessibility | `[390px]` and `[1440px] U4: the timeout result is a live region (role=status, aria-live=polite)`; `U4: focus moves to the 'Payment not completed' heading` | **PASS** |
| Checkout COD (general) | checkout: 17 of 18 pass, including variant-safe cart, persistence, server-validated `create_order` with no price fields, price_changed shown and retried, success shows the server order number | **PASS** (except the stale key assertion, §2) |
| razorpay-admin refunds | razorpay-admin 40/40 | **PASS** |
| Notifications / email outbox | notifications-admin 35/35, email-outbox-flows 22/22 | **PASS** |
| Unpublished products in recommendations | unpublished-visibility 18/18, brand-gallery 22/22 | **PASS** |

## 4. Harness note (S3, logged post-sprint by ORCH)

Before this run I found **my own S3-worktree vite orphaned on 8293** (started 17:50, it survived the harness's `taskkill /T` of its cmd shell). `ensureServer()` reuses whatever
listens on its port, so the regression would have silently tested `sprint/s3-frontend-qa` instead of `53465fc`. I killed it (my process). Proposed fix:
`ensureServer` should verify that a reused server belongs to its own worktree, or the harness should stop the server by port.

## 5. Integration worktree hygiene

Nothing was committed or edited in the integration worktree. The suites rewrote these **tracked** files, which I restored with `git checkout --` (and only these):
`docs/testing/admin-orders-layout/orders-{390,768,1024,1440}.png`, `docs/testing/asset-delivery/{home,shop}-{390,1440}.png`,
`docs/testing/brand-gallery/{empty,error,trek}-{390,1440}.png`, `docs/testing/responsive-a11y/bike-page-{320,390,1440}.png`,
`docs/testing/search-and-filter-test-results.json` (18 files). Afterwards `git status --short` was **empty** at `53465fc`, and port 8293 was free.
Gitignored temp output (`tests/e2e/lib/tmp/`, `node_modules/.vite`) was left as is.
