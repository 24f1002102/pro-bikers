# ProBikers: production go-live runbook

**Scope:** everything except a payment gateway. Checkout supports COD and manual UPI, and `payment_status` is recorded by admin.
**Who runs it:** the project owner. Agents never deploy or touch the live database (CLAUDE.md §3, §6).
**Database model:** one Supabase project, with no staging (owner decision, 2026-11-18). That is why step 1 is a backup.

Work top to bottom. Every step has a check. Do not continue past a failed check.

---

## 0. Code gate (ORCH confirms before you start)
| Check | Required result |
|---|---|
| `npm test` (unit, SQL on PGlite, bundle drift, grant allowlist) | all pass |
| `npx tsc -p tsconfig.app.json --noEmit` | 0 errors |
| `npx eslint .` | 0 errors |
| `npm run build` | succeeds, no chunk-size warning |
| All `tests/e2e/*.e2e.mjs` | 0 failed. Only the KNOWN failures D01/D02 (catalogue data) are allowed |
| `docs/security/phase-09-security-review.md` | no open Critical or High findings |
| `docs/testing/phase-09-code-review.md` | no open Blocker or Major findings |

## 1. Back up (mandatory)
1. Supabase Dashboard → Database → Backups: note the latest backup time. If your plan has none, or it is older than today, take a manual `pg_dump` (see `docs/readiness/rollback-and-backup.md`).
2. Storage: download the `product-images` bucket if it has anything you can't re-create.
3. Vercel: note the current production deployment, so you can roll back to it.

## 2. Find out what is already live
In the SQL editor, run `supabase/sql/phase-02/000_preflight_readonly.sql` (it only reads), then this query:
```sql
SELECT to_regclass('public.user_roles')            AS p2,
       to_regclass('public.order_status_history')  AS p3,
       to_regclass('public.stock_movements')       AS p4,
       to_regclass('public.notification_outbox')   AS p5,
       to_regclass('public.service_estimates')     AS p6,
       (SELECT count(*) FROM information_schema.columns
         WHERE table_name = 'orders' AND column_name = 'delivery_method') AS p7,
       to_regclass('public.event_registrations')   AS p8,
       to_regprocedure('public.normalize_phone(text)') AS p9;
```
Each non-null value or `1` means that phase is already applied. Keep the output.

## 3. Security hotfix (now, whatever else is applied)
Run `supabase/sql/hotfix/2026-11-18_revoke_internal_functions.sql`. Its final SELECT must show `false / false` on every row.
Its last query lists orders whose stock was released while they were still active. **Any rows mean the hole was used.** Tell ORCH before going further.

## 4. Auth settings (Dashboard → Authentication)
- Providers → Email → **Confirm email: ON**. Required: guest-order claiming and enquiry visibility trust the confirmed email.
- URL Configuration:
  - **Site URL** = your production https URL.
  - **Redirect URLs** must include `https://<your-domain>/auth*`. **Without this, password-reset emails don't work.**
- Email templates and SMTP: Supabase's built-in mailer is rate-limited (a few per hour). For production sign-up and reset emails, set **custom SMTP** (Resend works: Auth → SMTP settings).

## 5. Admin account
1. Sign up on the live site with the admin email, and confirm it.
2. In the SQL editor (once per admin):
   `insert into user_roles(user_id, role) select id, 'admin' from auth.users where email = '<admin email>' on conflict do nothing;`
3. Check: `/admin` lets you log in, and any other account shows "Not an admin account".

## 6. Database rollout
**Order matters**, because the current live frontend breaks once Phase 2's `004`/`005` are applied. Paste each bundle as **one** SQL-editor run (one transaction). Skip anything step 2 showed is already applied. Every file is idempotent, so a re-run is safe but unnecessary.

| # | Run | When |
|---|---|---|
| 6a | Only if Phase 2 is **not** live: `phase-02/001_roles.sql`, `002_orders_rpc.sql`, `003_service_requests_rpc.sql` (the individual files, not the bundle) | Before the deploy. Additive, so the old site keeps working |
| 6b | Deploy the new frontend (step 7) | |
| 6c | If Phase 2 was not live: `phase-02/004_storage.sql`, then `005_rls_lockdown.sql`. Then `PHASE_3_ALL_IN_ONE.sql` (if Phase 3 is not live), then **either** `PHASE_4_THROUGH_8_MASTER.sql` **or** (`PHASE_4_ALL_IN_ONE.sql` if Phase 4 is not live, then `PHASE_REMAINING_6_7_5_8.sql`) | **Immediately** after the deploy |
| 6d | `PHASE_9_ALL_IN_ONE.sql` (security fixes from the Phase 9 review) | Right after 6c, same sitting |
| 6e | `hotfix/2026-11-18_revoke_internal_functions.sql` again | Last. It's harmless to repeat |
| 6f | `phase-09/003_schedule.sql` (hourly expiry of unconfirmed orders), applied like `phase-05/003_schedule.sql` with Vault | After email is set up (step 8) |

Both bundle paths are proven to produce exactly the reviewed schema (`src/test/sql/bundlesSchema.test.ts`).

Checks after 6c:
- Re-run step 2's query: everything is non-null.
- Run the grant query in `supabase/sql/phase-05/README.md` ("Verify the grants on live"): every row is `false / false`.
- `select count(*) from orders where order_status not in ('placed','confirmed','packed','shipped','out_for_delivery','delivered','cancelled','ready_for_pickup','delivery_failed','returned');` → **0**. If not, fix those rows by hand before taking orders.

## 7. Frontend deploy (Vercel)
1. Environment variables (Production): `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_PUBLISHABLE_KEY`). **Nothing else.** In particular, **delete `VITE_ADMIN_EMAIL`, `VITE_ADMIN_PASSWORD` and every `VITE_EMAILJS_*`** if they still exist. See `docs/readiness/environment-checklist.md`.
2. Merge the approved integration branch to `main`. This is an owner action; `vercel.json` carries the SPA rewrite and the security headers.
3. After the deploy, open the site with the browser console open, browse the home, shop, a product, checkout, the dashboard and the admin pages, and look for **CSP violation** errors. Origins are listed in `docs/security/csp.md`. Report any errors to ORCH; the fix is a one-line `vercel.json` change.

## 8. Email (Resend)
Follow `supabase/sql/phase-05/README.md` → "Rollout":
1. Verify the domain in Resend (SPF and DKIM DNS records).
2. `supabase functions deploy send-notifications --no-verify-jwt`.
3. Set the secrets `RESEND_API_KEY`, `NOTIFY_FROM`, `CRON_SECRET`, `NOTIFY_REPLY_TO` and `NOTIFY_SITE_URL`.
4. Put the same `CRON_SECRET` in Vault as `cron_secret`, set `<project-ref>` in `phase-05/003_schedule.sql`, and run it.
5. Admin → Notifications: set the store notification email.

## 9. Smoke test (live, with your own test accounts)
Delete the test orders and bookings afterwards, or cancel them, which restocks.
| Flow | Expected |
|---|---|
| Browse, search ("helmet", "trek"), category filters, the price slider reaching the dearest bike | correct results |
| Add 2 sizes of one product to the cart and reload | 2 lines, and the cart persists |
| Guest checkout (COD) | order number shown; stock drops; customer and store emails arrive within about 1 minute |
| Same phone: a 3rd unconfirmed order | refused, with a clear message |
| Sign up with the same email as the guest order and confirm | the guest order appears in the dashboard |
| Customer cancels a `placed` order | stock is restored; email sent |
| Admin: confirm → pack → dispatch (courier with AWB) → shipped → delivered | timeline and emails per step; tracking link visible to the customer |
| Admin: return a delivered order | stock is restored once; ledger shows `return` |
| Store pickup order without an address | accepted → `ready_for_pickup` → delivered |
| Book a service with photos and an invoice | reference shown; slot capacity enforced; files are **not** publicly reachable |
| Admin estimate → customer approves | status `in-service`; emails sent |
| Customer reschedules (more than 24h ahead) / tries within 24h | allowed / refused |
| Admin: adjust stock (receipt), view stock history | ledger row; the status recomputes |
| Community: register for a ride, then cancel | persisted; admin sees the participant |
| Accounting export for this month | CSV downloads; Excel shows no formulas executing |
| Forgot password | email arrives; the link opens `/auth`; the new password works |
| Contact form | acknowledgement email; store copy |
| WhatsApp buttons | open chat with **+91 91426 66663** |
| "Call us" links | dial **+91 98840 57575** |
| Logged out: `/admin/dashboard` | redirected to the login page |

## 10. After go-live (same day)
- **Rotate credentials:** the Supabase anon key (Dashboard → API) and anything that ever sat in `.env` history (S1). Update the Vercel variables and redeploy.
- Watch Admin → Notifications for `failed` rows, and Supabase → Logs for errors, during the first 24 hours.
- Keep this file's step 2 output and smoke-test results as the go-live record.

## Rollback
- **Frontend:** Vercel → promote the previous deployment.
- **Database:** each phase file's `-- ROLLBACK` section in reverse order, or restore the step 1 backup. The old frontend needs the pre-Phase-2 policies, so a database rollback without a frontend rollback (or the reverse) leaves the site broken. Roll back both together.

## Owner items still open (not code)
| Item | Why it matters |
|---|---|
| Full store street address (`src/lib/storeInfo.ts`) | Shown for store pickup and on Contact. Currently only "Chennai" |
| Catalogue data D01/D02: Mountain category for Marlin, Rift Zone, Sky Trail and Dual Sport; a colour for "Trek Dual Sport 3 Gen 5 (Pennyflake)" | Filters miss these products |
| Slot capacity (currently 2 per slot) | `update service_slots set capacity = …` |
| Phase 9 settings (Admin → Notifications, or `admin_set_setting`) | `unconfirmed_order_ttl_hours` (24), `service_booking_horizon_days` (60), `guest_email_hourly_limit` (30), `store_email_hourly_limit` (60) |
| New reviews need approval | Admin → Reviews → Pending. Existing reviews stay visible |
| CAPTCHA (e.g. Cloudflare Turnstile) | Strongest bot protection for guest checkout, bookings and the contact form. Needs an account and a dependency |
| Returned orders in the accounting export | Keep (sale and return booked separately) or exclude |
| Zoho Books API push | Needs the accountant's answers (`docs/research/zoho-books-inventory-evaluation.md` §1). The CSV export works now |
| Error monitoring (e.g. Sentry) | None today. Needs your approval of a new dependency and account |
| Git history S2: personal identifiers in pushed commit `010f8aa` | Rewriting history means a force-push, which is your decision |
