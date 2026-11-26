/**
 * Migration: adds variant_stock column to db_products table.
 * Usage: node scripts/add-variant-stock-column.mjs
 */

const SUPABASE_URL = "https://yeejxvxyabrmnpdnziek.supabase.co";
// S-L5 (sprint 2026-11-26): the key is no longer committed. Set it in your shell before running (names in .env.example).
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!SUPABASE_ANON_KEY) {
  console.error('Missing SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY) in the environment. Keys are not stored in this repository.');
  process.exit(1);
}

const SQL = `
-- Run this in your Supabase SQL Editor:
ALTER TABLE db_products ADD COLUMN IF NOT EXISTS variant_stock jsonb DEFAULT '{}';
`;

async function checkColumnExists() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/db_products?select=variant_stock&limit=0`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  console.log("Pro Riders Hub — Variant Stock Migration\n");

  console.log("Checking if variant_stock column already exists on db_products...");
  const alreadyMigrated = await checkColumnExists();

  if (alreadyMigrated) {
    console.log("✅  variant_stock column already exists — nothing to do.\n");
    return;
  }

  console.log("❌  variant_stock column is missing.\n");
  console.log("The anon key cannot execute DDL statements.");
  console.log("Please run the following SQL in your Supabase SQL Editor:\n");
  console.log("  1. Go to: https://supabase.com/dashboard/project/yeejxvxyabrmnpdnziek/sql/new");
  console.log("  2. Paste the SQL below and click Run\n");
  console.log("─".repeat(60));
  console.log(SQL);
  console.log("─".repeat(60));
  console.log("\nAfter running the SQL, refresh the website page to verify.");
}

main().catch(console.error);
