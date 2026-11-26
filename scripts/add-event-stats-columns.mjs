/**
 * Migration: adds event stats columns to community_events table.
 * Usage: node scripts/add-event-stats-columns.mjs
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
ALTER TABLE community_events ADD COLUMN IF NOT EXISTS event_count text;
ALTER TABLE community_events ADD COLUMN IF NOT EXISTS date_range text;
ALTER TABLE community_events ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE community_events ADD COLUMN IF NOT EXISTS reward text;
`;

async function checkColumnsExist() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/community_events?select=event_count,date_range,location,reward&limit=0`,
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
  console.log("Pro Riders Hub — Event Stats Columns Migration\n");

  console.log("Checking if event stats columns already exist on community_events...");
  const alreadyMigrated = await checkColumnsExist();

  if (alreadyMigrated) {
    console.log("✅  Columns already exist — nothing to do.\n");
    return;
  }

  console.log("❌  Event stats columns are missing.\n");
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
