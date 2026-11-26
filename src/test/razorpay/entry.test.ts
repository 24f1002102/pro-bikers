// @vitest-environment node
/**
 * R-L4: runtime tests of the Edge Function wiring (supabase/functions/_shared/razorpay_entry.ts), which each index.ts
 * now hands to Deno.serve. A recording fake Supabase client and a mocked fetch stand in for the database and Razorpay:
 * nothing leaves the process. Verified here: HTTP method/secret/JWT checks, the admin lookup, and the exact RPC names and
 * parameter names (they must match supabase/sql/phase-10/*.sql).
 */
import { createHmac } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import {
  makeCreateOrderHandler,
  makePaymentStatusHandler,
  makeReconcileHandler,
  makeRefundHandler,
  makeVerifyPaymentHandler,
  makeWebhookHandler,
  type DbQuery,
  type DbResult,
  type EntryRuntime,
  type MinimalSupabase,
} from "../../../supabase/functions/_shared/razorpay_entry";

const KEY_ID = "rzp_" + "test_ENTRYKEY01";
const API_SECRET_VALUE = "entry-key-" + "secret-0123456789";
const HOOK_SECRET_VALUE = "entry-webhook-" + "secret-xyz";
const CRON_VALUE = "entry-cron-" + "secret-abc";
const USER = "11111111-1111-4111-8111-1111111111e1";
const ORDER_ID = "22222222-2222-4222-8222-2222222222e1";
const RZP = "order_Entry1";

const ENV: Record<string, string> = {
  SUPABASE_URL: "https://fake.supabase.test",
  SUPABASE_SERVICE_ROLE_KEY: "srk-" + "fake",
  RAZORPAY_KEY_ID: KEY_ID,
  RAZORPAY_KEY_SECRET: API_SECRET_VALUE,
  RAZORPAY_WEBHOOK_SECRET: HOOK_SECRET_VALUE,
  ["CRON" + "_SECRET"]: CRON_VALUE,
};

// ---------------------------------------------------------------- fakes
type Call = [string, ...unknown[]];
interface RecordedQuery {
  table: string;
  calls: Call[];
}

function fakeDb(opts: {
  user?: string | null;
  rpc?: Record<string, (args: Record<string, unknown>) => unknown>;
  table?: (q: RecordedQuery) => unknown;
}) {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const queries: RecordedQuery[] = [];
  const tokens: string[] = [];
  const resolve = (q: RecordedQuery): DbResult => {
    try {
      return { data: (opts.table?.(q) ?? null) as never, error: null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message } };
    }
  };
  const builder = (q: RecordedQuery): DbQuery => {
    const chain = (name: string) => (...args: unknown[]) => {
      q.calls.push([name, ...args]);
      return b;
    };
    const b: DbQuery = {
      select: chain("select"),
      eq: chain("eq"),
      in: chain("in"),
      not: chain("not"),
      gte: chain("gte"),
      or: chain("or"),
      order: chain("order"),
      limit: chain("limit"),
      maybeSingle: () => Promise.resolve(resolve({ ...q, calls: [...q.calls, ["maybeSingle"]] })),
      then: (onF, onR) => Promise.resolve(resolve(q)).then(onF, onR),
    };
    return b;
  };
  const client: MinimalSupabase = {
    auth: {
      getUser: async (token: string) => {
        tokens.push(token);
        return { data: { user: opts.user ? { id: opts.user } : null } };
      },
    },
    rpc: async (fn, args = {}) => {
      rpcCalls.push({ fn, args });
      const h = opts.rpc?.[fn];
      if (!h) return { data: null, error: { message: `unexpected rpc ${fn}` } };
      try {
        return { data: h(args) as never, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      }
    },
    from: (table) => {
      const q: RecordedQuery = { table, calls: [] };
      queries.push(q);
      return builder(q);
    },
  };
  const createClient = vi.fn(() => client);
  return { client, createClient, rpcCalls, queries, tokens };
}

/** A mocked Razorpay API. Unknown routes fail the test loudly (nothing may reach the network). */
function fakeFetch(routes: Record<string, (body: unknown) => { status?: number; body: unknown }> = {}) {
  const calls: Array<{ method: string; url: string; body: unknown; auth: string }> = [];
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = url.replace("https://api.razorpay.com/v1", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url: path, body, auth: String((init?.headers as Record<string, string>)?.Authorization ?? "") });
    const route = routes[`${method} ${path}`];
    if (!route) throw new Error(`unexpected Razorpay call ${method} ${path}`);
    const r = route(body);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

function runtime(db: ReturnType<typeof fakeDb>, f = fakeFetch(), env: Record<string, string | undefined> = ENV): EntryRuntime & { lines: string[] } {
  const lines: string[] = [];
  const rec = (...a: unknown[]) => lines.push(a.map(String).join(" "));
  return { env: (k) => env[k], createClient: db.createClient, fetch: f.fetch, logger: { error: rec, warn: rec, log: rec }, sleep: async () => {}, now: () => Date.parse("2026-11-26T12:00:00Z"), lines };
}

const post = (body: unknown, headers: Record<string, string> = { Authorization: "Bearer user-jwt" }) =>
  new Request("https://fn.test/", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const bodyOf = async (res: Response) => JSON.parse(await res.text());

const ORDER_ROW = {
  id: ORDER_ID,
  user_id: USER,
  order_number: "PB-ENTRY-1",
  total_amount: 1500,
  payment_method: "razorpay",
  payment_status: "pending",
  order_status: "placed",
  razorpay_order_id: null,
  payment_mode: "test",
  customer_name: "Asha",
  customer_email: "asha@example.com",
  customer_phone: "9000000001",
};

const noSecretLeak = (rt: { lines: string[] }, ...texts: string[]) => {
  for (const t of [...rt.lines, ...texts]) {
    expect(t).not.toContain(API_SECRET_VALUE);
    expect(t).not.toContain(HOOK_SECRET_VALUE);
    expect(t).not.toContain(CRON_VALUE);
  }
};

// ---------------------------------------------------------------- shared preamble
describe("customer/admin functions: HTTP preamble", () => {
  const factories = [makeCreateOrderHandler, makeVerifyPaymentHandler, makePaymentStatusHandler, makeRefundHandler];

  it.each(factories.map((f) => [f.name, f]))("%s: OPTIONS -> CORS ok, GET -> 405, missing Supabase env -> 500", async (_n, factory) => {
    const db = fakeDb({});
    expect((await factory(runtime(db))(new Request("https://fn.test/", { method: "OPTIONS" }))).headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await factory(runtime(db))(new Request("https://fn.test/", { method: "GET" }))).status).toBe(405);
    const res = await factory(runtime(db, fakeFetch(), { ...ENV, SUPABASE_URL: undefined }))(post({}));
    expect([res.status, await bodyOf(res)]).toEqual([500, { error: "payments_not_configured" }]);
  });

  it.each(factories.map((f) => [f.name, f]))("%s: a live key in test mode is refused (500) and only the error code is logged", async (_n, factory) => {
    const db = fakeDb({});
    const rt = runtime(db, fakeFetch(), { ...ENV, RAZORPAY_KEY_ID: "rzp_" + "live_ENTRYKEY01" });
    const res = await factory(rt)(post({ order_id: ORDER_ID }));
    expect([res.status, await bodyOf(res)]).toEqual([500, { error: "payments_not_configured" }]);
    expect(rt.lines.join("\n")).toContain("live_key_in_test_mode");
    expect(db.createClient).toHaveBeenCalledTimes(1);
    expect(db.rpcCalls).toEqual([]);
    noSecretLeak(rt);
  });
});

// ---------------------------------------------------------------- create-order
describe("razorpay-create-order wiring", () => {
  const rpcs = (begin: unknown = { ok: true, checkout_timeout_seconds: 900, pay_by: "2026-11-27T11:30:00Z" }) => ({
    online_payments_allowed_for: () => true,
    razorpay_begin_checkout: () => begin,
    razorpay_attach_order: (a: Record<string, unknown>) => ({ razorpay_order_id: a.p_razorpay_order_id, attached: true }),
  });

  it("checks the caller's JWT, loads the order with service_role, and calls the RPCs with the SQL parameter names", async () => {
    const db = fakeDb({ user: USER, rpc: rpcs(), table: () => ORDER_ROW });
    const f = fakeFetch({ "POST /orders": (b) => ({ body: { id: "order_NewE1", amount: (b as { amount: number }).amount, currency: "INR" } }) });
    const rt = runtime(db, f);
    const res = await makeCreateOrderHandler(rt)(post({ order_id: ORDER_ID }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ key_id: KEY_ID, razorpay_order_id: "order_NewE1", amount: 150000, checkout_timeout_seconds: 900 });
    expect(db.tokens).toEqual(["user-jwt"]);
    expect(db.createClient).toHaveBeenCalledWith(ENV.SUPABASE_URL, ENV.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    expect(db.queries[0].table).toBe("orders");
    expect(db.queries[0].calls).toContainEqual(["eq", "id", ORDER_ID]);
    expect(db.rpcCalls).toEqual([
      { fn: "online_payments_allowed_for", args: { p_user: USER } },
      { fn: "razorpay_begin_checkout", args: { p_order_id: ORDER_ID } },
      { fn: "razorpay_attach_order", args: { p_order_id: ORDER_ID, p_razorpay_order_id: "order_NewE1" } },
    ]);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0].body).toMatchObject({ amount: 150000, currency: "INR" });
    expect(f.calls[0].auth).toBe(`Basic ${btoa(`${KEY_ID}:${API_SECRET_VALUE}`)}`);
    noSecretLeak(rt, text);
  });

  it("order_expiring from the database -> 409 and Razorpay is never called", async () => {
    const db = fakeDb({ user: USER, rpc: rpcs({ ok: false, error: "order_expiring" }), table: () => ORDER_ROW });
    const f = fakeFetch();
    const res = await makeCreateOrderHandler(runtime(db, f))(post({ order_id: ORDER_ID }));
    expect([res.status, await bodyOf(res)]).toEqual([409, { error: "order_expiring" }]);
    expect(f.calls).toEqual([]);
  });

  it("signed out -> 401 without touching the order; a database error -> 502 payment_setup_failed", async () => {
    const db = fakeDb({ user: null });
    expect((await makeCreateOrderHandler(runtime(db))(post({ order_id: ORDER_ID }, {}))).status).toBe(401);
    expect(db.queries).toEqual([]);
    const broken = fakeDb({ user: USER, table: () => { throw new Error("db down"); } });
    const res = await makeCreateOrderHandler(runtime(broken))(post({ order_id: ORDER_ID }));
    expect([res.status, await bodyOf(res)]).toEqual([502, { error: "payment_setup_failed" }]);
  });
});

// ---------------------------------------------------------------- verify
describe("razorpay-verify-payment wiring", () => {
  const signature = createHmac("sha256", API_SECRET_VALUE).update(`${RZP}|pay_E1`).digest("hex");

  it("verifies, re-fetches the payment and calls razorpay_mark_paid with the SQL parameter names", async () => {
    const db = fakeDb({ rpc: { razorpay_mark_paid: () => ({ result: "paid", order_number: "PB-ENTRY-1" }) }, table: () => ({ total_amount: 1500 }) });
    const f = fakeFetch({ "GET /payments/pay_E1": () => ({ body: { id: "pay_E1", order_id: RZP, amount: 150000, currency: "INR", status: "captured" } }) });
    const res = await makeVerifyPaymentHandler(runtime(db, f))(post({ razorpay_order_id: RZP, razorpay_payment_id: "pay_E1", razorpay_signature: signature }));
    expect(await bodyOf(res)).toMatchObject({ status: "paid", order_number: "PB-ENTRY-1" });
    expect(db.rpcCalls).toEqual([
      { fn: "razorpay_mark_paid", args: { p_razorpay_order_id: RZP, p_razorpay_payment_id: "pay_E1", p_amount_paise: 150000, p_source: "verify" } },
    ]);
  });

  it("a forged signature never reaches Razorpay or the database; a database error answers 202 pending (never failed)", async () => {
    const db = fakeDb({});
    const f = fakeFetch();
    expect((await makeVerifyPaymentHandler(runtime(db, f))(post({ razorpay_order_id: RZP, razorpay_payment_id: "pay_E1", razorpay_signature: "00" }))).status).toBe(400);
    expect([f.calls, db.rpcCalls]).toEqual([[], []]);
    const broken = fakeDb({ rpc: { razorpay_mark_paid: () => { throw new Error("db down"); } } });
    const ok = fakeFetch({ "GET /payments/pay_E1": () => ({ body: { id: "pay_E1", order_id: RZP, amount: 150000, currency: "INR", status: "captured" } }) });
    const res = await makeVerifyPaymentHandler(runtime(broken, ok))(post({ razorpay_order_id: RZP, razorpay_payment_id: "pay_E1", razorpay_signature: signature }));
    expect([res.status, await bodyOf(res)]).toEqual([202, { status: "pending" }]);
  });
});

// ---------------------------------------------------------------- payment-status
describe("razorpay-payment-status wiring (R-L6)", () => {
  const row = { ...ORDER_ROW, razorpay_order_id: RZP };

  it("counts the lookup with razorpay_rate_limit_hit, then asks Razorpay", async () => {
    const db = fakeDb({ user: USER, table: () => row, rpc: { razorpay_rate_limit_hit: () => true, razorpay_mark_paid: () => ({ result: "paid" }) } });
    const f = fakeFetch({ [`GET /orders/${RZP}/payments`]: () => ({ body: { items: [{ id: "pay_S1", order_id: RZP, amount: 150000, currency: "INR", status: "captured" }] } }) });
    expect(await bodyOf(await makePaymentStatusHandler(runtime(db, f))(post({ order_id: ORDER_ID })))).toMatchObject({ status: "paid" });
    expect(db.rpcCalls[0]).toEqual({ fn: "razorpay_rate_limit_hit", args: { p_user: USER, p_bucket: "payment_status", p_max: 20, p_window_seconds: 300 } });
  });

  it("over the limit: answers from the database, Razorpay is not called", async () => {
    const db = fakeDb({ user: USER, table: () => row, rpc: { razorpay_rate_limit_hit: () => false } });
    const f = fakeFetch();
    expect(await bodyOf(await makePaymentStatusHandler(runtime(db, f))(post({ order_id: ORDER_ID })))).toEqual({ status: "pending", order_number: "PB-ENTRY-1", limited: true });
    expect(f.calls).toEqual([]);
  });

  it("limiter missing (007 not applied) fails open and logs", async () => {
    const db = fakeDb({ user: USER, table: () => row, rpc: { razorpay_mark_paid: () => ({ result: "paid" }) } });
    const f = fakeFetch({ [`GET /orders/${RZP}/payments`]: () => ({ body: { items: [] } }) });
    const rt = runtime(db, f);
    expect((await makePaymentStatusHandler(rt)(post({ order_id: ORDER_ID }))).status).toBe(200);
    expect(f.calls).toHaveLength(1);
    expect(rt.lines.join("\n")).toContain("rate limiter unavailable");
  });
});

// ---------------------------------------------------------------- refund
describe("razorpay-refund wiring", () => {
  const paidRow = { ...ORDER_ROW, payment_status: "paid", order_status: "cancelled", razorpay_order_id: RZP, razorpay_payment_id: "pay_R1" };
  const tables = (isAdmin: boolean) => (q: RecordedQuery) => (q.table === "user_roles" ? (isAdmin ? { user_id: USER } : null) : paidRow);

  it("checks the admin role in user_roles (service_role) and refuses a non-admin before any Razorpay call", async () => {
    const db = fakeDb({ user: USER, table: tables(false) });
    const f = fakeFetch();
    const res = await makeRefundHandler(runtime(db, f))(post({ order_id: ORDER_ID }));
    expect([res.status, await bodyOf(res)]).toEqual([403, { error: "not_authorized" }]);
    expect(db.queries[0]).toEqual({ table: "user_roles", calls: [["select", "user_id"], ["eq", "user_id", USER], ["eq", "role", "admin"]] });
    expect(f.calls).toEqual([]);
  });

  it("partial Dashboard refund: razorpay_sync_refunds first, then the remainder via razorpay_record_refund with every parameter", async () => {
    const db = fakeDb({
      user: USER,
      table: tables(true),
      rpc: {
        razorpay_sync_refunds: () => ({ result: "synced", payment_status: "paid", recorded: 1 }),
        razorpay_record_refund: () => ({ result: "refunded", payment_status: "refunded" }),
      },
    });
    const f = fakeFetch({
      "GET /payments/pay_R1": () => ({ body: { id: "pay_R1", order_id: RZP, amount: 150000, currency: "INR", status: "captured", amount_refunded: 50000 } }),
      "GET /payments/pay_R1/refunds?count=100": () => ({ body: { items: [{ id: "rfnd_Dash1", payment_id: "pay_R1", amount: 50000, status: "processed" }] } }),
      "POST /payments/pay_R1/refund": (b) => ({ body: { id: "rfnd_App1", amount: (b as { amount: number }).amount, status: "processed" } }),
    });
    const res = await makeRefundHandler(runtime(db, f))(post({ order_id: ORDER_ID, reason: "cancelled" }));
    expect(await bodyOf(res)).toMatchObject({ status: "refunded", refund_id: "rfnd_App1", amount: 100000 });
    expect(db.queries[1].calls[0]).toEqual(["select", expect.stringContaining("razorpay_payment_id")]);
    expect(db.rpcCalls).toEqual([
      { fn: "razorpay_sync_refunds", args: { p_razorpay_order_id: RZP, p_refunds: [{ id: "rfnd_Dash1", payment_id: "pay_R1", amount: 50000, status: "processed" }] } },
      {
        fn: "razorpay_record_refund",
        args: { p_order_id: ORDER_ID, p_payment_id: "pay_R1", p_refund_id: "rfnd_App1", p_amount_paise: 100000, p_status: "processed", p_actor: USER, p_reason: "cancelled" },
      },
    ]);
    expect(f.calls.find((c) => c.method === "POST")?.body).toMatchObject({ amount: 100000 });
  });
});

// ---------------------------------------------------------------- reconcile
describe("razorpay-reconcile wiring (+ OD-2 probe)", () => {
  const cron = (body: unknown = {}) => post(body, { Authorization: `Bearer ${CRON_VALUE}` });
  const probe = (body: unknown, secret = CRON_VALUE) => post(body, { "x-probe-auth": secret });

  it("rejects a missing or wrong bearer secret with 401 before anything else", async () => {
    const db = fakeDb({});
    for (const req of [post({}, {}), post({}, { Authorization: "Bearer nope" }), probe({ probe: "config" }, "nope"), probe({ probe: "config" }, "")]) {
      expect((await makeReconcileHandler(runtime(db))(req)).status).toBe(401);
    }
    expect(db.createClient).not.toHaveBeenCalled();
    expect((await makeReconcileHandler(runtime(db, fakeFetch(), { ...ENV, CRON_SECRET: undefined }))(cron())).status).toBe(401);
  });

  it("probe 'config': reports the mode only - no database client, no Razorpay call, no key in the reply", async () => {
    const db = fakeDb({});
    const f = fakeFetch();
    const res = await makeReconcileHandler(runtime(db, f))(probe({ probe: "config" }));
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ probe: "config", ok: true, mode: "test", key_mode: "test" });
    expect(text).not.toContain("ENTRYKEY01");
    expect(db.createClient).not.toHaveBeenCalled();
    expect(f.calls).toEqual([]);
  });

  it("probe 'api': exactly one read-only GET, nothing created", async () => {
    const db = fakeDb({});
    const f = fakeFetch({ "GET /payments?count=1": () => ({ body: { items: [] } }) });
    expect(await bodyOf(await makeReconcileHandler(runtime(db, f))(probe({ probe: "api" })))).toMatchObject({ ok: true, api: "ok", mode: "test" });
    expect(f.calls.map((c) => `${c.method} ${c.url}`)).toEqual(["GET /payments?count=1"]);
    expect(db.createClient).not.toHaveBeenCalled();
  });

  it("a probe never runs reconcile: a non-probe body with the probe header is refused (400), and a probe body with the cron bearer runs a normal reconcile, not a probe", async () => {
    const db = fakeDb({ table: () => [] });
    const f = fakeFetch();
    const res = await makeReconcileHandler(runtime(db, f))(probe({}));
    expect([res.status, await bodyOf(res)]).toEqual([400, { error: "invalid_probe" }]);
    expect(db.createClient).not.toHaveBeenCalled();
    // The probe body under the cron bearer is just a reconcile tick (what an OLD deployment would do with any body);
    // the owner's script never sends the bearer, so it cannot trigger this.
    expect(await bodyOf(await makeReconcileHandler(runtime(db, f))(cron({ probe: "config" })))).toMatchObject({ checked: 0 });
  });

  it("a normal run lists unsettled + paid/refund-due orders with the expected filters and syncs Dashboard refunds", async () => {
    const db = fakeDb({
      table: (q) =>
        q.calls.some((c) => c[0] === "eq" && c[1] === "payment_status" && c[2] === "paid")
          ? [{ id: ORDER_ID, razorpay_order_id: RZP, razorpay_payment_id: "pay_P1" }]
          : [],
      rpc: { razorpay_sync_refunds: () => ({ result: "synced", payment_status: "refunded" }) },
    });
    const f = fakeFetch({
      [`GET /orders/${RZP}/payments`]: () => ({ body: { items: [{ id: "pay_P1", order_id: RZP, amount: 150000, currency: "INR", status: "refunded", amount_refunded: 150000 }] } }),
      "GET /payments/pay_P1/refunds?count=100": () => ({ body: { items: [{ id: "rfnd_D1", payment_id: "pay_P1", amount: 150000, status: "processed" }] } }),
    });
    const res = await makeReconcileHandler(runtime(db, f))(cron());
    expect(await bodyOf(res)).toMatchObject({ checked: 0, paid_scanned: 1, extra_payments: 0, refund_syncs: 1, errors: 0 });
    const [unsettled, paid] = db.queries;
    expect(unsettled.calls).toContainEqual(["in", "payment_status", ["pending", "failed"]]);
    expect(unsettled.calls).toContainEqual(["gte", "created_at", "2026-11-19T12:00:00.000Z"]);
    expect(paid.calls).toContainEqual(["gte", "paid_at", "2026-09-27T12:00:00.000Z"]);
    expect(paid.calls).toContainEqual(["or", 'paid_at.gte."2026-11-24T12:00:00.000Z",order_status.in.(cancelled,returned)']);
    expect(db.rpcCalls).toEqual([{ fn: "razorpay_sync_refunds", args: { p_razorpay_order_id: RZP, p_refunds: [{ id: "rfnd_D1", payment_id: "pay_P1", amount: 150000, status: "processed" }] } }]);
  });
});

// ---------------------------------------------------------------- webhook
describe("razorpay-webhook wiring", () => {
  const signed = (raw: string, extra: Record<string, string> = {}) =>
    new Request("https://fn.test/", { method: "POST", headers: { "x-razorpay-signature": createHmac("sha256", HOOK_SECRET_VALUE).update(raw).digest("hex"), ...extra }, body: raw });

  it("is disabled (503) without its own secret, or when it equals the API key secret - the body is never read", async () => {
    for (const env of [{ ...ENV, RAZORPAY_WEBHOOK_SECRET: undefined }, { ...ENV, RAZORPAY_WEBHOOK_SECRET: API_SECRET_VALUE }]) {
      const db = fakeDb({});
      const req = signed("{}");
      const res = await makeWebhookHandler(runtime(db, fakeFetch(), env))(req);
      expect([res.status, await bodyOf(res)]).toEqual([503, { error: "webhook_disabled" }]);
      expect(req.bodyUsed).toBe(false);
      expect(db.createClient).not.toHaveBeenCalled();
    }
    expect((await makeWebhookHandler(runtime(fakeDb({})))(new Request("https://fn.test/", { method: "GET" }))).status).toBe(405);
  });

  it("refund.processed -> razorpay_sync_refunds, then razorpay_record_webhook_event with the event id header", async () => {
    const db = fakeDb({ rpc: { razorpay_sync_refunds: () => ({ result: "synced", payment_status: "refunded" }), razorpay_record_webhook_event: () => true } });
    const raw = JSON.stringify({
      event: "refund.processed",
      payload: { refund: { entity: { id: "rfnd_W1", payment_id: "pay_W1", amount: 150000, status: "processed" } }, payment: { entity: { id: "pay_W1", order_id: RZP } } },
    });
    const res = await makeWebhookHandler(runtime(db))(signed(raw, { "x-razorpay-event-id": "evt_W1" }));
    expect([res.status, await bodyOf(res)]).toEqual([200, { received: true, result: "synced", payment_status: "refunded" }]);
    expect(db.rpcCalls.map((c) => c.fn)).toEqual(["razorpay_sync_refunds", "razorpay_record_webhook_event"]);
    expect(db.rpcCalls[1].args).toEqual({ p_event_id: "evt_W1", p_event_type: "refund.processed", p_payload: JSON.parse(raw) });
  });

  it("payment.failed -> razorpay_mark_failed with the SQL parameter names; a bad signature -> 400; a DB error -> 500 (Razorpay retries)", async () => {
    const db = fakeDb({ rpc: { razorpay_mark_failed: () => ({ result: "failed" }), razorpay_record_webhook_event: () => true } });
    const raw = JSON.stringify({ event: "payment.failed", payload: { payment: { entity: { id: "pay_F1", order_id: RZP, amount: 1, status: "failed", error_description: "declined" } } } });
    await makeWebhookHandler(runtime(db))(signed(raw));
    expect(db.rpcCalls[0]).toEqual({ fn: "razorpay_mark_failed", args: { p_razorpay_order_id: RZP, p_razorpay_payment_id: "pay_F1", p_reason: "declined" } });

    const bad = new Request("https://fn.test/", { method: "POST", headers: { "x-razorpay-signature": "00" }, body: raw });
    expect((await makeWebhookHandler(runtime(fakeDb({})))(bad)).status).toBe(400);

    const broken = fakeDb({ rpc: { razorpay_mark_failed: () => { throw new Error("db down"); } } });
    const rt = runtime(broken);
    const res = await makeWebhookHandler(rt)(signed(raw));
    expect([res.status, await bodyOf(res)]).toEqual([500, { error: "temporary_failure" }]);
    noSecretLeak(rt);
  });
});
