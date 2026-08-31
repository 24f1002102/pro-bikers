/**
 * Migration: adds variant_stock column to db_products table.
 * Usage: node scripts/add-variant-stock-column.mjs
 */

const SUPABASE_URL = "https://yeejxvxyabrmnpdnziek.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InllZWp4dnh5YWJybW5wZG56aWVrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMDcwNjcsImV4cCI6MjA5Nzc4MzA2N30.3GdoadfMVfDVpa3YQkYRd6zAxbdBoY1BnEk-ejFQOeM";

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
