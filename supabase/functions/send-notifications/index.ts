// Deno Edge Function: send-notifications. See docs/orchestration/phase-05-contract.md "Edge Function" and "v2".
//
// Deploy with: supabase functions deploy send-notifications --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: the cron job authenticates with CRON_SECRET, not a Supabase JWT. Deploying
//   without it makes the gateway reject every scheduled call with 401 and email silently stops.)
// Secrets (names in ./.env.example; values are set by the owner with `supabase secrets set`, never committed):
//   RESEND_API_KEY, NOTIFY_FROM, CRON_SECRET          required
//   NOTIFY_REPLY_TO, NOTIFY_SITE_URL                  optional (reply-to inbox; public https site URL for links)
// Scheduled every minute by supabase/sql/phase-05/003_schedule.sql (pg_cron + pg_net), authenticated with
// CRON_SECRET via a Supabase Vault secret - never committed to this repository.
//
// Requires supabase/sql/phase-05/004_notification_events_v2.sql to be applied FIRST: this version calls
// complete_notification(..., p_permanent).
//
// Deno-only file: lives outside `src/`, so it is never type-checked by tsconfig.app.json and never imported
// by the Vitest suite. `templates.ts`, `process.ts` and `resend.ts` are pure, Deno-free TypeScript - they are
// imported here unchanged, and are what src/test/notifications/*.test.ts actually tests.
//
// deno-lint-ignore-file
// Pinned to the same supabase-js version as the web app (package-lock.json). Phase 9 (P9-13): imported via the
// npm: specifier instead of esm.sh, so the dependency graph is resolved and integrity-checked by Deno's own npm
// compatibility layer (and lockable via deno.lock) instead of esm.sh resolving transitive dependencies itself at
// deploy time. See README.md in this directory for the deploy-time lockfile note.
import { createClient } from "npm:@supabase/supabase-js@2.97.0";
import { processBatch, type SendResult } from "./process.ts";
import type { NotificationRow } from "./templates.ts";
import { buildResendRequest, classifyResendFailure } from "./resend.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

const RESEND_API_URL = "https://api.resend.com/emails";
const BATCH_SIZE = 20;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Constant-time string comparison for the bearer secret. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get("CRON_SECRET");
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!cronSecret || !safeEqual(authHeader, `Bearer ${cronSecret}`)) {
    return json({ error: "unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  // Injected automatically into every Function's environment by Supabase - never sent to, or readable by,
  // the browser.
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const notifyFrom = Deno.env.get("NOTIFY_FROM");
  const replyTo = Deno.env.get("NOTIFY_REPLY_TO") || undefined;
  const siteUrl = Deno.env.get("NOTIFY_SITE_URL") || undefined;
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !notifyFrom) {
    return json({ error: "missing_configuration" }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  const { data: rows, error: claimError } = await supabase.rpc("claim_notifications", { p_limit: BATCH_SIZE });
  if (claimError) {
    return json({ error: claimError.message }, 500);
  }

  const summary = await processBatch((rows ?? []) as NotificationRow[], {
    renderOptions: { siteUrl },
    send: async (row, email): Promise<SendResult> => {
      const request = buildResendRequest({ from: notifyFrom, replyTo, email, idempotencyKey: row.dedupe_key, apiKey: resendApiKey });
      const resp = await fetch(RESEND_API_URL, request);
      const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok) {
        return classifyResendFailure(resp.status, body);
      }
      const providerId = body.id;
      return { ok: true, providerId: typeof providerId === "string" ? providerId : undefined };
    },
    complete: async (id, ok, error, providerId, permanent) => {
      const { error: rpcError } = await supabase.rpc("complete_notification", {
        p_id: id,
        p_ok: ok,
        p_error: error ?? null,
        p_provider_id: providerId ?? null,
        p_permanent: permanent === true,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
  });

  return json(summary);
});
