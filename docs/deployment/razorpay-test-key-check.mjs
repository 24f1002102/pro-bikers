#!/usr/bin/env node
/**
 * OWNER-RUN ONLY. Read-only check that the DEPLOYED Razorpay key is a TEST key (OD-2, sprint 2026-11-26).
 * See docs/deployment/RAZORPAY_TEST_KEY_CHECK.md before running. No agent or session runs this.
 *
 * What it does: POSTs {"probe":"config"} (and, with --api, {"probe":"api"}) to the deployed razorpay-reconcile Edge
 * Function, authenticated with CRON_SECRET in the x-probe-auth header (never the Authorization header, so an older
 * deployment without the probe answers 401 instead of running reconcile). The function answers with the mode its
 * secrets resolve to and, for --api, whether one read-only Razorpay call (GET /v1/payments?count=1) authenticated. It creates no order, payment, refund
 * or secret.
 *
 * What it never does: print, log or store any key, secret, or the CRON_SECRET. It prints only an allowlisted set of
 * fields from the reply. It reads two environment variables from YOUR shell:
 *   PROBIKERS_FUNCTIONS_URL  e.g. https://<project-ref>.supabase.co/functions/v1
 *   CRON_SECRET              the same value as the Edge Function secret (enter it without echoing, see the .md)
 *
 * Usage:  node docs/deployment/razorpay-test-key-check.mjs [--api]
 * Exit code: 0 = test mode confirmed (and, with --api, the key works); 1 = anything else.
 */
const ALLOWED = ["probe", "ok", "mode", "key_mode", "api", "http_status", "error"];

const base = (process.env.PROBIKERS_FUNCTIONS_URL || "").replace(/\/+$/, "");
const secret = process.env.CRON_SECRET || "";
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1$/.test(base)) {
  console.error("Set PROBIKERS_FUNCTIONS_URL to https://<project-ref>.supabase.co/functions/v1");
  process.exit(1);
}
if (secret.length < 16) {
  console.error("Set CRON_SECRET in this shell first (see RAZORPAY_TEST_KEY_CHECK.md). It is never printed.");
  process.exit(1);
}

async function probe(kind) {
  let res;
  try {
    res = await fetch(`${base}/razorpay-reconcile`, {
      method: "POST",
      // x-probe-auth, NOT Authorization: a razorpay-reconcile deployed before the probe existed answers 401 to this
      // instead of starting a reconcile run.
      headers: { "x-probe-auth": secret, "content-type": "application/json" },
      body: JSON.stringify({ probe: kind }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    return { probe: kind, ok: false, error: `network_${(e && e.name) || "error"}` };
  }
  if (res.status === 401) {
    return { probe: kind, ok: false, error: "unauthorized: CRON_SECRET does not match, or razorpay-reconcile predates the probe (deploy it from the sprint branch)" };
  }
  const body = await res.json().catch(() => null);
  if (!body || typeof body !== "object" || body.probe !== kind) {
    // Not a probe reply (wrong URL, a proxy page, an unexpected deployment): report it, never guess.
    return { probe: kind, ok: false, error: `unexpected_reply_http_${res.status} (is razorpay-reconcile deployed from the sprint branch?)` };
  }
  return Object.fromEntries(ALLOWED.filter((k) => k in body).map((k) => [k, body[k]]));
}

const results = [await probe("config")];
if (process.argv.includes("--api")) results.push(await probe("api"));
for (const r of results) console.log(JSON.stringify(r));

const config = results[0];
const testMode = config.ok === true && config.mode === "test" && config.key_mode === "test";
const apiOk = results.length < 2 || results[1].api === "ok";
console.log(testMode && apiOk ? "RESULT: TEST MODE CONFIRMED" : "RESULT: NOT CONFIRMED - see RAZORPAY_TEST_KEY_CHECK.md");
process.exit(testMode && apiOk ? 0 : 1);
