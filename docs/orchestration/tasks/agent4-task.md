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

## P01-A4-T01: QA baseline and security audit
- Status: **DONE** (2026-11-18). Report integrated to `main`; review in orch-review.md
- Phase: P01 (baseline audit, read-only)
- Assigned agent: Agent4
- Branch / worktree: `agent4/P01-A4-T01-qa-security-audit` @ `C:/Users/HP/Desktop/pro-bikers-wt/agent4` (base: `616f52d`)
- Objective: establish the measured quality baseline at `616f52d`, and the security exposure that drives decisions S1, S2 and S7. **No code or config changes.**
- Context / references: release-readiness report §7–8, `docs/testing/**`, `tests/e2e/lib/harness.mjs`
- Permitted files (create): `docs/audits/P01-A4-qa-security-audit.md`
- Read-only references: whole repository and git history
- Forbidden: changing any file other than the report; live Supabase reads or writes; reading or printing `.env` values; running seed, onboarding or admin scripts; installing new dependencies (`npm ci` is allowed)
- Dependencies: none (all four P01 audits run in parallel)
- Port: Vite and e2e only on `8084` (`TEST_BASE_URL=http://localhost:8084`)
- Required evidence: one commit containing only the report; the handoff lists the commands run and their summarised output
  - Extra rule: when inspecting history for secrets, **report variable names, commit SHAs and file paths only, never values**. Do not write any value to disk, including in `scratch/`.
- Acceptance criteria:
  1. Baseline results at `616f52d` in the clean worktree (after `npm ci`): `npm test`, `npx tsc -p tsconfig.app.json --noEmit`, `npx eslint .` (counts, plus errors grouped by rule and by owner area from README §3), `npm run build` (chunk sizes), and both e2e suites. Each result is reproducible without `.env`.
  2. Secret-history report: each commit that ever contained `.env` or key-like strings, with the variable names exposed, and whether the build would inline each into the bundle (`VITE_` prefix). This is input to S1/S2.
  3. `npm audit --omit=dev` and the full `npm audit` summary (counts and the packages behind each high/critical finding). No fixes.
  4. A coverage map: features vs existing unit and e2e tests, and the top 10 missing tests ranked by risk.
  5. A security findings register (ID, severity, evidence file:line, status Verified/Suspected, proposed owner agent) consolidating the release-readiness P0 items and anything new.
  6. A recommended QA gate for every later phase (the commands and pass thresholds).
