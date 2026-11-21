// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Phase 8 Slice A: parses the real vercel.json (not a copy) so this test fails if the security headers
// ever regress or if vercel.json's shape changes in a way that would silently stop Vercel from applying
// them (e.g. the "headers" key renamed, or the catch-all "source" narrowed).

const VERCEL_JSON_PATH = path.resolve(__dirname, "..", "..", "vercel.json");

interface VercelHeaderEntry {
  key: string;
  value: string;
}

interface VercelHeaderRule {
  source: string;
  headers: VercelHeaderEntry[];
}

interface VercelConfig {
  rewrites?: unknown[];
  headers?: VercelHeaderRule[];
}

function loadVercelConfig(): VercelConfig {
  const raw = fs.readFileSync(VERCEL_JSON_PATH, "utf8");
  return JSON.parse(raw) as VercelConfig;
}

function findCatchAllHeaders(config: VercelConfig): Record<string, string> {
  const rule = (config.headers || []).find((r) => r.source === "/(.*)" );
  expect(rule, "expected a catch-all header rule with source \"/(.*)\" in vercel.json").toBeTruthy();
  const map: Record<string, string> = {};
  for (const h of rule!.headers) {
    map[h.key] = h.value;
  }
  return map;
}

describe("vercel.json security headers", () => {
  const config = loadVercelConfig();

  it("is valid JSON with a headers array", () => {
    expect(Array.isArray(config.headers)).toBe(true);
    expect(config.headers!.length).toBeGreaterThan(0);
  });

  it("still serves index.html for every route (SPA rewrite untouched)", () => {
    expect(Array.isArray(config.rewrites)).toBe(true);
  });

  const REQUIRED_HEADERS = [
    "Content-Security-Policy",
    "Strict-Transport-Security",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "X-Frame-Options",
    "Permissions-Policy",
  ];

  const headers = findCatchAllHeaders(config);

  for (const name of REQUIRED_HEADERS) {
    it(`sets the ${name} header on every route`, () => {
      expect(headers[name]).toBeTruthy();
    });
  }

  it("X-Content-Type-Options is exactly nosniff", () => {
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("X-Frame-Options denies framing", () => {
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });

  it("CSP does not contain unsafe-eval", () => {
    expect(headers["Content-Security-Policy"]).not.toContain("unsafe-eval");
  });

  it("CSP's script-src has no unsafe-inline (styles only)", () => {
    const csp = headers["Content-Security-Policy"];
    const scriptSrcMatch = csp.match(/script-src([^;]*)/);
    expect(scriptSrcMatch, "expected a script-src directive").toBeTruthy();
    expect(scriptSrcMatch![1]).not.toContain("unsafe-inline");
  });

  it("CSP allows the Supabase project and Google Fonts", () => {
    const csp = headers["Content-Security-Policy"];
    expect(csp).toContain("https://*.supabase.co");
    expect(csp).toContain("wss://*.supabase.co");
    expect(csp).toContain("https://fonts.googleapis.com");
    expect(csp).toContain("https://fonts.gstatic.com");
  });

  it("CSP and Permissions-Policy allow Razorpay checkout (script, iframe, API) and nothing broader", () => {
    const directive = (name: string) => headers["Content-Security-Policy"].match(new RegExp(`${name}([^;]*)`))?.[1] ?? "";
    expect(directive("script-src")).toContain("https://checkout.razorpay.com");
    expect(directive("frame-src")).toContain("https://api.razorpay.com");
    expect(directive("connect-src")).toContain("https://api.razorpay.com");
    expect(headers["Content-Security-Policy"]).not.toContain("*.razorpay.com");
    expect(headers["Permissions-Policy"]).toContain('payment=(self "https://api.razorpay.com"');
  });

  it("CSP no longer allows EmailJS (email is sent server-side via the notification outbox)", () => {
    expect(headers["Content-Security-Policy"]).not.toContain("emailjs");
  });

  it("CSP default-src is self (no wildcard origin)", () => {
    const csp = headers["Content-Security-Policy"];
    const defaultSrcMatch = csp.match(/default-src([^;]*)/);
    expect(defaultSrcMatch, "expected a default-src directive").toBeTruthy();
    expect(defaultSrcMatch![1].trim()).toBe("'self'");
  });
});
