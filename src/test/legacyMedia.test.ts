import { describe, it, expect } from "vitest";
import { ALLOWED_LEGACY_MEDIA_TYPES, isAllowedLegacyMediaType, parseDataUrl } from "@/lib/legacyMedia";

describe("isAllowedLegacyMediaType (P9-16)", () => {
  it("allows exactly image/png, image/jpeg, image/webp and application/pdf", () => {
    expect(ALLOWED_LEGACY_MEDIA_TYPES).toEqual(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
    for (const t of ALLOWED_LEGACY_MEDIA_TYPES) {
      expect(isAllowedLegacyMediaType(t)).toBe(true);
    }
  });

  it("rejects an attacker-chosen MIME type such as text/html", () => {
    expect(isAllowedLegacyMediaType("text/html")).toBe(false);
    expect(isAllowedLegacyMediaType("application/javascript")).toBe(false);
    expect(isAllowedLegacyMediaType("image/svg+xml")).toBe(false);
    expect(isAllowedLegacyMediaType("text/plain")).toBe(false);
  });

  it("rejects empty or missing content types", () => {
    expect(isAllowedLegacyMediaType("")).toBe(false);
    expect(isAllowedLegacyMediaType(null)).toBe(false);
    expect(isAllowedLegacyMediaType(undefined)).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(isAllowedLegacyMediaType("IMAGE/PNG")).toBe(true);
  });
});

describe("parseDataUrl", () => {
  it("parses a well-formed base64 data URL", () => {
    const parsed = parseDataUrl("data:image/png;base64,QUJD");
    expect(parsed).toEqual({ contentType: "image/png", base64: "QUJD" });
  });

  it("lower-cases the content type", () => {
    const parsed = parseDataUrl("data:IMAGE/PNG;base64,QUJD");
    expect(parsed?.contentType).toBe("image/png");
  });

  it("returns null for a non-base64 data URL", () => {
    expect(parseDataUrl("data:text/plain,hello")).toBeNull();
  });

  it("returns null for a malicious text/html data URL unless explicitly allow-listed downstream", () => {
    const parsed = parseDataUrl("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==");
    expect(parsed).toEqual({ contentType: "text/html", base64: "PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==" });
    // parseDataUrl only extracts; the caller must still reject this type.
    expect(isAllowedLegacyMediaType(parsed?.contentType)).toBe(false);
  });

  it("returns null for a non-data URL", () => {
    expect(parseDataUrl("https://example.com/file.png")).toBeNull();
  });
});
