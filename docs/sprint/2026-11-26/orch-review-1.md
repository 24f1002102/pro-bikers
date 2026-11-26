# ORCH review 1: S1 and S2 (S3 still running), 2026-11-26

Reviewer: ORCH (`pro-bikers-55`). Nothing was merged, cherry-picked, pushed or deployed, and no SQL was applied. Combined checks ran in a throwaway
detached tree (`git merge-tree` of `sprint/s1-razorpay` + `sprint/s2-backend`, on no branch). That tree was deleted afterwards.

## 1. Branches reviewed

| Session | Head | Commits since `15bc418` | Working tree | Files | Ownership |
|---|---|---|---|---|---|
| S1 Razorpay | `6cc673f` | 10 | clean (11 untracked e2e screenshots in `tests/e2e/lib/tmp/`) | 31 | all within S1's list ✔ |
| S2 Backend/DB/security/email | `1e5ec71` | 7 | clean | 37 | all within S2's list ✔ |
| S3 Frontend/QA | in progress (`5c2273d`+) | 7 so far | WIP | — | so far within S3's list ✔ |

- **File overlap** S1∩S2, S1∩S3, S2∩S3: **none**.
- **Text merge** S1+S2: **clean**, no conflicts.
- **SQL function overlap:** S1 (`phase-10/005–007`) and S2 (`phase-11/001–002`) redefine **disjoint** functions and touch disjoint tables/columns.
- **The one cross-dependency:** S1's `notify_online_payment_fn` (006) calls S2's rewritten `_notify_enqueue`. The signature
  `(text,text,text,uuid,jsonb,text) RETURNS void` is unchanged. Proven compatible below.

## 2. Completed fixes (verified in the code, not only the handoff)

**S1**
- **R-M1 late payment.**
  - `razorpay_begin_checkout` refuses `order_expiring` at TTL − 30 min (database clock) and stamps `razorpay_checkout_at`.
  - Checkout `timeout` is 900 s.
  - `expire_unconfirmed_orders` v3 skips an order whose checkout opened in the last 30 min. The two windows meet without overlapping.
  - Grants are unchanged (service_role only).
- **R-M2 refunds.**
  - "Fully refunded" is decided from the sum of refunds.
  - Refunds made in the Razorpay Dashboard are synced (refund call, reconcile, `refund.processed`/`refund.failed` webhook events).
  - The customer "refund issued" email is deduped per order.
- **R-WH webhook.** Raw-body HMAC in constant time, a 512 KB cap, idempotent handling. Setup guide written.
- **R-L4 wiring tests.** Edge entry points are one line each; the wiring is unit-tested with injected client and fetch (26 tests).
- **R-L6.** "Pay now" is gated on `online_payments_status` and fails closed. `razorpay-payment-status` is limited to 20 lookups per 5 min.
- **OD-2 key check.** `x-probe-auth` is compared with `CRON_SECRET` in constant time. The probe never touches the database, and its reply carries only mode and status. It was not run.
- **R-L1.** The README apply order is corrected.
- The frontend diff is small: 90 lines over 5 files.

**S2**
- **E-G1 relay (OD-1).**
  - `_notify_enqueue` treats a recipient as trusted only when it is the subject owner's **confirmed** account email.
  - Otherwise the payload is reduced to an allowlist of server- or admin-derived keys. Product and package names are re-read from catalogue tables. The email carries `content_policy:'fixed'`, and templates deny submitter fields by default.
  - Recipient checks: validation plus a block on role and disposable addresses.
  - Guest limits apply only to client requests: 3 per recipient per 24 h, 3 per phone per 24 h, 5 per source per hour, then the global 30/h.
  - Later emails about a suppressed booking or order are suppressed too.
  - Booking behaviour (`create_service_request`) is untouched, and the store copy is unchanged.
- **E-G1b/c.** Reply emails no longer echo the submitter's text. The store cap is counted per family.
- **E-L2.** Payment emails are treated as order emails. Retry refuses stale rows (> 72 h, or the order or payment has moved on).
- **S-DR.** A read-only preflight plus expected md5s generated in PGlite, and a diff tool.
- **S-L5.** 17 scripts read the key from env, and a guard fails on JWT-shaped literals.
- **Security sweep.** No SECURITY DEFINER function is missing `search_path`. RLS is on every table. `product-images` writes are admin-only. The grant allowlist is unchanged.
- **Docs.** Security review, `PRODUCTION_SWITCH.md`, `OPERATIONS.md`.

## 3. Test evidence

| Check | S1 alone (reported) | S2 alone (reported) | **ORCH, combined S1+S2 (fresh Windows checkout, CRLF)** |
|---|---|---|---|
| vitest | 1011/1011 | 1014 + 1 skip | **1103 passed, 1 failed, 1 skipped**. The failure is `driftCheck` "single read-only SELECT", caused by line endings (§4 D-1) |
| SQL, both apply orders | — | — | **754 passed**. S2's phase-11 suites ran on a chain that includes S1's 005–007, and S1's phase-10 suites ran on top of phase-11. The only failures were D-1 and the stale drift expectations (D-2) |
| tsc | pass | pass | **pass** |
| eslint | 0 / 10 warnings | 0 / 10 | **0 errors / 10 warnings** (no new ones) |
| build | pass | pass | **pass** |
| e2e (port 8231) | razorpay 43 + 40 | email 22, notif 35 | **razorpay-checkout 43, razorpay-admin 40, email-outbox-flows 22, notifications-admin 35, checkout 18, order-lifecycle 9, service-lifecycle 14: all 0 failed** |

## 4. Outstanding defects and required changes

| ID | Sev | Owner | When | Change |
|---|---|---|---|---|
| D-1 | **High (blocks the green build)** | S2 | now | `driftCheck.test.ts` "single read-only SELECT" fails on any CRLF checkout (`core.autocrlf=true`, which is the owner's machine). Normalise `\r\n` to `\n` when reading the SQL in the test (or in `readSql`). Re-run on a CRLF copy as proof |
| D-2 | High | S2 | after S1 is integrated | The drift expectations model "live" as the chain without `phase-10/005–007`. There must be three states: `live-chain` (today's live), and `after` = live + **`phase-10/005–007` + `phase-11/001–002`** (the full sprint apply). Regenerate both, and document the owner diff for each step |
| D-3 | Medium | S2 | after S1 is integrated | S1's request: append `phase-10/005–007` to the `STACK` in `functionGrants.test.ts` (`CLIENT_CALLABLE` stays unchanged) |
| D-4 | Low | S2 | now | S1's request: add `refund_failed` to `REFUND_REASON_LABELS` in `templates.ts` |
| D-5 | Medium (security) | S2 | now | `_notification_request_source_hash` falls back to the **first** `x-forwarded-for` entry, which the client controls, so the per-source limit can be bypassed when `cf-connecting-ip` is absent. Prefer `cf-connecting-ip`. Otherwise use only a value a proxy appended (the last entry), or disable that layer. Add a test, and list the owner check in the handoff |
| D-6 | Low | S1 | after S2 is integrated | Switch `phase10LatePayment`/`phase10RefundSync` to S2's `createLiveDb()`. Their copied chain leaves out the 2026-11-18 hotfix and `email-delivery/006` |
| D-7 | Low | S1 | optional today | SW-8: limit `Access-Control-Allow-Origin` on the browser-called Razorpay functions to the site origins (keep the Vercel preview origin working) |
| D-8 | Low | ORCH | at integration | Ignore `tests/e2e/lib/tmp/` in `.gitignore`. Decide SW-9 (`supabase/config.toml` for `verify_jwt`) with the owner |

Accepted or known risks (no change today):
- When a counted refund later fails, the customer gets no correction email (S1 risk 3).
- Partial refunds keep the order `paid`, with the running total recorded in the ledger.
- Distributed abuse can still produce up to 30 fixed-content guest emails an hour.
- SW-4: no CAPTCHA on anonymous inserts (owner decision).

## 5. Security assessment

- No secret, key value or `.env` content appears in either diff. `noCommittedSecrets` passes and now catches JWT-shaped literals.
- **The OD-1 relay is closed in design and in tests.** Untrusted recipients get only fixed, server-derived content. The P9-01 enquiry fix still holds.
  The residual relay surface is limited to fixed-content emails by count. D-5 is the only weakness found in the limiting layers.
- Payments: the amount always comes from the database, signatures are verified in constant time, the browser never marks an order paid, and live keys are still refused
  unless `RAZORPAY_MODE=live`. The new probe is gated by `CRON_SECRET` and returns no data.
- Owner P0, still open: rotate the credentials left in Git history (S2's `docs/security/sprint-2026-11-26-review.md` §4).

## 6. Integration order (proposed; requires owner approval before any merge)

1. S2 makes D-1, D-4 and D-5 on `sprint/s2-backend`. ORCH re-reviews.
2. ORCH merges **S2** into `sprint/integration`, then **S1**. The text merge is clean. Run the full checks.
3. ORCH announces the SHA. S2 merges it and does D-2 and D-3. S1 merges it and does D-6 (and D-7 if time allows). ORCH reviews and merges.
4. When S3 hands off: ORCH reviews it and merges **S3** last. S3 then runs the full regression (19+ suites, 320/390/1440) on the final SHA.
5. Owner (not ORCH): back up, then apply SQL in this order:
   - `phase-11/000` (read-only) and diff it against `live-chain`;
   - `phase-10/005 → 006 → 007`;
   - `phase-11/001 → 002`;
   - `000` again and diff it against `after`.

   Then deploy the Edge Functions: the six Razorpay functions after 005–007, and `send-notifications` after phase-11. Then the frontend, still in **TEST MODE**.
   Both apply orders were proven safe in PGlite, but use this one.

## 7. Dependencies on S3 (running)

- No file conflict with S1 or S2 so far. S3's `ServiceRequestForm` prefill fix (it pre-fills the signed-in account's email) keeps signed-in bookings trusted, which works with E-G1.
- S3's harness changes must stay compatible with the razorpay-* suites (S3 reports 30/30 and 32/32 on the base). They must be re-checked against S1's 43/40 versions after integration.
- S3 has no open requests to S1 or S2. Its R-L6 finding was already fixed by S1.
