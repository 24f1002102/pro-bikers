# Rollback and backup

**Date:** 2026-11-18. Vercel and Supabase dashboard access were **not** available (blockers B1, B2), so plan-dependent items
are marked **[Pending Verification]**.

## 1. Application rollback (Vercel)

The app is a static SPA (`dist/`), so an app rollback is just serving an earlier build. Deploys are assumed to come from Git
on Vercel **[Pending Verification]** (production branch unknown).

**Fast path (minutes, no Git change):**
1. Vercel → Project → *Deployments*, filter *Production*.
2. Find the last known-good deployment (note its commit hash).
3. `⋯` → **Promote to Production** (or *Instant Rollback* on the current deployment). This reuses that build **and the env
   vars it was built with**; `VITE_*` values are baked in at build time.
4. Smoke test (home, shop, product page, checkout up to the form, admin login).
5. Note: Vercel may pause auto-promotion of new pushes after a rollback; re-enable it after the fix **[Pending Verification]** for the plan.

**Slow path (permanent):** `git revert <bad merge>` on the production branch via a reviewed PR → normal deploy. Worker agents
never do this (CLAUDE.md §6); ORCH with owner approval.

**Coupled DB + app changes (Phase 2 onward):** after `005_rls_lockdown.sql` the **old** frontend can no longer insert orders.
Rolling the app back alone breaks checkout. Either roll back both (SQL rollback then old build) or fix forward. Decide per
incident; default is fix forward.

**Env var mistakes:** changing a Vercel variable needs a **redeploy** to take effect. To undo a bad value, restore the old value
and redeploy (or promote the prior deployment).

## 2. Database backup before applying SQL

| Option | Availability | Use |
|---|---|---|
| Supabase scheduled daily backups | Paid plans only; free plan has none downloadable **[Pending Verification]: current plan unknown** | Restore whole project to a daily point |
| Point-in-time recovery (PITR) | Paid add-on **[Pending Verification]** | Restore to a minute before the change |
| Manual logical dump (`pg_dump` / `supabase db dump`) | Always possible with the DB connection string | **Recommended minimum before every live SQL apply** |
| CSV export of critical tables from Table Editor | Always possible | Last resort for small tables |

Minimum procedure before every live apply (owner, from a trusted machine; the connection string is a secret, never commit it):
```bash
# schema + data of public, plus auth users list for role mapping
pg_dump "$SUPABASE_DB_URL" --schema=public --no-owner --no-privileges -Fc -f probikers_pre_phaseNN_$(date +%Y%m%d_%H%M).dump
pg_dump "$SUPABASE_DB_URL" --schema=public --schema-only -f probikers_pre_phaseNN_schema.sql
```
- `pg_dump` must be the same or newer major version as the server (Supabase Postgres version **[Pending Verification]**).
- Store dumps encrypted, off the repo (they contain customer PII: names, phones, addresses). Retention **[Owner decision]**.
- Also save the preflight output (`000_preflight_readonly.sql`) as the schema/policy snapshot.

## 3. Storage buckets
- SQL backups and `pg_dump` **do not include file contents** in Supabase Storage, only the `storage.objects` metadata rows.
- Buckets: `product-images` (public; products, events, and legacy `services/*` customer photos and invoices) and, from Phase 2,
  `service-uploads` (private). Many product images are hotlinked from external CDNs and are not in storage at all (risk R2).
- Backup option: download bucket contents periodically with the Supabase CLI or S3-compatible API (`supabase storage cp -r`,
  or `aws s3 sync` against the project's S3 endpoint) **[Pending Verification]**: tooling choice and whether S3 access is enabled.
- Bucket policy changes (`004_storage.sql`) are reversible by SQL; deleted objects are **not**. Never bulk-delete objects
  without a fresh download.
- Moving legacy `services/*` files out of the public bucket is an owner/ops follow-up (contract §Storage); download them first.

## 4. Recovery drill (run once on staging before go-live, then quarterly)

1. **Prepare:** staging project with Phase 2 SQL applied and a few test orders, bookings and uploads.
2. **Backup:** take a `pg_dump` and a storage download; record time T0.
3. **Break:** on staging, simulate a bad change (e.g. drop a policy and delete some `order_items` rows; delete one storage object).
4. **Restore DB:** create a scratch database (or a second staging project), `pg_restore --clean --if-exists` the dump, run the
   verification queries from `migration-validation-checklist.md` §3, compare row counts with T0.
5. **Restore storage:** re-upload the deleted object from the download; check its signed URL works.
6. **App rollback:** promote an earlier Vercel preview deployment, then promote back.
7. **Measure:** time taken for each step (RTO) and data lost since T0 (RPO). Record in the readiness report.
8. **Fix gaps** found (missing permissions, wrong `pg_dump` version, unclear steps) in this document.

## 5. Open items
- [ ] Supabase plan, backup schedule and PITR status (B1)
- [ ] Vercel production branch, team access, who can promote (B2)
- [ ] Who holds the DB connection string and where dumps are stored **[Owner decision]**
- [ ] RTO/RPO targets **[Owner decision]**
