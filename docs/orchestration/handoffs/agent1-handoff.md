# Agent1 handoffs: Frontend and UI

Written by Agent1 only. Append-only: add one block per task (or revision) at the bottom and never edit earlier blocks.
After writing, notify ORCH and stop.

## Handoff template
```
## HANDOFF <Task ID>[-r<n>]  (YYYY-MM-DD)
- Status: READY_FOR_REVIEW | PARTIAL | BLOCKED
- Branch: agent1/<task-id>-<slug>
- Base SHA → head commit SHA:
- Completed changes (file → what changed and why):
- Files touched outside the permitted list: none | <list + justification>
- Test results (command → result):
  - npm test →
  - npx tsc -p tsconfig.app.json --noEmit →
  - npx eslint <changed files> →
  - npm run build →
  - other (e2e / screenshots / SQL dry-run) →
- Acceptance criteria: 1 ✅/❌ …
- Unresolved issues / risks:
- Dependencies or requests for other agents / ORCH:
```

---

## Handoffs

## HANDOFF T-P03-A1-01  (2026-11-18)
- Status: PARTIAL (see "Unresolved issues" — all 4 listed app defects are genuinely fixed and verified; the
  e2e suite does not reach a clean 0-FAIL run, for a reason outside this task's edit permissions, explained
  in full below and in `docs/testing/e2e-repair-p03.md`'s new "Fixed" section)
- Branch: agent1/T-P03-A1-01-shop-defects @ `E:\probikers\pro-bikers\.claude\worktrees\agent-a10b68adcfac2ac58`
- Base SHA → head commit SHA: 67404ec → 9f5b453
- Completed changes (file → what changed and why):
  - `src/lib/catalogFilters.ts` (new) → pure `matchesSidebarCategory(item, appliedCategory)` extracted from
    `Shop.tsx`'s APP-1-buggy inline function, with `containsWord`/`stripVariantSuffix` helpers. Fixes: gravel
    no longer accepts every `category: "road"` bike; Triathlon/TT, E-Bikes/Electric Bikes and Frame Sets match
    structured fields and whole words only; Pre-Owned's "used" check is whole-word. Triathlon/TT also checks
    `specifications` text so the one real triathlon/TT bike (filed under `category: "road"`) is still found.
  - `src/pages/Shop.tsx` → calls `catalogFilters.ts` instead of the inline function; derives the price slider's
    max from the real catalogue max (`maxCatalogPrice`, synced via a `hasUserMovedPriceRef` guard) instead of a
    hardcoded ₹4,50,000; ties `isLoading` to the `db_products` fetch's own `.then()` instead of a fixed
    `setTimeout`.
  - `src/pages/CategoryListingPage.tsx` → same loading-race fix (fetch-driven `isLoading`). Its own category
    matching was checked for the APP-1 pattern and found clean (it only ever reads the structured `category`
    field, never name/description/colour), so it was not changed otherwise.
  - `src/lib/search.ts` → `computeSearchRelevance` now matches a query token only as an exact word, a
    whole-word plural/truncation (`isPrefixMatch`, >=4 letters), or a small typo (`isSingleEditTypo`: 1 edit,
    2 for 7+-letter queries, never a same-length substitution) of an actual word — never a raw substring or a
    loose bigram-similarity match. `stringSimilarity` itself is untouched (still used for ranking, just not
    for the match/no-match decision).
  - `src/test/catalogFilters.test.ts` (new) → 20 tests for the helper above, including the "Matte", "Electric
    Blue", "race-focused" and gravel-vs-road cases named in the task.
  - `src/test/search.catalogue.test.ts` → the four `it.fails` weaknesses that are now fixed (merida/light/tape/
    mount) converted to plain `it`; `mentions()` extended to include the `tag` field (it was missing relative
    to the app's own fields and the e2e oracle's `allText()`, which is what made the legitimate "mount" ->
    "Mountain" tag match look like a false "stray" before this fix). The 5th `it.fails` (all-words-required)
    is an unrelated, out-of-scope feature and is unchanged.
  - `tests/e2e/search-and-filters.e2e.mjs` → removed `known` tags only, for tests that now genuinely pass:
    the generic precision-test tag (SP01-09), S30, F01, F40, and `CATEGORY_MATCH_BUG`/`PILL_MATCH_BUG` entries
    for Gravel Bikes/E-Bikes/Electric Bikes/Frame Sets/Gravel & Adventure/Pre-Owned Bikes. "Triathlon / TT
    Bikes" (F06) keeps its tag unchanged — see "Unresolved issues".
  - `docs/testing/e2e-repair-p03.md` → appended a "Fixed" section with the full writeup above plus the C9
    side-effect analysis below.
  - `docs/testing/search-and-filter-test-results.json` → refreshed (reconstructed from two chunked runs, `S F`
    and `C P D`, same reason as the prior task: the full run exceeds the foreground time budget).
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` (`npx vitest run`) → **159/159 passed** (incl. the new 20 catalogFilters tests and the 4
    now-un-`.fails`'d search.catalogue tests).
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → **41 errors, 7 warnings** — same 41 errors as the baseline (verified by stashing this
    task's diff and re-running eslint on 67404ec: also 41 errors, 6 warnings); the 1 extra warning is a
    `react-hooks/exhaustive-deps` note on the new `maxCatalogPrice` sync effect (intentionally not in the dep
    array — it's meant to run once per catalogue load, not re-trigger from its own setters).
  - `npm run build` → succeeds.
  - e2e, port 8151, foreground, chunked (`S F` then `C P D`, ~320s/~290s):
    - `search-and-filters.e2e.mjs`: **86 PASS, 9 KNOWN, 14 FAIL, 0 ERROR** (109 total). Full table and root
      cause in `docs/testing/e2e-repair-p03.md`'s "Fixed" section; summary below.
    - `unpublished-visibility.e2e.mjs` → 18/18 PASS.
    - `checkout.e2e.mjs` → 9/9 PASS.
    - `asset-loading.e2e.mjs` → 32/32 PASS.
    - `order-lifecycle.e2e.mjs` → 9/9 PASS.
- Acceptance criteria:
  1. ❌ Not fully met as literally stated. Every KNOWN test this task's 4 listed defects actually cover now
     passes with its tag removed (SP01-09, S30, F01, F40, F03/F08/F09/F10/F21/F22 — 17 tests). The suite as a
     whole is not 0-FAIL/KNOWN: 14 tests that were passing before this task now fail, and F06 keeps failing
     for a different reason than APP-1. See "Unresolved issues" — this is not an app defect in any of the 14,
     and not something I could fix within this task's file permissions (only KNOWN-tag removal on
     `search-and-filters.e2e.mjs`, nothing else).
  2. ✅ `unpublished-visibility`, `checkout`, `asset-loading`, `order-lifecycle` all still pass in full.
  3. ✅ Category matching is in the pure `src/lib/catalogFilters.ts`, with unit tests covering "Matte",
     "Electric Blue", "race-focused" and gravel-vs-road.
  4. ✅ `npm test` passes, tsc is clean, lint is 41 errors (same as baseline, within the 41 cap), build
     succeeds.
- Unresolved issues / risks:
  - **The C9 fix (price slider cap) has a large, unavoidable side effect on the test suite, not the app.**
    Fixing C9 correctly makes one bike (Trek Speed Concept SLR 7, ₹8,65,799 — the catalogue's most expensive,
    previously unreachable from the Shop page by any means at all) visible wherever it genuinely belongs: the
    default listing, "Road Bikes"/"Race Road", a Trek brand filter, every sort, etc. `search-and-filters.e2e.mjs`
    (including the prior task, T-P03-A4-01) was written entirely around the *un-fixed* cap: a top-of-file
    `const CAP = 450000` and the `overCap()`/`defaultBikes()` helpers built on it are the expected-value basis
    for roughly thirty tests beyond S30/F01/F40, all of which assumed this bike would stay invisible. I
    independently re-derived the expected answer for all 14 newly-failing tests by hand against the fixture
    and confirmed the (fixed) app is correct and each test's own oracle is stale in exactly the way `CAP` would
    predict (plus two, F41/F50/F52, that additionally hardcode a keyboard-press count assuming a ₹4,50,000
    starting point). I could not fix this myself: `search-and-filters.e2e.mjs`'s permitted edit for this task
    is "removing KNOWN tags only" — not updating `CAP` or adding new tags — and doing either would have been
    exactly the kind of test-weakening I was told not to do. **Request to ORCH:** either approve a follow-up
    task to update `CAP` to `maxCatalogPrice`'s value (or drop the `overCap()`/`defaultBikes()` filtering
    entirely, since every fixture product should now be reachable) and recompute F41/F50/F52's press counts,
    or make the call that this bike should in fact stay excluded from those oracles for some reason I'm not
    aware of (in which case the C9 fix itself would need to be scoped very differently, e.g. only to the
    slider's draggable bound and not its default/applied value — see the long writeup in
    `docs/testing/e2e-repair-p03.md` for why I ruled that out: it's irreconcilable with F01 wanting all 22
    bikes shown by default from the exact same unfiltered page state F43/F44/F55 read and expect 21 from).
    Newly failing (none app bugs, all one root cause): S01, F02, F17, F24, F29, F30, F41, F42, F43, F44, F45,
    F50, F52, F55.
  - `F06` ("Triathlon / TT Bikes") keeps its `known` tag, text unchanged. APP-1 *is* fixed for it (the app
    correctly finds the Speed Concept bike via its specifications, and no longer matches "Matte"), but the
    test's own `CATEGORY_EXPECT` entry for it is run through the same `!overCap(p)` post-filter as every other
    category, which strips out the one bike it was trying to require — same root cause as above, one level
    deeper.
  - Out of this task's scope, unchanged, still `known`: F31 (missing brand filter options), F38/F39 (frame
    material / C10), C08 (duplicate brand spelling), P03/P04 (similar products ranking), D01/D02 (catalogue
    data filing). None of these were in the task's "Defects" list.
- Dependencies or requests for other agents / ORCH: see the C9/`CAP` request above. No other dependencies.

## HANDOFF T-P03-A1-02  (2026-11-18, completed by ORCH after the worker was stopped by the owner)
- Status: READY_FOR_REVIEW
- Branch: agent1/T-P03-A1-02-catalog-defects (base 407ed5b)
- Changes:
  - `src/lib/catalogFilters.ts`: frame material from specifications (with synonyms), and case-insensitive brand grouping;
  - new `src/lib/similarProducts.ts`: same sub-category, then brand, then keywords, then type fallback;
  - Shop.tsx, CategoryListingPage.tsx and DBProductPage.tsx wired to the new helpers;
  - CategoryListingPage.tsx: the price ceiling is now derived from the catalogue, which fixes the same C9 bug Shop.tsx had (500000 remains only as the pre-load fallback);
  - KNOWN tags removed only for the fixed tests.
- Results:
  - the worker's final foreground run of search-and-filters: 107 passed, 2 KNOWN (D01/D02, catalogue data), 0 failed;
  - ORCH re-ran npm test 366/366, tsc 0, lint 39 (base 39) and build OK;
  - asset-loading screenshots that the e2e run regenerated were reverted.

## HANDOFF T-P08-A1-01  (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent1/T-P08-A1-01-storefront @ `E:\probikers\pro-bikers\.claude\worktrees\agent-a5e4533c49bb8594e`
- Base SHA → head commit SHA: cf72208 → ad365a6
- Completed changes (file → what changed and why):
  - `src/lib/storeInfo.ts` (new) → `STORE` exports `name, addressLine, city, region, country,
    phoneDisplay, whatsappNumber, whatsappUrl(text?)`. `addressLine`/`city`/`region`/`country` come from
    Contact.tsx's existing text ("Pro-Bikers Store, Chennai, Tamil Nadu, India"). `whatsappNumber` is the
    placeholder `919876543210` with the required `// TODO(owner): confirm the real WhatsApp number` comment.
  - Swapped every hard-coded occurrence of the two stray numbers (`919876543210`, `919884057575`) into
    `STORE` across the 16 files found by grep: `src/components/{community/constants.ts, EventSupport.tsx,
    Footer.tsx, Header.tsx, RentalBikes.tsx, WhatsAppButton.tsx, home/ContactCardsSection.tsx,
    home/CTASection.tsx, home/JoinTheRide.tsx, home/StoreShowcaseSection.tsx}`, `src/pages/{ApparelAccessoryPage.tsx,
    Contact.tsx, DBProductPage.tsx, ProductPage.tsx, ScheduleAppointment.tsx, Services.tsx}`. Also
    `src/components/CheckoutModal.tsx`'s `STORE_PICKUP_ADDRESS` (was the placeholder string `"Pro Bikers
    store, Chennai"`) now reads `${STORE.addressLine}, ${STORE.city}`.
    - `src/components/community/constants.ts` is inside Slice B's `src/components/community/**` ownership;
      I touched only its one `WHATSAPP_URL` line (now `STORE.whatsappUrl()`), per the contract's explicit
      "every file that contains a WhatsApp number... to swap in STORE only" grant. No other line in that
      file was touched.
  - `src/test/storeInfo.test.ts` (new) → walks every `.ts/.tsx/.js/.jsx/.css/.json` file under `src/` (node
    environment) and fails if either banned number appears anywhere outside `storeInfo.ts`. The banned
    numbers are built via string concatenation in the test itself so the test file's own source text never
    contains the literal full digit string (otherwise it would fail its own scan).
  - `src/App.tsx` (route redirects only) → `/product/component/:id`, `/product/apparel/:id`,
    `/product/accessory/:id` now render a new tiny `RedirectToDbProduct` component
    (`<Navigate to={`/db-product/${id}`} replace />`) instead of the always-empty static
    `ApparelAccessoryPage` (its own `products` array is permanently `[]`, so it always immediately
    `<Navigate to="/shop" />`'d anyway). Removed the now-unused `ApparelAccessoryPage` import.
  - `src/components/home/HotDealsGrid.tsx`, `NewArrivalsGrid.tsx` → rewritten to fetch `db_products`
    (`is_active=true`, same filter as `Shop.tsx`) instead of filtering the permanently-empty static
    `bikes`/`products` arrays, render via `DbProductCard`, and `return null` (hide the whole section) once
    loaded with zero matches — no more empty-grid-under-a-live-heading shell.
  - `src/components/home/SummerSaleBanner.tsx` → same fix: fetches `db_products`, filters
    `on_sale`/`tag === "Sale"`/`original_price > price`, renders via `getPrimaryProductImage` and links to
    `/db-product/:id` (was `/product/:id`, dead), hides the whole promotional section (countdown included)
    when there is nothing on sale instead of showing a "No sale items" message under a live countdown timer.
  - `src/components/Header.tsx` → the bike mega-menu's `getBikesForCategory` was filtering the permanently-
    empty static `bikes` array (confirmed as a live, currently-reachable defect in
    `docs/probikers-product-system-audit.md` — "category hover previews are empty"). Rewrote it to filter a
    newly-fetched `db_products` (`is_active=true`, `type="bike"`) list, reusing `matchesSidebarCategory` from
    `src/lib/catalogFilters.ts` (same category rules as Shop's sidebar) plus the existing "sale" branch logic.
    Category links now go to `/db-product/:id`. The existing fallback text ("Explore our collection online
    or at the store") still covers a category with genuinely no matches — verified by e2e for both the
    real-data and empty-state paths. Also swapped the two hard-coded WhatsApp/tel links in the mobile menu.
  - `vercel.json` (shared, granted) → added a `headers` block: `Content-Security-Policy`,
    `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy:
    strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (locks down camera/mic/
    geolocation/payment/etc., none of which the app uses). CSP origins list and reasoning below.
  - `docs/security/csp.md` (new) → one row per CSP directive with the exact file/line that justifies it, plus
    a documented known gap (a legacy admin-only document-preview iframe) and a note asking the owner to check
    the browser console once after deploy, as the contract requires.
  - `src/test/vercelHeaders.test.ts` (new, not in the contract's ownership list but explicitly asked for in
    the task brief) → parses the real `vercel.json`, asserts all 6 headers exist on the catch-all `"/(.*)"`
    rule, `X-Content-Type-Options`/`X-Frame-Options` have their exact required values, the CSP's
    `default-src` is `'self'` with no wildcard, `script-src` has no `unsafe-inline`/`unsafe-eval`, and the
    Supabase/EmailJS/Google Fonts origins are present.
  - `index.html` (granted) → replaced the Lovable leftovers (`twitter:site: "@Lovable"`, `og:image`/
    `twitter:image` pointing at a `*.lovable.app` preview screenshot URL) with `/hero-bike.png` (exists in
    `public/`) for both image tags, and removed `twitter:site` entirely rather than invent a real handle.
    Title/description were already ProBikers-correct; left unchanged.
  - `src/lib/emailjs.ts` → removed the unused `sendAdminNotification` (confirmed zero call sites) and its
    `VITE_EMAILJS_TEMPLATE_ID_ADMIN` reference. `.env.example` already had no `VITE_EMAILJS_TEMPLATE_ID_ADMIN`
    entry to remove (only `docs/readiness/environment-checklist.md` and the phase-08 contract itself still
    mention it — both out of this task's ownership, left alone).
  - `tests/e2e/storefront-hygiene.e2e.mjs` (new) → asserts (against the fake-Supabase fixture, port 8153):
    `/product/accessory|apparel|component/:id` all land on `/db-product/:id` and render the real product
    (not a broken page); the landed page's "Enquire Now" `window.open` call uses `STORE.whatsappNumber`;
    every `wa.me`/`tel:` link on the home page (both 390px and 1440px) and the Contact page uses
    `STORE.whatsappNumber`; the Header mega-menu shows real `db_products` for "Mountain Bikes" (4 fixture
    bikes) and shows the clean fallback text for "Frame sets" (0 fixture matches); no horizontal overflow at
    390/1440px; the Contact page's address text is the centralised one.
    - Implementation note: Puppeteer's native `elementHandle.hover()` did not reliably trigger React's
      `onMouseEnter` on the Header's dropdown wrapper `<div>`s in this headless run (the actual hover target
      is one DOM level below the handler). The test dispatches a real, bubbling `mouseover`/`mousemove`
      pair on the matched element instead, which is deterministic. Also: `document.body.innerText` applies
      the element's CSS `text-transform: uppercase`, so the fallback-text assertion matches
      case-insensitively.
- Files touched outside the permitted list: `src/test/vercelHeaders.test.ts` — not named in the contract's
  Slice A ownership list, but the task brief explicitly asked for "a vitest check that parses vercel.json and
  asserts the headers exist and that the CSP contains no unsafe-eval." No other owner's files were touched
  (confirmed `src/pages/Shop.tsx` and `src/pages/CategoryListingPage.tsx` untouched — see below).
- Test results (command → result):
  - `npm test` (`npx vitest run`) → **396/396 passed** (22 test files), including the two new test files.
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → **39 errors, 8 warnings** — exactly the contract's cap, and none of the 39 errors are in
    any file this task touched (all are pre-existing, in `ArrowCta.tsx`, `motion.ts`, `search.ts`,
    `upload.ts`, `utils.ts`, `CategoryListingPage.tsx`, `DBProductPage.tsx`, `ProductPage.tsx`,
    `SalesPage.tsx`, `Shop.tsx` — the few `any`/empty-block errors I did touch the file for, e.g.
    `DBProductPage.tsx`/`ProductPage.tsx`, are all on lines I did not modify).
  - `npm run build` → succeeds (`vite build`, no errors; only the pre-existing >500kB main-chunk warning).
  - e2e, port 8153, foreground, `timeout 600`, env `VITE_SUPABASE_URL=https://e2e-fake.supabase.co
    VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8153`:
    - `storefront-hygiene.e2e.mjs` (new) → **19/19 PASS**.
    - `asset-loading.e2e.mjs` → **32/32 PASS**.
    - `checkout.e2e.mjs` → **9/9 PASS**.
    - No crash; nothing was left listening on 8153 afterwards (confirmed via `netstat`). The four PNG
      screenshots `asset-loading.e2e.mjs` regenerates under `docs/testing/asset-delivery/` were reverted with
      `git checkout --` before committing, since that file set is not part of this task's ownership.
- Acceptance criteria: all of Slice A item 1-5 met —
  1. ✅ `STORE` centralises address/phone/WhatsApp; all 16 files + Contact.tsx + CheckoutModal swapped;
     `storeInfo.test.ts` enforces it.
  2. ✅ Dead `/product/{component,apparel,accessory}/:id` routes redirect to `/db-product/:id`;
     `HotDealsGrid`/`NewArrivalsGrid`/`SummerSaleBanner`/Header mega-menu all read `db_products` or hide
     cleanly; `ProductPage`'s static-bike branch and `ApparelAccessoryPage`'s static path still compile and
     never show a broken page (both still have their own `<Navigate to="/shop" />` guard; verified by
     `tsc`/`build`).
  3. ✅ CSP allows exactly self, Supabase (`https`+`wss`), EmailJS, Google Fonts, `https:`/`data:`/`blob:` for
     images, plus the one YouTube iframe embed and a Supabase/`data:`/`blob:` `frame-src` for the admin PDF
     preview — all found by grepping the actual source, documented in `docs/security/csp.md`; no
     `unsafe-eval`; `unsafe-inline` only on `style-src`. HSTS/nosniff/Referrer-Policy/XFO/Permissions-Policy
     all added. Owner-check note included per the contract.
  4. ✅ `index.html`'s OG/Twitter meta replaced; `og:image`/`twitter:image` point at `public/hero-bike.png`.
  5. ✅ `sendAdminNotification` and its `VITE_EMAILJS_TEMPLATE_ID_ADMIN` reference removed; `.env.example`
     already had no matching entry.
- Unresolved issues / risks:
  - **Dead code I fixed but could not exercise end-to-end.** `HotDealsGrid`, `NewArrivalsGrid` and
    `SummerSaleBanner` are not mounted on any route (pre-existing — confirmed in
    `docs/performance/asset-delivery-notes.md` #9 and `docs/probikers-product-system-audit.md`: "not used
    anywhere, only `FeaturedGear` is on the home page"). I fixed all three for correctness/hygiene per the
    contract's explicit item 2 instruction, and confirmed via `tsc`/`build`/lint that they compile cleanly,
    but there is no e2e path to exercise them against real data since nothing renders them. If ORCH wants
    them actually live on the home page, that is a product decision outside this task's scope (wiring a new
    section into `Index.tsx`, which is not in Slice A's ownership) — flagging it rather than doing it
    unasked.
  - **CSP `frame-src` includes `https://*.supabase.co data: blob:`** for `ServicesManagement.tsx`'s (Agent3
    ownership) admin document-preview iframe, which can show a legacy pre-Supabase-Storage external URL
    unchanged for old records. If any such record is still live, that one admin-only preview would be CSP-
    blocked. Documented as a known gap in `docs/security/csp.md` with the required "owner checks the browser
    console once after deploy" note. I did not widen `frame-src` to a bare `https:` to cover this guess,
    since that would meaningfully widen the attack surface for a single admin-only edge case; narrower is the
    right default until the owner confirms whether any legacy URLs remain.
  - **Hard-coded numbers/addresses observed in `Shop.tsx`/`CategoryListingPage.tsx` (not touched, per
    instructions — both owned by T-P03-A1-02):**
    - Neither file contains the WhatsApp numbers `919876543210`/`919884057575` or any store address text.
    - `Shop.tsx:93` — `DEFAULT_PRICE_CEILING = 450000`, the price slider's fallback ceiling before the live
      catalogue loads (already correctly derived from the real catalogue's max price once loaded — see the
      file's own "C9 fix" comment at line 161 — this one is intentional, not a bug).
    - `CategoryListingPage.tsx` — the same `500000` price-slider ceiling is hard-coded **seven times**
      (lines 40, 48, 314, 505-506, 689, 697, 830) instead of being derived from the loaded catalogue's actual
      max price the way `Shop.tsx`'s `maxCatalogPrice` now is (same C9 pattern, just not applied here). Not a
      WhatsApp number or address, so out of my swap scope, but flagging since it is the same category of bug
      Shop.tsx already fixed and T-P03-A1-02 owns this file.
- Dependencies or requests for other agents / ORCH: none blocking. See the two flags above (unmounted Grid/
  Banner components; `CategoryListingPage.tsx`'s un-derived `500000` ceiling) for ORCH's awareness/next-task
  planning.

## HANDOFF T-P09-A1-01  (2026-11-19)
- Status: READY_FOR_REVIEW
- Branch: agent1/T-P09-A1-01-security-fixes @ `E:\probikers\pro-bikers\.claude\worktrees\agent-acbff91de7b079797`
- Base SHA → head commit SHA: 21cb3c1 → 10e2f19
- Scope: Slice F of `docs/orchestration/phase-09-fix-contract.md` (P9-04, P9-05, P9-09 UI, P9-12, P9-16), plus
  a mid-task addition from ORCH extending ownership to cover R-02, R-03, R-06, R-07, R-08, R-09, R-10 and
  R-12 from `docs/testing/phase-09-code-review.md` (review of `5f955b2..4441755`).
- Completed changes (file → what changed and why):
  - `src/lib/safeRedirect.ts` (new) → P9-04. `safeRedirect(raw, fallback = "/dashboard")` returns `raw` only
    if it starts with exactly one `/`, not `//`/`/\`, and carries no scheme (defence-in-depth regex for a
    disguised `/scheme:` form too). `src/pages/Auth.tsx` uses it for the `?redirect=` query value everywhere
    it's read (one call site: the `const redirect = ...` line feeding the post-login `navigate(redirect)`).
  - `src/components/admin/ProductsManagement.tsx` → P9-05. `STORAGE_SETUP_SQL` (now exported for the test)
    is the exact text of `supabase/sql/phase-02/004_storage.sql`'s product-images section — the bucket
    upsert, the 6 legacy-policy drops (`Allow public read/insert/update/delete product-images`, `Public
    Access`, `Allow all storage access`), and the 4 new least-privilege policies with full `CREATE POLICY ...
    FOR <verb> USING/WITH CHECK` statements — replacing the old `DROP POLICY IF EXISTS "..." FOR UPDATE USING
    (...)` syntax error that also never dropped the legacy policies. The modal copy now also names the
    source file.
  - `src/components/ReviewSection.tsx` → P9-09 (UI). Submitting a review now shows "Thanks! Your review will
    appear after moderation." instead of "Review submitted! Thank you."
  - `src/components/admin/ReviewsManagement.tsx` → P9-09 (UI). A local `AdminProductReview` type (extends
    `ProductReview` with an optional `is_approved`, since the column is Agent2's parallel SQL work and
    `src/lib/supabase.ts` is a shared file I can't edit) treats `is_approved !== false` as approved (matches
    Agent2's backfill-to-`true` for existing rows). Added: a pending count in the header, a
    "Pending (N)"/"Showing Pending (N)" filter toggle, a per-review "Pending moderation" badge, and an
    Approve/Hide button that does a direct `update({ is_approved })` (the existing admin UPDATE policy
    already allows this) with its own `.select("id")` failure check, toast and `logAdminActivity` call,
    matching the existing reply-handling pattern in the same file.
  - `src/lib/legacyMedia.ts` (new) → P9-16. `ALLOWED_LEGACY_MEDIA_TYPES` (`image/png`, `image/jpeg`,
    `image/webp`, `application/pdf`), `isAllowedLegacyMediaType()`, and a pure `parseDataUrl()` that extracts
    a base64 `data:` URL's declared type and payload without trusting it for anything beyond the allow-list
    check.
  - `src/components/admin/ServicesManagement.tsx` → P9-16. `handleOpenInNewTab` now rejects (toast
    "Unsupported legacy file") any legacy `data:` URL whose declared MIME type isn't allow-listed, instead of
    building a `blob:` with the attacker-chosen type and opening it. `openPreview`/the `<img>`/`<iframe>`
    preview path is untouched — the finding and the contract both scope this to the "open in new tab" action.
  - `src/pages/Auth.tsx` → P9-12 / R-03 / R-09. Sign-up shows the same neutral message
    ("If this email can be used, you'll receive a confirmation email shortly.") whenever `signUp` doesn't
    return a genuine, non-enumeration error — covering both an explicit "already registered" `AuthError`
    (confirmations off) and Supabase's actual confirmations-on behaviour (success, no error, empty
    `data.user.identities`), without ever inspecting `identities` (R-03: the response is identical either
    way, so it can't be used to probe). The string "already exists" no longer appears anywhere in the file.
    Also (R-09): `?tab=` is whitelisted to `login`/`signup` (anything else falls back to `login`); a
    successful password reset keeps the recovery session and navigates to `/dashboard` with "Your password
    has been reset. You're signed in." instead of pointing back at a login tab; `?type=recovery` optimistically
    shows the reset form (matching a real link, which also fires the `PASSWORD_RECOVERY` auth event) and then
    calls `supabase.auth.getSession()` to correct to a new "Link Expired" view (with a "Request a new reset
    link" button that reuses the existing forgot-password flow) if no session ever materialises.
  - `src/components/CartDrawer.tsx` → R-02. `hasBlockingIssues` now checks only
    `item.issues?.unavailable || item.issues?.insufficientStock` (never `priceChanged`, which is purely
    informational), and a `useEffect` keyed on `isOpen` calls the cart's existing `revalidate()` every time
    the drawer opens, not only when the checkout modal opens.
  - `src/lib/cart.ts` → R-02 only (kept away from `parseRpcError`, which Agent2 is extending in parallel in
    the same file). `updateLineQuantity` now clears a line's `issues` whenever its quantity changes, since a
    stale flag was computed against the old quantity.
  - `src/lib/upload.ts` → R-06. `checkStorageBucketHealth` now returns `{ available: false, message }` for
    **every** `list()` error (network failure, 401/403, CORS, 5xx, ...), not only one containing "not found";
    the "not found" case keeps its specific message.
  - `src/pages/SalesPage.tsx` → R-08. `getSaleItemProps`'s `rating` restores `rating || 5` semantics (a
    rating of exactly 0, or missing, sorts as 5 — the lint-only refactor made a literal 0 sink instead). The
    `open-box`/`new-take-offs` fallback filter now uses a new `rawTag`/`originalPriceCamelOnly` pair (exact
    case `"Sale"`, camelCase `originalPrice` only) instead of the lowercased/either-case `tag` and
    either-snake-or-camel `originalPrice` the main matching logic uses elsewhere, restoring the narrower
    pre-`8b72717` fallback. No `any`; `npx eslint src/pages/SalesPage.tsx` stays at 0 errors (1 pre-existing
    `exhaustive-deps` warning, unchanged).
  - `src/test/safeRedirect.test.ts`, `src/test/legacyMedia.test.ts`, `src/test/productsManagement.storageSql.test.ts`,
    `src/test/reviewSection.test.tsx`, `src/test/reviewsManagement.test.tsx`, `src/test/cartDrawer.test.tsx`,
    `src/test/upload.test.ts` (all new) and `src/test/auth.test.tsx`, `src/test/cart.test.ts` (extended) →
    unit coverage for every item above, including P9-04's five required cases
    (`//evil.example`, `/\evil`, `https://evil`, `javascript:alert(1)`, `/dashboard?x=1`), P9-12's duplicate
    old assertion rewritten plus a new `identities: []` case (R-03), R-02's priceChanged-is-non-blocking and
    quantity-change-clears-issues cases (component-level in `cartDrawer.test.tsx`, pure-logic in
    `cart.test.ts`), R-06's 6 error-shape cases, R-09's `?tab=foo` and "invalid or expired" cases, and R-12's
    "Only 1 unit available."/"Only N units available."/"Out of stock." message-text cases for both
    variant and non-variant lines.
  - `tests/e2e/security-fixes.e2e.mjs` (new, port 8271) → asserts the four things the contract named: a
    mocked login with `?redirect=//evil.example/phish` stays on-origin and lands on the sanitized
    `/dashboard` (plus a control case proving a safe `?redirect=/orders` still works); the review "awaiting
    moderation" message; a duplicate-email sign-up never says "already exists" and shows the neutral message;
    no horizontal overflow at 390/1440px on `/auth` and a product page with the review form open.
  - `tests/e2e/lib/harness.mjs` → added an opt-in `authHandlers` option to `openPage` (same additive pattern,
    same backwards-compatible default `{}`, as the existing `rpcHandlers`/`writeHandlers`), answering
    `POST /auth/v1/<name>` so a test can simulate a successful `signInWithPassword`/`signUp` without ever
    reaching real Supabase. This file is not in Slice F's literal ownership list (`tests/e2e/*`, not
    `tests/e2e/lib/*`), but there was no way to drive the "mocked login" assertion the contract explicitly
    requires without it; flagging as a deviation rather than silently going out of scope.
  - `tests/e2e/checkout.e2e.mjs` → R-02. New block: seeds a cart line with a stale price (so the drawer's new
    revalidate-on-open genuinely detects a client-side `priceChanged`), confirms "Place Order" stays enabled
    and the "The price has changed." text appears, closes the checkout modal without retrying, reopens the
    drawer and confirms it's still not blocked, then completes a real checkout — reproducing the exact
    dead-end repro steps from R-02's finding and proving they no longer dead-end.
  - `tests/e2e/delivery.e2e.mjs`, `tests/e2e/storefront-hygiene.e2e.mjs` → R-10 / R-07. Both now read the
    expected pickup address / WhatsApp and phone numbers out of the real `src/lib/storeInfo.ts` source file
    (via a small regex-based extractor, since Node can't `import` a bare `.ts` file without a loader) instead
    of a literal that had gone stale when the owner's numbers changed. storefront-hygiene also now correctly
    distinguishes `tel:` links (`STORE.phoneNumber`, 919884057575) from `wa.me` links (`STORE.whatsappNumber`,
    919142666663) — they're two different numbers, which the old single hard-coded constant had conflated.
- Files touched outside the permitted list: `tests/e2e/lib/harness.mjs` (see above — additive-only, same
  established pattern as three prior extensions already in the file). No other file outside the Slice F list
  or ORCH's extension list was touched.
- Test results (command → result):
  - `npm test` (`npx vitest run`) → **609/609 passed** (40 test files).
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → **0 errors, 10 warnings** — identical warning set/count to the pre-task baseline
    (`react-hooks/exhaustive-deps` in `ServiceRequestForm.tsx`, `motion.ts` (×2), `CategoryListingPage.tsx`
    (×2), `SalesPage.tsx`, `Shop.tsx` (×2), plus `ReviewSection.tsx` and `SummerSaleBanner.tsx`, both
    pre-existing and unrelated to my edit in `ReviewSection.tsx`). No new errors or warnings.
  - `npm run build` → succeeds (`vite build`, no errors).
  - e2e, port 8271, foreground, `timeout 600`, env `VITE_SUPABASE_URL=https://e2e-fake.supabase.co
    VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8271`:
    - `security-fixes.e2e.mjs` (new) → **19/19 PASS**.
    - `checkout.e2e.mjs` → **13/13 PASS** (9 original + 4 new R-02 checks).
    - `delivery.e2e.mjs` → **19/19 PASS** (including the previously-failing R-10 check, now fixed).
    - `community.e2e.mjs` → **13/13 PASS**.
    - `storefront-hygiene.e2e.mjs` → **19/19 PASS** (R-07's 6 previously-failing checks, now fixed).
    - `service-lifecycle.e2e.mjs` → **14/14 PASS**.
    - No crash. Nothing was left listening on 8271 afterwards (confirmed via `netstat`). One run of
      `community.e2e.mjs` collided with a `checkout.e2e.mjs` run I had left backgrounded by the harness after
      it exceeded my shell tool's 120s default timeout (two `ensureServer()`/`stop()` lifecycles fighting
      over the same port) — re-ran both cleanly afterwards, one at a time, in the foreground; see
      "Unresolved issues" below.
  - `git status` is clean of anything under `docs/testing/` (no screenshots were regenerated by this task's
    e2e runs).
- Acceptance criteria:
  1. ✅ P9-04 — `safeRedirect.ts` + unit tests for the 5 named payloads + `/dashboard?x=1`; `security-fixes.e2e.mjs` proves it end-to-end with a mocked login.
  2. ✅ P9-05 — `STORAGE_SETUP_SQL` is syntactically valid and verbatim-matches `phase-02/004_storage.sql`'s product-images section; unit test asserts no `DROP POLICY ... FOR UPDATE USING` and that every legacy policy is dropped.
  3. ✅ P9-09 (UI) — moderation message + Approve/Hide/Pending filter/pending count, all unit- and e2e-tested.
  4. ✅ P9-12 — neutral message covers both the explicit-error and the real (`identities: []`) Supabase shape; "already exists" removed from the file entirely.
  5. ✅ P9-16 — allow-list helper + unit tests + wired into the one call site the finding named.
  6. ✅ R-02, R-03, R-06, R-07, R-08, R-09, R-10, R-12 — each addressed as described above, with tests.
- Unresolved issues / risks:
  - **R-02's e2e proof relies on a seeded stale cart price, not a real server-side price change.** The
    harness's `db_products` fixture handler serves the frozen JSON fixture verbatim (it doesn't support
    mutating a product's price for one test run), so I couldn't make `CheckoutModal`'s own `revalidate()`
    (called after a `price_changed` RPC error) detect a *server-driven* price mismatch inside this harness —
    that half of R-02's original repro (RPC says price_changed, then revalidate() confirms a real DB price
    diff) is still only proven by the pre-existing `checkout.e2e.mjs` retry scenario at the RPC-response
    level, not at the `applyRevalidation` level. I instead seeded a deliberately stale `price` directly into
    the persisted cart (same technique the pre-existing viewport-check block already uses) so
    `CartDrawer`'s new revalidate-on-open and `applyRevalidation` genuinely produce a `priceChanged` issue,
    which is the actual code path R-02 is about (the drawer's blocking logic and `updateLineQuantity`'s stale
    issue, both of which are independent of *how* the price mismatch was discovered). The pure-logic
    `cart.test.ts` additions cover the `applyRevalidation`+server-price-change combination directly and don't
    have this limitation.
  - **`tests/e2e/lib/harness.mjs` touched outside Slice F's literal ownership** (see above) — a deliberate,
    minimal, additive-only change (one new opt-in option, zero effect on any existing test that doesn't pass
    it), following the exact pattern of three earlier extensions already in the file by other agents/phases.
    Flagging for ORCH's review rather than treating it as implicitly authorized.
  - **R-08 has no new automated test.** ORCH's instruction for R-08 named only "type safety stays, lint 0
    errors" as the bar (unlike R-02/R-03/R-06/R-09/R-12, which explicitly said "add tests"), and
    `SalesPage.tsx` has no existing test file; adding one would mean either extracting currently-inline logic
    into a separate testable module (a larger refactor than this fix) or writing a heavy component test
    against its DB-fetching, static-data-merging page. Verified by direct comparison against the file as it
    stood at `8b72717^` instead (see the diff in this handoff). If ORCH wants a regression test specifically
    for `getSaleItemProps`/the open-box fallback, say so and I'll extract it into `src/lib/` next.
  - **`src/lib/supabase.ts` was not touched for P9-09's `is_approved` column**, per the shared-file rule —
    `ReviewsManagement.tsx` uses a local `AdminProductReview` type instead. Once Agent2's SQL lands and
    `ProductReview` itself gains `is_approved`, this local type becomes redundant (harmless, but ORCH may
    want it folded in during integration).
- Dependencies or requests for other agents / ORCH:
  - Agent2's `product_reviews.is_approved` column and the `too_many_open_bookings`/`idempotency_conflict`
    `parseRpcError` cases are both assumed, not yet landed in this branch (per the contract, built against
    the contract, not against Agent2's branch). `src/pages/ScheduleAppointment.tsx` and
    `src/components/services/EstimateApproval.tsx` already route every RPC error through `parseRpcError`, so
    no frontend change is needed there once Agent2 adds the two new cases — confirmed by reading both files,
    not changed (neither is in Slice F's ownership).
  - Please confirm the `tests/e2e/lib/harness.mjs` `authHandlers` addition is acceptable, or redirect me to a
    different mechanism for the "mocked login" e2e assertion if not.
