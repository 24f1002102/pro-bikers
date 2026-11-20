import { describe, it, expect } from "vitest";
import { safeRedirect } from "@/lib/safeRedirect";

describe("safeRedirect", () => {
  it("rejects a protocol-relative open-redirect payload", () => {
    expect(safeRedirect("//evil.example")).toBe("/dashboard");
    expect(safeRedirect("//evil.example/phish")).toBe("/dashboard");
  });

  it("rejects a backslash payload the browser would normalise into //", () => {
    expect(safeRedirect("/\\evil")).toBe("/dashboard");
    expect(safeRedirect("/\\evil.example")).toBe("/dashboard");
  });

  it("rejects an absolute URL with a scheme", () => {
    expect(safeRedirect("https://evil")).toBe("/dashboard");
    expect(safeRedirect("http://evil.example")).toBe("/dashboard");
  });

  it("rejects a javascript: payload", () => {
    expect(safeRedirect("javascript:alert(1)")).toBe("/dashboard");
  });

  it("accepts a same-origin relative path with a query string", () => {
    expect(safeRedirect("/dashboard?x=1")).toBe("/dashboard?x=1");
  });

  it("accepts a plain same-origin path", () => {
    expect(safeRedirect("/orders")).toBe("/orders");
  });

  it("falls back for empty, missing or non-rooted values", () => {
    expect(safeRedirect(null)).toBe("/dashboard");
    expect(safeRedirect(undefined)).toBe("/dashboard");
    expect(safeRedirect("")).toBe("/dashboard");
    expect(safeRedirect("dashboard")).toBe("/dashboard");
  });

  it("honours a custom fallback", () => {
    expect(safeRedirect("//evil.example", "/home")).toBe("/home");
    expect(safeRedirect(null, "/home")).toBe("/home");
  });

  it("rejects a disguised scheme that still starts with a single slash", () => {
    expect(safeRedirect("/javascript:alert(1)")).toBe("/dashboard");
  });
});
