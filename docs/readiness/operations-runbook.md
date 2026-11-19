# Operations runbook

**Date:** 2026-11-18. Describes the system **after Phase 2 is applied** (Supabase Auth admins via `user_roles`, RPC checkout).
Where today's behaviour differs it is noted. Production URL, Vercel and Supabase account owners: **[Pending Verification]** (B1, B2).

## 1. Access and roles

| Who | Access | How granted |
|---|---|---|
| Owner | Supabase dashboard (SQL editor, Edge Functions, Vault), Vercel project, Resend, domain | Account owners **[Pending Verification]** |
| Store admin | `/admin` dashboard: Overview, Products, Sales, Orders, Services, Queries, Reviews, Community Events, Activity Logs | Row in `user_roles` |
| Customer | `/auth` sign-up, `/dashboard` (own orders and service requests) | Self sign-up |

### Make an admin (Phase 2 onward)
1. The person signs up on the site (`/auth`) with their own email and **confirms** it.
2. Owner, in Supabase → SQL editor:
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where lower(email) = lower('<their email>')
   on conflict (user_id) do nothing;
   ```
3. They sign out and in again, then open `/admin`.
4. Check: `select u.email, r.granted_at from user_roles r join auth.users u on u.id = r.user_id;`

There is deliberately **no UI** for granting roles (contract: no insert/update/delete policy on `user_roles`).

### Remove an admin
```sql
delete from public.user_roles where user_id = (select id from auth.users where lower(email) = lower('<email>'));
```
Takes effect on their next request. To cut access immediately also use Authentication → Users → *Sign out user* / ban.

**Today (before Phase 2):** admin access is the shared `VITE_ADMIN_EMAIL`/`VITE_ADMIN_PASSWORD` pair, which is public in the bundle (P0 A1). Treat it as compromised.

## 2. Daily checks (≈ 10 min)
- [ ] Admin → **Orders**: new orders (status `order placed`). Statuses in use: `order placed` → `ready for dispatch` → `out for delivery` → `delivered`. The UI allows any jump; the status machine is Phase 3.
- [ ] Payment: all orders have `payment_status = 'pending'` (no gateway, owner decision). COD/UPI are confirmed manually; record outside the app until Phase 3/payment work **[Owner decision]**.
- [ ] Admin → **Services**: new requests (`received`). Flow: `received` → `diagnosing` → `awaiting-approval` → `in-service` → `ready` → `delivered`; `denied` to reject. Estimates are **not** persisted (Phase 6).
- [ ] Check tomorrow's slot load: `select * from get_slot_availability(current_date + 1);`
- [ ] Admin → **Queries / Reviews**: reply to pending items.
- [ ] Phone/WhatsApp: there are **no automatic order or service notifications** (Phase 5); call the customer to confirm.

Useful read-only SQL (Supabase SQL editor):
```sql
-- orders in the last 24 h
select order_number, customer_name, customer_phone, total_amount, payment_method, order_status, created_at
from orders where created_at > now() - interval '24 hours' order by created_at desc;
-- items of one order
select product_name, size, color, quantity, unit_price, line_total, backorder
from order_items where order_id = (select id from orders where order_number = 'PB-YYMMDD-NNNNN');
-- service bookings for a date
select reference, customer_name, customer_phone, service_time_slot, status
from service_requests where scheduled_date = '2026-11-20' order by service_time_slot;
```

## 3. Common incidents

| Symptom | Likely cause | Action |
|---|---|---|
| Site blank / white page | JS error (no ErrorBoundary), or missing Vercel env vars (build does not fail) | Browser console; Vercel → Deployments → compare env; **promote previous deployment** (`rollback-and-backup.md` §1) |
| Products not loading, all API calls fail | Supabase project paused or down, wrong URL/key after rotation | Supabase dashboard status; check project not paused; confirm Vercel `VITE_SUPABASE_*` match the project; redeploy |
| Checkout shows "insufficient stock" for an item on the shelf | `stock_quantity`/`variant_stock` wrong in DB | Admin → Products → correct stock. No ledger yet (Phase 4); note the change in Activity Logs |
| Checkout shows "price changed" | Admin edited price while cart was open | Expected; customer re-confirms. If constant, check product price in DB |
| Customer can't see their order in `/dashboard` | Guest order, or email not confirmed | Customer confirms email and logs in; `claim_guest_orders()` links guest orders with the same email |
| Duplicate order | Should not happen (idempotency key) | Check `idempotency_key`; set the duplicate's status manually; report to dev |
| Slot shows full but shop has room | Capacity default 2 is an ORCH assumption | `update service_slots set capacity = N where id = 'slot-X';` (owner decision on N) |
| Admin cannot open uploaded photo/invoice | Signed URL expired (60 min) or user not admin | Reload the request; check `user_roles` |
| Admin login fails | Not in `user_roles`, email unconfirmed, or password | Check §1; reset password from Supabase → Authentication |
| Emails not arriving | Rows stuck `pending` (cron or function not running, or deployed without `--no-verify-jwt`), `failed` rows (see the reason), `skipped` rows (no/invalid address or hourly limit) | Admin → Notifications; Edge Function logs; `select * from cron.job`; Resend dashboard; `supabase/sql/phase-05/README.md` |
| Suspected data leak / key exposure | Key committed or abuse seen in API logs | Rotate keys (`environment-checklist.md` §4), review Supabase API logs, inform owner |

## 4. Changes and releases
- Code: feature branch → ORCH review → merge → Vercel deploys. Worker agents never deploy.
- SQL: `migration-validation-checklist.md`, staging first, owner applies.
- Before any live SQL: backup (`rollback-and-backup.md` §2).
- Never run `scripts/seed-*`, `admin-*`, `add-kb*`, `migrate-*` against live (CLAUDE.md §6).

## 5. Contacts / escalation
Owner, developer on call, Supabase account holder, Vercel account holder, Resend account holder: **[Owner decision]** — fill in before go-live.
