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
