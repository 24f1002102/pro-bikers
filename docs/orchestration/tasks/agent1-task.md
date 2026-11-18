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

## P01-A1-T01: Frontend and UI baseline audit
- Status: **DONE** (2026-11-18). Report integrated to `main`; review in orch-review.md
- Phase: P01 (baseline audit, read-only)
- Assigned agent: Agent1
- Branch / worktree: `agent1/P01-A1-T01-ui-audit` @ `C:/Users/HP/Desktop/pro-bikers-wt/agent1` (base: `616f52d`)
- Objective: produce a factual inventory of the frontend's current state, to plan the UI phases. **No code changes.**
- Context / references: `CLAUDE.md`, `ARCHITECTURE.md` (routes), release-readiness report §4–5, `src/App.tsx`
- Permitted files (create): `docs/audits/P01-A1-ui-audit.md`
- Read-only references: `src/**`, `tests/e2e/**`, `tailwind.config.ts`, `index.html`
- Forbidden: changing any file other than the report; live Supabase reads or writes; reading or printing `.env` values; running seed, onboarding or admin scripts; installing new dependencies (`npm ci` is allowed)
- Dependencies: none (all four P01 audits run in parallel)
- Port: Vite and e2e only on `8081` (`TEST_BASE_URL=http://localhost:8081`)
- Required evidence: one commit containing only the report; the handoff lists the commands run and their summarised output
- Acceptance criteria:
  1. A route table (path → page file → data source: Supabase table / static `src/data` / none → auth requirement) that matches `App.tsx` exactly.
  2. A list of components and pages still reading the static catalogue (`src/data/*`) instead of `db_products`, with file:line references.
  3. Responsive check of every public route at 320, 390, 768 and 1440px, run with the existing Puppeteer and fake-Supabase harness, reporting horizontal overflow and console errors. Screenshots go to `scratch/` (untracked) and only the paths are listed.
  4. An accessibility pass: missing `alt` text, unlabeled form controls, focus traps in dialogs and drawers, and gaps in `prefers-reduced-motion` handling, with file:line references.
  5. Lint errors in UI-owned files, bundle chunks over 500 kB with their likely cause, and dead or unused components.
  6. Findings ranked P0/P1/P2 with proposed follow-up tasks. Each item is labelled Verified or Suspected.
