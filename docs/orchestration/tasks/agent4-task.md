# Agent4 tasks: QA, testing and security

Written by ORCH only. Append-only: new tasks go at the bottom and older blocks are never edited (except for a `Status` line update by ORCH).
Execute **only** the latest task whose status is `ISSUED`. If none is issued, do nothing and wait.

Default ownership: src/test, tests/e2e, fixtures, vitest config, docs/testing; security review of others' diffs (full map in `../README.md` §3). The task's **Permitted files** list is authoritative.

## Task template
```
## <Task ID>: <title>
- Status: ISSUED | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
- Phase: P<nn>
- Assigned agent: Agent4
- Branch / worktree: agent4/<task-id>-<slug>  @  ../pro-bikers-wt/agent4  (base: <sha>)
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

## T-P03-A4-01: Repair stale e2e suites (F-01)
- Status: ISSUED
- Phase: P03
- Assigned agent: Agent4
- Branch / worktree: agent4/T-P03-A4-01-e2e-repair (base: integration/P03 @ 94da434)
- Objective: `search-and-filters.e2e.mjs` (12 failures) and `unpublished-visibility.e2e.mjs` (3 failures: Shop search, bike listing, accessories listing) fail on code that predates Phase 2. The likely cause is that they are stale after commit c18a646 (filter draft/applied UI). Find the real cause of **each** failure and fix the tests. If a failure is a genuine **app bug**, do **not** change app code: record it as a defect with evidence (file:line and a reproduction) in your handoff and in `docs/testing/e2e-repair-p03.md`, and mark that test as a known failure with a reference to the defect.
- Context / references: `docs/orchestration/phase-03-contract.md` ("e2e rules"); `docs/testing/search-and-filter-test-plan-and-results.md`; `git show c18a646 --stat`
- Permitted files (create/modify): the Agent4 column of the contract's ownership table; `docs/orchestration/handoffs/agent4-handoff.md` (append only)
- Forbidden: everything not listed above; `.env` values; any connection to any Supabase project; running `scripts/*`; changing `package.json` or lockfiles (`npm ci` is allowed); merges, pushes, deploys; any file under `src/`
- Dependencies: none
- Acceptance criteria:
  1. Each of the 15 failures is classified as stale test, harness gap or app bug, with evidence.
  2. After your fixes, both suites pass except for documented app-bug failures. `checkout.e2e.mjs` and `asset-loading.e2e.mjs` still pass.
  3. Any harness change is backwards-compatible, and `openPage`'s request handler is untouched.
- Required evidence: npm test (whole suite) · npx tsc -p tsconfig.app.json --noEmit · npx eslint . (problem count must not exceed 42 errors) · npm run build · all four e2e files per the contract's e2e rules, run one at a time. Commit on your branch, append your handoff, and do not merge.

## T-P07-A4-01: Delivery: methods, dispatch, failed delivery, returns, pickup checkout (Phase 7)
- Status: ISSUED
- Phase: P07
- Assigned agent: Agent4
- Branch / worktree: agent4/T-P07-A4-01-delivery (base: integration/P03 tip at issue time)
- Objective and acceptance criteria: the "Phase 7" section plus the "Shared rules" section of `docs/orchestration/phase-04-06-07-contract.md`. All of it is authoritative.
- Permitted files: the "Ownership" line of that section, plus your handoff file (append only).
- Forbidden: everything not listed; `.env`; any Supabase connection; `package.json` and lockfiles; another phase's SQL directory or functions; `harness.mjs`; merges, pushes, deploys.
- Required evidence: full `npm test` (including your PGlite test) · tsc · `npx eslint .` (at most 41 errors) · `npm run build` · your new e2e file plus every existing e2e file you touch or that covers screens you changed.
