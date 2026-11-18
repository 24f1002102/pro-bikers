import { describe, it, expect } from "vitest";
import { sanitizeOrLikeTerm, buildOrIlikeFilter } from "../lib/postgrestFilter";

describe("sanitizeOrLikeTerm", () => {
  it("passes through ordinary search text unchanged", () => {
    expect(sanitizeOrLikeTerm("Trek Marlin")).toBe("Trek Marlin");
  });

  it("strips commas and parentheses, which are PostgREST .or() clause separators/grouping", () => {
    expect(sanitizeOrLikeTerm("foo,bar")).toBe("foobar");
    expect(sanitizeOrLikeTerm("a)or(b")).toBe("aorb");
  });

  it("strips ilike wildcard characters (% and _)", () => {
    expect(sanitizeOrLikeTerm("50%_off")).toBe("50off");
  });

  it("neutralises an attempt to inject an extra .or() clause", () => {
    // If interpolated raw, this would turn `name.ilike.%<term>%,brand.ilike.%<term>%` into a filter that also
    // matches every row where is_active is anything (a classic filter-injection payload for this shape).
    const malicious = "x%,is_active.eq.true,name.ilike.%";
    const safe = sanitizeOrLikeTerm(malicious);
    expect(safe).not.toContain(",");
    expect(safe).not.toContain("(");
    expect(safe).not.toContain(")");
    expect(safe).not.toContain("%");
  });

  it("trims surrounding whitespace", () => {
    expect(sanitizeOrLikeTerm("  trek  ")).toBe("trek");
  });

  it("returns an empty string for null, undefined or empty input", () => {
    expect(sanitizeOrLikeTerm(null)).toBe("");
    expect(sanitizeOrLikeTerm(undefined)).toBe("");
    expect(sanitizeOrLikeTerm("")).toBe("");
  });

  it("returns an empty string when every character is stripped", () => {
    expect(sanitizeOrLikeTerm("(),%,%_")).toBe("");
  });
});

describe("buildOrIlikeFilter", () => {
  it("builds one ilike clause per column, wrapped in wildcards, joined by commas", () => {
    expect(buildOrIlikeFilter(["name", "brand"], "Trek")).toBe("name.ilike.%Trek%,brand.ilike.%Trek%");
  });

  it("sanitises the term before building the filter", () => {
    expect(buildOrIlikeFilter(["name", "brand"], "a,b(c)")).toBe("name.ilike.%abc%,brand.ilike.%abc%");
  });

  it("returns null when the sanitised term is empty, so the caller can skip .or() entirely", () => {
    expect(buildOrIlikeFilter(["name", "brand"], "")).toBeNull();
    expect(buildOrIlikeFilter(["name", "brand"], "%,()")).toBeNull();
    expect(buildOrIlikeFilter(["name", "brand"], null)).toBeNull();
    expect(buildOrIlikeFilter(["name", "brand"], undefined)).toBeNull();
  });

  it("works with a single column", () => {
    expect(buildOrIlikeFilter(["name"], "Marlin")).toBe("name.ilike.%Marlin%");
  });
});

describe("ORCH integration: PostgREST wildcard and quoting characters", () => {
  it("strips *, double quotes and backslashes", () => {
    expect(sanitizeOrLikeTerm('tr*ek"\\')).toBe("trek");
    expect(buildOrIlikeFilter(["title"], "a*b")).toBe("title.ilike.%ab%");
  });
});
