# Phase 10 readiness pack (preparation)

**Date:** 2026-11-18 · **Base:** `integration/P02 @ 2f3cace` · **Branch:** `parallel/P10-readiness-docs`
Preparation only: documentation and local verification. Nothing was deployed, no Supabase project was contacted, no `.env`
was read. Labels: **[Verified]** checked in the repo today; **[Pending Verification]**; **[Owner decision]**.

## Documents

| File | Purpose |
|---|---|
| [production-build-verification.md](production-build-verification.md) | `npm ci`/build/tsc/test/lint results, bundle sizes, findings |
| [environment-checklist.md](environment-checklist.md) | Every env var, exposure, per-environment requirements, Vercel config, credential rotation |
| [migration-validation-checklist.md](migration-validation-checklist.md) | Owner procedure for hand-applied SQL: preflight, order, verification, RLS checks, rollback, staging → live |
| [rollback-and-backup.md](rollback-and-backup.md) | Vercel rollback, DB and storage backup, recovery drill |
| [monitoring-and-error-logging.md](monitoring-and-error-logging.md) | Current logging, gaps, options, recommendation |
| [operations-runbook.md](operations-runbook.md) | Admin management, daily checks, common incidents |

## Phase 10 readiness status (master §9 Phase 10 outcomes)

| Item | Status | Blocker | Owner |
|---|---|---|---|
| Production build verification | **Partial**: build, tsc, 43 tests pass; lint 44 errors; 1.44 MB single JS chunk; 58 MB `dist/` | Lint → Phase 9; code-split/assets → Phase 8 | ORCH / Agent1 |
| Staging deployment | **Not started** | Staging Supabase project not created; Vercel Preview env not set | Owner |
| Environment validation | **Documented**, not checked against Vercel | B2 (Vercel access); `VITE_ADMIN_*` still in code until Phase 2 | Owner / Agent2 |
| Migration validation | **Procedure ready**; Phase 2 SQL in progress | Phase 2 delivery + ORCH review; staging; B1 live preflight | Agent2 → ORCH → Owner |
| Credential rotation (A5) | **Not done** (by design: after Phase 2 RLS) | Phase 2 live | Owner |
| Monitoring and error logging | **None in place**; recommendation written | Owner approval for Sentry (new dependency) | Owner / ORCH |
| Backup and recovery | **Unverified**; procedure + drill written | B1 (plan/PITR unknown); staging needed for drill | Owner |
| Rollback procedure | **Documented**, not rehearsed | B2 (Vercel access) | Owner / ORCH |
| Operational documentation | **Draft ready** (runbook) | Contacts, payment confirmation process | Owner |
| Security headers / CSP | **Missing** in `vercel.json` | Phase 8 | Agent1 / ORCH |
| Final readiness report | **Not started** | All rows above; Phases 2–9 | ORCH |

**Overall:** not production-ready. Excluded items (catalogue population, payment gateway) remain separate launch dependencies
(master §9 Phase 10).

## Top readiness risks
1. **Open RLS + public admin credentials (A1/A2)** remain live until Phase 2 SQL and frontend ship together; rotating keys before that is pointless.
2. **No staging environment**: Phase 2 SQL, RLS behaviour and the restore drill cannot be validated without it.
3. **Backups unknown**: Supabase plan/PITR unverified; no dump has ever been taken; storage files are not covered by DB backups.
4. **No error monitoring or ErrorBoundary**, and a build with missing env vars succeeds silently: production failures would be invisible.
5. **Bundle weight**: 1.44 MB (420 kB gzip) single JS chunk plus a 30 MB video and ~18 MB of large images in `dist/`.
