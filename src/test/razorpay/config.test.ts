// @vitest-environment node
/**
 * resolveRazorpayConfig (supabase/functions/_shared/razorpay.ts): keys are read only through the injected
 * accessor (the Edge Function environment), a live key is refused unless RAZORPAY_MODE=live, and no error
 * ever echoes a secret. Also the Razorpay API timeout. Every key value here is obviously fake and is built
 * from parts so the no-committed-secrets guard never mistakes it for a real one.
 */
import { describe, it, expect } from "vitest";
import { resolveRazorpayConfig, createRazorpayApi, RazorpayApiError } from "../../../supabase/functions/_shared/razorpay";

const FAKE_TEST_ID = ["rzp", "test", "FAKEKEYID000001"].join("_");
const FAKE_LIVE_ID = ["rzp", "live", "FAKEKEYID000001"].join("_");
const FAKE_SECRET = "fake-secret-" + "0123456789abcdef";

const env = (vars: Record<string, string | undefined>) => (key: string) => vars[key];

describe("resolveRazorpayConfig", () => {
  it("accepts a test key pair and defaults to test mode", () => {
    expect(resolveRazorpayConfig(env({ RAZORPAY_KEY_ID: FAKE_TEST_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET }))).toEqual({
      ok: true,
      keyId: FAKE_TEST_ID,
      keySecret: FAKE_SECRET,
      mode: "test",
    });
  });

  it("REFUSES a live key unless RAZORPAY_MODE=live", () => {
    expect(resolveRazorpayConfig(env({ RAZORPAY_KEY_ID: FAKE_LIVE_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET }))).toEqual({
      ok: false,
      error: "live_key_in_test_mode",
    });
    expect(
      resolveRazorpayConfig(env({ RAZORPAY_KEY_ID: FAKE_LIVE_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET, RAZORPAY_MODE: "test" }))
    ).toEqual({ ok: false, error: "live_key_in_test_mode" });
    expect(
      resolveRazorpayConfig(env({ RAZORPAY_KEY_ID: FAKE_LIVE_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET, RAZORPAY_MODE: "live" }))
    ).toMatchObject({ ok: true, mode: "live" });
  });

  it("refuses a test key in live mode, an unknown mode, and missing or malformed keys", () => {
    const cases: Array<[Record<string, string | undefined>, string]> = [
      [{ RAZORPAY_KEY_ID: FAKE_TEST_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET, RAZORPAY_MODE: "live" }, "test_key_in_live_mode"],
      [{ RAZORPAY_KEY_ID: FAKE_TEST_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET, RAZORPAY_MODE: "prod" }, "invalid_razorpay_mode"],
      [{ RAZORPAY_KEY_SECRET: FAKE_SECRET }, "missing_razorpay_keys"],
      [{ RAZORPAY_KEY_ID: FAKE_TEST_ID }, "missing_razorpay_keys"],
      [{ RAZORPAY_KEY_ID: "   ", RAZORPAY_KEY_SECRET: FAKE_SECRET }, "missing_razorpay_keys"],
      [{ RAZORPAY_KEY_ID: "not-a-key", RAZORPAY_KEY_SECRET: FAKE_SECRET }, "invalid_razorpay_key_id"],
      [{ RAZORPAY_KEY_ID: FAKE_TEST_ID, RAZORPAY_KEY_SECRET: "short" }, "invalid_razorpay_key_secret"],
      [{ RAZORPAY_KEY_ID: FAKE_TEST_ID, RAZORPAY_KEY_SECRET: FAKE_TEST_ID }, "invalid_razorpay_key_secret"],
    ];
    for (const [vars, error] of cases) expect(resolveRazorpayConfig(env(vars))).toEqual({ ok: false, error });
  });

  it("never puts a key or secret value into an error", () => {
    const text = JSON.stringify(resolveRazorpayConfig(env({ RAZORPAY_KEY_ID: FAKE_LIVE_ID, RAZORPAY_KEY_SECRET: FAKE_SECRET })));
    expect(text).not.toContain(FAKE_SECRET);
    expect(text).not.toContain(FAKE_LIVE_ID);
  });
});

describe("createRazorpayApi timeouts and network errors", () => {
  it("passes an abort signal and maps a timeout to razorpay_timeout without leaking the request", async () => {
    let sawSignal = false;
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sawSignal = init?.signal instanceof AbortSignal;
      const err = new Error("The operation timed out.");
      err.name = "TimeoutError";
      throw err;
    }) as unknown as typeof fetch;
    const api = createRazorpayApi(FAKE_TEST_ID, FAKE_SECRET, fetchImpl, "https://api.example.test/v1", 5);
    const error = await api.fetchPayment("pay_X").catch((e) => e);
    expect(sawSignal).toBe(true);
    expect(error).toBeInstanceOf(RazorpayApiError);
    expect(error.message).toBe("razorpay_timeout");
  });

  it("maps any other network failure to razorpay_network_error", async () => {
    const fetchImpl = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const api = createRazorpayApi(FAKE_TEST_ID, FAKE_SECRET, fetchImpl);
    await expect(api.fetchPayment("pay_X")).rejects.toThrow("razorpay_network_error");
  });
});
