# Security review, sprint 2026-11-26 (S2: backend, database, email)

Scope: the SQL chain that is live on project `yeejxvxyabrmnpdnziek` (phase-02..09, email-delivery/001-006,
phase-10/001-004), the Edge Functions, the email pipeline, and the proposed `supabase/sql/phase-11/` files. Method:
reading the latest definition of every function and policy, plus PGlite proofs on the live chain
(`src/test/sql/supabaseDb.ts` `LIVE_CHAIN`). Nothing was run against the live project.

Severity: High = an outsider can abuse it today; Medium = abuse needs effort or only degrades service; Low = hygiene.

## 1. Findings

| ID | Sev | Area | Finding | Status |
|---|---|---|---|---|
| E-G1 | High | Email relay | Anyone could make the store email an arbitrary address with text they chose: `create_service_request` (anon) -> `service_booked` carried the submitter's `customer_name`; same for guest `create_order` -> `order_placed` (`customer_name`, item size/colour). Every later email about that subject (status, reschedule, estimate, expiry cancellation) went to the same address with the same name. The only limit was a single global cap of 30/h that one attacker could fill, starving every real guest | **Fixed in `phase-11/001`** (proposed) + `templates.ts`. See §2 |
| F1 | Medium | Email relay (S1 adversarial review) | `claim_guest_orders` (automatic on sign-in) set `user_id` on an attacker's guest order addressed to the victim, so later emails (admin status, cron expiry, payment) became trusted `full` content with attacker text | **Fixed in `phase-11/001`**: `claimed_at` on orders / service_requests, `claim_guest_orders` v2 stamps it, a claimed subject is never trusted |
| F2/F3 | Medium | Email DoS (S1 adversarial review) | Subject suppression made one skipped first email (per-recipient limit, or the global cap filled by ~6 IPs) silence every later email about that order/booking, including admin and cron ones | **Fixed in `phase-11/001`**: suppression only for client-triggered follow-ups, only after blocked / per-recipient / phone / IP skips, never the global cap |
| F4 | Low | Email (S1 adversarial review) | Suppression ran before the client-request check, so service_role `payment_received` / `payment_refunded` for a real paid order could be suppressed | **Fixed in `phase-11/001`** (same change) |
| E-G1b | Medium | Email relay | `query_reply` / `review_reply` echoed the submitter's question/review text and typed product name back to the address they typed (admin reply needed, so not automatic) | **Fixed in `phase-11/001`**: reply + catalogue product name only |
| E-G1c | Medium | Store inbox | The phase-09 store cap (60/h) was one window for every store email, so a flood of anonymous enquiries / product questions could suppress the store copy of real bookings and orders | **Fixed in `phase-11/001`**: one window for inbound messages, one for transactional copies |
| P9-01 | — | Enquiry relay | Re-checked on the live chain + phase 11: an anonymous enquiry creates no customer row; a confirmed user's ack for their own address carries no subject/message. `phase-09/002`'s `notify_enquiry_fn` is not redefined anywhere later | **Intact** (test `phase11.test.ts` "P9-01 stays closed") |
| E-L2 | Medium | Release / retry | `_notification_release_review` ignored `payment_*` emails; `admin_retry_notification` had no staleness check | **Fixed in `phase-11/002`** (proposed) |
| S-DR | Medium | Drift | No way to prove the live function bodies equal the repo | **Added** `phase-11/000_preflight_readonly.sql` + `driftCheck.test.ts`. See §3 |
| S-L5 | Low (P0 rotation) | Credentials | Anon JWTs hard-coded in 17 `scripts/*.mjs` (+ one publishable key) | **Removed**; guard test now fails on any JWT-shaped literal. Old keys are still in Git history: **owner must rotate** (§4) |
| SW-1 | — | SECURITY DEFINER | Every SECURITY DEFINER function in `public` has `SET search_path` (live chain + phase 11) | OK |
| SW-2 | — | RLS | Every table in `public` has RLS enabled. Every UPDATE/DELETE policy is `is_admin()` (profiles: own row) | OK |
| SW-3 | — | Storage | `product-images`: public read, INSERT/UPDATE/DELETE `is_admin()` only (the CLAUDE.md P0 "public write" is closed since phase-02/004). `service-uploads`: private, anon INSERT only under `incoming/`, 10 MB, image/PDF MIME types, DELETE admin | OK |
| SW-4 | Medium | Anonymous inserts | `enquiries`, `product_queries`, `product_reviews` accept anonymous INSERTs with no rate limit (table spam; store inbox now bounded per family by SW fix E-G1c). `service-uploads` anonymous uploads have no rate limit (storage fill). `create_service_request` has no per-IP limit, so slots can be filled with random phone numbers (bounded by slot capacity, 2 open bookings per phone, 60-day horizon) | **Open, owner decision**: add a CAPTCHA (e.g. Cloudflare Turnstile) or move these inserts behind an Edge Function with per-IP limits. Not changed here because OD-1 requires guest booking to keep working |
| SW-5 | — | Grants | Functions executable by anon/authenticated equal the reviewed allowlist (`functionGrants.test.ts`, now including phase 11). Phase 11 adds 8 internal helpers, none client-callable | OK |
| SW-6 | Low | View | `product_reviews_public` is a security-definer view by design (`security_invoker = false`); it exposes only approved reviews and no email column | OK (by design) |
| SW-7 | — | Edge Functions: cron/webhooks | `send-notifications`, `razorpay-reconcile`: `verify_jwt=false`, `Authorization: Bearer <CRON_SECRET>` compared in constant time. `resend-webhook`: Svix HMAC, 256 KB cap. `razorpay-webhook`: HMAC; returns 503 until `RAZORPAY_WEBHOOK_SECRET` is set | OK |
| SW-8 | Low | Edge Functions: browser-called | `razorpay-create-order`, `-payment-status`, `-refund` validate the caller's Supabase JWT with `auth.getUser` (refund also checks `user_roles` admin); `-verify-payment` checks the Razorpay signature. They send `Access-Control-Allow-Origin: *`. With bearer tokens (no cookies) this is not exploitable, but restricting it to the site origin is better | **Open, S1** (owns `_shared/razorpay.ts`) |
| SW-9 | Low | Deploy config | `verify_jwt` per function exists only in deploy commands; there is no `supabase/config.toml`, and the drift check cannot see function settings | **Open, ORCH**: commit a `supabase/config.toml` with `[functions.<name>] verify_jwt` (file not owned by S2). Owner: confirm with `supabase functions list` |

## 2. E-G1: how the relay is closed

### 2.1 Every customer email, classified (latest definitions)

| Event | Trigger (owner) | Who triggers it | Recipient | Before phase 11 |
|---|---|---|---|---|
| `service_booked` | `notify_service_booked_fn` (S2) | anon / any user via `create_service_request` | typed by the submitter | **attacker-chosen + attacker text** |
| `order_placed` | `notify_order_status_history_fn` (S2) | anon / any user via `create_order` | typed | **attacker-chosen + attacker text** |
| `order_status` | same | admin, cron expiry, customer cancel | typed at checkout | attacker-chosen address, name echoed |
| `service_status`, `service_rescheduled` | `notify_service_status_history_fn` (S2) | admin, owner-customer | typed at booking | attacker-chosen address, name echoed |
| `estimate_ready` | `notify_estimate_ready_fn` (S2) | admin | typed at booking | attacker-chosen address, name echoed |
| `query_reply`, `review_reply` | `notify_query_reply_fn` / `notify_review_reply_fn` (S2) | admin | typed by the submitter (no owner) | attacker-chosen address, question/review echoed |
| `payment_received`, `payment_refunded` | `notify_online_payment_fn` (**S1**, not redefined) | service_role after a real payment | order email (signed-in buyer; may differ from the account) | mostly account-tied |
| `enquiry_received` (customer) | `notify_enquiry_fn` (phase-09/002) | only a confirmed user for their own address | tied to a confirmed account | closed by P9-01 |
| `welcome` | `notify_welcome_fn` | Auth, on first confirmation | the account's own confirmed email | tied to a confirmed account |

### 2.2 The rule (enforced once, in `_notify_enqueue`, so it also covers S1's payment trigger)

1. **Trusted** = the recipient is the confirmed email of the account that PLACED the subject (order/booking `user_id`
   and not claimed, the welcome user, or the signed-in confirmed enquirer). Everything else is untrusted, including an
   anonymous booking for a real customer's address and a guest order that account later claimed (`claim_guest_orders`
   v2 stamps `claimed_at`; F1).
2. **Untrusted -> fixed content**: the payload is rebuilt from a per-event allowlist of server-derived keys
   (`_notification_fixed_payload`); package names and product names are re-read from `service_packages` / `db_products`;
   order items keep only name/quantity/line total. Marked `content_policy: 'fixed'`; trusted rows are marked `'full'`.
   `templates.ts` renders every customer row that is not `'full'` through the same allowlist with a neutral greeting
   ("Hi there"), so a row written before phase 11, or by a future trigger that forgets the rule, is still safe.
3. **Recipient validation** (all audiences): strict syntax, local part <= 64, total <= 254. Untrusted role/system
   mailboxes and `app_settings.blocked_email_domains` (disposable domains, subdomains included) -> `blocked_recipient`.
4. **Abuse limits**, only for untrusted emails caused by a client request (anon, or a signed-in non-admin). Admin
   actions, cron and service_role are never guest-limited, so an attacker cannot block the store's own updates:
   per recipient 3/24 h, per normalised phone 3/24 h (md5 only), per client IP 5/h (IPv6 /48; md5 only), then the
   global 30/h backstop. Skipped rows never count, and the per-IP check runs before the global one, so a single source
   contributes at most 5/h to the global window. A later **client-triggered or system-triggered** email (the cron
   expiry cancellation, recognised by its `actor_role = 'system'` status-history row written in the same transaction;
   N1) about a subject whose first email was skipped as `blocked_recipient` or by the per-recipient / phone / IP limit
   is skipped too (`guest_subject_suppressed`): that address was never sent a confirmation, so decoy orders produce no
   expiry emails. Never because of the global cap, and never for admin-triggered or service_role payment emails
   (status changes, payments, refunds): those always go out, with fixed content when untrusted (F2-F4).
   IPv6 sources are grouped per /48 (N3).
5. **Nothing raises.** The booking/order always succeeds; the store copy keeps full details and goes only to
   `store_notify_email`. One guest confirmation per booking: the existing unique dedupe key.
6. **Admin visibility**: skip reasons are labelled in Admin -> Notifications (`src/lib/notifications.ts`); all guest-limit
   skips are retriable (phase-11/002), blocked/invalid addresses are not.

Residual risk (accepted, documented): a distributed attacker with many IPs, phones and addresses can still cause up to
30 fixed-content confirmations per hour. Each one only says "your service is booked, reference SR-..., package, date,
price" from the store's own domain, with no attacker text or link. If that is too much, lower
`guest_email_hourly_limit` or add a CAPTCHA (SW-4). The client IP is taken **only** from the `cf-connecting-ip` request
header (PostgREST `request.headers`), which Cloudflare sets and overwrites. `x-forwarded-for` and `x-real-ip` are
deliberately ignored (ORCH review 1, D-5): the left-most XFF entry is written by the client and could be rotated per
request to bypass the per-IP limit, and the right-most entry is a shared proxy address. A missing, multi-valued or
malformed `cf-connecting-ip` gives no source: the per-IP layer is then inactive and the per-recipient, per-phone and
global layers still apply. **[Pending verification]** that `cf-connecting-ip` reaches Postgres on the live project.

Owner check (read-only SELECT, after 001 is applied and at least one guest has booked a service or placed an order
without signing in; a test booking by the owner also works, cancel it afterwards in Admin):

```sql
SELECT created_at, event, guest_source_hash IS NOT NULL AS cf_connecting_ip_seen
FROM notification_outbox
WHERE guest_limited AND audience = 'customer'
ORDER BY created_at DESC
LIMIT 5;
```

`cf_connecting_ip_seen = true` means the header reaches Postgres and the per-IP layer is active. `false` on rows created
by real browser requests means the gateway does not forward it: the layer is inactive (report to ORCH; nothing breaks).
The SQL editor itself sends no request headers, so a row created from the editor always shows `false`.

Settings (SQL editor, owner): `guest_email_recipient_daily_limit`, `guest_email_phone_daily_limit`,
`guest_email_source_hourly_limit`, `guest_email_hourly_limit`, `store_email_hourly_limit`, `blocked_email_domains`
(comma-separated). Example: `UPDATE app_settings SET value = '20' WHERE key = 'guest_email_hourly_limit';`

## 3. Drift check (S-DR)

1. SQL editor -> paste `supabase/sql/phase-11/000_preflight_readonly.sql` -> Run -> export the result as CSV. It is one
   SELECT over catalog views and contains definitions/grants only (no customer data; cron commands are hashed, not shown).
2. Save it outside the repo, e.g. `C:\tmp\live-drift.csv`.
3. Diff it with `DRIFT_LIVE_FILE=C:\tmp\live-drift.csv npx vitest run src/test/sql/driftCheck.test.ts`, choosing the
   expectation for the step you are at (sprint apply order, orch-review-1 §6; ORCH review 1 D-2):

   | Step | Live state | `DRIFT_EXPECTED` | Expectation file | A clean diff means |
   |---|---|---|---|---|
   | 1 | today, before anything | (unset) | `phase-11/expected/live-chain.json` | live = repo's live chain; safe to start |
   | 2 | after `phase-10/005 → 006 → 007` (optional check) | `phase10` | `after-phase-10-005-007.json` | S1's three files landed exactly; expected change: 4 functions replaced (`expire_unconfirmed_orders`, `notify_online_payment_fn`, `orders_guard_payment_columns_fn`, `razorpay_record_refund`), 3 new service_role functions, table `razorpay_rate_limits` (RLS on, no client grants) |
   | 3 | after `phase-11/001 → 002` (the full sprint apply) | `after` | `after-phase-11.json` | everything landed; expected change from step 2: `_notify_enqueue`, `_notification_release_review`, `admin_retry_notification` replaced, 8 new internal `_notification_*` helpers, no grant/policy/RLS/trigger change |

   It prints missing / different / format-only / live-only objects and fails on any missing or different one. A
   difference at step 1 must be investigated before applying anything.
4. Expected live-only objects: Supabase-managed functions/tables in `public`, if any. Expected cron jobs (compare by eye):
   `send-notifications` `* * * * *`, `purge-notification-outbox` `0 21 * * *`, `expire-unconfirmed-orders` `0 * * * *`,
   `purge-email-webhook-events` `30 21 * * *`, `razorpay-reconcile` `*/10 * * * *`.
5. If every function shows as different but `format-only`, the difference is Postgres-version formatting of
   `pg_get_functiondef` (PGlite is PG 18); the bodies (`src=`) are identical.

## 4. Credential rotation checklist (owner; names only)

The anon key of the live project and the anon key of the old project (`iceqsvlfblehkislxhbw`), plus a publishable key,
were committed to Git history and are public. Anon/publishable keys are designed to be public, but rotation is the
recorded P0 item, and the history also contained earlier credentials (release-readiness report §7).

1. Supabase dashboard -> Project Settings -> API: rotate the **JWT secret** / migrate to the new **API keys** (publishable
   + secret). This invalidates the old anon and `service_role` keys.
2. Update every place that holds them: Vercel env `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` /
   `VITE_SUPABASE_PUBLISHABLE_KEY` (Production + Preview), then redeploy the frontend.
3. Edge Functions get `SUPABASE_SERVICE_ROLE_KEY` injected automatically; confirm all 8 still answer after rotation.
4. pg_cron jobs that call Edge Functions authenticate with `CRON_SECRET` (Vault), not the JWT; rotate `CRON_SECRET` too
   if it was ever shared, and update both the Function secret and the Vault secret.
5. Other secrets to review (never committed by S2; listed for completeness): `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`,
   `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (test), `RAZORPAY_WEBHOOK_SECRET` (unset), `CRON_SECRET`.
6. Old project `iceqsvlfblehkislxhbw`: pause or delete it if it is no longer used.
7. Optional: purge history (`git filter-repo`) only with ORCH approval; rotation is what actually protects.
8. Local script runs now need `SUPABASE_ANON_KEY` (or `VITE_SUPABASE_ANON_KEY`) in the shell. Scripts remain out of
   scope for agents (CLAUDE.md §6).
