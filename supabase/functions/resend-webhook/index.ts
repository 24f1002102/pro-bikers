// Deno Edge Function: resend-webhook. Receives Resend delivery events and records them on notification_outbox.
//
// Deploy with: supabase functions deploy resend-webhook --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: Resend authenticates with a Svix signature, not a Supabase JWT. The signature
//   check below is the only gate, and it is mandatory for every request.)
// Secrets: RESEND_WEBHOOK_SECRET (the `whsec_...` value from the Resend dashboard). SUPABASE_URL and
//   SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
// Requires supabase/sql/email-delivery/001_delivery_status.sql to be applied first (owner applies it).
//
// Deno-only entry point; verify.ts and events.ts are pure and are what the Vitest suite tests.
// deno-lint-ignore-file
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { verifyResendWebhook } from "./verify.ts";
import { mapResendEvent } from "./events.ts";
import { readBodyWithLimit } from "./body.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

const MAX_BODY_BYTES = 256 * 1024;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const secret = Deno.env.get("RESEND_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceRoleKey) return json({ error: "missing_configuration" }, 500);

  // Reject oversized bodies before reading them (Content-Length is advisory; the length check below still applies).
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    // Cancel the unread body first: the edge runtime otherwise holds the 413 until the client finishes uploading
    // (verified live 2026-11-24: an un-cancelled 300 KB upload hung until the client timed out).
    await req.body?.cancel().catch(() => {});
    return json({ error: "payload_too_large" }, 413);
  }

  // Raw body: the signature is computed over the exact bytes Resend sent. The limit is enforced while streaming.
  const rawBody = await readBodyWithLimit(req, MAX_BODY_BYTES);
  if (rawBody === null) return json({ error: "payload_too_large" }, 413);

  const svixId = req.headers.get("svix-id");
  const valid = await verifyResendWebhook({
    rawBody,
    id: svixId,
    timestamp: req.headers.get("svix-timestamp"),
    signature: req.headers.get("svix-signature"),
    secret,
  });
  if (!valid) {
    console.warn(JSON.stringify({ evt: "webhook_rejected", reason: "bad_signature" }));
    return json({ error: "invalid_signature" }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const update = mapResendEvent(payload);
  if (!update) return json({ ok: true, ignored: true }); // an event type we don't track: acknowledge, don't retry

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("record_email_event", {
    p_svix_id: svixId,
    p_provider_id: update.providerId,
    p_status: update.status,
    p_detail: update.detail,
  });
  if (error) {
    console.error(JSON.stringify({ evt: "webhook_record_failed", svix_id: svixId, error: error.message }));
    return json({ error: "record_failed" }, 500); // non-2xx: Resend retries
  }
  console.log(JSON.stringify({ evt: "webhook_recorded", svix_id: svixId, provider_id: update.providerId, status: update.status, result: data }));
  return json({ ok: true });
});
