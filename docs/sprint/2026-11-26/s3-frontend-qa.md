# S3: Frontend, application integration and QA (Sonnet)

Worktree `C:/Users/HP/Desktop/pro-bikers-sprint/s3-frontend-qa`, branch `sprint/s3-frontend-qa`, base `15bc418`.
Read first: `docs/sprint/2026-11-26/README.md` (rules, ownership §6–§9), `tests/e2e/README.md`, `src/App.tsx` (read only).

Goal: every customer and admin flow works on 320–1440 px against the fake-Supabase harness, and the evidence is reproducible.

## Tasks (in order)
0. **Start gate (owner decision OD-4):** make **no file changes** until the baseline in task 1 has been reported to ORCH and the owner,
   and ORCH has replied to continue. The only exception is the baseline report file itself.
1. **Baseline QA first, before any edit.** Run all 19 suites in `tests/e2e/` on the untouched base. Env:
   `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key`.
   - Record pass/fail per suite in `docs/testing/sprint-2026-11-26-baseline.md`.
   - On Windows, Puppeteer's `EBUSY` at shutdown is a known flake. Re-run once and note it.
   - Send this baseline to ORCH as soon as it exists (it gates integration).
2. **Flow audit** at 320, 390, 768 and 1440 px: home, shop and filters, product pages (DB and legacy redirects), cart, login-gated checkout (COD),
   services booking, contact, auth (sign up, sign in, reset), user dashboard (read only, because it is S1-owned), and admin (dashboard, products, inventory,
   events, notifications, reviews, accounting export). Log each defect with route, viewport, steps, expected vs actual, and a screenshot path.
3. **Fix** defects in S3-owned files only. A defect in `CheckoutModal.tsx`, `OrdersManagement.tsx` or `UserDashboard.tsx` → REQUEST to S1
   through ORCH. A data/RPC defect → REQUEST to S2.
4. **Cleanup (low):**
   - Remove the dead `src/components/services/{BikeFittingForm,CustomBuildForm,PickupDeliveryForm,SuspensionTuningForm}.tsx` (confirm they have no
     importers first).
   - Resolve the BrandGallery "Coming Soon" state honestly (no fake data).
   - Reduce the 10 eslint warnings where safe.
5. **Harness ownership:** you own `tests/e2e/lib/harness.mjs` and `tests/fixtures/**`. When S1 or S2 requests a harness/fixture
   capability, implement it backwards-compatibly and tell ORCH.
6. **Integration QA (later, on ORCH's request):** once ORCH merges S1/S2 into `sprint/integration`, re-run the full e2e and route sweep on
   the announced SHA and report regressions. You review other sessions' work **read only**.

## Constraints specific to S3
- Respect `prefers-reduced-motion`. Use shadcn/ui only, Tailwind and the CSS vars. Add no dependencies.
- No live-network tests. The harness refuses writes, so keep it that way. Don't point anything at the live Supabase URL.
- `src/App.tsx`, `vercel.json`, `tailwind.config.ts` and the configs are ORCH-owned. Request changes.

## Done means
- vitest all green, tsc pass, eslint 0 errors (warnings ≤ 10), build pass. The e2e suites all pass, or each failure is explained with an owner.
- UI changes have 390 and 1440 evidence (screenshot paths or e2e assertions).
- Handoff in `docs/sprint/2026-11-26/handoffs/s3-frontend-qa.md`: baseline table, defects found and fixed, open REQUESTs. Then stop.
