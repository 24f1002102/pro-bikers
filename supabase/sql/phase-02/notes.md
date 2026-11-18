# Phase 2 SQL - self-review

Nothing here could be executed (no live or staging connection was used).
This is a line-by-line re-read against PostgreSQL 15 semantics and
Supabase's actual conventions, listing the riskiest details and how each
was checked.

## create_order()

**`FOR UPDATE` ordering (deadlock avoidance), and why it's PERFORM + SELECT
instead of `CREATE TABLE ... AS SELECT ... FOR UPDATE`.**
`PERFORM 1 FROM db_products WHERE id = ANY(v_product_ids) ORDER BY id FOR
UPDATE;` is one statement that locks every affected product row in
ascending id order, exactly as the contract specifies. Two concurrent
checkouts that both touch products X and Y will both try to lock X and Y
in the same order (ascending id, not cart order), so neither can be
waiting on a lock the other holds while also being waited on - the
classic deadlock shape (txn1 locks X then waits for Y; txn2 locks Y then
waits for X) cannot occur. The locked rows are then read into
`_locked_products` by a *second*, plain `SELECT` (no `FOR UPDATE` needed
there - the lock from the `PERFORM` is already held for the rest of the
transaction). An earlier draft tried to do this in one statement with
`CREATE TEMP TABLE _locked_products AS SELECT ... FOR UPDATE`; that was
changed because whether a locking clause is accepted inside `CREATE TABLE
AS SELECT` is a Postgres grammar detail this review could not verify
without a live database to test it against, whereas `PERFORM
<select-with-for-update>;` is an unambiguous, widely-documented plpgsql
locking idiom (it is literally "run this SELECT, including its locking
clause, and discard the result"). Checked that the merge (step 4, building
`_order_lines`) fully completes before this lock is taken (step 5), and
that no stock math (step 6) runs before it either - so the lock genuinely
covers every row before any per-line decision is made, per the contract.

**Re-entrancy of the temp tables.**
`CREATE TEMP TABLE ... ON COMMIT DROP` only drops at *transaction* end, not
at function return. A single RPC call from PostgREST is its own
transaction, so this is a non-issue in production. But
`tests/phase02_checks.sql` calls `create_order()` many times inside one
`BEGIN/.../ROLLBACK` transaction (that's the whole point of testing it in a
rollback-able script), and a second call would otherwise hit `relation
"_order_lines" already exists`. Fixed by `DROP TABLE IF EXISTS
_order_lines; DROP TABLE IF EXISTS _locked_products;` at the very top of
the function body, before either is created. Checked: when a call to
`create_order()` is caught by an exception handler in the *caller* (as the
test script does for every rejection test), Postgres rolls back to an
implicit savepoint taken before the function call, which undoes the `CREATE
TEMP TABLE` DDL itself (DDL is transactional), so the guard is only ever
needed for back-to-back *successful* calls - which is exactly the
idempotency-replay test and the "two different successful orders" case.

**jsonb `variant_stock` arithmetic.**
`jsonb_set(v_variant_stock, ARRAY[v_line.variant_key], to_jsonb(greatest(v_current_variant_qty - v_line.quantity, 0)))`.
Checked: `v_current_variant_qty` is read via `(v_variant_stock ->>
v_line.variant_key)::int` - the `->>` text-extraction operator, not `->`
(which would return a jsonb numeric, requiring a different cast path).
`jsonb_set`'s second argument is `text[]`, matched by `ARRAY[v_line.variant_key]`
(a one-element array locating the top-level key). `to_jsonb(int)` produces
a plain jsonb number, which is what we want written back under that key -
not a jsonb *string*, which `to_jsonb('5')` would have produced if the
input had stayed text. `greatest(..., 0)` matches the contract's "never
below 0" exactly once per line; it is applied to both `stock_quantity` and
the specific variant key, never to the whole `variant_stock` object (other
keys are untouched, since `jsonb_set` only rewrites the one path given).

**Two different variant lines of the *same* product.**
If a cart has `{M, qty 1}` and `{L, qty 1}` of the same product (two
different cart lines, not merged because the merge key is `(product_id,
variant_key)`), the loop over `_order_lines` processes them one at a time,
each `SELECT * INTO v_product FROM _locked_products WHERE id = ...`
re-reading the product row's *current* state - which the previous
iteration's `UPDATE _locked_products SET stock_quantity = ..., variant_stock
= ...` already mutated. So the second line sees the first line's
decrement, not the original row. Checked by tracing one line at a time:
iteration order is `ORDER BY product_id, variant_key`, which is stable and
deterministic (not required for correctness here, just for the result to
be reproducible), and nothing short-circuits the `UPDATE
_locked_products ...` between the two lines.

**`stock_status` recompute eligibility uses the *already-updated* status.**
If a product has two lines in the same order, and the first line's
decrement already pushed `stock_status` from `'In Stock'` to `'Limited
Stock'`, the second line's eligibility check (`IN ('In Stock', 'Limited
Stock', 'Out of Stock') OR ~ '^[0-9]+ left$'`) reads that already-updated
value (still `'Limited Stock'`, so still eligible) rather than the
original pre-order value. This is correct, not a bug: it is the current
truth at that point inside the same transaction, and the final value
written to `db_products` is only ever a function of the final
`stock_quantity`, computed fresh each iteration - it can't "miss" a
transition. A status outside the machine-managed set (e.g. `'Arriving
Soon'`) is preserved verbatim through every iteration, by construction
(the `ELSE` branch copies `v_product.stock_status` unchanged).

**`auth.jwt()` is never SQL NULL, but its keys are.**
`auth.jwt()` is defined by Supabase as `coalesce(nullif(current_setting(
'request.jwt.claims', true), ''), '{}')::jsonb` - for anon (no claims set
at all, or explicitly cleared), this evaluates to `'{}'::jsonb`, not SQL
NULL. So `auth.jwt() ->> 'email'` on an empty object is NULL (missing key),
which is the value we want to fall through to "no email known" - but it is
NULL *because the key is absent*, not because the function itself returned
NULL. This matters for the one place this file relies on it:
`v_email := auth.jwt() ->> 'email'` only runs inside the `ELSIF auth.uid()
IS NOT NULL` branch (i.e. never for anon, since anon's `auth.uid()` is
NULL), so in practice this path is only reached for an authenticated user
whose JWT genuinely lacks an email claim (rare, but not impossible) - the
result is a NULL `customer_email` on the order, which the column already
allows (`orders.customer_email` has always been nullable).

**`auth.uid()` for anon.**
No `COALESCE` needed around `user_id = auth.uid()` in `orders_select`
(`005_rls_lockdown.sql`) or around the customer-isolation logic here:
`auth.uid()` for anon is plain SQL `NULL`, and `<column> = NULL` is `NULL`
(neither true nor false) in Postgres's three-valued logic, which
`USING (...)` treats as "row not visible" - exactly the desired "anon sees
nothing" outcome, with no special-casing required. `is_admin()` likewise
returns a real `false` for anon (not NULL), because it's `EXISTS(...)`,
which is never NULL.

**Price-tamper check ordering.**
`p_expected_total` is compared to `v_subtotal` (computed from
database-sourced `unit_price`, never from the client) only *after* the
per-line loop has already determined every line's real price and
validated stock - so a `price_changed` rejection still means "no stock was
actually written", because the `UPDATE db_products ... FROM
_locked_products` statement that persists the stock changes happens
*after* this check, not before it. Checked by reading the statement order
in the function body: merge -> lock -> per-line loop (mutates only the
*temp* `_locked_products`/`_order_lines`, not `db_products` itself) ->
price check -> `UPDATE db_products` -> insert `orders`/`order_items`. A
rejected order therefore never touches real stock, confirmed by the test
script's `insufficient_stock`/`invalid_variant`/`price_changed` checks all
running before the "successful order decrements stock" check on the same
fixture rows, with no stock drift from the rejected calls.

**Idempotency replay vs. a genuine race.**
The Step-1 `SELECT ... WHERE idempotency_key = p_idempotency_key` only
catches a replay that arrives *after* the first call committed. Two
concurrent calls with the same key that both pass Step 1 before either
commits would both proceed - but only one can succeed at the final
`INSERT INTO orders (...)`, because `idempotency_key` has a `UNIQUE` index
(`orders_idempotency_key_key`); the loser gets a Postgres `unique_violation`
(23505), caught by the function's own `EXCEPTION WHEN unique_violation`
clause, which re-queries and returns the winner's order with `created:
false` - not a 500 error surfaced to the loser's client. Checked that this
handler is the *outermost* one (covers the whole function body, including
the final INSERTs), so it also catches a would-be duplicate from a plain
double-click that races past Step 1.

**`SET search_path = public` and extension functions.**
Every function hard-codes `SET search_path = public` (per the contract's
explicit instruction). Checked whether this could break `gen_random_uuid()`
calls if a Supabase project has pgcrypto installed into an `extensions`
schema rather than `public` (common on newer projects) - it cannot, because
none of these functions call `gen_random_uuid()` directly; every `id uuid
DEFAULT gen_random_uuid()` is a *column default*, evaluated from the
expression tree stored in `pg_attrdef` at `CREATE TABLE`/`ALTER TABLE` time
(resolved to a function OID then, independent of whatever `search_path` is
active later at `INSERT` time), not re-resolved by name on every insert.
The only functions these RPCs call directly - `coalesce`, `btrim`,
`length`, `regexp_replace`, `jsonb_*`, `to_char`, `lpad`, `nextval`,
`array_agg`, `greatest`, `extract`, `hashtext`, `pg_advisory_xact_lock` -
are all built-ins in `pg_catalog`, which (like `pg_temp`) is always
implicitly searched regardless of the explicit `search_path` value, so
restricting it to `public` doesn't affect them either.

## claim_guest_orders()

**Reads `auth.users.email_confirmed_at` from inside SECURITY DEFINER.**
A plain `authenticated` role has no `SELECT` grant on `auth.users` (Supabase
locks that schema down by default); `SECURITY DEFINER` makes the function
run as whichever role applied this file (normally `postgres`, which does
have access), so the read succeeds regardless of the caller's own grants.
Checked: the function performs no write to `auth.users`, only a read, so
there's no privilege escalation beyond "can confirm whether the *caller's
own* email, from their *own* already-issued JWT, is a confirmed address" -
it cannot be used to probe another account's confirmation status, because
`v_uid` is always `auth.uid()`, never client input.

**Depends on `service_requests.user_id` existing.**
If `003_service_requests_rpc.sql` has not been applied yet, the second
`UPDATE service_requests SET user_id = ...` raises `undefined_column`,
which aborts the whole function (and its transaction) - no orders get
claimed either, since both UPDATEs are in the same implicit transaction.
This is intentional fail-closed behaviour (documented inline in
`002_orders_rpc.sql`), not a bug, but it does mean the apply order (001 ->
002 -> 003 -> 004 -> 005) matters for this function specifically between
002 and 003, not just for 005's RLS policies.

## create_service_request()

**Advisory lock key collision risk.**
`hashtext(v_date::text || v_slot_id)::bigint` can theoretically collide
with an unrelated lock taken elsewhere for a completely different purpose
(any 32-bit hash can collide), but nothing else in this schema takes a
session/xact advisory lock, so there is no real collision surface today.
Checked that it is `pg_advisory_**xact**_lock`, not the session-scoped
`pg_advisory_lock` - the lock is released automatically at `COMMIT` or
`ROLLBACK` of the enclosing transaction (the RPC call itself in
production, or the test script's single wrapping transaction), so there is
no "forgot to unlock" leak risk even on an exception.

**Capacity count excludes `denied`/`cancelled`, nothing else.**
`status NOT IN ('denied', 'cancelled')` means every other status
(`'received'`, `'diagnosing'`, `'awaiting-approval'`, `'in-service'`,
`'ready'`, `'delivered'`) still counts against capacity for that date/slot,
matching the contract's "requests whose status is not in
('denied','cancelled')" exactly. `get_slot_availability()` uses the
identical predicate (copy-pasted intentionally, not refactored into a
shared helper, so the two can't silently drift without both call sites
changing) - checked the two `WHERE` clauses character-for-character.

## Views and security

**`security_invoker = false` is the PG15 default, stated explicitly.**
Without this view option, Postgres would still default to `false`
(definer-style) - it's written explicitly in `CREATE OR REPLACE VIEW ...
WITH (security_invoker = false)` only because the contract asked for it to
be spelled out, and because a future Postgres major version could in
principle flip the default (it hasn't; this is defensive documentation,
not a workaround for current behaviour). Checked that the view's owner is
whichever role runs `005_rls_lockdown.sql` (normally `postgres`), which is
also the owner of `product_reviews` itself (or a role with equivalent
rights) - if a future apply is run as a *different*, lower-privileged
role, the view would be owned by that role instead, and would need that
role to itself have `SELECT` on `product_reviews` for the view to work.
This should hold as long as the owner keeps applying all of Phase 2 as the
same role (the SQL editor's default, `postgres`), which the README says
explicitly.

## RLS policy recursion

**`is_admin()` is called from policies on `user_roles`'s own dependents, not
from a policy on `user_roles` itself.** `user_roles`'s only policy
(`user_roles_select`, in `001_roles.sql`) uses `user_id = auth.uid()`, not
`is_admin()` - so `is_admin()`'s own `SELECT ... FROM user_roles` (inside
the function body) is never itself subject to a policy that calls
`is_admin()` again. There is no recursion cycle. Checked every other
policy that *does* call `is_admin()` (db_products, sales, orders, ...,
`admin_activity_logs`) - none of them is `user_roles` itself, so none of
them is on the function's own evaluation path.

**`is_admin()` is `SECURITY DEFINER`, so it is evaluated once as the
function owner, not per-row as the calling role.** Combined with `STABLE`,
Postgres can cache the result within a single statement. This matters for
`db_products_select`'s `is_active OR is_admin()`: `is_admin()` still runs
(and still does its own `user_roles` lookup, itself not RLS-filtered from
the *function owner's* point of view, since table owners bypass their own
RLS by default) even for a `SELECT` that an anon user issues, but it costs
one cheap `EXISTS` check per statement, not per row, and returns `false`
for anon with no error.

## Storage

**`storage.objects` INSERT WITH CHECK matches on `name`, not `path_tokens`.**
`name LIKE 'incoming/%'` is checked against the `name` column directly
(the full object path, e.g. `incoming/3f2a-photo.jpg`), which is what the
contract's `uploadServiceFile()` writes (`"incoming/<uuid>.<ext>"`) and
what `bucket_id = 'service-uploads'` scopes the policy to - a client
cannot satisfy this check by uploading to `product-images` with a name
that happens to start with `incoming/`, because the `bucket_id` equality is
`AND`-ed, not `OR`-ed, with the `name LIKE` clause.

**No UPDATE policy on `service-uploads` at all**, for either bucket's
objects: an uploaded file can never be overwritten by any role (not even
admin, since there's no UPDATE policy for admin on this bucket either) -
only inserted (incoming/ paths, anon/authenticated) or deleted (admin
only). This was a deliberate reading of "There is no UPDATE, so overwrites
are impossible" in the contract, applied to the policy layer rather than
relying on `upsert: false` client-side (which `uploadServiceFile()` in
`src/lib/upload.ts` also sets, as defense in depth - but the RLS layer is
what actually prevents it even if that client code is ever bypassed or
rewritten incorrectly).

## Design choices not pinned down by the contract (not deviations - the
## contract left them open)

- **`not_authenticated`** is listed in the contract's shared error-code
  table but is never raised by any of these four RPCs: guest checkout and
  guest service booking are both explicitly allowed (per the contract's
  owner decisions), so nothing in Phase 2's scope actually requires a
  logged-in user. It's left in the table for a future RPC (e.g. a Phase 3
  "cancel my order" action) to use.
- **`product_unavailable:<id>`'s detail for a malformed `product_id`**
  (not a valid UUID at all, e.g. the client sent `null` or a non-UUID
  string): the contract specifies the detail as "the product id", which
  assumes a well-formed one. This implementation uses the raw submitted
  value (or the literal string `null` if it was JSON null) as the detail
  in that case, rather than failing with an unrelated Postgres cast error
  (`22P02`) that wouldn't match the `P0001`/`code:detail` contract shape
  the client expects to parse.
- **`order_number_seq`/`service_reference_seq`** are sequences, not
  randomness, for the 5-digit suffix in `order_number`/`reference`. The
  contract specifies the *format* (`'PB-'||YYMMDD||'-'||5 digits` and
  `'SR-'||YYMMDD||'-'||5 digits`) but not the generation mechanism; a
  sequence makes same-day collisions structurally impossible instead of
  merely unlikely, with no difference in the value shape returned to the
  client.

## Idempotent re-apply, generally

Every `CREATE POLICY` is preceded by `DROP POLICY IF EXISTS` for that exact
name (not just the legacy names) - re-running `005_rls_lockdown.sql` twice
in a row is safe and produces the same end state, not a "policy already
exists" error. `CREATE OR REPLACE FUNCTION`/`VIEW` are used throughout
instead of `DROP ... IF EXISTS` + `CREATE`, except for the view, which uses
`CREATE OR REPLACE VIEW` (chosen over `DROP VIEW IF EXISTS` + `CREATE VIEW`
because the column list is stable across re-applies, so `REPLACE` never
hits Postgres's "cannot change name/type of an existing column" restriction
here). `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` is used for every new
column; constraints added separately (`DO $$ ... IF NOT EXISTS (SELECT 1
FROM pg_constraint ...) ... $$`) so a second run doesn't try to add a
duplicate named constraint. `CREATE UNIQUE INDEX IF NOT EXISTS` is used
instead of a table-level `UNIQUE` constraint per the task's own
instruction, which also sidesteps needing a similar `pg_constraint`
existence check for those.
