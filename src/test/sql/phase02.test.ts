// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import { createSupabaseDb, readSql, PHASE_02, type SupabaseDb } from "./supabaseDb";

describe("Phase 2 SQL on a real Postgres (PGlite)", () => {
  let sb: SupabaseDb;

  beforeAll(async () => {
    sb = await createSupabaseDb(PHASE_02);
  }, 120_000);

  it("applies 001-005 a second time without errors (idempotent)", async () => {
    await expect(createSupabaseDb([...PHASE_02, ...PHASE_02])).resolves.toBeTruthy();
  }, 120_000);

  it("passes every check in tests/phase02_checks.sql", async () => {
    const notices = await sb.script(readSql("supabase/sql/phase-02/tests/phase02_checks.sql"));
    const passes = notices.filter((n) => n.startsWith("PASS"));
    expect(notices.filter((n) => n.startsWith("FAIL"))).toEqual([]);
    expect(passes.length).toBeGreaterThan(10);
  }, 120_000);

  it("leaves no open policy that lets anon write orders or products", async () => {
    await expect(
      sb.as({ role: "anon" }, "INSERT INTO orders (customer_name, customer_phone, delivery_address, items, total_amount, payment_method) VALUES ('x','9999999999','somewhere far away','[]',1,'cod')")
    ).rejects.toThrow(/row-level security/);
    const updated = await sb.as({ role: "anon" }, "UPDATE db_products SET price = 1 RETURNING id");
    expect(updated).toEqual([]);
  });
});
