# S3 (frontend / integration QA) handoff, sprint 2026-11-26

Branch `sprint/s3-frontend-qa`, base `15bc418`, code head **`973fedc`** (this handoff is the next commit). Nothing pushed, merged or deployed. No live Supabase, Resend or Razorpay
contact: every browser test ran against the fake-Supabase harness (`VITE_SUPABASE_URL=https://e2e-fake.supabase.co`, own port 8293).
I edited only S3-owned files (README §6). No S1/S2 file was touched.

## 1. Result per brief item

| Brief item | Result |
|---|---|
| 0–1 Start gate + baseline | 19/19 suites pass on untouched `15bc418` (534 checks), 4 of them after one re-run. Report: `docs/testing/sprint-2026-11-26-baseline.md` (`86abca7`, corrected in `3506522`). ORCH cleared the gate |
| 2 Flow audit at 320/390/768/1440 | Done (§3). 2 real defects (320px overflow on bike pages; sub-24px tap targets), both fixed with regression tests. No page errors, console errors, `<h1>` problems or broken flows found |
| 3 Fixes in S3 files | Overflow (`695e732`), tap targets (`3484d91`), BrandGallery states (`3a477e4`). No defect found in S1/S2 files, so **no REQUESTs** |
| 4 Cleanup | Dead service forms removed (`c8ce248`). BrandGallery "Coming Soon" replaced by an honest empty state plus a separate error state (`3a477e4`). eslint warnings **10 → 4** (`ac0cfad`) |
| 5 Harness | EBUSY-safe profile cleanup, hard failure on a browser crash, `clickText` scope wait (`75ac8f0`); accurate lost-connection diagnosis + opt-in `E2E_CHROME_PIPE` (`973fedc`). Backwards-compatible: the razorpay-* suites pass unchanged |
| 6 Integration QA | Pending ORCH's merge announcement (read-only review of S1/S2 then) |
| Priority: unpublished in recommendations | **No leak.** Every customer `db_products` query filters `is_active=true` (similar products `DBProductPage.tsx:110-116` included). `unpublished-visibility` (18/18) covers similar products on bike and accessory pages, and the new `brand-gallery` suite adds the brand page |
| Priority: Pay Now when online payments are off | Defect R-L6 confirmed at baseline (`UserDashboard.tsx:142`, S1-owned). Per ORCH, S1 fixed it (`8dcc866`) with e2e coverage (`317803c`); **S3 verifies it in integration QA**. Checkout: the audit confirmed `CheckoutModal` offers no "Pay Online" when `online_payments_status` is off (checked at 320/390/768; 1440 is covered by S1's razorpay-checkout) |

## 2. Commits (`git log --oneline 15bc418..sprint/s3-frontend-qa`)

```
973fedc test(e2e): accurate BROWSER-CRASH diagnosis (connection lost vs Chrome died), opt-in E2E_CHROME_PIPE
1febe21 test(e2e): responsive-a11y suite: no overflow at 320-1440, 24px targets, empty forms write nothing
3484d91 fix(a11y): 24px minimum tap targets for audited standalone controls (WCAG 2.5.8)
695e732 fix(product-page): no horizontal overflow at 320px for long product names
5c2273d test(e2e): brand-gallery suite: published-only listing, honest empty state, error + retry at 390/1440
3506522 docs(testing): correct baseline run-1 detail for search-and-filters (52 ERROR, not 0 FAIL)
ac0cfad refactor: resolve 6 of 10 exhaustive-deps warnings (10 -> 4)
3a477e4 fix(brand-gallery): honest empty state, separate load-error state with retry, reduced motion
c8ce248 chore(services): remove dead BikeFitting/CustomBuild/PickupDelivery/SuspensionTuning forms
75ac8f0 test(e2e): EBUSY-safe Chrome profile cleanup, hard-fail on browser crash, wait for clickText scope
86abca7 docs(testing): sprint 2026-11-26 e2e baseline on 15bc418 (19/19 suites pass, 4 after EBUSY re-run)
(+ the commit adding this handoff)
```

## 3. Flow audit (task 2)

Method: an exploratory Puppeteer script (`scratchpad/audit/audit.mjs`, not committed; its checks are now committed as suites, see below). It covered
25 routes (every route in `App.tsx`: DB and legacy product URLs, `/brand/*`, the 404) plus these flows: empty cart drawer, mobile menu, auth (empty sign-in submit, sign-up,
forgot password), Contact empty submit, service booking empty submit, signed-in product → cart → **COD checkout modal**, and all 11 admin sections
(dashboard, products, sales, orders, services, queries, reviews, events, notifications, accounting export, activity logs). Each was checked for horizontal overflow
(with the offending elements), `<h1>` count, page/console errors, `undefined`/`NaN`/`[object Object]` text, and targets under 24 px, with a screenshot.
It covered 320, 390 and 768 in full. **At 1440 it covered 23 of 25 routes and the empty cart drawer before I stopped it to free the machine for the final verification.**
1440 flows are covered by route-sweep and the committed suites. Totals: 134 findings, 162 screenshots.

| # | Route / viewport | Steps | Expected | Actual | Status |
|---|---|---|---|---|---|
| A-1 | `/db-product/<bike>`, `/product/<bike>` @320 | open a bike with a long name (Trek Marlin 4 Gen 3 (Purple Flip/Black Fade)) | no horizontal scroll | page 325–326 px wide: the `.product-layout`/`.product-media` `1fr` track can't shrink below the title's min-content | **Fixed** `695e732` (`minmax(0,1fr)`, `min-width:0`, title `overflow-wrap:anywhere`). Regression: `responsive-a11y` (longest name, 320/390/768/1440, both URLs). Screenshots `docs/testing/responsive-a11y/bike-page-{320,390,1440}.png` |
| A-2 | site-wide, all widths | measure interactive targets | ≥ 24×24 (WCAG 2.2 SC 2.5.8) | 35 distinct sub-24 px targets. Standalone ones: admin menu open/close 20×20, sheet/dialog close 16×16, product Back 53×20, View All 18 px tall, sort select 17 px tall, admin View Website 16 px tall, header logo 23.5 px tall at 320 | **Fixed** `3484d91` (padding plus an equal negative margin, so nothing moves visually). Regression: `responsive-a11y` at 390/1440 (logo also at 320). Screenshots `docs/testing/responsive-a11y/admin-menu-390.png` |
| A-3 | BrandGallery `/brand/:slug` | brand with no bikes; catalogue fetch failing | honest copy; an error is not shown as "no bikes" | "Coming Soon / we're working on adding X" (an unbacked promise); a failed fetch showed the same empty state | **Fixed** `3a477e4`. Regression: `brand-gallery` (22 checks, 390/1440, screenshots `docs/testing/brand-gallery/`) |
| A-4 | Contact / service booking @390/768 | empty submit | no write | the audit counted 3 refused writes | **Not a defect.** They were `profiles` upserts plus `rpc/claim_guest_orders`, which AuthContext sends on load for a signed-in session left in the shared browser profile by an earlier audit step. With no session the forms send **zero** requests (asserted in `responsive-a11y`) |
| A-5 | `SummerSaleBanner` (home) | load home with sale items arriving after the carousel initialises | autoplay starts | the effect depended on `[emblaApi]` only, so autoplay never started | **Fixed** in `ac0cfad` (added `saleItems.length`) |

Not fixed (WCAG 2.5.8 exceptions; listed for the owner):
- **Inline / spacing exception:** links inside a sentence or with no neighbour within 24 px: home "Book a service" / "Explore bikes" / "Our services" / "Shop accessories",
  contact `info@probikers.in` and phone, breadcrumbs (Home / Bikes / Sale), "Back to Home" (brand, 404 "Return to Home"), BrandGallery "Browse All Bikes" / "Contact Us",
  auth "Forgot Password?" / "← Back to Sign In", Shop sidebar "Reset All" and filter-group headers, the service-booking checkboxes `#priority` / `#pickup-delivery` (16×16 with associated labels).
  These need a design decision (bigger link padding), not a bug fix.
- None of the sub-24 targets are in S1-owned files (CheckoutModal, OrdersManagement, UserDashboard), so there is no REQUEST.

## 4. Harness (task 5): EBUSY and Chrome crashes

- **Root cause of the run-1 aborts:** Puppeteer deletes its temporary profile in a process-exit hook that **re-throws**. When Chrome exits while helper processes
  still lock `first_party_sets.db(-journal)`, the EBUSY becomes an unhandled rejection that kills Node (no summary line). Suites use one browser each and never relaunch
  per viewport.
- **Fix (`75ac8f0`, ORCH-approved design):** `launch()` creates a harness-owned profile (`probikers-e2e-chrome-*`, `tests/e2e/lib/profile.mjs`) and removes it
  in a wrapped `close()`, retrying and then tolerating **only EBUSY/EPERM**. It refuses any path that is not a harness profile. An unexpected disconnect prints `BROWSER-CRASH` with
  timestamp, PID and how long Chrome outlived the connection, and **forces a non-zero exit** even if the suite's own counters say success. Nothing is relaunched. `clickText` waits up to 15 s for its
  scope (fixes the F13 `aside is null` flake) and fails clearly if the scope never appears. Opt-in `E2E_CHROME_STDERR=1` pipes Chrome stderr.
  Unit tests: `src/test/e2eProfileCleanup.test.ts` (5).
- **Proof** (before = baseline run 1, after = proof batch, run alone):

  | Suite | Before | After |
  |---|---|---|
  | route-sweep | 35/74, then EBUSY kill, no summary | run A: `BROWSER-CRASH` after 11 s (Chrome exit code 1), **hard failure as designed**; run B: 74/74, rc 0; final on head: **FAIL, rc 1 (default WebSocket mode):** 20 PASS, then `BROWSER-CRASH` (DevTools connection lost at 11:33:57Z, Chrome exited 8 min later). One re-run (pipe mode, see below): 70/74 PASS, then `Execution context was destroyed` at admin "Community Events" @1440 (rc 1, no connection loss). Not re-run further, per ORCH. The same suite passed 74/74 in the baseline re-run and in proof run B |
  | search-and-filters | 55 PASS + 52 ERROR ("Connection closed"), EBUSY kill | run A: 106 passed, 2 known, 1 ERROR (F13, fixed by the `clickText` wait), rc 1; run B: 107 passed, 2 known, 0 failed, rc 0; final on head: 107 passed, 2 known (D01/D02), 0 failed, 0 errored, rc 0, no crash, no EBUSY |
  | razorpay-checkout / razorpay-admin (S1 compatibility) | 30/30, 32/32 | 30/30, 32/32 |

  Crash simulation (Chrome killed while the suite reports 0 failed): exit 1. After clean closes there are 0 leftover harness profiles.
- **Mid-run failures. Working diagnosis (ORCH-accepted): a lost DevTools (CDP WebSocket) connection to a still-running Chrome.
  Not reproduced on demand; attribution in place.** The final route-sweep on `1febe21` showed it directly: `BROWSER-CRASH 11:33:57Z DevTools
  connection lost` (after 20 PASS), and Chrome's process exited only at 11:41:52Z, **8 minutes later**. Chrome had not died.
  **Correction to my earlier reports:** exit code 1 is NOT evidence of an external kill. On Windows, Puppeteer's own `kill()` runs
  `taskkill /pid <chrome> /T /F` when the driver exits, which reports code 1, and my kill simulation could not tell the two apart. Since
  `973fedc`, `BROWSER-CRASH` logs how long Chrome outlived the connection (a real kill: 0.2 s) instead.
  No pageerror or console error preceded any disconnect, and they happen on different steps (including the first route after 11 s), so **no app defect**.
  Likely contributor: load on a shared machine (about 35 Chrome and several node processes from other sessions, commit memory 22.7/26.3 GB; the root cause is unproven).
  A `taskkill` watcher (15:38–17:08) saw only harness vite-stop kills and one Claude Code process-tree kill, and none coincided.
- **Mitigation trial: CDP over stdio pipes (`E2E_CHROME_PIPE`).** Ran route-sweep with `E2E_CHROME_PIPE=1`: **no connection loss** (0 `BROWSER-CRASH`), but it failed at 70/74 with `Execution context was destroyed, most likely because of a navigation` in `route-sweep.e2e.mjs:110` (`pageFacts` right after clicking admin "Community Events" @1440). ORCH's gate (route-sweep, search-and-filters, razorpay-checkout and razorpay-admin all clean in pipe mode) was therefore **not met**, and I stopped the rest of the batch. **The default stays WebSocket**; `E2E_CHROME_PIPE=1` remains opt-in. The navigation error is a route-sweep robustness gap (it evaluates while the admin page may still navigate under load) and not an app error: that section passed 74/74 in other runs, and no pageerror or console error was logged. Fix candidate for S3 after integration: in route-sweep's admin loop, wait for navigation or settle and retry `pageFacts` once on 'Execution context was destroyed'.

## 5. Test evidence (this worktree, Node 24, Windows)

| Check | Command | Result |
|---|---|---|
| Unit | `npx vitest run` | 68 files, **926/926 passed** (921 baseline + 5 new) |
| Types | `npx tsc -p tsconfig.app.json --noEmit` | pass |
| Lint | `npx eslint .` | **0 errors, 4 warnings** (baseline 0 errors / 10 warnings) |
| Build | `npx vite build` | pass (11.9 s) |
| e2e, new | `brand-gallery`, `responsive-a11y` | 22/22, 26/26 |
| e2e, final on head (`1febe21`; `973fedc` only changes harness diagnostics) | `route-sweep`, `search-and-filters` | **FAIL, rc 1 (default WebSocket mode):** 20 PASS, then `BROWSER-CRASH` (DevTools connection lost at 11:33:57Z, Chrome exited 8 min later). One re-run (pipe mode, see below): 70/74 PASS, then `Execution context was destroyed` at admin "Community Events" @1440 (rc 1, no connection loss). Not re-run further, per ORCH. The same suite passed 74/74 in the baseline re-run and in proof run B ; 107 passed, 2 known (D01/D02), 0 failed, 0 errored, rc 0, no crash, no EBUSY |
| e2e, full 19-suite baseline | (on `15bc418`) | 19/19 pass (see the baseline report) |

UI evidence at 390/1440: `docs/testing/brand-gallery/{trek,empty,error}-{390,1440}.png`, `docs/testing/responsive-a11y/bike-page-{320,390,1440}.png`,
`admin-menu-390.png`, plus the e2e assertions above.

## 6. SQL / owner actions

- No SQL and no Edge Function changes from S3.
- Owner: decide whether to pad the inline links listed in §3 (design choice). Fix catalogue data items D01/D02 in the admin panel.

## 7. Requests to other sessions

None. (R-L6 is already fixed by S1, per ORCH.)

## 8. Open risks

- The eslint warnings that remain (4) are deliberate: `useGsap` takes caller-supplied deps (2), and adding `maxCatalogPrice` to the Shop/CategoryListing URL-sync
  effects would reset a shopper's filters when the catalogue loads (2).
- `src/components/ui/{sheet,dialog}.tsx` close buttons gained `p-1 -m-1` (the hit area grows from 16 to 24 px; the icon doesn't move). S1's `CheckoutModal` has its own
  close control and is unaffected. S1's `UserDashboard` and `OrdersManagement` dialogs use the shared `DialogContent`, so their close button gets the
  same larger hit area. No S1 file was edited, and route-sweep plus `admin-orders-layout` will show any visual regression in integration QA.
- Integration QA (task 6) is still to do on ORCH's merged SHA.
