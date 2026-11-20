# Agent1 tasks: Frontend and UI

Written by ORCH only. Append-only: new tasks go at the bottom and older blocks are never edited (except for a `Status` line update by ORCH).
Execute **only** the latest task whose status is `ISSUED`. If none is issued, do nothing and wait.

Default ownership: pages and components (presentational), styling, assets, motion (full map in `../README.md` §3). The task's **Permitted files** list is authoritative.

## Task template
```
## <Task ID>: <title>
- Status: ISSUED | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
- Phase: P<nn>
- Assigned agent: Agent1
- Branch / worktree: agent1/<task-id>-<slug>  @  ../pro-bikers-wt/agent1  (base: <sha>)
- Objective:
- Context / references:
- Permitted files (create/modify):
- Read-only references:
- Forbidden: everything not listed above; .env values; live DB writes; merges; deploys
- Dependencies (task IDs that must be DONE first):
- Acceptance criteria:
  1.
- Required evidence: npm test · tsc --noEmit · eslint (no new errors) · npm run build · <e2e / 390px+1440px / SQL rollback>
```

---

## Tasks

_None issued. Waiting for owner approval of phase P01._

## T-P03-A1-01: Fix every known Shop, search and filter defect (owner: "no bugs left")
- Status: ISSUED
- Phase: P03
- Assigned agent: Agent1
- Branch / worktree: agent1/T-P03-A1-01-shop-defects (base: integration/P03 @ 4c8cd4b)
- Objective: Fix the app so that **every** test currently tagged KNOWN in `tests/e2e/search-and-filters.e2e.mjs` (25 tests) passes, with the KNOWN tags removed. Also fix the Shop loading race.
- Defects (evidence is in `docs/testing/e2e-repair-p03.md`, `docs/testing/e2e-repair-p03/*.txt` and `docs/testing/search-and-filter-test-plan-and-results.md`):
  1. **APP-1:** `src/pages/Shop.tsx` `matchesSidebarCategory` (around lines 196-258) matches on loose substrings, so:
     - "Gravel" accepts every road bike;
     - "tt" matches "Matte";
     - "electric" matches the colour "Electric Blue";
     - "frameset" matches marketing copy;
     - "used" matches "race-focused".

     Match on the product's `category`/`type` fields and on **whole words** in name and description, never on colour or marketing copy. Check `src/pages/CategoryListingPage.tsx` for the same pattern and fix it there too.
  2. **Search padding:** `src/lib/search.ts` does loose word and bigram matching, which pads results with unrelated products (SP02-SP07, SP09). Tighten the relevance threshold or matching so that results must actually mention the query. Typo tolerance must still work ("helmt" finds helmets), and the existing unit tests in `src/test/search*.test.ts` must keep passing; update a test only where it asserted the buggy behaviour, and explain each such change.
  3. **C9:** the price slider is capped at ₹4,50,000, which hides the ₹8,65,799 bike (S30). Derive the slider maximum from the catalogue's real maximum price, and keep the existing UI.
  4. **Loading race:** the Shop skeleton hides on a fixed `setTimeout(800)` (Shop.tsx:187-191), not when `db_products` finishes loading. Customers can see "No Matches Found" before the data arrives. Tie the loading state to the actual fetch, and check CategoryListingPage for the same problem.
- Permitted files (create/modify): `src/pages/Shop.tsx`, `src/pages/CategoryListingPage.tsx`, `src/lib/search.ts`, new pure helper `src/lib/catalogFilters.ts`, `src/test/search*.test.ts`, new `src/test/catalogFilters.test.ts`, `tests/e2e/search-and-filters.e2e.mjs` (removing KNOWN tags only), `docs/testing/e2e-repair-p03.md` (append a "Fixed" section), `docs/orchestration/handoffs/agent1-handoff.md` (append only)
- Forbidden: everything not listed above; `.env`; any Supabase connection; `package.json` and lockfiles; merges, pushes, deploys
- Acceptance criteria:
  1. Every one of the 25 KNOWN tests passes, with its tag removed. The full `search-and-filters.e2e.mjs` run has 0 FAIL/ERROR/KNOWN.
  2. `unpublished-visibility`, `checkout`, `asset-loading` and `order-lifecycle` e2e still pass.
  3. The category-matching logic is extracted into the pure `src/lib/catalogFilters.ts`, with unit tests including the "Matte", "Electric Blue", "race-focused" and gravel-versus-road cases.
  4. `npm test` passes, tsc is clean, lint has at most 41 errors, and the build succeeds.
- Required evidence: the commands above. e2e is run per the Phase 3 contract's "e2e rules" (port **8151**). search-and-filters may be run in chunks by test-ID prefix if it exceeds the time limit.

## T-P03-A1-02: Fix the remaining Shop/catalogue app defects (F31, F38/F39 C10, C08, P03/P04)
- Status: ISSUED
- Phase: P03
- Assigned agent: Agent1
- Branch / worktree: agent1/T-P03-A1-02-catalog-defects (base: integration/P03 tip at issue time)
- Context: on the integration tip, `search-and-filters.e2e.mjs` gives 101 passed, 0 failed and 8 KNOWN. D01 and D02 are catalogue **data** defects and are out of scope (the owner fixes the data). The other 6 are app bugs:
  - **F31:** every brand that has bikes must be selectable in the Shop Brand filter.
  - **F38/F39 (C10):** the frame-material filter must work for DB products. It currently reads a field they don't have. Read the material from the fields DB products actually carry (`specifications` keys such as "Frame", "Frame Material" and "Material", case-insensitive, then name/description as a whole-word fallback), and match whole words with aluminium/aluminum and alloy synonyms.
  - **C08:** brand lists must not contain duplicates differing only in case or whitespace. Normalise for grouping and filtering, and display the most common spelling.
  - **P03/P04:** "similar products" must prefer the same sub-category (category, then type), then the same brand, then keyword overlap, and must fall back to type only when there aren't enough.
- Permitted files: `src/pages/Shop.tsx`, `src/pages/CategoryListingPage.tsx`, `src/lib/catalogFilters.ts`, `src/test/catalogFilters.test.ts`, the component(s) or page(s) that render similar products (find them; list them in the handoff), a new `src/lib/similarProducts.ts` with `src/test/similarProducts.test.ts`, `tests/e2e/search-and-filters.e2e.mjs` (**removing KNOWN tags only, for genuinely fixed tests**), `docs/testing/e2e-repair-p03.md` (append), and your handoff.
- Forbidden: everything else; catalogue data; `.env`; Supabase; package/lock/config files; merges and pushes.
- Acceptance criteria:
  - the 6 tests pass with their tags removed;
  - the suite has 0 failed and only D01/D02 KNOWN;
  - every other e2e file still passes;
  - npm test, tsc, lint (at most 39 errors) and build are all green.
- e2e: port 8152, using the Phase 3 contract's e2e rules.

## T-P08-A1-01: Storefront hygiene (Phase 8 Slice A)
- Status: ISSUED
- Phase: P08
- Branch / worktree: agent1/T-P08-A1-01-storefront (base: integration tip at issue time)
- Objective and acceptance criteria: the "Shared rules" section plus "Slice A" in `docs/orchestration/phase-08-contract.md` (authoritative).
- Permitted files: that section's Ownership line, plus your handoff (append only).
- Forbidden: everything else; `.env`; any Supabase connection; package, lock and tsconfig files; merges and pushes.
- Required evidence: full npm test · tsc · eslint (at most 39 errors) · build · your e2e plus the existing e2e files that cover the screens you changed.
