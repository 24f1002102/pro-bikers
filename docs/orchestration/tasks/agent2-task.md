# Agent2 tasks: Backend, Supabase and database

Written by ORCH only. Append-only: new tasks go at the bottom and older blocks are never edited (except for a `Status` line update by ORCH).
Execute **only** the latest task whose status is `ISSUED`. If none is issued, do nothing and wait.

Default ownership: migration SQL, RLS, auth, storage, server-side functions (full map in `../README.md` §3). The task's **Permitted files** list is authoritative.

## Task template
```
## <Task ID>: <title>
- Status: ISSUED | IN_PROGRESS | IN_REVIEW | DONE | CANCELLED
- Phase: P<nn>
- Assigned agent: Agent2
- Branch / worktree: agent2/<task-id>-<slug>  @  ../pro-bikers-wt/agent2  (base: <sha>)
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

## P01-A2-T01: Supabase, data-access and auth audit
- Status: **DONE** (2026-11-18). Report integrated to `main`; review in orch-review.md
- Phase: P01 (baseline audit, read-only)
- Assigned agent: Agent2
- Branch / worktree: `agent2/P01-A2-T01-supabase-audit` @ `C:/Users/HP/Desktop/pro-bikers-wt/agent2` (base: `616f52d`)
- Objective: map every way the app and scripts touch Supabase, and compare it with the schema and policies in the repo, as input to the S3–S5 security decisions. **No code or SQL changes.**
- Context / references: `supabase_schema.sql`, `scripts/migration.sql`, `scripts/setup-storage.sql`, `ARCHITECTURE.md` (Database schema, Pending migrations), release-readiness report §6–7
- Permitted files (create): `docs/audits/P01-A2-supabase-audit.md`
- Read-only references: `src/**`, `scripts/**`, `*.sql`, `.env.example` (variable names only)
- Forbidden: changing any file other than the report; live Supabase reads or writes; reading or printing `.env` values; running seed, onboarding or admin scripts; installing new dependencies (`npm ci` is allowed)
- Dependencies: none (all four P01 audits run in parallel)
- Port: Vite and e2e only on `8082` (`TEST_BASE_URL=http://localhost:8082`)
- Required evidence: one commit containing only the report; the handoff lists the commands run and their summarised output
- Acceptance criteria:
  1. A data-access matrix: every `supabase.from/rpc/storage/auth` call in `src/` → table or bucket → operation → caller file:line → whether the user must be logged in, admin, or nobody (anonymous).
  2. The same matrix for `scripts/`, flagging every script that **writes** to the live database.
  3. Schema drift: TypeScript row types in `src/lib/supabase.ts` vs `supabase_schema.sql` vs columns used in code (including `variant_stock`, `user_id`, `profiles`, `admin_activity_logs`, and the publish/unpublish fields).
  4. The RLS and storage policies in the repo listed per table, with the risk of each, plus a draft least-privilege target policy table (as prose; **no SQL file**).
  5. Auth review: the `AuthContext` flow, the admin login gate, the `VITE_*` variables that reach the bundle, and options for S3 (admin role model) and S5 (server-side order/stock), with pros and cons.
  6. A list of what can only be confirmed with an owner-provided export of the live schema and policies (S4).
