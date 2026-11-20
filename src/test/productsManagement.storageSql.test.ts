// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";

// ProductsManagement.tsx (and the lib modules it imports) reach for the real Supabase client at module load
// time; stub it out so this test can import the component purely to read its exported SQL constant.
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }),
    storage: { from: () => ({}) },
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  },
}));

import { STORAGE_SETUP_SQL } from "@/components/admin/ProductsManagement";

/**
 * P9-05: the embedded storage-setup SQL shown to admins in ProductsManagement's "Setup Supabase Storage
 * Bucket" guide used to be invalid (a `DROP POLICY ... FOR UPDATE USING (...)` is a syntax error) and never
 * dropped the legacy public-write policies. It must now be exactly the product-images section of
 * `supabase/sql/phase-02/004_storage.sql`: syntactically valid, and it must drop every legacy policy before
 * recreating the least-privilege ones.
 */
describe("ProductsManagement STORAGE_SETUP_SQL (P9-05)", () => {
  it("never pairs a DROP POLICY statement with a FOR UPDATE USING clause in the same statement", () => {
    // A valid `DROP POLICY IF EXISTS "name" ON storage.objects;` statement ends at the first semicolon.
    // The historical bug put `FOR UPDATE USING (...)` inside that same statement, before the semicolon.
    const dropStatements = STORAGE_SETUP_SQL
      .split(";")
      .filter((stmt) => /DROP POLICY/i.test(stmt));

    expect(dropStatements.length).toBeGreaterThan(0);
    for (const stmt of dropStatements) {
      expect(stmt).not.toMatch(/FOR\s+UPDATE\s+USING/i);
    }
  });

  it("has no syntax error of the form 'DROP POLICY ... FOR <verb> USING/WITH CHECK' anywhere in the text", () => {
    expect(STORAGE_SETUP_SQL).not.toMatch(/DROP POLICY[^;]*FOR\s+(SELECT|INSERT|UPDATE|DELETE)\s+(USING|WITH CHECK)/i);
  });

  it("drops every legacy public policy before creating the new least-privilege ones", () => {
    const dropIndex = (name: string) => STORAGE_SETUP_SQL.indexOf(`DROP POLICY IF EXISTS "${name}"`);
    const createIndex = (name: string) => STORAGE_SETUP_SQL.indexOf(`CREATE POLICY "${name}"`);

    for (const legacy of [
      "Allow public read product-images",
      "Allow public insert product-images",
      "Allow public update product-images",
      "Allow public delete product-images",
      "Public Access",
      "Allow all storage access",
    ]) {
      expect(dropIndex(legacy)).toBeGreaterThanOrEqual(0);
    }

    for (const action of ["select", "insert", "update", "delete"]) {
      const name = `product_images_${action}`;
      expect(dropIndex(name)).toBeGreaterThanOrEqual(0);
      expect(createIndex(name)).toBeGreaterThan(dropIndex(name));
    }
  });

  it("every policy statement scopes to bucket_id = 'product-images' and admin-only write", () => {
    expect(STORAGE_SETUP_SQL).toContain("WITH CHECK (bucket_id = 'product-images' AND is_admin())");
    expect(STORAGE_SETUP_SQL).toContain("USING (bucket_id = 'product-images' AND is_admin())");
  });
});
