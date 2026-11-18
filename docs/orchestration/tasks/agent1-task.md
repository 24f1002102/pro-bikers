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
