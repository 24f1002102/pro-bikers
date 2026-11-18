# ProBikers multi-agent orchestration

Status: **P01 complete; consolidated audit awaiting owner approval** (`docs/audits/P01-consolidated-audit.md`). P02 is not issued.
Baseline: `main` @ `616f52df296711bcd6444a2169ec640f618124e2` (2026-11-18).
Owner of this folder: **ORCH**. Workers read it and append only to their own handoff file.

```
docs/orchestration/
├── README.md            this file: workflow, IDs, ownership, protocol
├── tasks/agentN-task.md       ORCH → worker: current and past task briefs (append-only)
├── handoffs/agentN-handoff.md worker → ORCH: completion reports (append-only)
└── orch-review.md       ORCH review decisions, phase gates, follow-ups (append-only)
```

---

## 1. Roles
| Agent | Model | Focus |
|---|---|---|
| ORCH | Opus | Plans phases, writes task files, manages dependencies, reviews diffs and evidence, integrates, approves phases |
| Agent1 | Sonnet | Frontend and UI |
| Agent2 | Sonnet | Backend, Supabase, database, auth, RLS, migration SQL |
| Agent3 | Sonnet | E-commerce workflows: cart, checkout, orders, stock rules, service booking, admin workflows |
| Agent4 | Sonnet | QA: unit/e2e tests, regression, accessibility, security review of other agents' diffs |

These responsibilities are provisional and ORCH may refine them in each task file.

## 2. Identifiers
- **Phase:** `P01` to `P10`. The phase definitions are **[Pending Verification]** and must be approved before P01 starts.
- **Task ID:** `P<phase>-A<agent>-T<nn>`, for example `P01-A2-T01`. ORCH-only tasks use `A0`. IDs are never reused.
- **Branch:** `agentN/<task-id>-<short-slug>`, for example `agent2/P01-A2-T01-admin-rls`.
- **Worktree:** `C:/Users/HP/Desktop/pro-bikers-wt/agentN`, created by ORCH from the agreed base commit. Each starts on the
  holding branch `agentN/base`. When a task is issued, the worker creates the task branch there:
  `git switch -c agentN/<task-id>-<slug>`. Workers never check out `main` or another agent's branch.
- **Canonical orchestration files** live on `main` in the main checkout (`C:/Users/HP/Desktop/pro-bikers/docs/orchestration/`).
  Workers **read** their current task from the canonical `tasks/agentN-task.md`, by absolute path, because ORCH may issue a task after
  the worktree was synced. **Workers never write in the main checkout.**
- **Handoffs (from P02, persistent sessions):** the worker **appends** its handoff block to `docs/orchestration/handoffs/agentN-handoff.md`
  **inside its own worktree and task branch**, and commits it as the last commit of the task. It never edits earlier blocks, other
  agents' handoff files, `tasks/`, `orch-review.md` or `README.md`. ORCH reviews the branch, then integrates the appended block into
  the canonical file on `main` without losing history. The P01 handoffs were transcribed by ORCH from temporary subagents.
- **Sessions:** the workers are the persistent Sonnet sessions `agent1`–`agent4`. ORCH dispatches tasks, receives completion notices
  and requests corrections through direct session messages. A message only points to the task ID; the files are the source of truth.
- **Sync:** at each phase gate ORCH moves `agentN/base` to the approved `main` commit and switches each clean worktree to it. Finished task
  branches are kept, never deleted or rebased, until their content is integrated.
- **Dev-server ports:** each worker runs Vite and e2e tests only on its own port, by setting `TEST_BASE_URL=http://localhost:<port>`
  (the harness reuses any server already running on that port, so port 8080 belongs to the owner's main checkout).
  Ports: Agent1 `8081`, Agent2 `8082`, Agent3 `8083`, Agent4 `8084`.
- **Worktree setup:** worktrees have no `node_modules` and no `.env`. Run `npm ci` (this does not modify the lockfile). Do **not**
  copy `.env` into a worktree; tests use the fake-Supabase harness, and builds run with empty `VITE_*` values.
- **Review ID:** `R-<task-id>-<n>` in `orch-review.md`.

## 3. Default file ownership (provisional)
A task file's **Permitted files** list always overrides this table.

| Owner | Paths |
|---|---|
| Agent1 | `src/components/**` except `admin/` and `services/`, plus `CartDrawer.tsx` and `CheckoutModal.tsx`; `src/pages/**` presentational changes except `Admin*`, `UserDashboard.tsx`, `BikeServicing.tsx`, `ScheduleAppointment.tsx`; `src/assets/**`, `src/index.css`, `src/App.css`, `tailwind.config.ts`, `src/hooks/use-*`, `src/hooks/useCountUp.tsx`, `useCardParallax.ts`, `src/lib/motion.ts` |
| Agent2 | new `supabase/**` (migration SQL, functions; layout to be approved), `supabase_schema.sql`, `scripts/migration.sql`, `src/contexts/AuthContext.tsx`, `src/pages/Auth.tsx`, `src/pages/AdminLogin.tsx`, `src/lib/upload.ts`, `src/lib/activityLogger.ts`, `.env.example` (names only) |
| Agent3 | `src/contexts/CartContext.tsx`, `src/components/CartDrawer.tsx`, `src/components/CheckoutModal.tsx`, `src/components/admin/**`, `src/components/services/**`, `src/pages/AdminDashboard.tsx`, `UserDashboard.tsx`, `BikeServicing.tsx`, `ScheduleAppointment.tsx`, `src/lib/emailjs.ts`, `src/data/services.ts`, `src/hooks/useCommunityEvents.ts` |
| Agent4 | `src/test/**`, `tests/**`, `vitest.config.ts`, `docs/testing/**` |
| ORCH (shared) | `src/App.tsx`, `src/lib/supabase.ts`, `src/lib/search.ts`, `src/lib/utils.ts`, `src/main.tsx`, `package.json`, lockfiles, `vite.config.ts`, `tsconfig*.json`, `eslint.config.js`, `vercel.json`, `index.html`, `CLAUDE.md`, `docs/orchestration/**`, `ARCHITECTURE.md` |
| Frozen (nobody without owner approval) | `.env*` values, `src/data/*` catalogue files, catalogue `scripts/` (seed/onboarding/harvest/admin-*), `data/`, `backups/`, `existing products backup/` |

UI work on an Agent3 file (for example restyling `CheckoutModal`) is sequenced by ORCH. The two agents never hold the same file at the same time.

## 4. Task lifecycle
1. **Plan.** ORCH appends a task block to `tasks/agentN-task.md` and lists dependencies on other task IDs.
2. **Start.** ORCH creates the branch and worktree from the approved base commit and messages the worker with the task ID.
3. **Work.** The worker edits only the permitted files, commits on its branch, runs the required checks, and never merges, pushes to `main` or deploys.
4. **Handoff.** The worker appends a handoff block (template in each handoff file) and sets status `READY_FOR_REVIEW`, `BLOCKED` or `PARTIAL`.
5. **Review.** ORCH reads `git diff <base>..<sha>`, re-runs the checks, asks Agent4 for a QA/security pass where relevant, and records the outcome in `orch-review.md`: `APPROVED`, `CHANGES_REQUESTED` or `REJECTED`.
6. **Follow-up.** Requested changes are issued as a new task block that references the review ID, or as a revision `Tnn-r2` with the same task ID.
7. **Integrate.** ORCH merges approved branches into an integration branch `integration/P<nn>` in dependency order and re-runs all checks there. Merging to `main` needs **owner approval**.
8. **Phase gate.** ORCH records the phase exit decision in `orch-review.md`. The next phase starts only after owner approval.

## 5. Required handoff evidence
For every code task: `npm test`, `npx tsc -p tsconfig.app.json --noEmit`, `npx eslint <changed files>` (no new errors) and `npm run build`, each with its result. Add e2e results for flows and 390px/1440px evidence for UI. SQL tasks add the idempotency and rollback notes and the RLS policy list. Nothing may be run against the live database.

## 6. Communication
- Sessions are addressed by name (`orch`, `agent1`, …) through SendMessage. Messages only point to files ("Task P01-A1-T01 is ready in tasks/agent1-task.md"). The files are the source of truth.
- Workers do not message each other to change files. Cross-agent needs go through ORCH.

## 7. Unresolved decisions (require owner approval)
| # | Decision | Notes |
|---|---|---|
| D1 | Definition and order of the 10 phases | Not in the repository. Proposed starting point: the P0 security items in the release-readiness report §11 |
| ~~D2~~ | ~~Base commit for worktrees~~ | **Resolved 2026-11-18.** The owner committed the work (`c18a646`, merged as `616f52d`). The baseline is `616f52d` and the worktrees were created from it |
| D3 | Migration tooling | Supabase CLI with `supabase/migrations/`, or reviewed SQL files applied by hand |
| D4 | Staging Supabase project | Needed before any DB/RLS work can be verified; none exists today |
| D5 | Server-side mechanism | Postgres RPC/`SECURITY DEFINER` functions vs Supabase Edge Functions vs Vercel functions |
| D6 | Worker sessions | `agent1` (and `pro-bikers-ba`) sessions already exist; Agent2–4 sessions are not created. Confirm worker models (Sonnet) and the worktree path |
| D7 | Owners | Business owner, QA owner and client approver are not recorded (release-readiness report §2) |
| D8 | Lint baseline | Fix the 44 existing lint errors as a task, or only enforce "no new errors" |
| D9 | Push policy | Whether workers may push their branches to `origin` |

### Security decisions (raised 2026-11-18)
Every credential that was ever in `.env` (commits `1228531`, `976d305`) is treated as **compromised**, even though no current file contains it.

| # | Decision | Notes |
|---|---|---|
| S1 | Rotate exposed credentials | Admin password, EmailJS IDs/keys, and the Supabase anon key (and any service-role key, if one was ever used). Owner action; P01-A4 lists *which variable names* appeared in history |
| S2 | Git history | Rewrite history (filter-repo + force-push, coordinated) or accept the exposure after rotation. This depends on whether the repo is or was public |
| S3 | Admin auth model | Supabase Auth plus an admin role (`app_metadata` claim vs `admin_users` table). `scripts/admin-*.mjs` log in with `VITE_ADMIN_*` and will need changing |
| S4 | RLS design and live policy export | Agents have no dashboard access. The owner must export the live policies/schema (read-only) so P01-A2 can compare them with the repo |
| S5 | Server-side order/stock logic | Same as D5; blocks any checkout hardening |
| S6 | Business data in the repo | `data/*.xlsx` (dealer inventory/pricing) and `existing products backup/products_backup.json` are now committed. Confirm the repo is private, or remove them |
| S7 | `VITE_*` exposure | Everything prefixed `VITE_` ships to the browser. Admin credentials must leave the frontend env entirely |
