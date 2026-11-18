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

## HANDOFF P01-A4-T01  (2026-11-18)
_Transcribed verbatim by ORCH from the P01 subagent's final message. The subagent was interrupted before committing, resumed by ORCH, and then committed and returned this handoff. P01 workers were temporary subagents that did not write in the main checkout._

- Status: PARTIAL (report complete and committed; one e2e suite did not finish and the other failed its control checks)
- Branch: agent4/P01-A4-T01-qa-security-audit
- Base SHA → head commit SHA: 616f52d → cc48f9553fa63167f70990a58dadcba0fbd23f8d
- Report: docs/audits/P01-A4-qa-security-audit.md (301 lines, sections 1-7)
- Files touched outside the permitted list: none (`scratch/` untracked: helpers and raw JSON for eslint, npm audit and a SHA/path list; no secret values)
- Commands run → result summary:
  - `npm ci`: lockfile unchanged.
  - `npm test`: PASS, 4 files, 43 tests.
  - `npx tsc -p tsconfig.app.json --noEmit`: PASS.
  - `npx eslint .`: FAIL, 63 errors and 8 warnings (`no-explicit-any` 53, `no-empty` 10). 19 errors are in `backups/`, so without it there are 44. By area: Agent1 26, Agent2 1, Agent3 14, Agent4 0, ORCH/other 22.
  - `npm run build`: PASS in about 16 s. One 1,443.97 kB chunk; 3 Tailwind ambiguous-class warnings; `dist/` 58 MB.
  - e2e `unpublished-visibility` (port 8084): FAIL, 10 passed and 8 failed (8/9 published control checks failed).
  - e2e `search-and-filters` (port 8084): NOT COMPLETED. It ran about 30 minutes with no output and was stopped by hand.
  - `npm audit --omit=dev`: 2 moderate, 13 high. `npm audit`: 1 low, 7 moderate, 32 high, 2 critical (`vitest`, `tinypool`). No fixes.
  - Git-history secret scans: names, SHAs and paths only. Port 8084 freed. The report has no JWT or project ref.
- Acceptance criteria: 1 ❌ partial (e2e) · 2 ✅ · 3 ✅ · 4 ✅ · 5 ✅ · 6 ✅ (the G5 e2e gate is provisional)
- Top verified findings:
  - SEC-01 Critical: client-side admin credentials as `VITE_` variables (`AdminLogin.tsx:7-8,33`). A clean build has them as `undefined`; a Vercel build with them set would inline them.
  - SEC-02 Critical: `FOR ALL USING (true)` on 9 tables, and public storage writes (`supabase_schema.sql:22,54,76,100,123,146,200,225,269,243-252`).
  - SEC-03 Critical: the admin gate is a sessionStorage flag (`AdminDashboard.tsx:63`).
  - SEC-04 High: `.env` in history (`1228531`, `976d305`); 18 files at HEAD hold anon JWTs.
  - SEC-05 High: no upload type or size validation; SVG passes through; `upsert: true`; base64 fallback (`upload.ts:14-21,138-160,169-185`).
  - SEC-06 High: order totals and stock computed in the browser (`CheckoutModal.tsx:41-43,73-96,111-128`).
- Security risks:
  - Exposed names in history: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID_CUSTOMER`, `VITE_EMAILJS_PUBLIC_KEY`, `VITE_EMAILJS_TEMPLATE_ID_REPLY`, `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD`. Only the admin pair are secrets.
  - All tokens are role `anon`, from two projects (P1, P2); no service_role anywhere.
  - Medium: SEC-07 redirect (Suspected), SEC-08 EmailJS abuse, SEC-09 `document.write` sink, SEC-11 no security headers, SEC-12 localStorage fallbacks, SEC-13 dependency vulnerabilities, SEC-14 open inserts.
  - Low: SEC-10, SEC-15, SEC-16.
- Recommended fixes + dependencies:
  - Agent2: Supabase Auth admin role, RLS SQL, upload allowlist, redirect check; security headers (via ORCH).
  - Agent2 and Agent3: order and stock RPC.
  - Agent3: EmailJS abuse controls, the `document.write` sink, localStorage fallbacks.
  - ORCH: S1, S2, dependency upgrades, `backups/**` in the eslint ignores, lint-baseline script and CI.
  - Agent4: investigate the e2e failures and stall, record-writes harness, top-10 missing tests.
- Unresolved issues / limitations: live Supabase, storage and Vercel not inspected; e2e incomplete or failing; static analysis only.

### ORCH verification note (2026-11-18), appended by ORCH and not part of the original handoff
- Scope: one commit `cc48f95` adding only the report. Confirmed.
- **Root cause of the e2e failures:** the run used empty `VITE_SUPABASE_*` values. `createClient("")` throws "supabaseUrl is required" (reproduced by ORCH), which blanks the app. ORCH re-ran `unpublished-visibility` in the agent4 worktree on port 8084 with non-secret placeholder values (`VITE_SUPABASE_URL=https://placeholder-test.supabase.co`, `VITE_SUPABASE_ANON_KEY=placeholder-anon-key`): **18 passed, 0 failed**. The search-and-filters result is recorded in `orch-review.md`.
