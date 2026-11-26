# S2: Backend, database, security and email (Sonnet)

Worktree `C:/Users/HP/Desktop/pro-bikers-sprint/s2-backend`, branch `sprint/s2-backend`, base `15bc418`.
Read first: `docs/sprint/2026-11-26/README.md` (rules, ownership §6–§9), `supabase/sql/phase-09/002_notification_relay.sql`,
`supabase/sql/email-delivery/004_audit_remediation.sql`, `docs/email/OPERATIONS.md`, `docs/security/phase-09-security-review.md`.

Goal: no path lets an outsider make the store email arbitrary people. The live schema is provably equal to the repo,
and email is ready for the owner's switch to production mode.

## Tasks (in order)
1. **E-G1: residual email relay (sibling of P9-01, the email-acknowledgement fix).**
   - Enumerate every customer-audience `_notify_enqueue` call (latest definition of each `notify_*_fn`) and classify its recipient:
     admin-driven, tied to a confirmed account, or attacker-chosen.
   - Known case: anon `create_service_request` with any `customer_email`, then a `service_booked` email that carries attacker-chosen `customer_name`.
   - **Owner decision OD-1 (binding):** guest bookings stay, with no account required. Implement in `supabase/sql/phase-11/001_guest_email_hardening.sql`
     and `templates.ts`:
     - **Fixed, trusted content.** A customer email to a recipient not tied to a confirmed account contains only fixed template text plus
       server-derived values: store name, booking reference, package name from `service_packages`, date, slot label and price. **No submitter-controlled
       text** (`customer_name`, `bike_brand`/`bike_model`, `problem_description`, notes) goes into the payload or the rendered HTML, subject or plain text.
       Use a neutral greeting. Enforce this at the payload level (SQL), and keep a defence-in-depth check in the template.
     - **Recipient validation.** Strict address syntax, a length cap, and reject or skip obviously abusive recipients (role/disposable checks only if no
       dependency is needed). One guest confirmation per booking (dedupe key).
     - **Rate limiting and abuse prevention.** Per-recipient and per-normalised-phone limits on guest confirmations, plus a global cap. An attacker
       filling the global cap must not stop legitimate guests from *booking*. The booking itself always succeeds, and the store copy is still
       created, so the store can contact the customer. Add a skipped-email reason that admins can see.
     - **The store copy keeps the full details** (the store needs them). It goes only to the store address.
     - Apply the same fixed-content rule to every other customer event whose recipient is attacker-chosen. Do not remove or gate guest booking.
   - Tests: PGlite proofs for each event, plus template tests proving no submitter text is in a guest email.
2. **E-L2:** extend `_notification_release_review` and `admin_retry_notification` so they treat `payment_*` as order events, refuse rows
   older than 72 h, and refuse rows whose order's `payment_status` no longer matches the email (`phase-11/002_*.sql`).
3. **S-DR: drift check.** Write `supabase/sql/phase-11/000_preflight_readonly.sql`, **SELECT-only**, for the owner to run. It prints the md5 of
   `pg_get_functiondef` for every repo function, the RLS policies, the grants on public functions, the triggers and the cron jobs. Add a Node or
   Vitest helper that produces the expected md5s from PGlite after applying the live chain, so the owner can diff the two.
4. **Security sweep (report and fix in your files):**
   - RLS on every public table and storage bucket: is any public write left (`product-images`)?
   - SECURITY DEFINER functions without `SET search_path`.
   - Functions granted to anon/authenticated that are not in the allowlist.
   - Edge Functions' CORS and JWT settings.
   - Record the findings in `docs/security/sprint-2026-11-26-review.md`.
5. **S-L5:** remove hard-coded JWTs from `scripts/*.mjs` (read from env with a clear error, **don't run any script**). Extend
   `src/test/security/noCommittedSecrets.test.ts` to fail on any JWT-shaped literal in tracked source. Write the owner's
   credential-rotation checklist (names only).
6. **Email production readiness:** in `docs/email/PRODUCTION_SWITCH.md`, write the owner checklist (verified domain, `NOTIFY_FROM`,
   `NOTIFY_REPLY_TO`, `NOTIFY_SITE_URL`, `EMAIL_MODE=production`, Auth SMTP decision, what happens to the 7 held rows: **untouched**).

## Constraints specific to S2
- Applied SQL is immutable. New files only, in `phase-11/` (and `email-delivery/007+` if it truly belongs there). Each file
  is idempotent, has Requires/ROLLBACK/data-impact sections, and passes PGlite on the live chain (**including `phase-10/001–004`**, because they are live), applied twice.
- Don't redefine S1-owned functions (README §7). If `create_order` or the payment functions need a change, file a REQUEST.
- The payment templates in `templates.ts` are yours. If S1 requests a template contract, implement it as specified.
- Never touch the held outbox rows or the live Resend account. Don't call Resend.

## Done means
- vitest all green (≥ 921 plus new tests), tsc pass, eslint 0 errors and no new warnings, build pass. `tests/e2e/email-outbox-flows.e2e.mjs`
  and `notifications-admin.e2e.mjs` pass.
- Handoff in `docs/sprint/2026-11-26/handoffs/s2-backend.md`: findings table, SQL apply order and rollback, functions to redeploy
  (owner), owner decisions needed. Then stop.
