# Phase 2 SQL - apply order, bootstrap, verification, rollback

These files close audit findings A1 (admin has no DB identity), A2 (`FOR ALL
USING(true)` RLS everywhere), A3/A4 server-side (checkout prices/stock
trusted from the browser), A7 (service uploads in a public, guessable,
overwritable bucket) and A8 (`product_reviews` leaks `customer_email`).

**Only the project owner applies any of this**, and only after ORCH review
(`docs/orchestration/phase-02-contract.md`, CLAUDE.md §5). Nothing in this
directory was run against any database by the agent that wrote it - these
are files to read and apply by hand.

## Single-project rollout (owner decision 2026-11-18, supersedes the staging steps below)

There is no staging project: 001-005 are applied to the one Supabase project the
deployed site uses. `004` and `005` **break the currently deployed frontend**. The
old site inserts orders and service requests directly, uploads to `product-images`
as anon, logs admins in client-side and reads `product_reviews` directly. So the
database and the frontend must change together, in this order:

0. **Backup first.** Take a backup before anything else: Dashboard → Database →
   Backups, or a `pg_dump` with the connection string. Confirm in the dashboard
   which project ref is the one the site uses (see open item 4).
1. Run `000_preflight_readonly.sql` (SELECT-only) and keep the output. If
   `orders.user_id`, `db_products.variant_stock` or `service_requests` are
   missing, stop and send the output to ORCH.
2. Apply **`001_roles.sql`, `002_orders_rpc.sql`, `003_service_requests_rpc.sql`**.
   These are additive (new columns have defaults or are nullable, plus new
   tables and functions), and the old site keeps working.
3. Turn on Authentication → Providers → Email → **"Confirm email"**. Sign up your
   admin account through the site's normal sign-up, confirm the email, then run
   the bootstrap insert below.
4. **Deploy the new frontend** (`integration/P02`). This is an owner action:
   deploying needs the merge to `main` or a Vercel deploy of that branch.
5. **Immediately** apply **`004_storage.sql`** and then **`005_rls_lockdown.sql`**.
   Until they are applied, the new site cannot upload service photos (the
   private bucket doesn't exist yet) and shows no reviews (the public view
   doesn't exist yet). Nothing is corrupted during that gap; it only lasts as
   long as the delay between steps 4 and 5.
6. Run the smoke tests in "Verifying after applying" against the real site,
   and re-run `000_preflight_readonly.sql` to confirm the policy list.
7. **Do not run `tests/phase02_checks.sql` on this project.** It creates fixture
   users and products with fixed UUIDs. It is written to be rolled back, but a
   failed or half-run SQL-editor session against your only database is not a
   risk worth taking. Use the smoke tests instead.
8. Rotate the Supabase anon key and the EmailJS keys (open item 3), then update
   the host's environment variables and redeploy.

Rollback: use the per-file ROLLBACK sections in reverse order (005 → 001), or
restore the backup from step 0.

## Apply order

1. `000_preflight_readonly.sql` - **run on LIVE first.** SELECT-only, writes
   nothing. Send every result set to ORCH before applying anything else,
   anywhere, including staging. This settles which schema source
   (`supabase_schema.sql` vs `scripts/migration.sql`) is actually live, and
   confirms the columns the later files assume exist (`orders.user_id`,
   `db_products.variant_stock`) are really there. If they are not, stop and
   tell ORCH - the later files assume they exist (they only `ADD COLUMN IF
   NOT EXISTS` around them, they don't create `orders`/`db_products`/
   `service_requests` from scratch).
   **(ORCH, at integration)** A new staging project is empty. Before step 2,
   create the base tables there by running `supabase_schema.sql` once **on
   staging only**. Its open policies are dropped by `005_rls_lockdown.sql`.
   If the preflight output shows live columns that `supabase_schema.sql`
   lacks, send it to ORCH first so staging can be made to match live.
   **Required Auth setting (staging and live):** Authentication → Providers →
   Email → **"Confirm email" must be ON.** `claim_guest_orders()` checks
   confirmation itself, but the `enquiries` SELECT policy matches on the JWT
   email, and that is only trustworthy when unconfirmed accounts cannot sign in.
2. On **staging** (a free Supabase project, not live), in this exact order:
   `001_roles.sql` -> `002_orders_rpc.sql` -> `003_service_requests_rpc.sql`
   -> `004_storage.sql` -> `005_rls_lockdown.sql`.
   Each file is idempotent; re-running one after a partial failure is safe.
3. `tests/phase02_checks.sql` on staging, as the `postgres` role, in the
   SQL editor. It runs inside `BEGIN; ... ROLLBACK;` and leaves nothing
   behind. Read the `NOTICE`s top to bottom; a `FAIL:` message means the
   script aborted there and nothing after it ran.
4. Once ORCH and the owner are satisfied with staging, the owner applies
   `001` through `005` to **live**, in the same order. Do **not** run
   `tests/phase02_checks.sql` against live - it inserts fixture rows into
   `auth.users` and other tables, and depends on nothing else having used
   the `11111111.../22222222.../33333333...` or `a1111111.../a2222222.../
   a3333333.../a4444444...` UUIDs, which is only guaranteed on a fresh
   staging project.

## Bootstrapping the first admin

`user_roles` has no INSERT policy for any client role on purpose (see
`001_roles.sql`). The first (and every) admin grant is made directly in the
SQL editor, after that person has signed up through Supabase Auth normally
(so `auth.users` already has their row):

```sql
insert into user_roles(user_id, role)
select id, 'admin' from auth.users where email = '<owner email>';
```

Run this once per admin, after `001_roles.sql` has been applied. There is
no admin UI for this by design - it is one-line SQL run by whoever already
has SQL editor access, which is the same trust boundary the project already
relies on.

## Verifying after applying

- Re-run the relevant parts of `000_preflight_readonly.sql` (queries 5-9)
  to confirm the old "Allow public ..." policies are gone and the new
  ones (and `is_admin`, `create_order`, `claim_guest_orders`,
  `create_service_request`, `get_slot_availability`) exist.
- On staging, run `tests/phase02_checks.sql` and read every `NOTICE`.
- From the app (pointed at staging), confirm: a logged-out visitor can
  browse products and submit a review, but cannot see any order; a
  customer can place an order and see it in their dashboard but not
  anyone else's; the admin login works only for an account with a
  `user_roles` row and shows "Not an admin account" for any other
  Supabase user; the old `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` login no
  longer exists in the bundle at all (check the built JS, not just the
  source - `npm run build` then grep `dist/` for the string
  `VITE_ADMIN` and for the literal admin email/password values, which
  should both be absent).

## Rollback order

Each file's bottom `-- ROLLBACK` section is commented SQL, not executed
automatically. To fully revert Phase 2, run the rollback sections in the
**reverse** of the apply order: `005` -> `004` -> `003` -> `002` -> `001`.
Rolling back `005` re-opens the original `FOR ALL USING(true)` policies
(the commented block includes the exact original `CREATE POLICY`
statements) - only do this if you are deliberately reverting to the
pre-Phase-2 (insecure) state, e.g. because something broke and the owner
wants the old behaviour back immediately while it's investigated.
`orders.user_id` is intentionally **not** dropped even on a full `002`
rollback, to avoid orphaning any order that `create_order()`/
`claim_guest_orders()` already linked to an account.

## Open items for the owner

1. **Service slot capacity.** `service_slots.capacity` defaults to `2` for
   every slot (`003_service_requests_rpc.sql`). This is an ORCH assumption
   (master doc §12 Q10), not a number the owner confirmed. It can be
   changed per-slot at any time with
   `update service_slots set capacity = <n> where id = '<slot id>';`
   without re-running any Phase 2 file (re-running `003` only refreshes
   `start_time`/`label` on conflict, it does not reset `capacity`).
2. **Existing `services/*` objects in `product-images`.** Customer bike
   photos and invoices uploaded *before* this migration are sitting in the
   public `product-images` bucket under paths like `services/...`, and
   this migration does not move them - moving storage objects means
   re-uploading them (Supabase Storage has no server-side "move between
   buckets" primitive the SQL layer can call), and nobody should do that
   blind without first confirming, from `000_preflight_readonly.sql`'s
   output, how many such objects actually exist and whether any are
   referenced by a live `service_requests.invoice_url`/`bike_photos` row
   with a `http(s)://` URL (legacy rows - `getServiceFileUrl()` in
   `src/lib/upload.ts` already handles those by returning the URL
   unchanged). This is an owner/ops follow-up, not a Phase 2 blocker.
3. **Credential rotation.** Per CLAUDE.md §3 / the audit's A5/A6: rotate
   the Supabase anon key and the EmailJS keys after Phase 2 is deployed,
   not before (rotating earlier does nothing useful while the RLS is still
   open on live).
4. **Two Supabase project refs appear in `scripts/`** (`yeej...` in most
   files, `iceq...` in two). `000_preflight_readonly.sql` must be run
   against whichever one is actually live - confirm which that is before
   running anything.
