-- ============================================================
-- Phase 11 - 000: READ-ONLY DRIFT CHECK (S-DR). Run BEFORE 001/002, and again after them.
-- ============================================================
-- STATUS: READ-ONLY. One SELECT statement. It reads catalog views only: no writes, no locks beyond ordinary catalog
-- reads, no DDL, no function calls with side effects. Safe to run on the live project at any time.
--
-- Purpose: prove the live database equals the repository. It prints one row per object:
--   section    function | function_grant | table_rls | table_grant | policy | trigger | storage_bucket | cron_job
--   object     a stable identifier (schema.name(args), table.policy, ...)
--   md5        md5 of the object's definition as Postgres reports it (pg_get_functiondef, policy expressions, ...)
--   detail     a short human-readable summary (security definer / search_path, grants, RLS flags, ...). For a function
--              it also carries src=<md5 of the body text exactly as written>, which does not depend on the Postgres
--              version; the drift test falls back to it when pg_get_functiondef formatting differs between versions.
--
-- How the owner uses it (docs/security/sprint-2026-11-26-review.md, "Drift check"):
--   1. Supabase SQL editor -> paste this file -> Run -> "Export" -> CSV (or copy the result as JSON).
--   2. Save it locally, e.g. C:\tmp\live-drift.csv. It contains no customer data (definitions and grants only).
--   3. In a checkout of this branch:  DRIFT_LIVE_FILE=C:\tmp\live-drift.csv npx vitest run src/test/sql/driftCheck.test.ts
--      The test diffs the export against the expectations generated from the repository's live chain in PGlite
--      (supabase/sql/phase-11/expected/live-chain.json; DRIFT_EXPECTED=phase10 -> after-phase-10-005-007.json once
--      phase-10/005-007 are applied; DRIFT_EXPECTED=after -> after-phase-11.json once phase-11/001-002 are applied too)
--      and lists every missing, extra or different object.
--   Known benign differences: Supabase-managed objects outside the repo (they show up as "only live"), and the
--   cron_job section, which PGlite cannot produce (compare those four job names/schedules by eye; expected list in
--   the review doc).
--
--   Line endings: function bodies are hashed with CR removed, so a file applied from a CRLF (Windows) checkout and
--   the same file from an LF checkout give the same md5.
--
-- Requires: nothing. Rollback: nothing to roll back.
-- ============================================================

WITH
fn AS (
  SELECT p.oid, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef, p.proconfig,
         p.prosrc, t.typname AS rettype
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_type t ON t.oid = p.prorettype
  WHERE n.nspname = 'public' AND p.prokind = 'f'
),
rows_fn AS (
  SELECT 'function'::text AS section,
         format('public.%s(%s)', proname, args) AS object,
         md5(replace(pg_get_functiondef(oid), chr(13), '')) AS md5,
         concat_ws(' ', CASE WHEN prosecdef THEN 'security_definer' ELSE 'security_invoker' END,
                   coalesce(array_to_string(proconfig, ','), 'NO_CONFIG'),
                   'src=' || md5(replace(prosrc, chr(13), ''))) AS detail
  FROM fn
),
rows_fn_grant AS (
  SELECT 'function_grant'::text,
         format('public.%s(%s)', proname, args),
         md5(concat_ws(',',
           'anon=' || has_function_privilege('anon', oid, 'EXECUTE'),
           'authenticated=' || has_function_privilege('authenticated', oid, 'EXECUTE'),
           'service_role=' || has_function_privilege('service_role', oid, 'EXECUTE'))),
         concat_ws(',',
           'anon=' || has_function_privilege('anon', oid, 'EXECUTE'),
           'authenticated=' || has_function_privilege('authenticated', oid, 'EXECUTE'),
           'service_role=' || has_function_privilege('service_role', oid, 'EXECUTE'))
  FROM fn
  WHERE rettype <> 'trigger'
),
tbl AS (
  SELECT c.oid, n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relkind
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('public', 'storage') AND c.relkind IN ('r', 'p', 'v', 'm')
),
rows_tbl AS (
  SELECT 'table_rls'::text,
         format('%s.%s', nspname, relname),
         md5(concat_ws(',', 'rls=' || relrowsecurity, 'force=' || relforcerowsecurity)),
         concat_ws(',', 'kind=' || relkind::text, 'rls=' || relrowsecurity, 'force=' || relforcerowsecurity)
  FROM tbl
  WHERE nspname = 'public' OR relname IN ('objects', 'buckets')
),
rows_tbl_grant AS (
  SELECT 'table_grant'::text,
         format('%s.%s', t.nspname, t.relname),
         md5(g.privs),
         g.privs
  FROM tbl t
  CROSS JOIN LATERAL (
    SELECT concat_ws(',',
      'anon:' || concat_ws('', CASE WHEN has_table_privilege('anon', t.oid, 'SELECT') THEN 'S' END,
                               CASE WHEN has_table_privilege('anon', t.oid, 'INSERT') THEN 'I' END,
                               CASE WHEN has_table_privilege('anon', t.oid, 'UPDATE') THEN 'U' END,
                               CASE WHEN has_table_privilege('anon', t.oid, 'DELETE') THEN 'D' END),
      'authenticated:' || concat_ws('', CASE WHEN has_table_privilege('authenticated', t.oid, 'SELECT') THEN 'S' END,
                               CASE WHEN has_table_privilege('authenticated', t.oid, 'INSERT') THEN 'I' END,
                               CASE WHEN has_table_privilege('authenticated', t.oid, 'UPDATE') THEN 'U' END,
                               CASE WHEN has_table_privilege('authenticated', t.oid, 'DELETE') THEN 'D' END)) AS privs
  ) g
  WHERE t.nspname = 'public'
),
rows_policy AS (
  SELECT 'policy'::text,
         format('%s.%s.%s', schemaname, tablename, policyname),
         md5(concat_ws('|', permissive, array_to_string(roles, ','), cmd, coalesce(qual, ''), coalesce(with_check, ''))),
         concat_ws(' ', cmd, permissive, array_to_string(roles, ','))
  FROM pg_policies
  WHERE schemaname IN ('public', 'storage')
),
rows_trigger AS (
  SELECT 'trigger'::text,
         format('%s.%s.%s', n.nspname, c.relname, tg.tgname),
         md5(pg_get_triggerdef(tg.oid)),
         concat_ws(' ', 'enabled=' || tg.tgenabled::text, 'fn=' || tg.tgfoid::regproc::text)
  FROM pg_trigger tg
  JOIN pg_class c ON c.oid = tg.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE NOT tg.tgisinternal
    AND (n.nspname = 'public' OR (n.nspname = 'auth' AND tg.tgname LIKE 'notify%'))
),
rows_bucket AS (
  -- storage.buckets exists on every Supabase project. Read through query_to_xml so the statement still parses on a
  -- database without the storage schema (the CASE only runs the inner query when the table exists).
  SELECT 'storage_bucket'::text,
         'storage.buckets.' || (xpath('/row/id/text()', x))[1]::text,
         md5(coalesce((xpath('/row/public/text()', x))[1]::text, '') || '|' ||
             coalesce((xpath('/row/file_size_limit/text()', x))[1]::text, '') || '|' ||
             coalesce((xpath('/row/allowed_mime_types/text()', x))[1]::text, '')),
         'public=' || coalesce((xpath('/row/public/text()', x))[1]::text, '?')
  FROM unnest(xpath('/table/row',
         CASE WHEN to_regclass('storage.buckets') IS NOT NULL
              THEN query_to_xml('SELECT id, public, file_size_limit, array_to_string(allowed_mime_types, '','') AS allowed_mime_types FROM storage.buckets', false, false, '')
              ELSE '<table/>'::xml END)) AS x
),
rows_cron AS (
  SELECT 'cron_job'::text,
         'cron.job.' || (xpath('/row/jobname/text()', x))[1]::text,
         md5(coalesce((xpath('/row/schedule/text()', x))[1]::text, '') || '|' || coalesce((xpath('/row/command/text()', x))[1]::text, '')),
         concat_ws(' ', 'schedule=' || coalesce((xpath('/row/schedule/text()', x))[1]::text, '?'),
                   'active=' || coalesce((xpath('/row/active/text()', x))[1]::text, '?'))
  FROM unnest(xpath('/table/row',
         CASE WHEN to_regclass('cron.job') IS NOT NULL
              THEN query_to_xml('SELECT jobname, schedule, command, active FROM cron.job', false, false, '')
              ELSE '<table/>'::xml END)) AS x
)
SELECT section, object, md5, detail FROM (
  SELECT * FROM rows_fn
  UNION ALL SELECT * FROM rows_fn_grant
  UNION ALL SELECT * FROM rows_tbl
  UNION ALL SELECT * FROM rows_tbl_grant
  UNION ALL SELECT * FROM rows_policy
  UNION ALL SELECT * FROM rows_trigger
  UNION ALL SELECT * FROM rows_bucket
  UNION ALL SELECT * FROM rows_cron
) all_rows
ORDER BY section, object;
