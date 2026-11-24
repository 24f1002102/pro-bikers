// Deno Edge Function: send-notifications. See docs/orchestration/phase-05-contract.md "Edge Function" and "v2".
//
// Deploy with: supabase functions deploy send-notifications --no-verify-jwt
//   (--no-verify-jwt is REQUIRED: the cron job authenticates with CRON_SECRET, not a Supabase JWT. Deploying
//   without it makes the gateway reject every scheduled call with 401 and email silently stops.)
// Secrets (names in ./.env.example; values are set by the owner with `supabase secrets set`, never committed):
//   RESEND_API_KEY, CRON_SECRET                       required
//   EMAIL_MODE (test|production, default test), EMAIL_TEST_RECIPIENT (required in test mode),
//   NOTIFY_FROM (required in production; IGNORED in test mode, which always sends from onboarding@resend.dev)
//   NOTIFY_REPLY_TO, NOTIFY_SITE_URL                  optional (reply-to inbox; public https site URL for links)
//   See config.ts for the test/production recipient policy.
// Scheduled every minute by supabase/sql/phase-05/003_schedule.sql (pg_cron + pg_net), authenticated with
// CRON_SECRET via a Supabase Vault secret - never committed to this repository.
//
// Requires supabase/sql/email-delivery/004_audit_remediation.sql to be applied FIRST: this version calls
// complete_notification(..., p_permanent, p_mode) and defer_notifications().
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
import { processBatch } from "./process.ts";
import type { NotificationRow } from "./templates.ts";
import { resolveEmailConfig } from "./config.ts";
import { createResendSender } from "./pipeline.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

const BATCH_SIZE = 20;
// Resend allows 2 requests/second by default; 600 ms between sends stays under it.
const SEND_PACE_MS = 600;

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
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey) {
    return json({ error: "missing_configuration" }, 500);
  }
  // Sender / recipient policy lives in config.ts (EMAIL_MODE test|production). Fails closed on a bad config.
  const resolved = resolveEmailConfig((key) => Deno.env.get(key));
  if (!resolved.ok) {
    console.error(JSON.stringify({ evt: "email_config_error", error: resolved.error }));
    return json({ error: "missing_configuration", detail: resolved.error }, 500);
  }
  const emailConfig = resolved.config;
  const siteUrl = emailConfig.siteUrl;

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  const { data: rows, error: claimError } = await supabase.rpc("claim_notifications", { p_limit: BATCH_SIZE });
  if (claimError) {
    return json({ error: claimError.message }, 500);
  }

  const summary = await processBatch((rows ?? []) as NotificationRow[], {
    renderOptions: { siteUrl },
    paceMs: SEND_PACE_MS,
    // Recipient policy, sender, timeout and response classification: pipeline.ts (integration-tested).
    send: createResendSender({
      config: emailConfig,
      apiKey: resendApiKey,
      fetchFn: (url, init) => fetch(url, init),
      log: (entry) => console.log(JSON.stringify(entry)),
    }),
    complete: async (id, ok, error, providerId, permanent) => {
      const { error: rpcError } = await supabase.rpc("complete_notification", {
        p_id: id,
        p_ok: ok,
        p_error: error ?? null,
        p_provider_id: providerId ?? null,
        p_permanent: permanent === true,
        // email-delivery/004: records whether a 'sent' row reached the TEST inbox or the real recipient.
        p_mode: emailConfig.mode,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
    // Provider 401/403/429: hand the rest of the batch back without consuming attempts (email-delivery/004).
    defer: async (ids, delaySeconds, error) => {
      const { error: rpcError } = await supabase.rpc("defer_notifications", { p_ids: ids, p_delay_seconds: delaySeconds, p_error: error });
      if (rpcError) throw new Error(rpcError.message);
    },
  });

  return json(summary);
});
