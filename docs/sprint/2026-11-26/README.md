# ProBikers final sprint, 2026-11-26: baseline and coordination

Owner of this file: **ORCH** (Opus, integration owner). Workers read it and never edit it.

## 1. Repository and branches (verified 2026-11-26)

| Ref | SHA | Meaning |
|---|---|---|
| `main` (local) | `a19ad5c` | Production frontend source. **Do not touch.** |
| `origin/main` | `49e4ca7` | `a19ad5c` plus one CLAUDE.md commit. It weakens the safety rules (it drops "only the owner applies SQL" and "no deploys by workers"), so it is **not** carried into the sprint |
| `email-automation` | `536aec5` | Email automation, live in test mode |
| `integration/razorpay-email` | `15bc418` | `main` + `email-automation` + Razorpay. It is a superset of every live-deployed branch and is what the live backend was deployed from on 2026-11-25 |
| **`sprint/integration`** | `15bc418` + sprint docs | **The sprint's integration target.** Only ORCH merges into it |
| `integration/P03`, `feature/phase-02-sql`, `feature/email-notifications`, `agentN/*` | older | Superseded. Do not base work on them |

Remote: `origin = github.com/Sudhir128/pro-bikers`. **Workers do not push.** Vercel builds previews for pushed branches, and
those previews run against the live Supabase project.

## 2. Live state (from owner-approved rollout records; not re-queried today)

- Supabase project `yeejxvxyabrmnpdnziek`. Applied: phases 2–9, `email-delivery/001–006`, `phase-10/001–004`.
- Edge Functions deployed: `send-notifications`, `resend-webhook`, `razorpay-create-order`, `razorpay-verify-payment`,
  `razorpay-payment-status`, `razorpay-refund`, `razorpay-reconcile`, `razorpay-webhook`.
- `EMAIL_MODE=test`: every email goes to the test recipient. `app_settings.online_payments = 'test'` (admins only).
  `RAZORPAY_WEBHOOK_SECRET` is unset, so the webhook returns 503. Cron jobs: `send-notifications` every minute, `razorpay-reconcile` every 10 minutes, webhook purge.
- 7 historical outbox rows sit in `notification_outbox_hold`. **Never send, release, delete or fail them.**
- No staging project. No platform backups (free tier).
- **Consequence: every SQL file already listed above is live and immutable.** A change goes in a *new* file.

## 3. Baseline checks on `15bc418` (run by ORCH today)

| Check | Result |
|---|---|
| `npx vitest run` | 921/921 passed (67 files) |
| `npx tsc -p tsconfig.app.json --noEmit` | pass |
| `npx eslint .` | **0 errors**, 10 warnings. New errors are not allowed, and the warning count must not grow |
| `vite build` | pass (Tailwind ambiguity warnings only) |
| e2e (19 suites) | S3 baseline on `15bc418`: **19/19 pass, 534 checks, 0 failed**. 4 suites needed one re-run after a Windows Puppeteer `EBUSY` crash (route-sweep and search-and-filters aborted midway). Correction from S3: in run 1, search-and-filters logged 52 ERRORs ("Connection closed": Chrome died after F15), not 0. Its clean re-run: 107 passed, 2 known, 0 failed. **Open: the cause of the mid-run Chrome death**. Report: `docs/testing/sprint-2026-11-26-baseline.md` @ `86abca7` (sprint/s3-frontend-qa) |

## 4. Defect register (sprint scope)

| ID | Sev | Owner | Item |
|---|---|---|---|
| R-M1 | High (go-live) | S1 | A payment can arrive after the order auto-expires. Fix: age guard in create-order, checkout `timeout`, and expiry skips or reconciles recently attached Razorpay orders |
| R-M2 | High (go-live) | S1 | Refunds made in the Razorpay Dashboard leave the order `paid` forever. A partial refund breaks `v_full`. Fix: sync refunds and decide "fully refunded" from their sum (+ `refund.processed`) |
| R-WH | High (go-live) | S1 + owner | The webhook is disabled until its secret is set. Document the setup, and harden and test the handler |
| E-G1 | High | S2 | **Residual email relay (sibling of P9-01).** `create_service_request` is open to anon with any `customer_email`, and `service_booked` sends attacker-chosen `customer_name` to that address. The only limit is the global cap of 30/h (which also lets an attacker starve legitimate guests). Audit every customer-audience event the same way |
| E-L2 | Medium | S2 | `admin_retry_notification` / `_notification_release_review` don't treat `payment_*` as order events and have no staleness check |
| S-DR | Medium | S2 | No read-only drift check proving the live function bodies match the repo |
| S-L5 | Low (P0 rotation item) | S2 + owner | Anon JWTs are hard-coded in 17 `scripts/*.mjs` files. Old credentials remain in Git history, so the owner must rotate them |
| R-L4 | Low | S1 | Edge Function `index.ts` wiring has no runtime tests |
| R-L6 | Low | S1 | "Pay now" is shown when online payments are off. `razorpay-payment-status` has no rate limit |
| R-L1 | Low | S1 | The phase-10 README apply order is wrong (see the audit, §6) |
| F-QA | — | S3 | The full e2e sweep at 320/390/1440 has not been run on this head. UI and a11y regressions |
| F-DC | Low | S3 | Dead components `services/{BikeFitting,CustomBuild,PickupDelivery,SuspensionTuning}Form.tsx` (no importers). BrandGallery "Coming Soon" |
| D-49 | Docs | ORCH/owner | Reconcile `origin/main` CLAUDE.md (49e4ca7) without weakening the rules |
| — | Fixed | — | Admin login is now Supabase Auth + `is_admin()` (the CLAUDE.md P0 is stale). Order totals, stock and RLS are server-side since phase 2–9. The enquiry relay (P9-01) is closed in `phase-09/002` and not redefined later |

Full Razorpay audit: `docs/deployment/RAZORPAY_FINAL_DEPLOYMENT_AUDIT.md`.

## 5. Worktrees

| Session | Worktree | Branch |
|---|---|---|
| ORCH | `C:/Users/HP/Desktop/pro-bikers-sprint/integration` | `sprint/integration` |
| S1 Razorpay | `C:/Users/HP/Desktop/pro-bikers-sprint/s1-razorpay` | `sprint/s1-razorpay` |
| S2 Backend/DB/security/email | `C:/Users/HP/Desktop/pro-bikers-sprint/s2-backend` | `sprint/s2-backend` |
| S3 Frontend/QA | `C:/Users/HP/Desktop/pro-bikers-sprint/s3-frontend-qa` | `sprint/s3-frontend-qa` |

All four start at `15bc418`. Do not use `C:/Users/HP/Desktop/pro-bikers` (main checkout, holds untracked live backups),
`pro-bikers-razorpay` or `pro-bikers-wt/*`.

## 6. File ownership (exclusive: one writer per file)

**S1 (Razorpay)**
- `supabase/functions/_shared/razorpay.ts`, `supabase/functions/razorpay-*/**`
- `supabase/sql/phase-10/005_*.sql` and later (new files only), plus `supabase/sql/phase-10/README.md`
- `src/lib/razorpay.ts`, `src/lib/orderStatus.ts`, `src/lib/cart.ts`
- `src/components/CheckoutModal.tsx`, `src/components/admin/OrdersManagement.tsx`, `src/pages/UserDashboard.tsx`
- `src/test/razorpay/**`, `src/test/sql/phase10*.test.ts` (existing and new), `src/test/orderStatus.test.ts`,
  `src/test/cart.test.ts`, `src/test/checkoutModal.guard.test.tsx`
- `tests/e2e/razorpay-*.e2e.mjs`, `docs/deployment/RAZORPAY_*.md`

**S2 (backend, database, security, email)**
- `supabase/sql/phase-11/**` (new directory), `supabase/sql/email-delivery/007_*.sql` and later
- `supabase/functions/send-notifications/**` (**including the payment templates in `templates.ts`**), `supabase/functions/resend-webhook/**`
- `src/lib/notifications.ts`, `src/lib/supabase.ts` (DB types)
- `src/test/sql/**` **except** `phase10*.test.ts`. This includes `functionGrants.test.ts` and `supabaseDb.ts`
- `src/test/notifications/**`, `src/test/security/**`
- `scripts/**` (**edit only, never execute**), `docs/email/**`, `docs/security/**`

**S3 (frontend, integration QA)**
- `src/pages/**` except `UserDashboard.tsx`
- `src/components/**` except `CheckoutModal.tsx` and `admin/OrdersManagement.tsx`
- `src/contexts/**`, `src/hooks/**`, `src/index.css`, `public/**`
- `src/lib/**` except the S1/S2 files above
- `src/test/*.test.ts(x)` at the top level except the S1 files above
- `tests/e2e/**` except `razorpay-*.e2e.mjs`. **This includes `tests/e2e/lib/harness.mjs`** and `tests/fixtures/**`
- `docs/testing/**`

**ORCH only (shared):** `package.json`, `package-lock.json`, `bun.lock*`, `vite.config.ts`, `vitest.config.ts`, `tsconfig*.json`,
`eslint.config.js`, `tailwind.config.ts`, `components.json`, `vercel.json`, `src/App.tsx`, `src/main.tsx`, `CLAUDE.md`,
`ARCHITECTURE.md`, `docs/sprint/**` (except each session's own handoff file), `docs/orchestration/**`, `.github/**`.

**Immutable (already live):** `supabase/sql/phase-02..09/**`, `supabase/sql/phase-10/001–004`,
`supabase/sql/email-delivery/001–006`, `supabase/sql/hotfix/**`, `supabase/sql/PHASE_*_ALL_IN_ONE.sql`, `supabase_schema.sql`.

Any file not listed: ask ORCH before touching it.

## 7. Database function ownership (prevents conflicting CREATE OR REPLACE)

- **S1 may redefine:** `create_order`, `expire_unconfirmed_orders`, `admin_set_payment_status`, `razorpay_*`,
  `online_payments_*`, `_online_payments_setting`, `orders_guard_payment_columns_fn`, `orders_online_payment_gate_fn`,
  `orders_require_online_payment_fn`, `notify_online_payment_fn`, and new `razorpay_*`/payment tables.
- **S2 may redefine:** all other functions, including every `notify_*_fn` except `notify_online_payment_fn`, plus
  `_notify_*`, `_notification_*`, `admin_retry_notification`, `release_notification_hold`, `create_service_request`, RLS
  policies and grants.
- If you need a function the other session owns, **stop and ask ORCH**. Never redefine it "just slightly".
- Each new SQL file must be idempotent, must state `Requires:` (files and order), must include a ROLLBACK section and a data-impact note, and must
  pass PGlite tests that apply the real live chain first. **Nobody applies SQL to any live database. The owner applies it after ORCH review.**
- Grants: S1 adds no new anon/authenticated-callable function without ORCH approval. S2 owns the
  `functionGrants.test.ts` allowlist.

## 8. Coordination procedure

1. **Read** your brief in this folder from the ORCH worktree path (read only). Work only in your own worktree.
2. **Need a file you don't own?** Don't edit it. Add a `REQUEST` entry to your handoff file (file, exact change, reason)
   and tell the owner. ORCH routes it to the file's owner or grants a one-off permission in writing.
3. **Cross-session contracts** (for example, S1 needs a template from S2 or a harness change from S3) are agreed through ORCH,
   and the providing session implements them.
4. **Commit** small, focused commits on your own branch with tests. Never merge, rebase onto, or cherry-pick another
   session's branch. Never push. Never touch `main`.
5. **Integration points:** when ORCH merges into `sprint/integration` it announces the SHA. Workers then
   `git merge sprint/integration` into their own branch (allowed only on that announcement).
6. **Handoff:** append to `docs/sprint/2026-11-26/handoffs/<session>.md` in your own branch. Include: commits, files, test
   evidence (vitest, tsc, lint delta, build, e2e, with 390/1440 evidence for UI), SQL apply order, owner actions, and open risks.
   Then stop and report.

## 9a. Owner decisions (recorded 2026-11-26, binding)

| # | Decision | Effect |
|---|---|---|
| OD-1 | **Keep guest service bookings**, with no account required. Guest confirmation emails use **fixed, trusted content only**, plus recipient validation, rate limiting and abuse prevention. Guest-provided text never becomes email content. Legitimate guest booking must keep working | S2 task E-G1 (see `s2-backend.md`) |
| OD-2 | **The sprint finishes in Razorpay TEST MODE.** Credentials are verified only through an owner-approved local process that the owner runs. No live mode, no Supabase secret changes, no real transactions | S1 tasks (see `s1-razorpay.md`). `RAZORPAY_MODE=live` and `online_payments='live'` are out of scope |
| OD-3 | **Reconcile `origin/main` CLAUDE.md (49e4ca7) later.** The stricter rules stay in force: **only the owner applies SQL**, and **workers never deploy or merge** | D-49 deferred. §9 below is authoritative |
| OD-4 | All three workstreams are approved within the ownership boundaries in §6–§7. **S1 and S2 start implementation immediately. S3 first runs and reports the full browser-test baseline and makes no changes until it has been reported** | Start gate |
| OD-5 | ORCH applies no SQL, and does not deploy, push or merge. ORCH reviews each session's diff and evidence before any integration into `sprint/integration` | ORCH process |

## 9. Hard restrictions (all sessions)

No changes to `main`. No merge, push or deploy (`vercel`, `supabase functions deploy`, `supabase db push`). No Supabase
or Vercel secret changes. No reading or printing of `.env*` values. No live database writes or SQL execution against a live database. No real
payments or refunds, and no calls to Razorpay with any real key. No emails to customers, and no Resend API calls. Do not run
`scripts/*`. Don't discard others' work (`git reset --hard`, `git clean`, `checkout --` on files you didn't change).
No new dependencies without ORCH approval.
