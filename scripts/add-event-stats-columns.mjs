/**
 * Migration: adds event stats columns to community_events table.
 * Usage: node scripts/add-event-stats-columns.mjs
 */

const SUPABASE_URL = "https://yeejxvxyabrmnpdnziek.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InllZWp4dnh5YWJybW5wZG56aWVrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMDcwNjcsImV4cCI6MjA5Nzc4MzA2N30.3GdoadfMVfDVpa3YQkYRd6zAxbdBoY1BnEk-ejFQOeM";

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
