// @vitest-environment node
/**
 * Drift guard for the hand-assembled SQL bundles in supabase/sql/PHASE_*.sql. Those bundles are what the owner
 * pastes into the Supabase SQL editor, but every test applies the individual phase files. This test proves that
 * each bundle contains every source file VERBATIM and IN ORDER, so the tested SQL and the applied SQL cannot
 * silently diverge. (Bundles may add comments and the Phase 2 base-table preamble around the files.)
 *
 * If this fails after editing a phase file, regenerate the affected bundle(s) from the source files.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

const SQL_DIR = path.resolve(__dirname, "../../../supabase/sql");
const read = (p: string) => fs.readFileSync(path.join(SQL_DIR, p), "utf8").replace(/\r\n/g, "\n").trim();

const P2 = ["phase-02/001_roles.sql", "phase-02/002_orders_rpc.sql", "phase-02/003_service_requests_rpc.sql", "phase-02/004_storage.sql", "phase-02/005_rls_lockdown.sql"];
const P3 = ["phase-03/001_order_status.sql", "phase-03/002_order_rpcs.sql", "phase-03/003_create_order_v2.sql"];
const P4 = ["phase-04/001_stock_movements.sql", "phase-04/002_stock_triggers.sql", "phase-04/003_admin_adjust_stock.sql"];
const P5 = ["phase-05/001_outbox.sql", "phase-05/002_notification_rpcs.sql", "phase-05/004_notification_events_v2.sql"];
const P6 = ["phase-06/001_service_status.sql", "phase-06/002_service_rpcs.sql"];
const P7 = ["phase-07/001_delivery_columns.sql", "phase-07/002_dispatch_and_status.sql", "phase-07/003_create_order_v3.sql"];
const P8 = ["phase-08/001_event_registrations.sql", "phase-08/002_accounting_export.sql"];
// phase-09/003_schedule.sql is owner-applied only (like phase-05/003_schedule.sql) and is NOT part
// of PHASE_9_ALL_IN_ONE.sql - see docs/orchestration/phase-09-fix-contract.md and
// supabase/sql/phase-09/README.md "Apply order".
const P9 = [
  "phase-09/001_helpers_and_settings.sql",
  "phase-09/002_notification_relay.sql",
  "phase-09/004_orders.sql",
  "phase-09/005_service_requests.sql",
  "phase-09/006_reviews_and_rls.sql",
  "phase-09/007_trigger_grants.sql",
  "phase-09/008_notification_claim.sql",
];

const BUNDLES: Record<string, string[]> = {
  "PHASE_2_ALL_IN_ONE.sql": P2,
  "PHASE_3_ALL_IN_ONE.sql": P3,
  "PHASE_4_ALL_IN_ONE.sql": P4,
  "PHASE_5_ALL_IN_ONE.sql": P5,
  "PHASE_6_ALL_IN_ONE.sql": P6,
  "PHASE_7_ALL_IN_ONE.sql": P7,
  "PHASE_8_ALL_IN_ONE.sql": P8,
  "PHASE_9_ALL_IN_ONE.sql": P9,
  "PHASE_4_THROUGH_8_MASTER.sql": [...P4, ...P6, ...P7, ...P5, ...P8],
  "PHASE_REMAINING_6_7_5_8.sql": [...P6, ...P7, ...P5, ...P8],
};

describe("SQL bundles contain their source files verbatim and in order", () => {
  it("every PHASE_*.sql bundle is covered by this test", () => {
    const onDisk = fs.readdirSync(SQL_DIR).filter((f) => /^PHASE_.*\.sql$/.test(f)).sort();
    expect(onDisk).toEqual(Object.keys(BUNDLES).sort());
  });

  for (const [bundle, files] of Object.entries(BUNDLES)) {
    it(bundle, () => {
      const text = read(bundle);
      let cursor = 0;
      for (const file of files) {
        const at = text.indexOf(read(file), cursor);
        expect(at, `${file} must appear verbatim in ${bundle}, after the previous file`).toBeGreaterThanOrEqual(0);
        cursor = at + 1;
      }
    });
  }
});
