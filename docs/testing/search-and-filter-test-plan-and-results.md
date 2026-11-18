# ProBikers Shop: search, filter and "similar products" testing

Written for: the ProBikers owner/developer, to see what works, what does not, and how to re-run the tests.
Run date of the recorded results: 28 Oct 2026 (browser tests) and 29 Oct 2026 (unit tests).

## 1. What was tested

| Area | What we check |
|---|---|
| Search | A shopper types a word; every product that contains it appears, the best matches come first, spelling mistakes and plurals still work, capitals/spaces do not matter, nonsense returns nothing. |
| Search precision | Products that do **not** contain the word should not be listed. |
| Shop filters | Category buttons, top pills, brand, colour, frame material, price slider, sort order, combinations, pagination, "clear filters". |
| Accessories / apparel pages | Their own category and filter controls. |
| Similar products | The "similar" list on a product page is relevant to the product viewed. |
| Data sanity | Products are filed in the right category and have a recognisable colour. |

## 2. How it is tested (safe by design)

- **Frozen test data:** 80 real products copied from the product backup (`tests/fixtures/catalogue.fixture.json`, rebuilt by `tests/fixtures/build-catalogue-fixture.mjs`). Test products are excluded.
- **No live database is touched.** A headless Chrome opens the real site; every Supabase request is answered from the frozen data and every write attempt is refused and counted.
- **Independent expected answers.** Each test states in plain rules what should appear (for example "every product with *giro* in its name or brand"), computed from the data, not from the site's own code.
- Failures are tagged **known** when they match a defect in the product-system audit (C9, C10) or **new** when this testing found them.

## 3. How to run

```
npm run dev                                    # or let the test start the server itself
node tests/e2e/search-and-filters.e2e.mjs      # all browser tests (about 10-15 minutes)
node tests/e2e/search-and-filters.e2e.mjs S F  # only groups starting with S or F
npx vitest run src/test/search.catalogue.test.ts   # search-function unit tests (about 1 minute)
```
Browser results are written to `docs/testing/search-and-filter-test-results.json`.

## 4. Results

**Browser tests: 109 run, 84 passed, 25 failed. Unit tests: 31 run, 31 passed** (5 of these deliberately assert the known search weaknesses with `it.fails`, so they pass while the weakness exists and will flag when it is fixed).

### Works correctly
- Every product whose name/brand contains the search word is found, and ranked first (trek, giro, cannondale, marlin, helmet, pump, tape, shoe and others).
- Typos and plurals (helmt, marlinn, cannondal, helmets) still find the intended products first.
- Capitals and extra spaces do not change results; nonsense words give "no matches".
- Brand, colour, sort (price low/high, name), pagination, combined filters and clear-filters give the correct products.

### Defects found

| # | Defect | Tests | Effect for a shopper |
|---|---|---|---|
| 1 | Search is padded with unrelated products by loose spelling matching ("merida" matches *riders*, "light" matches *high*, "tape" matches *shape*, "pump" matches Marin/Trek bikes). | SP02-SP07, SP09 | Searching "merida" says 26 products found; only 2 are Merida. |
| 2 | Price slider stops at ₹4,50,000, below the dearest bike (₹8,65,799). | F01, F40, S30 (**known C9**) | Trek Speed Concept SLR 7 is hidden by default and cannot be found by search either. |
| 3 | Category buttons with the wrong rules: Gravel Bikes and Gravel & Adventure list all 11 road bikes; E-Bikes and Electric Bikes list 3 non-electric bikes; Triathlon/TT lists a road bike ("Matte" contains "tt"); Pre-Owned lists a road bike ("focused" contains "used"); Frame Sets lists 2 complete bikes. | F03, F06, F08, F09, F10, F21, F22 | Customers see bikes that are not what the button says. |
| 4 | Frame Material filter returns nothing for any option. | F38, F39 (**known C10**) | Choosing Carbon or Aluminum empties the page. |
| 5 | Brand filter has no option for Wilier, Marin or Avanti. | F31 | Those brands cannot be selected. |
| 6 | Duplicate brand options "TOKEN" / "Token". | C08 | Same brand appears twice. |
| 7 | "Similar products" only filters by product type: a road bike's page can show mountain/hybrid bikes, and no Trek road bikes on a Trek road bike's page although five exist. | P03, P04 | Similar items are weakly related. |
| 8 | Data issues: Trek Marlin 4 Gen 3 filed as "race-road"; Trek Dual Sport 3 Gen 5 (Pennyflake) has no recognisable colour. | D01, D02 | Wrong category and the colour filter misses it. |

Other failures in the run were test-oracle mistakes that were fixed before the final run; none of the 25 remaining failures is a test error.

### Not the shopper's fault but worth knowing
The wheel-size filter has the same flaw as frame material in code, but no control for it is shown on the page, so it is unreachable (the audit has been corrected).

## 5. Limitations
- Uses a frozen 80-product slice, not the live catalogue; new products or edits are not covered until the fixture is rebuilt.
- Chromium (headless) at desktop width only; no mobile or other browsers.
- Supabase is simulated; real network, RLS and image loading are not exercised.
- "Similar products" is judged against what the site intends (same product type); the sub-category and brand criteria in P03/P04 are a quality expectation, not a current feature.

## 6. Suggested fix order
1. Tighten loose word matching (defect 1) and add the 450k+ price range (defect 2).
2. Correct category rules (defect 3) and the frame-material and brand filters (4, 5, 6).
3. Improve "similar products" ranking by sub-category and brand (7), then clean the data (8).
After each fix, re-run the tests and remove the matching `known`/`it.fails` marker.
