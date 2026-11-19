// @vitest-environment node
/**
 * Complements bundles.test.ts (which proves each bundle contains its source files verbatim). This test proves the
 * bundles add nothing security-relevant *between* those files: it builds the database from the reviewed per-phase
 * files and again along each live bundle path, then requires identical functions, grants, policies, columns, RLS
 * flags, triggers, table grants and storage buckets.
 */
import { describe, it, expect } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb } from "./supabaseDb";

const PER_PHASE = [
  ["phase-03/001_order_status.sql", "phase-03/002_order_rpcs.sql", "phase-03/003_create_order_v2.sql"],
  ["phase-04/001_stock_movements.sql", "phase-04/002_stock_triggers.sql", "phase-04/003_admin_adjust_stock.sql"],
  ["phase-06/001_service_status.sql", "phase-06/002_service_rpcs.sql"],
  ["phase-07/001_delivery_columns.sql", "phase-07/002_dispatch_and_status.sql", "phase-07/003_create_order_v3.sql"],
  ["phase-05/001_outbox.sql", "phase-05/002_notification_rpcs.sql", "phase-05/004_notification_events_v2.sql"],
  ["phase-08/001_event_registrations.sql", "phase-08/002_accounting_export.sql"],
  // Phase 9 (Slice S security fixes). phase-09/003_schedule.sql is owner-applied only, like
  // phase-05/003_schedule.sql, and is excluded here for the same reason (no pg_cron in PGlite).
  [
    "phase-09/001_helpers_and_settings.sql",
    "phase-09/002_notification_relay.sql",
    "phase-09/004_orders.sql",
    "phase-09/005_service_requests.sql",
    "phase-09/006_reviews_and_rls.sql",
    "phase-09/007_trigger_grants.sql",
    "phase-09/008_notification_claim.sql",
  ],
];

/** The live rollout paths the bundles are written for, with PHASE_9_ALL_IN_ONE.sql as the final step. */
const BUNDLE_PATHS: Record<string, string[]> = {
  "2 → 3 → 4-through-8 master → 9": ["PHASE_2_ALL_IN_ONE.sql", "PHASE_3_ALL_IN_ONE.sql", "PHASE_4_THROUGH_8_MASTER.sql", "PHASE_9_ALL_IN_ONE.sql"],
  "2 → 3 → 4 → remaining 6/7/5/8 → 9": ["PHASE_2_ALL_IN_ONE.sql", "PHASE_3_ALL_IN_ONE.sql", "PHASE_4_ALL_IN_ONE.sql", "PHASE_REMAINING_6_7_5_8.sql", "PHASE_9_ALL_IN_ONE.sql"],
};

const HOTFIX = "hotfix/2026-11-18_revoke_internal_functions.sql";

async function snapshot(sb: SupabaseDb) {
  const q = async (sql: string) => (await sb.db.query<Record<string, unknown>>(sql)).rows.map((r) => JSON.stringify(r));
  return {
    functions: await q(`SELECT p.oid::regprocedure::text AS sig, p.prosecdef, p.proconfig,
                               regexp_replace(pg_get_functiondef(p.oid), '\\s+', ' ', 'g') AS def
                          FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                         WHERE n.nspname = 'public' AND p.prokind = 'f' ORDER BY 1`),
    grants: await q(`SELECT p.oid::regprocedure::text AS sig,
                            has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                            has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
                       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                      WHERE n.nspname = 'public' ORDER BY 1`),
    policies: await q(`SELECT schemaname, tablename, policyname, cmd, roles::text, qual, with_check
                         FROM pg_policies WHERE schemaname IN ('public', 'storage') ORDER BY 1, 2, 3`),
    columns: await q(`SELECT table_name, column_name, data_type, is_nullable, column_default
                        FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`),
    rls: await q(`SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`),
    triggers: await q(`SELECT event_object_table, trigger_name, action_timing, event_manipulation, action_statement
                         FROM information_schema.triggers WHERE trigger_schema = 'public' ORDER BY 1, 2, 4`),
    tableGrants: await q(`SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants
                           WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated') ORDER BY 1, 2, 3`),
    buckets: await q(`SELECT id, public, file_size_limit, allowed_mime_types FROM storage.buckets ORDER BY 1`),
  };
}

describe("live SQL bundle paths produce exactly the reviewed schema", () => {
  let reference: Awaited<ReturnType<typeof snapshot>>;

  it("builds the reference schema from the reviewed per-phase files", async () => {
    const sb = await createSupabaseDb(PHASE_02);
    for (const files of PER_PHASE) await sb.admin(files.map((f) => readSql(`supabase/sql/${f}`)).join("\n;\n"));
    await sb.admin(readSql(`supabase/sql/${HOTFIX}`));
    reference = await snapshot(sb);
    expect(reference.functions.length).toBeGreaterThan(20);
  }, 180_000);

  for (const [name, bundles] of Object.entries(BUNDLE_PATHS)) {
    it(`bundle path "${name}" (+ hotfix) matches the reviewed schema`, async () => {
      const sb = await createSupabaseDb([]);
      for (const b of bundles) await sb.admin(readSql(`supabase/sql/${b}`));
      await sb.admin(readSql(`supabase/sql/${HOTFIX}`));
      const got = await snapshot(sb);
      for (const key of Object.keys(reference) as (keyof typeof reference)[]) {
        const missing = reference[key].filter((x) => !got[key].includes(x));
        const extra = got[key].filter((x) => !reference[key].includes(x));
        expect({ key, missing, extra }).toEqual({ key, missing: [], extra: [] });
      }
    }, 180_000);
  }
});
