// @vitest-environment node
/** supabase/functions/resend-webhook/body.ts (audit L3) and the svix id check in verify.ts (audit L4). */
import { describe, it, expect } from "vitest";
import { readBodyWithLimit } from "../../../supabase/functions/resend-webhook/body";
import { isValidSvixId, signPayload, verifyResendWebhook } from "../../../supabase/functions/resend-webhook/verify";

function streamingRequest(chunks: string[], onPull?: () => void): Request {
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull?.();
      if (i < chunks.length) controller.enqueue(new TextEncoder().encode(chunks[i++]));
      else controller.close();
    },
  });
  return new Request("https://x.example/hook", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readBodyWithLimit", () => {
  it("returns the full text under the limit, including multi-byte characters split across chunks", async () => {
    const euro = new TextEncoder().encode("€"); // 3 bytes
    const body = new ReadableStream<Uint8Array>({
      start(c) { c.enqueue(euro.slice(0, 1)); c.enqueue(euro.slice(1)); c.close(); },
    });
    const req = new Request("https://x.example", { method: "POST", body, duplex: "half" } as RequestInit);
    expect(await readBodyWithLimit(req, 10)).toBe("€");
  });

  it("stops reading as soon as the limit is passed, ignoring a lying Content-Length", async () => {
    let pulls = 0;
    const req = streamingRequest(Array(1000).fill("x".repeat(100)), () => pulls++);
    expect(await readBodyWithLimit(req, 250)).toBeNull();
    expect(pulls).toBeLessThan(10);
  });

  it("an empty body is an empty string", async () => {
    expect(await readBodyWithLimit(new Request("https://x.example", { method: "POST" }), 10)).toBe("");
  });
});

describe("svix id validation", () => {
  it("accepts real-looking ids and rejects long or odd ones", () => {
    expect(isValidSvixId("msg_3MY8nre7fGaeDSVHuAJlVifS5Md")).toBe(true);
    expect(isValidSvixId("m".repeat(101))).toBe(false);
    expect(isValidSvixId("msg 1")).toBe(false);
    expect(isValidSvixId("msg_1'; DROP")).toBe(false);
    expect(isValidSvixId("")).toBe(false);
    expect(isValidSvixId(null)).toBe(false);
  });

  it("a correctly signed request with an oversized id is still rejected", async () => {
    const secret = "whsec_" + btoa("0123456789abcdef0123456789abcdef");
    const id = "m".repeat(101);
    const ts = String(Math.floor(Date.now() / 1000));
    const signature = `v1,${await signPayload(secret, id, ts, "{}")}`;
    expect(await verifyResendWebhook({ rawBody: "{}", id, timestamp: ts, signature, secret })).toBe(false);
  });
});
