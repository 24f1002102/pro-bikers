/**
 * Migration: adds admin_activity_logs table to the Supabase database.
 * Usage: node scripts/add-admin-activity-logs-table.mjs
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
CREATE TABLE IF NOT EXISTS admin_activity_logs (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_email text NOT NULL,
  action text NOT NULL,
  details text NOT NULL,
  created_at timestamp with time zone DEFAULT now()
);

ALTER TABLE admin_activity_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public all on admin_activity_logs" ON admin_activity_logs FOR ALL USING (true) WITH CHECK (true);
`;

async function checkTableExists() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/admin_activity_logs?limit=0`,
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
  console.log("Pro Riders Hub — Admin Activity Logs Table Migration\n");

  console.log("Checking if admin_activity_logs table already exists...");
  const alreadyMigrated = await checkTableExists();

  if (alreadyMigrated) {
    console.log("✅  Table already exists — nothing to do.\n");
    return;
  }

  console.log("❌  admin_activity_logs table is missing.\n");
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
