// Deno Edge Function: send-notifications. See docs/orchestration/phase-05-contract.md "Edge Function".
//
// Deploy with: supabase functions deploy send-notifications --no-verify-jwt
// Secrets: RESEND_API_KEY, NOTIFY_FROM, CRON_SECRET (see supabase/sql/phase-05/README.md "Rollout").
// Scheduled every minute by supabase/sql/phase-05/003_schedule.sql (pg_cron + pg_net), authenticated with
// CRON_SECRET via a Supabase Vault secret - never committed to this repository.
//
// Deno-only file: lives outside `src/`, so it is never type-checked by tsconfig.app.json and never imported
// by the Vitest suite. `templates.ts` and `process.ts` are pure, Deno-free TypeScript - they are imported
// here unchanged, and are what src/test/notifications/*.test.ts actually tests.
//
// deno-lint-ignore-file
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { processBatch, type SendResult } from "./process.ts";
import type { NotificationRow } from "./templates.ts";

declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: { get: (key: string) => string | undefined };
};

const RESEND_API_URL = "https://api.resend.com/emails";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get("CRON_SECRET");
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return json({ error: "unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  // Injected automatically into every Function's environment by Supabase - never sent to, or readable by,
  // the browser.
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  const notifyFrom = Deno.env.get("NOTIFY_FROM");
  if (!supabaseUrl || !serviceRoleKey || !resendApiKey || !notifyFrom) {
    return json({ error: "missing_configuration" }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data: rows, error: claimError } = await supabase.rpc("claim_notifications", { p_limit: 20 });
  if (claimError) {
    return json({ error: claimError.message }, 500);
  }

  const summary = await processBatch((rows ?? []) as NotificationRow[], {
    send: async (row, email): Promise<SendResult> => {
      if (!row.recipient) return { ok: false, error: "no_recipient" };
      try {
        const resp = await fetch(RESEND_API_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${resendApiKey}`,
            // Resend's own idempotency key: a retried call for the same outbox row (e.g. a network
            // timeout after Resend already accepted it) never sends a second, duplicate email.
            "Idempotency-Key": row.dedupe_key,
          },
          body: JSON.stringify({ from: notifyFrom, to: email.to, subject: email.subject, html: email.html, text: email.text }),
        });
        const body = await resp.json().catch(() => ({}) as Record<string, unknown>);
        if (!resp.ok) {
          const message = typeof (body as Record<string, unknown>).message === "string" ? (body as Record<string, unknown>).message : `resend_error_${resp.status}`;
          return { ok: false, error: String(message) };
        }
        const providerId = (body as Record<string, unknown>).id;
        return { ok: true, providerId: typeof providerId === "string" ? providerId : undefined };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    },
    complete: async (id, ok, error, providerId) => {
      const { error: rpcError } = await supabase.rpc("complete_notification", {
        p_id: id,
        p_ok: ok,
        p_error: error ?? null,
        p_provider_id: providerId ?? null,
      });
      if (rpcError) throw new Error(rpcError.message);
    },
  });

  return json(summary);
});
