# CLAUDE.md: ProBikers (Pro Riders Hub)

Shared instructions for every Claude session working in this repository. The detailed reference documents are
`ARCHITECTURE.md` and `PROBIKERS_TECHNICAL_STATUS_AND_RELEASE_READINESS.md`; this file does not repeat them.
The multi-agent workflow is described in `docs/orchestration/README.md`.

Labels used below: **[Verified]** means checked in the repository on 2026-11-18. **[Approved]** means a requirement given by
the project owner. **[Pending Verification]** means unknown; do not assume it, ask the orchestrator.

---

## 1. Project overview [Verified]

- E-commerce and workshop-service website for a Chennai cycling store. It was scaffolded with Lovable, and `README.md` is still the Lovable template.
- Single-page app: **React 18 + TypeScript 5 + Vite 5 (SWC)**, React Router 6, TanStack Query 5, Tailwind 3 + shadcn/ui
  (Radix), Framer Motion and GSAP, React Hook Form + Zod.
- Backend: **Supabase** (Postgres, Auth, Storage) is called directly from the browser through `src/lib/supabase.ts` (anon key).
  There is no custom API server.
- Email: server-side notification outbox + `send-notifications` Edge Function via Resend (`supabase/sql/phase-05/`, `supabase/functions/send-notifications/`); EmailJS was removed. Deployment: Vercel SPA rewrite (`vercel.json`); the live URL and its environment are **[Pending Verification]**.
- **Live state (from owner-approved rollout records, 2026-11-26)**: Supabase project `yeejxvxyabrmnpdnziek` has phases 2–9,
  `email-delivery/001–006` and `phase-10/001–004` applied. Email runs in `EMAIL_MODE=test`, and Razorpay runs with `online_payments='test'` (admins only).
  Seven held outbox rows must never be sent, released, deleted or failed without the owner. Applied SQL files are **immutable**,
  so a change always goes in a new file. Current sprint docs: `docs/sprint/2026-11-26/`.
- **Payments**: Razorpay (test mode) is implemented: `supabase/functions/razorpay-*`, `supabase/sql/phase-10/`. Going live
  needs an explicit owner decision.
- Package manager: `package-lock.json` and `bun.lock*` both exist. Use **npm** unless the orchestrator says otherwise.

### Layout [Verified]
| Path | Contents |
|---|---|
| `src/pages/` | Route-level pages (routes are declared in `src/App.tsx`) |
| `src/components/` | Shared components; `home/`, `intro/`, `community/`, `motion/`, `services/`, `admin/`; `ui/` holds the shadcn primitives |
| `src/contexts/` | `AuthContext` (Supabase session), `CartContext` (in-memory cart) |
| `src/lib/` | `supabase.ts` (client + DB types), `notifications.ts`, `search.ts`, `upload.ts`, `activityLogger.ts`, `motion.ts` |
| `src/data/` | Static/legacy product data, plus `services.ts` |
| `src/test/` | Vitest unit tests (jsdom; config in `vitest.config.ts`) |
| `tests/e2e/`, `tests/fixtures/` | Puppeteer browser tests against a **fake Supabase** built from a frozen fixture (writes are refused) |
| `scripts/` | One-off Node scripts (seeding, scraping, catalogue onboarding). Many of them write to the live database |
| `supabase_schema.sql`, `scripts/migration.sql` | Schema **reference** only. Nothing applies it automatically |

### Commands [Verified]
`npm run dev` (port 8080) · `npm run build` · `npm test` (Vitest) · `npm run lint` · `npx tsc -p tsconfig.app.json --noEmit` ·
`node tests/e2e/<file>.e2e.mjs` (browser tests).
Baseline on 2026-10-23: build and type-check pass, unit tests pass, **lint fails (44 errors)**. A task must not add new lint errors.

---

## 2. Conventions [Verified]
- Imports use the `@/` alias for `src/`. Use shadcn/ui primitives from `@/components/ui` and do not add a second UI library.
- Style with Tailwind utility classes and the CSS variables in `src/index.css` / `tailwind.config.ts`. Fonts: Kumbh Sans for headings/display.
- Database row types live in `src/lib/supabase.ts` (`DbProduct`, etc.). The live catalogue table is `db_products`.
- Respect `prefers-reduced-motion` in animation code. Layouts must work from 320px to 1440px.
- Do not add dependencies without orchestrator approval. `package.json` and the lockfiles are orchestrator-owned.

---

## 3. Security rules [Approved: mandatory]
- **Never read, print, copy or commit `.env` values.** Use `.env.example` for variable names. Credentials were
  previously committed to Git history; rotating them is a known P0 item (see the release-readiness report §7).
- Former P0 defects, **fixed** (verified 2026-11-26):
  - Admin login is Supabase Auth plus `is_admin()`.
  - RLS was locked down in phase-02/005 and phase-09.
  - Order totals and stock are server-side (`create_order` RPC).

  `supabase_schema.sql` still shows the old open policies and is a historical reference only. Never copy those patterns.
  The credential rotation P0 is **still open** (owner action).
- New tables or policies must use least-privilege RLS. Never grant public write. Any privileged logic belongs server-side
  (Postgres functions/RPC or Edge Functions; the exact mechanism is **[Pending Verification]** and needs an orchestrator decision).
- **No writes to the live Supabase project** from agents, tests or scripts unless the orchestrator approves it in writing for that task.
  Tests must use fixtures or the fake-Supabase harness. A staging project does not exist yet **[Verified]**.

## 4. Testing requirements [Approved]
- Every code task must report: unit tests (`npm test`), type-check, lint delta (new errors = 0) and build. Results are pasted as
  command plus summary in the handoff.
- New logic needs unit tests in `src/test/`. User flows need an e2e test in `tests/e2e/` using the fake-Supabase harness.
- UI changes need evidence at 390px and 1440px (screenshot path or e2e assertion).

## 5. Database migration requirements [Approved]
- There is **no migration tool or `supabase/migrations/` directory** today **[Verified]**; schema changes have been applied
  by hand in the Supabase SQL editor. Which migrations have actually been applied live is **[Pending Verification]**.
- Until the orchestrator approves tooling, a schema change is delivered as a **reviewed SQL file only**: idempotent
  (`IF NOT EXISTS`), with a rollback section, RLS policies and a note on the data it affects. Agent2 authors it; ORCH reviews it;
  **only the project owner applies it** to any live database.

## 6. Scope restrictions [Approved]
- **Out of scope:** populating or editing the product catalogue (no seeding, onboarding, image harvesting or bulk product
  writes), and **switching payments to live mode** (Razorpay exists in test mode; live needs the owner). Do not run `scripts/seed-*`, `admin-*`, `add-kb*`, `migrate-*` or similar.
- No deploys, merges to `main`, force-pushes or production configuration changes by worker agents.

---

## 7. Multi-agent rules [Approved]
| Role | Model | Responsibility |
|---|---|---|
| **ORCH** | Opus | Planning, task allocation, dependencies, code review, integration, phase approval, merges (with owner approval) |
| **Agent1** | Sonnet | Frontend and UI |
| **Agent2** | Sonnet | Backend, Supabase, database, auth, RLS, migrations |
| **Agent3** | Sonnet | E-commerce business workflows (cart, checkout, orders, services, admin workflows) |
| **Agent4** | Sonnet | QA, testing, security review |

- Each worker works **only** on its task file `docs/orchestration/tasks/agentN-task.md`, in its own branch/worktree
  (`agentN/<task-id>-<slug>`), and edits **only the files listed as permitted** for the current task.
  The default ownership map is in `docs/orchestration/README.md` §3.
- **Shared files** (`src/App.tsx`, `src/lib/supabase.ts`, `package.json`, lockfiles, configs, `CLAUDE.md`, `docs/orchestration/**`)
  may be changed only when the task file grants it explicitly.
- Read the current task from the canonical file in the main checkout (`C:/Users/HP/Desktop/pro-bikers/docs/orchestration/tasks/agentN-task.md`),
  but never write in the main checkout. When finished, **append** a handoff block to `docs/orchestration/handoffs/agentN-handoff.md`
  **in your own worktree and task branch** (template in that file), commit it, notify `orch` by session message, and stop.
  Do not start the next task until ORCH issues one. ORCH alone edits `tasks/`, `orch-review.md`, `README.md` and this file.
- Blocked or need a file you don't own? Record it in the handoff as a dependency; do not edit the file.
- ORCH reviews the actual diff and test evidence, records the decision in `docs/orchestration/orch-review.md`, and only then
  integrates.

## 8. Unresolved decisions [Pending Verification]
See `docs/orchestration/README.md` §7. Highlights: the definition of the 10 phases, migration tooling, staging environment,
server-side mechanism (RPC vs Edge Functions), live URL/hosting owner, and the business/QA owners.
