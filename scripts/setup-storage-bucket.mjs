/**
 * Tests connection to Supabase storage bucket 'product-images'.
 * 
 * Usage:
 *   node scripts/setup-storage-bucket.mjs
 */

import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SUPABASE_URL = "https://yeejxvxyabrmnpdnziek.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InllZWp4dnh5YWJybW5wZG56aWVrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMDcwNjcsImV4cCI6MjA5Nzc4MzA2N30.3GdoadfMVfDVpa3YQkYRd6zAxbdBoY1BnEk-ejFQOeM";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  console.log("============================================================");
  console.log("  PRO-BIKERS: SUPABASE STORAGE BUCKET VERIFICATION");
  console.log("============================================================\n");
  console.log(`Target URL: ${SUPABASE_URL}`);
  console.log("Checking bucket 'product-images'...\n");

  const { data: buckets, error: listError } = await supabase.storage.listBuckets();

  if (listError) {
    console.log(`⚠️  Failed to list buckets: ${listError.message}`);
  }

  const bucketFound = buckets?.find((b) => b.name === "product-images" || b.id === "product-images");

  if (bucketFound) {
    console.log("✅ Bucket 'product-images' found!");
    console.log(`   - Public: ${bucketFound.public}`);
    console.log(`   - Created at: ${bucketFound.created_at}`);

    // Try a probe upload
    console.log("\nTesting probe upload to bucket...");
    const testFileName = `probe-${Date.now()}.txt`;
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from("product-images")
      .upload(testFileName, "Supabase Storage Probe Test", { contentType: "text/plain", upsert: true });

    if (uploadError) {
      console.log(`❌ Upload failed: ${uploadError.message}`);
      console.log("\n⚠️  Bucket exists, but RLS policies may be missing. Run the SQL script below in Supabase SQL Editor.\n");
      printSqlInstructions();
    } else {
      console.log("✅ Probe upload successful!");
      const { data: urlData } = supabase.storage.from("product-images").getPublicUrl(testFileName);
      console.log(`✅ Public URL generated: ${urlData?.publicUrl}`);

      // Clean up probe file
      await supabase.storage.from("product-images").remove([testFileName]);
      console.log("✅ Probe file cleaned up.");
      console.log("\n🎉 Supabase Storage is FULLY FUNCTIONAL and ready for image uploads!");
    }
  } else {
    console.log("❌ Bucket 'product-images' does NOT exist yet in your Supabase project.\n");
    printSqlInstructions();
  }
}

function printSqlInstructions() {
  const sqlPath = path.join(__dirname, "setup-storage.sql");
  let sqlContent = "";
  if (fs.existsSync(sqlPath)) {
    sqlContent = fs.readFileSync(sqlPath, "utf-8");
  }

  console.log("============================================================");
  console.log("  MANUAL ACTION REQUIRED IN SUPABASE SQL EDITOR");
  console.log("============================================================\n");
  console.log("1. Open Supabase SQL Editor: https://supabase.com/dashboard/project/yeejxvxyabrmnpdnziek/sql/new");
  console.log("2. Paste and run the following SQL:\n");
  console.log("─".repeat(60));
  console.log(sqlContent);
  console.log("─".repeat(60));
  console.log("\n3. After running the SQL, re-run this script to verify:");
  console.log("   node scripts/setup-storage-bucket.mjs\n");
}

main().catch(console.error);
