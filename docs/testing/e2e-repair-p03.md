# e2e repair (P03, T-P03-A4-01)

Root-cause writeup for the 15 failures the task cited (`search-and-filters.e2e.mjs`: S01-S04, SP02-SP07, SP09,
S30; `unpublished-visibility.e2e.mjs`: `[published]` Shop search / Shop bike listing / Accessories listing),
plus everything else the investigation turned up. Evidence (screenshots + page text) is under
`docs/testing/e2e-repair-p03/`.

## Summary

Two harness bugs, not test staleness in the usual sense, caused almost all of it:

1. **Draft vs. applied filter state (introduced by c18a646).** `Shop.tsx` and `CategoryListingPage.tsx` now hold
   a "draft" selection (category/brand/colour/frame-material/price) that only takes effect once "Apply Filters"
   is clicked (`handleApplyFilters`, `src/pages/Shop.tsx:423-432`; `applyFilters`, `src/pages/CategoryListingPage.tsx:670-677`).
   Every pre-existing sidebar/brand/colour/frame-material test clicked the filter and read results immediately,
   so it saw the **unfiltered** list. This affected far more tests than the 12+3 the task cited: F02, F04, F05,
   F07, F11-F16, F24-F30, F32-F37, F41, F42, F50-F54, C03-C06 (29 tests) all failed this way before the fix.
   Evidence: `docs/testing/e2e-repair-p03/01-draft-not-applied*`.
2. **`settle()` races the catalogue fetch.** The loading skeleton (`isLoading`, a fixed `setTimeout(800)`,
   `src/pages/Shop.tsx:187-191`) hides on its own timer, independent of the async Supabase fetch
   (`src/pages/Shop.tsx:130-137`). The old `settle()` (`tests/e2e/lib/harness.mjs`) only waited for the skeleton
   to disappear, so a test could read the page while real data was still in flight and see a transient
   "No Matches Found". This is what the task's "S01-S04" and the 3 `[published]` failures in
   `unpublished-visibility.e2e.mjs` actually were — flaky, not deterministic (we reproduced S02 failing this way;
   which exact index loses the race depends on machine timing). Evidence: `docs/testing/e2e-repair-p03/02-settle-race*`.
3. **One genuine, previously-undocumented app bug (APP-1):** `matchesSidebarCategory()` (`src/pages/Shop.tsx:196-258`)
   matches several categories on a loose substring of the name/description/tag instead of a structured field.
   Evidence: `docs/testing/e2e-repair-p03/03-app1-*`.
4. Everything else failing was already a documented, pre-existing app/data defect from before c18a646
   (`docs/testing/search-and-filter-test-plan-and-results.md`): loose word-match padding in search, the price
   slider's ₹4,50,000 cap, the frame-material field mismatch, missing brand filter options, a duplicate brand
   spelling, "similar products" only filtering by type, and two data mis-filings.

Both harness bugs are fixed (`tests/e2e/lib/harness.mjs`, `tests/e2e/search-and-filters.e2e.mjs`); `src/` was not
touched anywhere. After the fix, both suites were run to completion (search-and-filters.e2e.mjs in two chunks,
by test-id prefix, because the full 109-test run now takes noticeably longer than the mandated 400 s foreground
timeout — see "Note on run time" below) and showed **0 unexpected FAIL/ERROR**; the only remaining failures are
the 25 documented defects below, now reported with status `KNOWN` instead of a bare `FAIL`, and excluded from the
suite's exit code (`tests/e2e/search-and-filters.e2e.mjs`'s runner: a `FAIL` on a test carrying a `known` tag is
reported as `KNOWN` and does not fail the build; an *undocumented* FAIL/ERROR still does).

## Classification of the 15 originally-cited failures

| Test | Cause | Classification | Evidence / fix |
|---|---|---|---|
| S01 | Not reproduced as a hard failure in our runs; same mechanism as S02 (see below), just didn't lose the race this time. | Harness gap (settle race), latent | `02-settle-race*` |
| S02 | `settle()` read the "No Matches Found" state before the `db_products` fetch for `/shop?q=giro` resolved. Reproduced deterministically. | **Harness gap** | `02-settle-race*`; fixed `settle()` in `tests/e2e/lib/harness.mjs` |
| S03 | Not reproduced as a hard failure; same latent race as S01. | Harness gap (settle race), latent | `02-settle-race*` |
| S04 | Not reproduced as a hard failure; same latent race as S01. | Harness gap (settle race), latent | `02-settle-race*` |
| SP02 "merida" | Loose bigram/substring word matching in `src/lib/search.ts` pads results with unrelated products (pre-existing, documented defect #1 in the test-plan doc). | **App bug (pre-existing, already documented)** | unchanged, tagged `known` |
| SP03 "light" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| SP04 "tape" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| SP05 "mount" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| SP06 "helmets" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| SP07 "pump" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| SP09 "helmt" | Same search-padding defect. | App bug (pre-existing) | unchanged, tagged `known` |
| S30 | Price slider cap (₹4,50,000) hides the ₹8,65,799 bike from search too (documented **C9**). | App bug (pre-existing) | unchanged, tagged `known` |
| unpublished-visibility: `[published]` Shop search | `settle()` race — read results before the fetch for `/shop?q=` resolved. | **Harness gap** | fixed `settle()` |
| unpublished-visibility: `[published]` Shop bike listing | Same `settle()` race on `/shop`. | **Harness gap** | fixed `settle()` |
| unpublished-visibility: `[published]` Accessories listing | Same `settle()` race on `/accessories`. | **Harness gap** | fixed `settle()` |

None of the 15 was a genuine app bug by itself (the two search/price ones, SP02-09/S30, are app bugs but were
*already* known and already tagged — the task's framing of them as "failures to fix" meant making the suite
report them honestly as `KNOWN` instead of a bare `FAIL`, not finding something new).

## Additional findings beyond the cited 15

Investigating "why did only these fail" surfaced that the actual failure count in `search-and-filters.e2e.mjs`
was **25**, not 12 — the task's count predates the full impact of c18a646's filter rewrite. Fixed by adding an
`applyFilters()` call (clicks "Apply Filters") after every draft-filter interaction in the test file:

- **Harness gap (test-side, fixed):** F02, F04, F05, F07, F11-F16, F24-F30, F32-F37, F41, F42, F50-F54 (Shop.tsx
  sidebar/brand/colour/price controls) and C03-C06 (`CategoryListingPage.tsx`'s sidebar/brand/availability
  controls) — all read results before "Apply Filters" was clicked.
- **App bug, newly documented — APP-1** (`src/pages/Shop.tsx:196-258`, `matchesSidebarCategory`): several
  sidebar/pill categories match on a loose substring instead of a structured category/tag field:
  - `Gravel Bikes` / `Gravel & Adventure` (line 254): `pCat === "gravel" || pCat === "road"` accepts every
    road bike as gravel. (F03, F21)
  - `Triathlon / TT Bikes` (line 202): `name.includes("tt")` matches "Matte" in "Trek Madone SL 6 Gen 8 (...
    Matte Deep Smoke)". (F06)
  - `E-Bikes` / `Electric Bikes` (line 217): `name`/`description.includes("electric")` matches the colour name
    "Electric Blue" (Cannondale CAAD Optimo 4) and boilerplate copy "...range of both electric and standard
    bikes" in the Trek Marlin 4/5 description. (F08, F10)
  - `Frame Sets` (line 224): `description.includes("frameset")` matches marketing copy ("...carbon frameset...")
    on complete bikes (Cannondale SuperSix EVO 3, Synapse Carbon 5), not actual frame-only listings. (F09)
  - `Pre-Owned Bikes` (line 257): `name`/`description.includes("used")` matches "race-**focused**" in the Trek
    Madone SL 6 Gen 8 description. (F22)
  Evidence: `docs/testing/e2e-repair-p03/03-app1-*`. `src/` was **not** modified; F03, F06, F08, F09, F10, F21,
  F22 are tagged `known: "APP-1 (...)"` in the test file, each citing the file:line and the false-positive
  product.
- Already-documented, unaffected by c18a646: F01/F40 (**C9**, price cap), F38/F39 (**C10**, frame-material field
  mismatch), F31 (missing Wilier/Marin/Avanti brand options), C08 (duplicate "TOKEN"/"Token" brand spelling),
  P03/P04 ("similar products" only filters by type), D01/D02 (two catalogue mis-filings). No test changes beyond
  the `applyFilters()` mechanics needed to reach the real underlying behaviour.

After all fixes, `search-and-filters.e2e.mjs` shows exactly **25** `KNOWN` results (SP02-07, SP09, S30, F01,
F03, F06, F08-F10, F21, F22, F31, F38-F40, C08, P03, P04, D01, D02) and **0** unexpected `FAIL`/`ERROR`, out of
109 tests. `unpublished-visibility.e2e.mjs` is 18/18 `PASS`.

## Harness changes (`tests/e2e/lib/harness.mjs`)

- `settle()`: now also tracks in-flight requests to the fake `db_products` endpoint (a plain `request`/
  `requestfinished`/`requestfailed` listener added from `settle()` itself — `openPage`'s own request-interception
  handler is untouched) and waits for them to finish before reading the page. Backwards compatible: pages that
  never fetch `db_products` see no added wait.
- No other exported helper changed.

## Test changes (`tests/e2e/search-and-filters.e2e.mjs`)

- Added `applyFilters(page)` (clicks "Apply Filters" in the aside) and called it after every sidebar/brand/
  colour/frame-material/price interaction, matching the real draft → Apply → applied flow a shopper has to
  follow since c18a646.
- Added `CATEGORY_MATCH_BUG` / `PILL_MATCH_BUG` maps so the category tests affected by APP-1 are tagged `known`
  with the specific file:line/evidence, instead of failing silently or being removed.
- Runner: a `FAIL` on a test carrying a `known` tag is now reported as status `KNOWN` (visible in the console and
  in `docs/testing/search-and-filter-test-results.json`) and is excluded from `process.exitCode`; an undocumented
  `FAIL`/`ERROR` still fails the run.

## Note on run time

The full 109-test `search-and-filters.e2e.mjs` run takes noticeably longer than the mandated 400 s foreground
`timeout` (closer to ~500-600 s, dominated by the "similar products" tests' page-by-page navigation and the
`Apply Filters` click added to ~30 tests). This is **not** a regression from this task's fixes — the pre-existing
suite was already close to or over that budget (our very first, unmodified run was killed by the same 400 s cap
partway through the `C` tests). Verification for this task was done in two chunks, selected by test-id prefix
(`node tests/e2e/search-and-filters.e2e.mjs S F` and `node tests/e2e/search-and-filters.e2e.mjs F54 F55 C P D`),
each completing within 400 s; together they cover all 109 tests. `docs/testing/search-and-filter-test-results.json`
was reconstructed from both chunks' output (see the file's `note` field) rather than a single run's direct write.
ORCH may want to either raise the per-file time budget or split this file in a future task.

## Fixed (T-P03-A1-01)

Agent1 fixed the four app defects this task listed. Evidence: `src/test/catalogFilters.test.ts`,
`src/test/search.catalogue.test.ts`, `src/test/search.test.ts` (all passing), and the three
`search-and-filters.e2e.mjs` runs below (`docs/testing/search-and-filter-test-results.json`, reconstructed
from two chunks — `S F` and `C P D` — for the same time-budget reason as above).

1. **APP-1 (category matching), fixed.** The whole of `matchesSidebarCategory` was extracted to the pure
   `src/lib/catalogFilters.ts` (`matchesSidebarCategory(item, appliedCategory)`, plus the `containsWord` /
   `stripVariantSuffix` helpers it's built from) and `Shop.tsx` now just calls it. Gravel no longer falls back
   to accepting every `category: "road"` bike; Triathlon/TT, E-Bikes/Electric Bikes and Frame Sets now match
   on the structured category/tag/specification fields and on whole words only (never a substring buried in
   another word, e.g. "tt" in "Matte", and never a colour — this catalogue writes a product's colour as a
   trailing "(Colour Variant)" suffix on the name, which `stripVariantSuffix` strips before any name check);
   Pre-Owned now uses a whole-word check for "used" so "race-**focused**" no longer matches. The Triathlon/TT
   fix also had to *add* a signal: the one triathlon bike in the fixture (Trek Speed Concept SLR 7) is filed
   under `category: "road"` with `specifications["Intended Use"] = "Triathlon/TT"`, so `catalogFilters.ts` also
   checks specification text (still whole-word) for "triathlon"/"tt"/"time trial". `CategoryListingPage.tsx`
   was checked for the same pattern: its own `matchesCategory` only ever reads the structured `category` field
   (never name/description/colour), so it does not have this bug and was not changed.
   Unit tests: `src/test/catalogFilters.test.ts` (20 tests), including the exact "Matte", "Electric Blue" and
   "race-focused" cases and the gravel-vs-road case named in the task.
2. **Search padding, fixed.** `computeSearchRelevance` (`src/lib/search.ts`) no longer does substring or
   loose bigram-similarity matching; a query token now has to equal, be a whole-word plural/truncation of
   (>=4 letters, prefix either direction), or be a small typo of (1 edit, 2 for 7+-letter queries, and never a
   same-length substitution — see the comment on `isSingleEditTypo`, which is what distinguishes "helmt" ->
   "helmet" from the unrelated same-length "mount" -> "count") an actual word in a product's data. Verified
   against the full 80-product fixture: SP01-09 all show zero stray products now. `src/test/search.catalogue.test.ts`:
   the four `it.fails` weaknesses that are now fixed (merida/light/tape/mount) were converted to plain `it`
   (and `mentions()` was extended to include the `tag` field — it was missing compared to the app's own and
   the e2e oracle's field list, which is what made "mount" -> "Mountain" tag a false "stray" before this fix);
   the 5th (`"...requires ALL of them"`) is a different, out-of-scope feature (AND vs OR across query words)
   and stays `it.fails`. `src/test/search.test.ts` was not changed (`stringSimilarity` itself is unchanged and
   still used for ranking order; only the match/no-match decision no longer uses it).
3. **C9 (price slider cap), fixed — with a significant, unavoidable side effect, see below.** `Shop.tsx`
   now derives the slider's ceiling (`maxCatalogPrice`) from the real catalogue (`Math.max` over
   bikes+products+dbProducts' prices, rounded up to the nearest ₹5,000 step), instead of a hardcoded
   ₹4,50,000, and keeps it in sync (via a `hasUserMovedPriceRef` so a shopper's own adjustment is never
   silently overwritten) as the catalogue loads. The Slider's own `step` (₹5,000) and the rest of the UI are
   unchanged. S30, F01 and F40 (the three tests this defect's "known" tags named) all now pass and their tags
   are removed.
4. **Loading race, fixed** in both `Shop.tsx` and `CategoryListingPage.tsx` (the task explicitly asked to
   check both). `isLoading` is no longer a fixed `setTimeout`; it is now set to `true` at the start of the
   `db_products` fetch and `false` only in that fetch's own `.then()` (guarded by an `isCurrent` flag so a
   superseded request, e.g. a fast category change on `CategoryListingPage.tsx`, can't resurrect a stale
   loading state). This is also what made deriving `maxCatalogPrice` from `dbProducts` safe to keep in sync.

### The C9 fix's side effect: the suite's own `CAP`/`overCap()` constant

Fixing C9 exposes one bike — Trek Speed Concept SLR 7, ₹8,65,799, the catalogue's most expensive bike,
previously **completely unreachable from the Shop page**: not in the default listing, not findable by any
search, not reachable with the price slider at any position — in every place a shopper would actually see it:
the default listing, "Road Bikes"/"Race Road", a Trek brand filter, every sort order, and so on. That is the
correct, intended fix (and arguably the more serious bug than the padding/category issues, since it made the
shop's single most expensive item unsellable).

`search-and-filters.e2e.mjs` was written — including by the immediately prior task, T-P03-A4-01 — entirely
around the *un-fixed* ₹4,50,000 cap: `const CAP = 450000` (top of the file) and the `overCap()`/`defaultBikes()`
helpers built on it are used as the expected-value basis for roughly thirty other tests beyond S30/F01/F40 —
every sidebar/pill category test, every brand test, every colour test, sort, pagination, the brand-reset check,
and the `strongFor()`/`assertSearch()` ranking oracle used by every plain search test. Those tests' own expected
values were written to *exclude* this bike (`!overCap(p)`), on the implicit assumption that it would keep being
invisible. Once it is correctly made visible, every one of those oracles that happens to also match this bike
(Trek brand, "road" category, or simply "no filter at all") now disagrees with the (now-correct) app by exactly
one product — and two of them (`F41`, `F50`, `F52`) also hardcode the number of ₹50,000 keyboard presses needed
to reach a target price assuming a ₹4,50,000 starting point, which no longer holds once the default is the
catalogue's real max.

This is **not an app bug** — every one of the 14 tests below was independently re-derived by hand against the
fixture and the fixed app's actual (correct) behaviour, and all 14 agree the app is right and the test's own
oracle is stale. It is also not something this task's file permissions allow fixing: `search-and-filters.e2e.mjs`
may only be edited to remove `known` tags on tests that are now fixed, not to update `CAP` or the oracles built
on it, and doing so would be exactly the kind of test-weakening this task was told not to do. The fix for this
is for ORCH (or a dedicated follow-up task) to update `CAP` to `maxCatalogPrice`'s value (or remove the
`overCap()`/`defaultBikes()` filtering entirely, since every one of the 80 fixture products should now be
reachable) and recompute the `F41`/`F50`/`F52` keyboard-press counts for the new default.

Newly affected (all **still carry no `known` tag** — not touched, per this task's file permissions — and are
reported as plain `FAIL`, not `KNOWN`):

| Test | Why it now disagrees with the (fixed) app |
|---|---|
| S01 | "trek": the Speed Concept bike is a genuine Trek name/brand match and now ranks in the top results; `strongFor()`'s `!overCap(p)` filter excludes it from the required set, so `assertSearch`'s "no weaker match ranked above a real one" check sees it as weak. |
| F02 / F17 | "Road Bikes" / "Race Road": the bike's `category` is `"road"`; `CATEGORY_EXPECT`/`PILL_EXPECT`'s `!overCap(p)` post-filter excludes it. |
| F24 / F29 | Brand "Trek" / "Trek + Merida": the bike's brand is Trek; same `!overCap(p)` post-filter. |
| F30 | Reset-filters check reads `defaultBikes()` (`!overCap(p)`) for the post-reset list. |
| F41 / F50 / F52 | Hardcode "press PageDown N times, expect the slider to land on ₹X", derived from a ₹4,50,000 starting point that no longer holds. |
| F42 | "bikes from ₹1,00,000": keeps the slider's (now much higher) max, so the Speed Concept bike is within range; oracle still excludes it via `!overCap(p)`. |
| F43 / F44 / F55 | Sort / pagination read `defaultBikes()` for their expected count/order. |
| F45 | "Newest" sort also reads a `!overCap(p)`-filtered list. |

One test (`F06`, "Triathlon / TT Bikes") **keeps its `known` tag** (text unchanged, since this task's file
permissions only cover removing a tag, not editing one that stays) for a related but distinct reason: APP-1
*is* fixed for it — `catalogFilters.ts` now correctly identifies the Speed Concept bike as the catalogue's one
triathlon/TT bike via its `specifications["Intended Use"]`, and no longer matches "Matte" — but
`CATEGORY_EXPECT["Triathlon / TT Bikes"]`'s own expected value (`bikes.filter(p => /speed concept/i.test(p.name))`,
i.e. exactly that one bike) is then run through the *same* generic `!overCap(p)` post-filter as every other
category in that loop, which strips the one bike the oracle was trying to require, leaving an expected value of
0 against the app's (correct) 1. Not fixable without touching that shared post-filter.

Full accounting of the 109-test suite after this task (`docs/testing/search-and-filter-test-results.json`):
**86 PASS, 9 KNOWN, 14 FAIL, 0 ERROR.** The 9 `KNOWN`: F06 (above), F31/F38/F39/C08/P03/P04/D01/D02 (all
explicitly out of this task's scope — missing brand options, frame-material field mismatch, duplicate brand
spelling, "similar products" ranking, and catalogue data filing; none touched). The 14 `FAIL` are exactly the
list above, all one root cause (the suite's stale `CAP`/`overCap()` constant), none an app defect.

(The integration tip later merged ORCH's own fix for the `CAP`/`overCap()` side effect above — `CAP` is now
derived from the fixture's own max price, so the 14 stale-oracle `FAIL`s and F06's hidden instance of the same
cause are gone. At the start of T-P03-A1-02, below, the suite was **101 PASS, 8 KNOWN** (F31/F38/F39/C08/P03/P04/
D01/D02), **0 FAIL, 0 ERROR**.)

## Fixed (T-P03-A1-02)

Agent1 fixed the four remaining app defects (6 tests: F31, F38, F39, C08, P03, P04). Evidence:
`src/test/catalogFilters.test.ts` and `src/test/similarProducts.test.ts` (all passing), and the full
`search-and-filters.e2e.mjs` run below.

1. **F31 (missing Brand filter options), fixed.** `Shop.tsx`'s Brand filter used to list a hand-maintained
   `BIKE_FILTER_BRANDS` array that had drifted out of sync with the catalogue (missing Wilier, Marin and
   Avanti, all of which have bikes). It's replaced by a computed `bikeBrandOptions`: every brand that
   actually has a bike in the catalogue (`bikes` + `dbProducts` filtered to `type === "bike"`, brand read
   with `getProductBrand` — the raw `brand` field on a bike is sometimes a distributor's name, e.g. "Unique
   Innovations" for a Wilier, not the bike's own brand) **unioned** with a small curated list
   (`CURATED_BIKE_BRANDS`) of brands the store carries but currently has zero bikes in stock for
   (Bergamont, Cervelo, Colnago, Corratec, Look, Pinarello, Scott, Specialized, Surly). The union matters:
   F30 (already passing) specifically exercises a brand with **no** bikes ("Specialized") to prove the
   empty-state and "Reset All Filters" work — a purely catalogue-derived list would have silently dropped
   it and broken F30. Deduplicated case/whitespace-insensitively via the new `dedupeBrands` (shared with the
   C08 fix below), so this can never again regress into a near-duplicate entry.
2. **F38/F39 ("C10", frame-material filter), fixed.** The filter read `item.frameMaterial`, a field only the
   legacy static `bikes` array carries — every database product has an empty string there, so every
   frame-material checkbox silently matched nothing for the live catalogue. New `catalogFilters.ts` helpers:
   `frameMaterialText(item)` reads the specification keys database products actually carry ("Frame", "Frame
   Material", "Material", matched case-insensitively), concatenated with the legacy `frameMaterial` field
   when present; `matchesFrameMaterial(item, material)` matches that text as a **whole word**, including
   aluminium/aluminum/alloy as synonyms for the "Aluminum" option. One subtlety found while matching the
   fixture exactly: four fixture bikes (Polygon Path 3, Marin Sky Trail, Argon 18 SUM, Avanti Giro F2) have
   `specifications: {}` — present but empty, not missing — and two of them (Argon 18 SUM, Polygon Path 3)
   have marketing-copy descriptions that happen to mention "carbon" / "alloy" ("...carbon layup...",
   "...Alloy rigid fork...") despite recording no frame material at all. `frameMaterialText` therefore only
   falls back to name/description when `specifications` is `null`/`undefined` (no specs object to search at
   all) — never when it's present but simply empty of frame info — so those two bikes correctly stay out of
   both filters instead of false-matching on unrelated copy. Regression tests for exactly this case are in
   `catalogFilters.test.ts`.
3. **C08 (duplicate brand spelling), fixed.** `CategoryListingPage.tsx`'s `availableBrands` built a `Set` of
   the raw `brand` field, so "Token" and "TOKEN" (the fixture has one accessory of each spelling) showed as
   two separate checkboxes. New `catalogFilters.ts` helpers: `normalizeBrandKey` (trim + lowercase +
   collapse whitespace) and `dedupeBrands(rawBrands)`, which groups by that key and keeps whichever spelling
   was used most often (ties broken by whichever was seen first, so the result is deterministic).
   `brandMatches(selected, itemBrand)` does the matching side: a selection of "Token" now also matches a
   product whose raw field is "TOKEN". Both `Shop.tsx` (bike brand filter, F31 above) and
   `CategoryListingPage.tsx` (accessory/apparel brand filter, C08) now go through these same two helpers.
4. **P03/P04 ("similar products" only filtered by type), fixed.** `DBProductPage.tsx`'s "Similar Products"
   section queried `type = <viewed product's type>` and took whatever four rows Supabase returned first —
   no sub-category, brand or keyword preference at all, so a shopper viewing a road bike could be shown
   mountain bikes ahead of other road bikes. New pure `src/lib/similarProducts.ts`
   (`rankSimilarProducts(target, candidates, limit)`, unit-tested in `src/test/similarProducts.test.ts`):
   ranks same-type candidates by (1) same sub-category (`category`), (2) same brand (via `getProductBrand`,
   for the same raw-`brand`-field-is-unreliable reason as F31), (3) keyword overlap of the product **name**
   and `tag` — deliberately *not* `description`, which is long, templated marketing copy that inflates
   "overlap" between otherwise-unrelated products (see the module's comment); the brand's own word (e.g.
   "Trek") and any colour/variant suffix (`stripVariantSuffix`, shared with the APP-1 fix) are excluded from
   that keyword set so they don't double-count or create a spurious "shared keyword" out of two products
   that merely share a paint colour. `DBProductPage.tsx` now fetches every other active product of the
   viewed one's type (removed the blind `.limit(4)`) and ranks them with this helper before slicing to 4.
   `ApparelAccessoryPage.tsx` and `ProductPage.tsx` also render a "Similar …" section, but both operate
   entirely on the legacy static `src/data/products.ts` / `src/data/bikes.ts` arrays (no database id), are
   unreachable by any fixture-backed product (`ApparelAccessoryPage.tsx`'s own code comments that its route
   is permanently empty/unreachable), and are not exercised by `search-and-filters.e2e.mjs`'s
   `/db-product/:id`-only probes — left unchanged; noted here per the task's "find them, list them" instruction.

### A collision this fix caused, and how it was resolved

Ranking "similar products" by sub-category/brand collided with `unpublished-visibility.e2e.mjs`'s two
"Similar products on …'s page" probes, which plant a synthetic test product at the front of the fixture and
rely on an *unranked* "first N rows" query to surface it on an unrelated product's page regardless of
category — exactly the behaviour being fixed. Re-deriving the ranking by hand against that test's fixture
(`tests/e2e/unpublished-visibility.e2e.mjs`):
- **Bike probe** (`otherBike` = "Trek Marlin 4 Gen 3", category `mtb`, 4 total `mtb` bikes): only 3 other
  `mtb` bikes exist, leaving one fallback slot. The synthetic "Zzqx Visibility Probe Bike" (brand "Trek", no
  real description) originally lost that slot to several other real Trek road bikes whose long, richly
  overlapping descriptions out-scored it on keyword overlap alone — which is also what motivated excluding
  `description` and the brand's own word from the keyword set (write-up above). With that in place, the
  synthetic bike ties every other same-brand, different-category Trek bike at the brand tier (zero real
  name-keyword overlap on either side) and wins the tie-break by original fetch order (it's the very first
  row the fake backend returns). **This probe now passes.**
- **Accessory probe** (`other` = "Burgh Hex White Handlebar Tape", category `bar-tape`, 5 total `bar-tape`
  accessories): 4 *other* `bar-tape` accessories exist — exactly enough to fill all 4 similar-product slots
  with genuine same-category matches, per P03's own requirement ("whenever enough exist"). No tie-breaking
  change can seat the synthetic "Zzqx Visibility Probe Light" (category `lights`) here: the slots are
  correctly, fully occupied by `bar-tape` accessories before it is ever considered. **This probe still
  fails** (`unpublished-visibility.e2e.mjs`'s `[published] Similar products on another accessory's page`),
  not because a published product is ever hidden, but because this specific probe's premise — "planting a
  product at the front of the fixture guarantees it appears in an arbitrary other product's similar list" —
  is exactly the unranked behaviour P03 was issued to fix. The one remaining `[published]` result that
  should read "visible" and reads "hidden" is `undocumented FAIL`, not a `KNOWN`, since this file's
  permissions don't extend to tagging it; full numbers are in the T-P03-A1-02 handoff.
- This is the same category of issue as the `CAP`/`overCap()` side effect two sections up: a test built
  around the *un-fixed* behaviour, now stale once the underlying bug it exercised is corrected. Suggested
  follow-up for ORCH: point `unpublished-visibility.e2e.mjs`'s accessory probe (`other`) at a category with
  fewer than 4 total members (or add one more slot of headroom some other way), the same fix already applied
  implicitly on the bike side by this task's keyword-scoring change.
