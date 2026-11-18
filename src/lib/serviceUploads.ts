/**
 * TEMPORARY SHIM (phase-02-contract.md §"Helpers in src/lib/upload.ts").
 *
 * Agent2 is adding `uploadServiceFile` and `getServiceFileUrl` to `src/lib/upload.ts` in parallel. This file
 * declares both with the exact contract signatures and a minimal implementation against the private
 * `service-uploads` bucket, so Agent3's work doesn't block on Agent2's and doesn't touch `upload.ts`.
 * ORCH replaces this file with a re-export from `./upload` at merge time.
 */
import { supabase } from "@/lib/supabase";
import { compressImageFile } from "@/lib/upload";

const BUCKET = "service-uploads";

function extensionFor(file: File): string {
  const fromName = file.name.split(".").pop();
  if (fromName && fromName.length <= 5 && /^[a-zA-Z0-9]+$/.test(fromName)) {
    return fromName.toLowerCase();
  }
  if (file.type === "application/pdf") return "pdf";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  return "jpg";
}

/**
 * Uploads to the private service-uploads bucket; returns the storage path "incoming/<uuid>.<ext>".
 * Throws on failure (no base64 fallback).
 */
export async function uploadServiceFile(file: File): Promise<string> {
  const processed = (await compressImageFile(file)) as File;
  const ext = extensionFor(processed instanceof File ? processed : file);
  const path = `incoming/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, processed, {
    upsert: false,
    contentType: processed.type || file.type || "application/octet-stream",
  });
  if (error) throw error;
  return path;
}

/**
 * Admin only: returns a 60-minute signed URL for a storage path. http(s)/data: URLs (legacy rows) are
 * returned unchanged.
 */
export async function getServiceFileUrl(pathOrUrl: string): Promise<string> {
  if (/^(https?:|data:)/i.test(pathOrUrl)) return pathOrUrl;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(pathOrUrl, 3600);
  if (error || !data?.signedUrl) throw error || new Error("Could not create a signed URL for this file.");
  return data.signedUrl;
}
