# Agent2 handoffs: Backend, Supabase and database

Written by Agent2 only. Append-only: add one block per task (or revision) at the bottom and never edit earlier blocks.
After writing, notify ORCH and stop.

## Handoff template
```
## HANDOFF <Task ID>[-r<n>]  (YYYY-MM-DD)
- Status: READY_FOR_REVIEW | PARTIAL | BLOCKED
- Branch: agent2/<task-id>-<slug>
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

## HANDOFF P01-A2-T01  (2026-11-18)
_Transcribed verbatim by ORCH from the P01 subagent's final message. P01 workers were temporary subagents that did not write in the main checkout._

- Status: READY_FOR_REVIEW
- Branch: agent2/P01-A2-T01-supabase-audit
- Base SHA → head commit SHA: 616f52d → 0cf30f8416172f6d15a4dcb858f86142a5cb890b
- Report: docs/audits/P01-A2-supabase-audit.md
- Files touched outside the permitted list: none (`git status` clean after the commit; the commit contains only the report)
- Commands run → result summary: `git switch -c`; grep, sed and cat reads of src/, scripts/, SQL files, ARCHITECTURE.md and `.env.example` (names only); one Write for the report; `git add` and `git commit` of that file. No script run, no network or Supabase access, no `.env` read, no npm install, no .sql written. The first heredoc write failed (ENAMETOOLONG) and was redone with Write. The report has 0 `eyJ` literals.
- Acceptance criteria: 1 ✅ · 2 ✅ · 3 ✅ · 4 ✅ · 5 ✅ · 6 ✅ (14 items, export SQL as text) · 7 ✅ (F1–F21)
- Top verified findings:
  - P0: repo RLS is `FOR ALL USING(true) WITH CHECK(true)` for anon on 8 tables, exposing PII and allowing destructive writes (`supabase_schema.sql:22,54,76,100,123,146,200,225,269`).
  - P0: admin credentials are `VITE_ADMIN_*`, compared in the browser and bundled; the "session" is a sessionStorage flag; admin uses the anon key (`AdminLogin.tsx:7-8,33-34`; `AdminDashboard.tsx:65-70`).
  - P0: the `product-images` bucket is public with anon insert, update and delete, and holds customer service photos and invoices (`supabase_schema.sql:241-254`; `setup-storage.sql:240-257`; `ScheduleAppointment.tsx:106,113`).
  - P0: order total and stock are computed in the browser; the decrement is non-atomic and ignores `variant_stock` (`CheckoutModal.tsx:70-83,99,111-128`).
  - P1: `scripts/migration.sql` lacks `variant_stock`, `on_sale`, `orders.user_id`, `profiles`, `service_requests`, `community_events` and `admin_activity_logs`; code has no fallback for missing columns.
  - P1: `admin_activity_logs` can be read, written and erased by anyone; the actor is the constant `VITE_ADMIN_EMAIL` (`activityLogger.ts:12,21,52,76`).
  - P1: `is_active` publish state is enforced only by client filters.
  - P1: customer emails in `product_reviews` and `product_queries` are public; reviews are unmoderated; customer lookups match on a spoofable email (`UserDashboard.tsx:74-87`).
  - P1: scripts hold committed anon JWTs for two Supabase projects (A and an older B). 8 scripts write to or delete from the live catalogue with the anon key; `admin-*.mjs` write via the UI with the admin env credentials; `seed-bikes.mjs` targets an orphan `bikes` table in project B; no service_role key is used.
  - P1: the storage MIME lists conflict (PDF allowed vs dropped; avif and svg added), so PDF invoices may fall back to base64 in `invoice_url`.
  - P2: no CHECK constraints; `service_date` is locale text; `profiles.full_name` has no writer; `VITE_EMAILJS_TEMPLATE_ID_ADMIN` is missing from `.env.example`; `sales` has no write path; `enquiries` has no admin reader; no `.rpc` calls.
- Security risks: the P0 cluster F1–F5 (open RLS, client-side admin gate with bundled credentials, open storage writes, browser-computed order and stock, public PII) plus the P1 items above. Live exposure is Suspected until the §6 owner export.
- Recommended fixes + dependencies:
  1. Owner runs the §6 read-only export (S4), then Agent2 re-confirms.
  2. Decide S3 (recommend `app_metadata` role or `admin_users` + `is_admin()`) and S5 (recommend Postgres RPC `place_order`).
  3. A2-T02: idempotent schema, least-privilege RLS and storage as a SQL file with rollback; owner applies it.
  4. A2-T03: admin-role SQL; A1 builds the Supabase-Auth admin login; owner rotates credentials and removes `VITE_ADMIN_*`.
  5. A2-T04: `place_order` RPC SQL; A3 rewires checkout; A4 writes e2e tests.
  6. A4 adds a JWT secret scan for `scripts/`; ORCH freezes the write scripts; owner confirms project B status.
- Unresolved issues / limitations: live policies, columns, migrations, Auth settings, backups, Vercel env and project B were not inspected; the e2e harness, `src/data/*` and EmailJS templates were not reviewed; a harmless CRLF warning appeared.
