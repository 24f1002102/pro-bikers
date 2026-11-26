/**
 * The HTTP wiring of the six Razorpay Edge Functions (sprint 2026-11-26, R-L4). Each `index.ts` is now one line:
 *   Deno.serve(makeXxxHandler({ env: (k) => Deno.env.get(k), createClient }));
 * Everything that used to live in index.ts - method checks, secret checks, the caller's JWT, the admin lookup, the
 * exact RPC names and parameter names, the PostgREST queries - lives here, with the Supabase client and `fetch`
 * injected, so src/test/razorpay/entry.test.ts runs it in Node with a mocked client and a mocked fetch (no network).
 *
 * Deno-free and Supabase-SDK-free on purpose: the client is described structurally (MinimalSupabase), which the real
 * supabase-js client satisfies.
 */
import {
  CORS_HEADERS,
  createRazorpayApi,
  handleCreateOrder,
  handleKeyCheckProbe,
  handlePaymentStatus,
  handleRefund,
  handleVerifyPayment,
  handleWebhook,
  makeReconciler,
  reconcileBatch,
  resolveRazorpayConfig,
  rpcAllowStatusLookup,
  rpcBeginCheckout,
  rpcMarkFailed,
  rpcMarkPaid,
  rpcSyncRefunds,
  scanPaidOrder,
  toPaise,
  toResponse,
  type PaidOrder,
  type PayableOrder,
  type RecordRefundResult,
  type RefundableOrder,
  type RpcCall,
  type UnsettledOrder,
} from "./razorpay.ts";

// ------------------------------------------------------------------
// Structural Supabase client (the subset these functions use)
// ------------------------------------------------------------------

export type DbResult<T = unknown> = { data: T | null; error: { message: string } | null };

export interface DbQuery extends PromiseLike<DbResult> {
  select(columns: string): DbQuery;
  eq(column: string, value: unknown): DbQuery;
  in(column: string, values: unknown[]): DbQuery;
  not(column: string, operator: string, value: unknown): DbQuery;
  gte(column: string, value: unknown): DbQuery;
  or(filters: string): DbQuery;
  order(column: string, options?: { ascending?: boolean }): DbQuery;
  limit(count: number): DbQuery;
  maybeSingle(): PromiseLike<DbResult>;
}

export interface MinimalSupabase {
  auth: { getUser(token: string): PromiseLike<{ data: { user: { id: string } | null } | null; error?: unknown }> };
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<DbResult>;
  from(table: string): DbQuery;
}

export type CreateClientFn = (url: string, key: string, options: { auth: { persistSession: boolean } }) => MinimalSupabase;

export interface EntryRuntime {
  env: (key: string) => string | undefined;
  createClient: CreateClientFn;
  /** Injected in tests; defaults to the global fetch (Deno). */
  fetch?: typeof fetch;
  /** Defaults to console. Log lines carry error codes and Razorpay ids only, never a key or secret. */
  logger?: Pick<Console, "error" | "warn" | "log">;
  /** Injected in tests so reconcile does not pause between Razorpay lookups. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected in tests for deterministic look-back windows. */
  now?: () => number;
}

export type Handler = (req: Request) => Promise<Response>;

/** Columns every customer/admin handler loads (service_role). */
export const ORDER_COLUMNS =
  "id, user_id, order_number, total_amount, payment_method, payment_status, order_status, razorpay_order_id, payment_mode, customer_name, customer_email, customer_phone";

const json = (status: number, body: Record<string, unknown>, cors = true) => toResponse({ status, body }, cors);

function serviceClient(rt: EntryRuntime): MinimalSupabase | null {
  const url = rt.env("SUPABASE_URL");
  const key = rt.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return rt.createClient(url, key, { auth: { persistSession: false } });
}

function rpcOf(supabase: MinimalSupabase): RpcCall {
  return async (fn, args) => {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
}

/** The caller's user id from their Supabase JWT (null when signed out or the token is invalid). */
async function callerId(supabase: MinimalSupabase, req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await supabase.auth.getUser(token);
  return data?.user?.id ?? null;
}

async function loadOrderRow<T>(supabase: MinimalSupabase, orderId: string, columns = ORDER_COLUMNS): Promise<T | null> {
  const { data, error } = await supabase.from("orders").select(columns).eq("id", orderId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as T | null) ?? null;
}

/** Shared preamble of the four customer/admin functions: CORS, POST only, Supabase + Razorpay configuration. */
function customerPreamble(rt: EntryRuntime, req: Request) {
  const log = rt.logger ?? console;
  if (req.method === "OPTIONS") return { response: new Response("ok", { headers: CORS_HEADERS }) } as const;
  if (req.method !== "POST") return { response: json(405, { error: "method_not_allowed" }) } as const;
  const supabase = serviceClient(rt);
  if (!supabase) return { response: json(500, { error: "payments_not_configured" }) } as const;
  // Keys come ONLY from the Function secrets. A live key is refused unless RAZORPAY_MODE=live.
  const config = resolveRazorpayConfig(rt.env);
  if (config.ok === false) {
    log.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
    return { response: json(500, { error: "payments_not_configured" }) } as const;
  }
  return { supabase, config, log } as const;
}

// ------------------------------------------------------------------
// razorpay-create-order (JWT on; the order must be the caller's)
// ------------------------------------------------------------------
export function makeCreateOrderHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    const api = createRazorpayApi(config.keyId, config.keySecret, rt.fetch);
    try {
      const result = await handleCreateOrder(await req.json().catch(() => null), userId, {
        keyId: config.keyId,
        mode: config.mode,
        api,
        isAllowed: async (uid) => (await rpc("online_payments_allowed_for", { p_user: uid })) === true,
        reconcile: makeReconciler(api, rpc),
        loadOrder: (orderId) => loadOrderRow<PayableOrder>(supabase, orderId),
        attach: async (orderId, razorpayOrderId) =>
          ((await rpc("razorpay_attach_order", { p_order_id: orderId, p_razorpay_order_id: razorpayOrderId })) as { razorpay_order_id: string })
            .razorpay_order_id,
        beginCheckout: rpcBeginCheckout(rpc),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-create-order failed", (e as Error).message);
      return json(502, { error: "payment_setup_failed" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-verify-payment (JWT on)
// ------------------------------------------------------------------
export function makeVerifyPaymentHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    try {
      const result = await handleVerifyPayment(await req.json().catch(() => null), {
        keySecret: config.keySecret,
        api: createRazorpayApi(config.keyId, config.keySecret, rt.fetch),
        // Never capture an authorization for a different amount than our order total.
        expectedPaise: async (razorpayOrderId) => {
          const { data, error } = await supabase.from("orders").select("total_amount").eq("razorpay_order_id", razorpayOrderId).maybeSingle();
          if (error) throw new Error(error.message);
          return data ? toPaise((data as { total_amount: number }).total_amount) : null;
        },
        markPaid: rpcMarkPaid(rpcOf(supabase)),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-verify-payment failed", (e as Error).message);
      // The customer may well have paid; reconcile / the webhook will settle it. "pending", never "failed".
      return json(202, { status: "pending" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-payment-status (JWT on; the order must be the caller's; per-user rate limit, R-L6)
// ------------------------------------------------------------------
export function makePaymentStatusHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    try {
      const result = await handlePaymentStatus(await req.json().catch(() => null), userId, {
        loadOrder: (orderId) => loadOrderRow<PayableOrder>(supabase, orderId),
        reconcile: makeReconciler(createRazorpayApi(config.keyId, config.keySecret, rt.fetch), rpc),
        allowLookup: rpcAllowStatusLookup(rpc, (msg, extra) => log.error(msg, JSON.stringify(extra ?? {}))),
      });
      return toResponse(result);
    } catch (e) {
      log.error("razorpay-payment-status failed", (e as Error).message);
      // Could not reach Razorpay or the database: say "pending", never "failed" - the customer may have paid.
      return json(200, { status: "pending" });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-refund (JWT on; ADMIN only, checked here against user_roles with service_role)
// ------------------------------------------------------------------
export function makeRefundHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const pre = customerPreamble(rt, req);
    if ("response" in pre) return pre.response;
    const { supabase, config, log } = pre;
    const userId = await callerId(supabase, req);
    const rpc = rpcOf(supabase);
    try {
      const result = await handleRefund(await req.json().catch(() => null), userId, {
        isAdmin: async (uid) => {
          const { data, error } = await supabase.from("user_roles").select("user_id").eq("user_id", uid).eq("role", "admin").maybeSingle();
          if (error) throw new Error(error.message);
          return !!data;
        },
        loadOrder: (orderId) => loadOrderRow<RefundableOrder>(supabase, orderId, `${ORDER_COLUMNS}, razorpay_payment_id`),
        api: createRazorpayApi(config.keyId, config.keySecret, rt.fetch),
        syncRefunds: rpcSyncRefunds(rpc),
        recordRefund: async (r) =>
          (await rpc("razorpay_record_refund", {
            p_order_id: r.orderId,
            p_payment_id: r.paymentId,
            p_refund_id: r.refundId,
            p_amount_paise: r.amountPaise,
            p_status: r.status,
            p_actor: r.actor,
            p_reason: r.reason,
          })) as RecordRefundResult,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
      });
      return toResponse(result);
    } catch (e) {
      // Razorpay refused (e.g. already fully refunded) or a lookup failed before any refund was requested.
      const message = (e as Error).message ?? "";
      log.error("razorpay-refund failed", message);
      return json(502, { error: "refund_failed", detail: message.slice(0, 200) });
    }
  };
}

// ------------------------------------------------------------------
// razorpay-reconcile (--no-verify-jwt; CRON_SECRET bearer; also the owner's key-check probe, OD-2)
// ------------------------------------------------------------------
export const RECONCILE = {
  batchSize: 50,
  paceMs: 300,
  /** Unsettled online orders are re-checked for this long (cancelled ones included: a late payment is flagged). */
  lookbackDays: 7,
  /** Paid orders are re-scanned for a second captured payment (M3) and for refunds (R-M2) for this long. */
  paidScanHours: 48,
  /** Paid orders that were cancelled/returned ("Refund due") are re-scanned for Dashboard refunds for this long. */
  refundDueScanDays: 60,
} as const;

/** OD-2 key-check probe authentication header (value = CRON_SECRET). See docs/deployment/RAZORPAY_TEST_KEY_CHECK.md. */
export const PROBE_AUTH_HEADER = "x-probe-auth";

/** Constant-time string comparison for the bearer secret. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function makeReconcileHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const log = rt.logger ?? console;
    const cronSecret = rt.env("CRON_SECRET");
    const config = resolveRazorpayConfig(rt.env);

    // OD-2: the owner's key check authenticates with its OWN header (x-probe-auth: <CRON_SECRET>) and no Authorization
    // header. A razorpay-reconcile deployed before this change ignores that header and answers 401, so the probe can
    // never start a reconcile run by mistake. A probe request never touches the database.
    const probeAuth = req.headers.get(PROBE_AUTH_HEADER);
    if (probeAuth !== null) {
      if (!cronSecret || !safeEqual(probeAuth, cronSecret)) return json(401, { error: "unauthorized" }, false);
      const body = req.method === "POST" ? await req.json().catch(() => null) : null;
      const probe = await handleKeyCheckProbe(body, config, (keyId, keySecret) => createRazorpayApi(keyId, keySecret, rt.fetch));
      return probe ? toResponse(probe, false) : json(400, { error: "invalid_probe" }, false);
    }

    if (!cronSecret || !safeEqual(req.headers.get("Authorization") ?? "", `Bearer ${cronSecret}`)) {
      return json(401, { error: "unauthorized" }, false);
    }

    const supabase = serviceClient(rt);
    if (!supabase) return json(500, { error: "missing_configuration" }, false);
    if (config.ok === false) {
      log.error(JSON.stringify({ evt: "razorpay_config_error", error: config.error }));
      return json(500, { error: "payments_not_configured" }, false);
    }
    const rpc = rpcOf(supabase);
    const api = createRazorpayApi(config.keyId, config.keySecret, rt.fetch);
    const now = rt.now ?? Date.now;
    const syncRefunds = rpcSyncRefunds(rpc);
    try {
      const summary = await reconcileBatch(RECONCILE.batchSize, {
        listUnsettled: async (limit) => {
          const since = new Date(now() - RECONCILE.lookbackDays * 24 * 3600 * 1000).toISOString();
          const { data, error } = await supabase
            .from("orders")
            .select("id, razorpay_order_id, total_amount")
            .eq("payment_method", "razorpay")
            .in("payment_status", ["pending", "failed"])
            .not("razorpay_order_id", "is", null)
            .gte("created_at", since)
            .order("created_at", { ascending: false }) // newest first: a fresh delayed payment is never starved
            .limit(limit);
          if (error) throw new Error(error.message);
          return (data ?? []) as UnsettledOrder[];
        },
        reconcile: makeReconciler(api, rpc),
        listRecentlyPaid: async (limit) => {
          const recent = new Date(now() - RECONCILE.paidScanHours * 3600 * 1000).toISOString();
          const refundDue = new Date(now() - RECONCILE.refundDueScanDays * 24 * 3600 * 1000).toISOString();
          const { data, error } = await supabase
            .from("orders")
            .select("id, razorpay_order_id, razorpay_payment_id")
            .eq("payment_method", "razorpay")
            .eq("payment_status", "paid")
            .not("razorpay_order_id", "is", null)
            .gte("paid_at", refundDue)
            // Paid in the last 48 h (double charges, early refunds), or "Refund due" (cancelled/returned) within 60 days.
            .or(`paid_at.gte."${recent}",order_status.in.(cancelled,returned)`)
            .order("paid_at", { ascending: false })
            .limit(limit);
          if (error) throw new Error(error.message);
          return (data ?? []) as PaidOrder[];
        },
        scanPaid: (order) => scanPaidOrder(order, { api, markPaid: rpcMarkPaid(rpc), syncRefunds }),
        paceMs: RECONCILE.paceMs,
        sleep: rt.sleep,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
      });
      log.log(JSON.stringify({ evt: "razorpay_reconcile", ...summary }));
      return json(200, summary, false);
    } catch (e) {
      log.error("razorpay-reconcile failed", (e as Error).message);
      return json(500, { error: "reconcile_failed" }, false);
    }
  };
}

// ------------------------------------------------------------------
// razorpay-webhook (--no-verify-jwt; x-razorpay-signature HMAC with RAZORPAY_WEBHOOK_SECRET)
// ------------------------------------------------------------------
export function makeWebhookHandler(rt: EntryRuntime): Handler {
  return async (req) => {
    const log = rt.logger ?? console;
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, false);

    const webhookSecret = rt.env("RAZORPAY_WEBHOOK_SECRET")?.trim();
    // DISABLED until the owner sets its OWN secret (never the API key secret). Without it no request can be verified,
    // so none is processed: answered before the body is even read. Signature verification is never skipped.
    if (!webhookSecret) {
      log.warn(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "RAZORPAY_WEBHOOK_SECRET not set" }));
      return json(503, { error: "webhook_disabled" }, false);
    }
    if (webhookSecret === rt.env("RAZORPAY_KEY_SECRET")?.trim()) {
      log.error(JSON.stringify({ evt: "razorpay_webhook_disabled", reason: "webhook secret equals the API key secret" }));
      return json(503, { error: "webhook_disabled" }, false);
    }
    const supabase = serviceClient(rt);
    if (!supabase) return json(500, { error: "webhook_not_configured" }, false);
    const rpc = rpcOf(supabase);

    // RAW body: the signature is over these exact bytes. Parsed only after verifying.
    const rawBody = await req.text();
    try {
      const result = await handleWebhook(rawBody, req.headers.get("x-razorpay-signature") ?? "", req.headers.get("x-razorpay-event-id"), {
        webhookSecret,
        log: (msg, extra) => log.error(msg, JSON.stringify(extra ?? {})),
        markPaid: rpcMarkPaid(rpc),
        markFailed: rpcMarkFailed(rpc),
        syncRefunds: rpcSyncRefunds(rpc),
        recordEvent: async (eventId, eventType, payload) =>
          (await rpc("razorpay_record_webhook_event", { p_event_id: eventId, p_event_type: eventType, p_payload: payload })) === true,
      });
      return toResponse(result, false);
    } catch (e) {
      // A database error we expect to recover from: non-2xx so Razorpay retries (the RPCs are idempotent).
      log.error("razorpay-webhook failed", (e as Error).message);
      return json(500, { error: "temporary_failure" }, false);
    }
  };
}
