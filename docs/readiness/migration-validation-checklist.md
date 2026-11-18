# Migration validation checklist (owner-applied SQL)

**Applies to:** every phase that ships SQL under `supabase/sql/phase-NN/`. Written for Phase 2 (layout from
`docs/orchestration/phase-02-contract.md`), reusable for later phases.
**Who:** only the project owner applies SQL (CLAUDE.md §5). Agents author, ORCH reviews. There is no migration tool
**[Verified]**, so this checklist is the control.

## 0. Gate before anything is applied
- [ ] ORCH review recorded in `docs/orchestration/orch-review.md` for the SQL files (commit hash noted).
- [ ] Each file is idempotent (`IF NOT EXISTS`, `CREATE OR REPLACE`, `DROP POLICY IF EXISTS`) and ends with a commented `-- ROLLBACK` section.
- [ ] Matching app build (the branch that calls the new RPCs) is ready on a Vercel **preview** pointed at staging.
- [ ] Backup taken (see `rollback-and-backup.md` §2). Never skip on live.
- [ ] A maintenance window is chosen for live (low-traffic hours IST); for Phase 2 the old frontend **breaks** once RLS lockdown lands (direct order inserts are refused), so frontend and SQL must go together.

## 1. Sequence: staging first, then live

| Step | Staging | Live |
|---|---|---|
| 1 Preflight | Run `000_preflight_readonly.sql`, save output | Run `000_preflight_readonly.sql`, save output, **send to ORCH**; compare with staging; stop if columns/policies differ from what the files assume |
| 2 Backup | optional | **mandatory** (dashboard backup / PITR mark / `pg_dump`) |
| 3 Apply files in order | yes | yes, same files, same commit |
| 4 Verification queries (§3) | yes | yes |
| 5 Self-check `tests/phase02_checks.sql` | **yes** (ends in ROLLBACK, impersonates roles) | **no** — the script uses `set local role` and writes test rows inside a rolled-back transaction; run on staging only unless ORCH approves |
| 6 Make first admin (§4) | yes | yes |
| 7 Deploy matching frontend | Vercel preview → staging | Promote to production |
| 8 Smoke test (§5) | yes | yes |
| 9 Record | log entry (§7) | log entry (§7) |

Do not apply to live until staging steps 1–8 all pass and ORCH signs off.

## 2. Apply order (Phase 2)
Run each file as a **separate** execution in the Supabase SQL editor (one file = one run), stop at the first error.

1. `001_roles.sql` — `user_roles`, `is_admin()`
2. `002_orders_rpc.sql` — orders columns, `order_items`, `order_number_seq`, `create_order`, `claim_guest_orders`
3. `003_service_requests_rpc.sql` — service tables, seeds, `create_service_request`, `get_slot_availability`
4. `004_storage.sql` — `service-uploads` bucket + policies, `product-images` admin-only writes, SVG removed
5. `005_rls_lockdown.sql` — drop open policies, create least-privilege policies, `product_reviews_public` view

`005` is last on purpose: until it runs, the old frontend keeps working. If anything fails before `005`, stop and the
live site is unaffected. Always follow the `README.md` in the phase folder if it differs from this list.

## 3. Verification queries (read-only; run after apply)

```sql
-- RLS enabled on every public table
select relname, relrowsecurity from pg_class
where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1;      -- expect all true

-- No policy left that is open to everyone for writes
select schemaname, tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname in ('public','storage')
  and (qual = 'true' or with_check = 'true')
order by tablename;                                  -- expect only SELECT rows on public-read tables

-- Full policy list, keep as evidence
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies where schemaname in ('public','storage') order by tablename, policyname;

-- Functions exist, are SECURITY DEFINER and pin search_path
select p.proname, p.prosecdef, p.proconfig
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('is_admin','create_order','claim_guest_orders','create_service_request','get_slot_availability');

-- EXECUTE grants (PUBLIC must not appear for create_order)
select routine_name, grantee, privilege_type from information_schema.routine_privileges
where routine_schema = 'public' order by 1, 2;

-- New columns present
select table_name, column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name in ('orders','order_items','service_requests','user_roles')
order by table_name, ordinal_position;

-- Buckets and limits
select id, public, file_size_limit, allowed_mime_types from storage.buckets;   -- service-uploads: public=false; no image/svg+xml anywhere

-- Seeds
select count(*) from service_packages; select * from service_addons; select id, capacity from service_slots order by id;
```

## 4. RLS behaviour checks
On staging, `tests/phase02_checks.sql` must finish without RAISE. Additionally, from a browser against the **staging** preview:

| Actor | Must succeed | Must fail |
|---|---|---|
| Visitor (logged out) | browse active products, read `product_reviews_public`, submit enquiry/review/query, guest checkout via `create_order`, book via `create_service_request` | read `orders`, `service_requests`, `product_reviews` (with email), `admin_activity_logs`; update `db_products`; upload outside `incoming/` in `service-uploads`; any write to `product-images` |
| Customer A | read own orders/service requests | read customer B's rows; insert into `orders` directly; update stock or price |
| Admin (`user_roles` row) | dashboard CRUD, order/service status updates, signed URLs for service uploads | delete `admin_activity_logs` |
| Manipulation | — | `create_order` with tampered `p_expected_total` → `price_changed`; quantity 0 or 21 → `invalid_quantity`; inactive product → `product_unavailable` |

**Make the first admin** (SQL editor, as owner; the user must already have signed up and confirmed email):
```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users where lower(email) = lower('<admin email>')
on conflict (user_id) do nothing;
```

## 5. Smoke test after deploy (≈ 10 min)
- [ ] Home, shop, a product page load; no console errors
- [ ] Guest places a COD order → order number `PB-YYMMDD-NNNNN` shown; row + `order_items` exist; stock decremented once
- [ ] Book a service with a photo → reference `SR-…`; file lands in private `service-uploads/incoming/`
- [ ] Admin logs in with Supabase Auth, sees the order and the booking, opens the photo (signed URL)
- [ ] Non-admin account cannot open `/admin/dashboard` data (empty / denied)
- [ ] Cancel the test order/booking in admin (or delete it on staging) so stock and reports stay clean on live

## 6. Rollback order
Reverse of apply: **005 → 004 → 003 → 002 → 001**, using each file's `-- ROLLBACK` section, and redeploy the previous
frontend (see `rollback-and-backup.md`). Notes:
- Rolling back `005` re-opens RLS. Prefer fixing forward unless the site is down; if you roll back, do it with the old
  frontend redeployed at the same time.
- Rolling back `002`/`003` drops functions and may drop tables/columns **with data** (orders placed through the RPC keep their
  `orders` row, but `order_items` would be lost). Export those rows first.
- Storage objects already uploaded to `service-uploads` are not removed by SQL rollback; decide separately.
- If rollback is not clean, restore from the backup taken in step 2.

## 7. Record keeping
For each environment append: date/time (IST), applier, git commit of the SQL, files applied, preflight output file,
verification output, self-check result, smoke result, issues, rollback (yes/no). Keep outputs outside the repo if they contain
customer data. **[Owner decision]**: where this log lives.
