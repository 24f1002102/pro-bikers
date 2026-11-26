# ProBikers final sprint report, 2026-11-26

Integration owner: ORCH (`pro-bikers-55`). Branch **`sprint/integration`**, final code SHA **`09ada74`** (`9e8ba9d` + S3's checkout e2e expectation fix and regression report; the next commit adds only this report).
Base `15bc418` (= `integration/razorpay-email`, the source of the 2026-11-25 live test deployment). Not pushed, not merged to `main`, not deployed.

## Verdict

| Level | Status |
|---|---|
| **Engineering complete** | **YES, for test-mode scope.** Every Critical/High defect found today is fixed and verified (§2). Unit, SQL, type, lint, build and **all 21 e2e suites** are green (§4) |
| **Production configuration complete** | **NO (owner actions).** The SQL (`phase-10/005–007`, `phase-11/001–002`) and the Edge Functions are not applied or deployed. The Razorpay webhook secret is unset. Production email is not switched (domain, `NOTIFY_*`). Credential rotation is open |
| **Production deployment complete** | **NO.** Nothing was deployed today. Live = the 2026-11-25 state (test mode). The production frontend still builds from `main` |

## 1. Integrated application status

- 60+ commits over `15bc418`: 127 files, +15,234 / −1,709.
- Merges: S2 ×4, S1 ×5, S3 ×2, plus ORCH commits (docs, CLAUDE.md reconcile, D-6).
- Dry-run merges:
  - into `main`: clean fast-forward;
  - into `origin/main`: conflicts **only** in `CLAUDE.md` (49e4ca7). Resolve by keeping the `sprint/integration` version, which keeps the strict owner-only SQL and no-worker-deploy rules (OD-3).

## 2. Defects resolved today

| ID | Sev | Area | Fix | Owner | Verified by |
|---|---|---|---|---|---|
| E-G1 | High | Email relay via guest service bookings and orders (sibling of P9-01) | Fixed content for untrusted recipients, recipient validation, layered guest limits (`phase-11/001`) | S2 | PGlite, template tests, S1 adversarial re-test |
| F1/F1b | Medium | Relay reopened by `claim_guest_orders` auto-claim on sign-in | `claimed_at`, and claimed subjects are never trusted | S2 (found by S1) | `phase11Adversarial`, og2 |
| F2/F3/F4, N1 | Low–Med | Guest limits abused to silence real customers or payment emails; cron expiry relay | Suppression only on client/system follow-ups after a per-recipient/phone/source skip, never after the global cap; admin and payment emails never suppressed | S2 (found by S1) | `phase11Adversarial` (13) |
| D-5, N3 | Medium | Per-IP limit spoofable via `x-forwarded-for`; IPv6 /64 rotation | Only `cf-connecting-ip` is trusted; IPv6 grouped per /48 | S2 (found by ORCH, S1) | phase-11 tests |
| R-M1 | High (go-live) | Payment after order auto-expiry | Checkout refused 30 min before expiry, 15-min checkout timeout, expiry waits for a recent checkout | S1 | PGlite, e2e |
| R-M2 | High (go-live) | Dashboard and partial refunds left the order "paid" | Refund sync; "fully refunded" decided from the sum; refund webhook events | S1 | PGlite (8 cases), e2e |
| U3 | Low-Med | Refresh after a lost create_order response → duplicate order, double stock reservation | Idempotency key kept in sessionStorage (fingerprinted cart, method, user, phone; ≤ 30 min) | S1 (found by S1 review) | unit, e2e |
| R-WH | High (go-live) | Webhook hardening | Raw-body HMAC, 512 KB cap, refund events, setup guide | S1 | unit |
| E-L2 | Medium | Stale payment emails could be retried | Payment events treated as order events; staleness refusal | S2 | PGlite |
| S-DR | Medium | No proof that live matches the repo | Read-only preflight plus expected md5s for each apply step | S2 | driftCheck |
| D-1 | High (test) | Drift test failed on CRLF checkouts | `readSql` normalises CRLF | S2 (found by ORCH) | full suite on a CRLF checkout |
| R-L6 | Low | "Pay now" shown while online payments are off | Gated on `online_payments_status`, fails closed | S1 (confirmed by S3) | e2e |
| U1/U2/U4 | Low | Silent fallback to COD; same-task double click; payment result not announced to screen readers | Status note, in-flight guards, `role=status` plus focus | S1 | unit, e2e |
| A-1, A-2 | Low | 320 px overflow on bike pages; sub-24 px tap targets | CSS fixes | S3 | `responsive-a11y` e2e |
| A-3, A-5 | Low | BrandGallery "Coming Soon" promise and error shown as empty; sale banner autoplay never started | Honest empty and error states; effect deps | S3 | `brand-gallery` e2e |
| S-L5 | Low | Anon JWTs hard-coded in 17 scripts | Read from env; the secrets guard fails on JWT-shaped literals | S2 | security test |
| R-L4, D-6 | Low | Edge wiring untested; S1 SQL tests on an incomplete chain | Thin entry points with tested factories; `createLiveDb()` | S1, ORCH | unit, PGlite |
| Harness | — | e2e EBUSY aborts and silent crashes | Owned profile, hard fail on a lost connection, pipe mode | S3 | proof runs |

Audits with no defect: inventory (stock reserved and released exactly once, never negative, late payment can't oversell; 17 tests),
email events (all 15 have a template, dedupe and test-mode redirect), RLS, `SECURITY DEFINER` `search_path`, grants allowlist, `product-images` storage,
bundle secret scan, unpublished-product visibility.

## 3. Remaining defects and risks (none Critical or High)

| Item | Sev | Note |
|---|---|---|
| Owner-applied SQL and functions | — | The fixes above are inactive live until §8 steps are done |
| Credential rotation (keys in Git history) | P0 owner | `docs/security/sprint-2026-11-26-review.md` §4 |
| Webhook secret unset | Medium | Without it, Dashboard refunds sync only via reconcile (48 h paid / 60 d refund-due window) or admin action |
| Orders claimed before phase-11 | Low | No `claimed_at`, so they stay trusted (historical only) |
| A genuine claimer gets fixed-content emails for their own earlier guest order | Info | By design (N4) |
| Distributed abuse up to the global guest cap (30/h fixed-content emails) | Low | Owner-tunable. SW-4 CAPTCHA is an owner decision |
| Partial refunds keep the order `paid`; no customer correction if a counted refund later fails | Low | Ledger shows the totals; store is emailed |
| `create_order` variant-stock drift observation | Low | S2 audit, S1 file, not changed |
| CORS `*` on JWT-protected Razorpay functions (SW-8); no `supabase/config.toml` (SW-9) | Low | Accepted today |
| Inline links under 24 px (WCAG 2.5.8 exceptions) | Low | Design decision |
| e2e harness: ensureServer can reuse another worktree's server on the port; WebSocket CDP drops under machine load | Test infra | Pipe mode used for the final regression |

## 4. Test evidence (final code `9e8ba9d`, fresh Windows CRLF checkout)

| Check | Result |
|---|---|
| `npx vitest run` | **1186 passed, 1 skipped** (81 files). The skip is the opt-in live drift diff |
| `npx tsc -p tsconfig.app.json --noEmit` | pass |
| `npx eslint .` | **0 errors, 4 warnings** (baseline 10) |
| `vite build` | pass |
| Bundle secret scan | clean |
| e2e, 21 suites (S3, pipe mode, sequential, on `53465fc`) | **20/21 first time, 615 checks passed**, 2 KNOWN catalogue-data items (D01/D02), 0 BROWSER-CRASH in 22 runs. The single failure (`checkout` 17/18) was a stale test assertion that contradicted U3's intended behaviour (a new key after a definitive refusal, which creates no order). Fixed in `627749a` |
| e2e, ORCH independent re-run on `09ada74` | `checkout` **19/19**, `razorpay-checkout` **56/56** (R-L6, U1–U4 incl. U3 at 1440) |
| Report | `docs/testing/sprint-2026-11-26-integration-regression.md` |

## 5. Session completion reports

- **S1 (Razorpay):** `docs/sprint/2026-11-26/handoffs/s1-razorpay.md`. R-M1, R-M2, R-WH, R-L4, R-L6, R-L1, OD-2 key check, scenario matrix, test-mode runbook, U1–U4.
  Two independent adversarial reviews found F1–F4, N1–N5 and U1–U4.
- **S2 (backend/DB/security/email):** `docs/sprint/2026-11-26/handoffs/s2-backend.md`. E-G1/F1–F4/N1/N3, E-L2, S-DR, S-L5, D-1–D-5,
  inventory and email audits, security review, production email switch checklist.
- **S3 (frontend/QA):** `docs/sprint/2026-11-26/handoffs/s3-frontend-qa.md`. Baseline 19/19, flow audit (25 routes × 4 widths, all admin
  sections), fixes A-1–A-5, 2 new suites, harness hardening, integration regression.
- **ORCH:** reviews (`orch-review-1.md`), combined-chain proofs in both apply orders, D-6, CLAUDE.md reconcile, deployment guide, this report.

## 6. Security and database audit (summary)

- **Email relay (OD-1):** closed in design and in tests. Untrusted recipients get only fixed, server-derived content. The limits can't be spoofed via headers.
  Real customers' admin and payment emails are never suppressed. P9-01 is intact.
- **Payments:** the amount always comes from the DB; signatures are verified in constant time; the browser never marks paid; live keys are refused unless `RAZORPAY_MODE=live`; refunds are admin-only server-side.
- **DB:** RLS on every table; no `SECURITY DEFINER` without `search_path`; the client-callable allowlist is unchanged by the sprint;
  every new function is service_role-only. Migrations are idempotent and applied twice in tests, with ROLLBACK sections. Both apply orders were proven; the documented order is used.
- **Secrets:** none in the diff or the bundle; scripts are env-only. History rotation is owner P0.

## 7. Razorpay test-mode verification

- **Verified in code and tests:** creation, verification, signature tampering, cross-order payment ids, amount mismatch, duplicates,
  webhook/verify race, reconcile, refunds (app, Dashboard, partial, failed), late payment, timeouts, double clicks, refresh idempotency.
- **NOT verified against Razorpay:** no session had keys, by design (OD-2). The owner runs
  `docs/deployment/RAZORPAY_TEST_KEY_CHECK.md` (read-only), then `docs/deployment/RAZORPAY_TEST_MODE_RUNBOOK.md`.

## 8. Email integration status

- **Live:** test mode (`EMAIL_MODE=test`, all mail to the test recipient); 7 rows held and untouched.
- **Repo:** relay hardening (phase-11), the `refund_failed` label and the fixed-content template defence are ready, but not applied or deployed.
- **Production:** `docs/email/PRODUCTION_SWITCH.md` (domain, `NOTIFY_*`, `EMAIL_MODE=production`). Not before phase-11 is live.

## 9. Production environment requirements, deployment and rollback

See `docs/sprint/2026-11-26/DEPLOYMENT_AND_ROLLBACK.md` (owner only). It covers backup, drift check, SQL order, function deploys, frontend via Preview
then the `main` merge with your approval, env/secret names, kill switch, and rollback.
