# S2 handoff: backend, database, security, email (sprint 2026-11-26)

Branch `sprint/s2-backend`, base `15bc418`. Worktree `C:/Users/HP/Desktop/pro-bikers-sprint/s2-backend`.
Not pushed, not merged. No SQL applied anywhere, no live Supabase/Resend access, no `.env` read, no `scripts/*` executed,
no secrets changed. The 7 held outbox rows were not touched (and phase 11 is proven not to touch them).

## Commits

| SHA | Summary |
|---|---|
| `6e55ce8` | E-G1 + E-L2: `phase-11/001` guest email hardening, `phase-11/002` release review / retry, `templates.ts` fixed-content defence, admin helper labels, DB types, PGlite proofs |
| `fa95427` | S-DR: `phase-11/000_preflight_readonly.sql`, `driftCheck.test.ts`, committed expected md5s |
| `84a23f9` | S-L5: 17 `scripts/*.mjs` read the key from env; secrets guard fails on JWT-shaped / `sb_publishable_` literals |
| `6a7eb8a` | Store cap counted per family (inbound messages vs transactional) so an enquiry flood cannot suppress store copies of real bookings |
| `dc5c2e5` | Drift md5s ignore CR (CRLF and LF checkouts hash the same) |
| `e09f4d4` | Docs: `docs/security/sprint-2026-11-26-review.md`, `docs/email/PRODUCTION_SWITCH.md`, `docs/email/OPERATIONS.md` section |

## Files (all within S2 ownership, README §6)

- New SQL: `supabase/sql/phase-11/000_preflight_readonly.sql`, `001_guest_email_hardening.sql`, `002_release_review_payments.sql`,
  `phase-11/expected/{live-chain,after-phase-11}.json`
- `supabase/functions/send-notifications/templates.ts` (fixed-content allowlist, default-deny for customer rows not marked `full`;
  reply templates tolerate a missing product name / quote)
- `src/lib/notifications.ts` (skip-reason labels, retry rule, stale-refusal message), `src/lib/supabase.ts` (types)
- Tests: `src/test/sql/phase11.test.ts` (new, 33), `src/test/sql/driftCheck.test.ts` (new), `src/test/sql/supabaseDb.ts`
  (`LIVE_CHAIN`, `createLiveDb`, `PHASE_11`, request headers), `src/test/sql/functionGrants.test.ts` (+phase 11),
  `src/test/notifications/fixedContent.test.ts` (new, 52), `templates.test.ts` (fixtures marked trusted), `adminHelpers.test.ts`,
  `src/test/security/noCommittedSecrets.test.ts`
- `scripts/*.mjs` (17 files, edited only)
- Docs: `docs/security/sprint-2026-11-26-review.md`, `docs/email/PRODUCTION_SWITCH.md`, `docs/email/OPERATIONS.md`

No S1/S3/ORCH file was edited. No S1-owned function was redefined (`notify_online_payment_fn` is covered by the central rule in
`_notify_enqueue`, which S2 owns). `create_service_request` was deliberately **not** changed (OD-1: booking behaviour untouched).

## Findings table

Full detail: `docs/security/sprint-2026-11-26-review.md`.

| ID | Sev | Result |
|---|---|---|
| E-G1 guest relay (`service_booked`, `order_placed` + every follow-up) | High | **Fixed (proposed SQL)**. Trusted only when the recipient is the subject owner's confirmed email; otherwise fixed server-derived content (no name/bike/problem/notes/size/colour/question text), strict recipient validation, blocked role/disposable addresses, per-recipient 3/24h, per-phone 3/24h, per-IP 5/h (before the global 30/h backstop, so one attacker cannot starve real guests), follow-up suppression. Booking always succeeds; store copy unchanged |
| E-G1b query/review replies echoed submitter text | Medium | Fixed: admin reply + catalogue product name only |
| E-G1c one store-cap window let an enquiry flood silence booking/order store copies | Medium | Fixed: separate windows |
| P9-01 enquiry relay | — | Intact; re-proven on live chain + phase 11 |
| E-L2 release review / retry | Medium | Fixed: payment emails are order emails; `payment_status_changed`; retry refuses any stale row (>72 h, order/payment moved on); guest-limit skips retriable; retries logged |
| S-DR drift | Medium | Read-only check + expected md5s + diff tool (§SQL below) |
| S-L5 committed JWTs | Low (P0 rotation) | Removed from scripts; guard added. **Owner must rotate** (review doc §4) |
| Sweep: secdef search_path, RLS, grants, storage | — | OK (no SECURITY DEFINER without search_path; RLS on every public table; writes admin-only except constrained anon INSERTs; `product-images` writes admin-only; grant allowlist unchanged) |
| SW-4 anon INSERTs / uploads / bookings have no per-IP limit | Medium | **Open, owner decision** (CAPTCHA/Turnstile or Edge Function front) |
| SW-8 `Access-Control-Allow-Origin: *` on Razorpay browser functions | Low | **Open, S1** |
| SW-9 no `supabase/config.toml` (verify_jwt only in deploy commands) | Low | **Open, ORCH** |

## Test evidence (run 2026-11-26 in this worktree, at `e09f4d4`)

| Check | Command | Result |
|---|---|---|
| Unit + PGlite | `npx vitest run` | **70 files, 1014 passed, 1 skipped** (baseline 921/67). The skip is the opt-in live-diff test (`DRIFT_LIVE_FILE` unset) |
| Type-check | `npx tsc -p tsconfig.app.json --noEmit` | pass (exit 0) |
| Lint | `npx eslint .` | **0 errors, 10 warnings** (= baseline; delta 0/0) |
| Build | `npx vite build` | pass (`built in 10.33s`; Tailwind ambiguity warnings only) |
| e2e | `VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key TEST_BASE_URL=http://localhost:8092 node tests/e2e/email-outbox-flows.e2e.mjs` | **22 passed, 0 failed** (includes 390/1440 overflow checks) |
| e2e | same env, `node tests/e2e/notifications-admin.e2e.mjs` | **35 passed, 0 failed** (390 + 1440) |

Note for S3/ORCH: the e2e suites need the fake-Supabase env vars above; without them the harness's auto-started dev
server renders a blank app and the suites time out (this happened on my first attempt; not a code failure).

Each phase-11 file is applied **twice** on the full live chain (phase-02..10/004 incl. email-delivery/001-006) in
`phase11.test.ts` and `driftCheck.test.ts`. The drift expectations were verified identical for LF and CRLF copies of the SQL.

## SQL apply order (owner only, after ORCH review)

1. `supabase/sql/phase-11/000_preflight_readonly.sql` - read-only; export the result (CSV). Diff:
   `DRIFT_LIVE_FILE=<csv> npx vitest run src/test/sql/driftCheck.test.ts`. **Investigate any difference before step 2.**
2. `supabase/sql/phase-11/001_guest_email_hardening.sql`
3. `supabase/sql/phase-11/002_release_review_payments.sql`
4. `000` again; diff with `DRIFT_EXPECTED=after`.

Rollback: each file has a ROLLBACK section (002 first, then 001). 001 rollback restores phase-09/002's `_notify_enqueue`
and maps new skip reasons back before restoring the old CHECK. Data impact: 3 new outbox columns + 3 partial indexes, a
widened skip_reason CHECK (superset), 4 new `app_settings` keys (ON CONFLICT DO NOTHING); no existing row changed.

## Functions to redeploy (owner)

- `send-notifications` (templates.ts changed), **after** 001/002 are applied: `supabase functions deploy send-notifications --no-verify-jwt`.
  Deploying before the SQL is safe (customer emails would just all use neutral fixed content until the SQL marks trusted rows).
- `resend-webhook`: unchanged, no redeploy.

## Owner decisions / actions needed

1. Review + apply phase 11 (above). Then confirm the client IP header reaches Postgres (review doc §2, one query) - **[Pending verification]**.
2. Rotate credentials (review doc §4); decide whether to pause/delete old project `iceqsvlfblehkislxhbw`.
3. SW-4: CAPTCHA / Edge front for anonymous inserts and bookings? (not done, would change the guest flow).
4. Production email switch: follow `docs/email/PRODUCTION_SWITCH.md`; **do not switch before phase 11 is live**. Auth SMTP decision there.
5. Tune guest limits if needed (`app_settings` keys listed in OPERATIONS.md).

## Requests / coordination

- **S3** (owns `src/components/admin/NotificationsManagement.tsx`): no change required; it already uses `isRetriable` /
  `reasonFor` / `notificationErrorMessage` from my lib, which now know the new skip reasons and the
  `stale_notification:*` refusal. If the screen shows raw RPC errors without `notificationErrorMessage`, please route the
  retry error through it (REQUEST, optional).
- **S1**: SW-8 (restrict CORS origin in `_shared/razorpay.ts`) - suggestion only. Payment templates: no contract requested;
  payment emails to a non-owner address now render fixed content (order number, amount, payment reference, date).
- **ORCH**: SW-9 (`supabase/config.toml` with per-function `verify_jwt`) needs an owner for that file. `supabaseDb.ts` now
  exports `LIVE_CHAIN` / `createLiveDb()`; S1 may reuse them for phase-10/005+ proofs.

## Open risks

- Distributed abuse can still produce up to `guest_email_hourly_limit` (30/h) fixed-content confirmations; they contain no
  attacker text or links. Lower the limit or add a CAPTCHA if needed.
- If the gateway sets none of `cf-connecting-ip` / `x-forwarded-for` / `x-real-ip`, the per-IP layer is inactive (others still apply).
- Legitimate guests now get a neutral greeting ("Hi there") instead of their name; signed-in customers booking for their own
  confirmed address keep the full email. Accepted per OD-1.
- Drift md5 uses PGlite (PG 18); if live is another major version, function md5s may differ by formatting only - the
  diff tool reports those as `format-only` via the version-independent body md5.

S2 stops here and waits for ORCH.

---

# S2 rework after ORCH review 1 (2026-11-26)

Branch `sprint/s2-backend`. `10e380c` = D-1/D-4/D-5 (before the merge). Then `git merge e5f5895` (integration SHA
announced by ORCH; clean, no conflicts), then D-2/D-3 and the inventory/email audits in the commit that adds this section.
Not pushed, not merged anywhere else. No live access, no SQL applied, no `.env` read, no `scripts/*` run. Held rows untouched.

## Items

| ID | Result |
|---|---|
| D-1 (High) CRLF | **Fixed.** Cause: JS `.` does not match `\r`, so `--.*$` never matched a CRLF line; comment words then tripped the write-keyword check. `readSql` (`src/test/sql/supabaseDb.ts`) now normalises CRLF to LF for every caller (safe: Postgres accepts both, drift md5s already ignore CR), and the drift test's check splits on `\r?\n` itself. New tests: the check on a real CRLF temp copy (raw and through `readSql`), and identical drift rows from CRLF and LF text. **Proof:** every repo `.sql` file converted to CRLF in place, then: full `npx vitest run` = 71 files / 1022 passed (pre-merge); after the merge `npx vitest run src/test/sql` = 27 files / 429 passed (S1 suites included); files restored byte for byte. No other test had the EOL assumption (`bundles.test.ts` already normalised; the other `readFileSync` users do not parse lines). |
| D-4 (Low) | **Done.** `REFUND_REASON_LABELS.refund_failed` = "A refund failed - the customer has NOT been refunded; refund again". Event `payment_refund_required`, payload keys unchanged. Test: `src/test/notifications/refundReasons.test.ts` (new S2 file; S1's `paymentTemplates.test.ts` untouched). |
| D-5 (Medium) XFF spoof | **Fixed in `phase-11/001`** (not live). `_notification_request_source_hash` trusts **only** `cf-connecting-ip`. `x-forwarded-for` and `x-real-ip` are ignored (left-most XFF is client-written; right-most is a shared proxy address). Missing, empty, non-string, multi-valued, CIDR or unparseable value -> NULL (per-IP layer inactive, other layers apply). Tests in `phase11.test.ts`: rotating spoofed XFF with the same `cf-connecting-ip` is still limited at 5/h; XFF / x-real-ip alone -> NULL; cf present is hashed and unaffected by XFF; malformed values -> NULL. Drift expectations regenerated. |
| D-2 (High) | **Done.** Three states, one per owner step: `live-chain.json` (today), `after-phase-10-005-007.json` (`DRIFT_EXPECTED=phase10`), `after-phase-11.json` (`DRIFT_EXPECTED=after` = live + 005-007 + phase-11). Tests pin what each step changes (005-007: 4 replaced functions, 3 new service_role functions, table `razorpay_rate_limits` with RLS on and no client grants; phase 11: 3 replaced, 8 new internal helpers, no grant/policy/RLS/trigger change). Owner diff per step: review doc §3 table. `PHASE_10_SPRINT` exported from `supabaseDb.ts`; `phase11.test.ts` now runs on live + 005-007 (owner order). |
| D-3 (Medium) | **Done.** `functionGrants.test.ts` STACK += phase-10/005-007 (before phase 11). `CLIENT_CALLABLE` unchanged; passes. |

## Owner query: which IP header reaches Postgres (read-only)

After phase-11/001 is applied and at least one guest booking or guest order has been made from the website (or one
owner test booking, cancelled afterwards in Admin):

```sql
SELECT created_at, event, guest_source_hash IS NOT NULL AS cf_connecting_ip_seen
FROM notification_outbox
WHERE guest_limited AND audience = 'customer'
ORDER BY created_at DESC
LIMIT 5;
```

`true` = `cf-connecting-ip` reaches Postgres and the per-IP layer is active. `false` on rows from real browser requests =
it does not; the layer is inactive, nothing breaks, report to ORCH. **[Pending verification]**. Rows created from the SQL
editor always show `false` (no request headers).

## Inventory audit (`src/test/sql/inventoryIntegrity.test.ts`, 17 tests, live + 005-007 + phase-11)

Proven: create_order reserves product and variant stock with one `sale` ledger row per line; over-ordering (single line,
same product twice, variant, missing/invalid variant) is refused and changes nothing; last unit -> Out of Stock.
Customer cancel, admin cancel (from confirmed/packed), expiry and return each release **exactly once** (second cancel
refused, cancelled/returned terminal, re-running expiry and `_release_order_stock` are no-ops, one release row per
order); paid orders never expire. **S1 late payment:** order expired -> stock released -> unit resold to another customer
-> late payment captured: order stays cancelled, payment recorded, one `payment_refund_required`
(`paid_after_cancellation`) store email, stock stays 0 (no re-reservation, never negative, no oversell), webhook
redelivery changes nothing. 005 grace: an online order with a checkout opened < 30 min ago is not expired and keeps its
stock. `admin_adjust_stock`: anon and customers get `not_authorized`; reason/delta/variant validated; never negative.
Clients cannot UPDATE stock, INSERT ledger rows or call `_release_order_stock`. Ledger sum = stock on hand for every
product touched (per variant key for variant products). Mutation check: disabling the `stock_released_at` guard makes
the suite fail.

**No defect found; no SQL changed.** Observation (Low, S1-owned `create_order`, not changed): for a variant product whose
`stock_quantity` is lower than the sum of its variants (only possible through a manual product edit), `create_order`
clamps `stock_quantity` at 0 while `_release_order_stock` adds the full quantity back, so the product total can drift
upward. Variant stock itself stays correct. Suggestion: the admin product form keeps `stock_quantity` = sum of variants.

## Email audit (`src/test/sql/emailEventAudit.test.ts`, 6 tests)

Reads the FINAL body of every function after live + 005-007 + phase-11 and checks every `_notify_enqueue` /
`_notify_store` call. Emitted events (15): enquiry_received, estimate_decided, estimate_ready, order_placed,
order_status, payment_received, payment_refund_required, payment_refunded, product_query_received, query_reply,
review_reply, service_booked, service_rescheduled, service_status, welcome.
- **No event without a template**, and no dead template (KNOWN_EVENTS = emitted set).
- Every call's dedupe key is built per subject (`||`), never constant/NULL; customer and store copies never share a
  key; `dedupe_key` is UNIQUE NOT NULL and `_notify_enqueue` uses `ON CONFLICT (dedupe_key) DO NOTHING`.
- Every (event, audience) renders (customer rows in both `full` and fixed-content form) and, in `EMAIL_MODE=test`, is
  redirected to `EMAIL_TEST_RECIPIENT` with the `[TEST]` subject and the masked "would have been sent to" banner.

## Test evidence (after the merge, at the commit that adds this section)

| Check | Result |
|---|---|
| `npx vitest run` | **77 files, 1136 passed, 1 skipped** (opt-in live drift diff) |
| `npx vitest run src/test/sql` with every `.sql` converted to CRLF | **27 files, 429 passed, 1 skipped** |
| `npx tsc -p tsconfig.app.json --noEmit` | pass |
| `npx eslint .` | 0 errors, 10 warnings (= baseline) |
| `npx vite build` | pass |

e2e not re-run: no UI, harness or Edge Function runtime file changed in this rework (`templates.ts` gained one label,
covered by unit tests).

## Apply order (orch-review-1 §6)

000 (diff vs `live-chain`) -> phase-10/005 -> 006 -> 007 -> (optional 000, `DRIFT_EXPECTED=phase10`) -> phase-11/001 ->
002 -> 000 (`DRIFT_EXPECTED=after`) -> deploy the Razorpay functions (after 005-007) and `send-notifications` (after
phase 11).

S2 stops here and waits for ORCH.

---

# S2 rework: OD-1 gaps F1-F4 (credit: S1 adversarial review, relayed by ORCH, 2026-11-26)

All in `phase-11/001` (not live, so edited in place). Proofs: `src/test/sql/phase11Adversarial.test.ts` (10 tests, on
live + phase-10/005-007 + phase-11). **Run against the previous 001 (`39b21fb`), 7 of the 10 fail** (F1 orders, F1
bookings, F1b, F2, F3, F4, OD-1 sweep); with the fix all 10 pass. S1's scenarios (og1.test.ts) are reproduced 1:1.

| ID | Fix |
|---|---|
| F1 (Medium) trust laundering via `claim_guest_orders` | New nullable `claimed_at` on `orders` and `service_requests`. `claim_guest_orders` v2 (same name, signature, return, grants - CREATE OR REPLACE keeps the ACL; drift shows no grant change) sets `user_id` **and** `claimed_at = now()`. `_notification_subject_owner` returns an owner only when `claimed_at IS NULL`, so a claimed subject is never trusted: every later email (admin status, cron expiry, payment) is fixed content. The claim UPDATE touches none of the columns `orders_guard_payment_columns_fn` (S1, unchanged) guards; proven by claiming an online order with Razorpay columns set. Contract re-proven: unconfirmed -> 0, own address only, already owned -> 0, anon -> 0. |
| F1b cron path | Covered by the same rule (expire_unconfirmed_orders of a claimed attacker order -> fixed content, still sent). |
| F2 / F3 (DoS) | `guest_subject_suppressed` now applies only to **client-triggered** follow-ups, and only when the subject's first customer email was skipped as `blocked_recipient`, `guest_recipient_limit`, `guest_phone_limit` or `guest_source_limit`. **Never** after `guest_global_limit`. Admin, cron and service_role emails are never limited or suppressed; they only get fixed content when untrusted. Proven: real order behind 3 attacker orders -> admin confirmation sent; global cap filled by 6 IPs x 5 -> admin confirmation and cron expiry for capped guests sent. Kept: a client follow-up (owner reschedule) after a limited first email stays suppressed (`phase11.test.ts`). Also fixed: the suppression lookup no longer requires `guest_limited`, which `blocked_recipient` rows never had. |
| F4 (Low) | Same change: service_role `payment_received` / `payment_refunded` for a paid order whose `order_placed` was limited are now sent (fixed content). |

Kept on purpose: `blocked_recipient` (role/system mailboxes, blocked disposable domains) still applies to every
untrusted email, including admin/cron/service_role ones. It is address validation like `invalid_recipient`, not a
rate limit. **ORCH decision (2026-11-26): KEEP for all untrusted emails.** Legitimate customers ordering with their own
confirmed account email are trusted and never blocked; role/disposable addresses on untrusted subjects are the abuse
profile; the store copy still reaches the store. Owner-tunable: the disposable-domain list is
`app_settings.blocked_email_domains` (comma-separated, subdomains included; e.g.
`UPDATE app_settings SET value = '<list>' WHERE key = 'blocked_email_domains';`, empty string disables the domain
check). The role-mailbox names (postmaster, abuse, noreply, ...) are fixed in `_notification_recipient_blocked`.
Integrated as `sprint/integration` 77d6902.

## Follow-ups N1 / N3 (S1 re-test on 77d6902, relayed by ORCH)

S1's re-test confirmed F1, F1b, F2, F3, F4 fixed. Two follow-ups, both in `phase-11/001` (not live):

| ID | Fix |
|---|---|
| N1 (Low) decoy orders -> one cron expiry email each | New internal helper `_notification_system_triggered(event, subject)`: TRUE for an `order_status` email when an `order_status_history` row for that order with `kind = 'status'` and `actor_role = 'system'` was written in the current transaction (`created_at >= now()`, the transaction start). Today that is exactly the `expire_unconfirmed_orders` cancellation (pg_cron), whichever role runs it. Clients cannot write history rows, admin RPCs write `'admin'`, payment rows are `kind = 'payment'` and payment events are excluded. Subject suppression now applies to client- **or** system-triggered emails, still only after a `blocked_recipient` / per-recipient / phone / IP skip. Unchanged: admin-triggered emails and service_role payment emails are never suppressed; a subject whose first email hit only the global cap is never suppressed. The order itself is still cancelled and its stock released; only the email is skipped. |
| N3 (info) IPv6 per /64 | IPv6 sources are grouped per **/48** (IPv4 stays /32). |

Tests (`phase11Adversarial.test.ts`, now 13; S1's og2 scenarios):
- N1: 8 decoys to one address give 3 confirmations, then only those 3 get expiry emails. The 5 decoys are `guest_subject_suppressed`, and all 8 orders are still cancelled.
- N1 guard: an admin cancellation of a limited subject is sent, and the cron expiry of a global-cap-only subject is sent.
- N3: three /64s in one /48 hash the same, while different /48s and different IPv4 addresses don't. Six orders from six /64s of one /48 make the 6th `guest_source_limit`.

Against the previous 001 (`7be46a6`), the N1 and N3 tests fail and the rest pass; with the fix all 13 pass. The phase-11 suites pass (phase11, driftCheck, functionGrants, emailEventAudit, inventoryIntegrity: 74 passed, 1 skipped). Drift expectations are regenerated, and the new helper is pinned in `driftCheck.test.ts` and in the grants test in `phase11.test.ts`.

**OD-1 re-proven** (`phase11Adversarial.test.ts` "OD-1 re-proven", plus the existing `phase11.test.ts`):
- no submitter text (name, address, size/colour, bike, problem) reaches any untrusted recipient. Checked on every
  customer row in the suite, stored payload and rendered email, including claimed, capped, limited and
  service_role rows;
- a confirmed owner who placed the order while signed in gets full content, never limited, before and after a later
  sign-in claim;
- ordering and booking always succeed (12 orders in a row from one IP to one address all created).

Trade-offs:
- A real guest who orders, then creates an account and signs in, keeps getting neutral fixed-content emails for that
  order (it was claimed, not placed signed-in).
- Orders claimed before 001 is applied carry no stamp and stay trusted. This is a small window: open guest orders
  expire in 24 h.

Drift: phase 11 now also replaces `claim_guest_orders` (pinned in `driftCheck.test.ts`). The new columns don't appear
in the drift sections (no column section). Expectations regenerated. Review doc: F1-F4 added to §1 and the rules in §2.2.

S2 stops here and waits for ORCH.
