# Agent4 handoffs: QA, testing and security

Written by Agent4 only. Append-only: add one block per task (or revision) at the bottom and never edit earlier blocks.
After writing, notify ORCH and stop.

## Handoff template
```
## HANDOFF <Task ID>[-r<n>]  (YYYY-MM-DD)
- Status: READY_FOR_REVIEW | PARTIAL | BLOCKED
- Branch: agent4/<task-id>-<slug>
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

## HANDOFF T-P03-A4-01  (2026-11-18)
- Status: READY_FOR_REVIEW
- Branch: agent4/T-P03-A4-01-e2e-repair
- Base SHA → head commit SHA: 46ec4b2 → (see commit on this branch)
- Completed changes (file → what changed and why):
  - `tests/e2e/lib/harness.mjs` → `settle()` now also waits for any in-flight request to the fake `db_products`
    endpoint to finish (tracked via a `request`/`requestfinished`/`requestfailed` listener it adds itself;
    `openPage`'s own request-interception handler is untouched). The loading skeleton hides on a fixed 800ms
    timer independent of the real async fetch, so the old `settle()` could read a transient "No Matches Found"
    before data arrived — this is the real cause behind the reported "S01-S04" flakiness and 3 of
    `unpublished-visibility.e2e.mjs`'s failures. Backwards compatible (no-op when nothing fetches db_products).
  - `tests/e2e/search-and-filters.e2e.mjs` → added `applyFilters()` and called it after every sidebar/brand/
    colour/frame-material/price interaction (c18a646 made these a draft state that only applies after "Apply
    Filters" is clicked — Shop.tsx:423-432 / CategoryListingPage.tsx:670-677). This was the real cause of far
    more failures than the 12 cited (29 tests, not 12 — see docs/testing/e2e-repair-p03.md). Also tagged the
    genuinely-buggy category tests (F03, F06, F08, F09, F10, F21, F22) with a `known` reference to a newly
    found, newly documented app bug (APP-1, loose substring matching in `matchesSidebarCategory`,
    `src/pages/Shop.tsx:196-258` — not previously catalogued). Runner now reports a `FAIL` on a `known`-tagged
    test as `KNOWN` and excludes it from the exit code, so the suite can "pass except documented defects"
    instead of exit-coding 1 on every pre-existing known issue.
  - `docs/testing/e2e-repair-p03.md` (new) → full writeup: root causes, evidence, classification table for the
    15 originally-cited failures, and the additional 14 affected tests the task's background undercounted.
  - `docs/testing/e2e-repair-p03/` (new) → puppeteer screenshots + page-text evidence for the two harness bugs
    and the APP-1 app bug.
  - `docs/testing/search-and-filter-test-results.json` → regenerated (see the file's own `note` field: the full
    109-test suite now takes longer than the mandated 400s foreground timeout to run in one shot — not a
    regression, the unmodified suite was already close to/over that budget — so this was reconstructed from two
    chunked runs covering all 109 tests, rather than one run's direct write).
  - `docs/testing/asset-delivery/*.png` show as modified in `git status` but were **not** touched by this task
    (already modified before this branch was created, inherited worktree state from parallel/P08 work) —
    left untouched, not included in this commit.
- Files touched outside the permitted list: none.
- Test results (command → result):
  - `npm test` → 7 files, 89 tests, all passed.
  - `npx tsc -p tsconfig.app.json --noEmit` → clean, no errors.
  - `npx eslint .` → 42 errors, 6 warnings (unchanged baseline — none in files this task touched; `src/` was
    not modified). `npx eslint tests` → 0 problems.
  - `npm run build` → succeeds.
  - e2e (`VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8141`):
    - `search-and-filters.e2e.mjs` → run in two chunks (`... S F` and `... F54 F55 C P D`, each inside `timeout 400`)
      because the full file no longer fits the budget; together, 109/109 tests accounted for: 84 PASS, 25 KNOWN
      (documented app/data defects), **0 unexpected FAIL/ERROR**.
    - `unpublished-visibility.e2e.mjs` → 18/18 PASS.
    - `checkout.e2e.mjs` → 9/9 PASS.
    - `asset-loading.e2e.mjs` → 32/32 PASS.
- Acceptance criteria:
  1. ✅ Each of the 15 cited failures classified with evidence (see docs/testing/e2e-repair-p03.md's table); the
     investigation also found and classified 14 more that the task's background had undercounted.
  2. ✅ Both suites pass except documented app-bug failures; checkout and asset-loading still pass.
  3. ✅ Harness changes are backwards compatible; `openPage`'s request handler untouched.
- Unresolved issues / risks:
  - New app bug found and documented, **not fixed** (out of scope — `src/` is forbidden): APP-1, loose
    substring matching in `src/pages/Shop.tsx:196-258` `matchesSidebarCategory()` (Gravel/Triathlon/E-Bikes/
    Frame Sets/Pre-Owned all have false positives). Recommend a future Agent1/Agent3 task.
  - `search-and-filters.e2e.mjs`'s full run time (~500-600s) now exceeds the 400s foreground budget mentioned in
    the e2e rules; flagged in docs/testing/e2e-repair-p03.md's "Note on run time" for ORCH to decide (raise the
    budget, or split the file).
- Dependencies or requests for other agents / ORCH: none blocking.
