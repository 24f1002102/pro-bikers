import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { computeSearchRelevance } from "../lib/search";

/**
 * Unit tests for the search scoring function against a frozen slice of the real catalogue
 * (tests/fixtures/catalogue.fixture.json, 80 products). They check the *ranking* logic on its own; the browser tests
 * in tests/e2e/ check what a shopper actually sees on the site.
 *
 * `it.fails(...)` marks behaviour that is wrong today and documented in docs/testing/. When the code is fixed such a
 * test starts failing on purpose: delete the `.fails` so it guards the fix.
 */
type P = { id: string; name: string; brand: string; category: string; type: string; price: number; specifications?: Record<string, unknown>; [k: string]: unknown };
const catalogue: P[] = JSON.parse(readFileSync("tests/fixtures/catalogue.fixture.json", "utf8"));

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const hasNameWord = (p: P, w: string) => words(`${p.name} ${p.brand}`).includes(w);
const run = (q: string) => catalogue.map((p) => ({ p, ...computeSearchRelevance(p, q) }));
const matches = (q: string) => run(q).filter((r) => r.isMatch);
const ranked = (q: string) => matches(q).sort((a, b) => b.score - a.score);

describe("search: finding the right products", () => {
  it.each(["trek", "giro", "merida", "cannondale", "marlin", "synapse", "helmet", "pump", "tape", "shoe"])('every product with "%s" in its name or brand matches', (q) => {
    const expected = catalogue.filter((p) => hasNameWord(p, q) || (q === "shoe" && /shoes?/i.test(p.name)));
    expect(expected.length).toBeGreaterThan(0);
    const got = new Set(matches(q).map((r) => r.p.id));
    expect(expected.filter((p) => !got.has(p.id)).map((p) => p.name)).toEqual([]);
  });

  it.each(["trek", "merida", "cannondale", "marlin", "helmet", "pump"])('products with "%s" in the name/brand outrank every other match', (q) => {
    const list = ranked(q);
    const strong = list.filter((r) => hasNameWord(r.p, q));
    const weak = list.filter((r) => !hasNameWord(r.p, q));
    if (!weak.length) return;
    expect(Math.min(...strong.map((r) => r.score))).toBeGreaterThan(Math.max(...weak.map((r) => r.score)));
  });

  it("a plural finds the singular: helmets = helmet", () => {
    const a = new Set(matches("helmet").filter((r) => hasNameWord(r.p, "helmet")).map((r) => r.p.id));
    const b = new Set(matches("helmets").map((r) => r.p.id));
    expect([...a].filter((id) => !b.has(id))).toEqual([]);
  });

  it("is not affected by capital letters or surrounding spaces", () => {
    const base = run("trek").map((r) => [r.p.id, r.isMatch, r.score]);
    expect(run("TREK").map((r) => [r.p.id, r.isMatch, r.score])).toEqual(base);
    expect(run("  tReK ").map((r) => [r.p.id, r.isMatch, r.score])).toEqual(base);
  });

  it("an empty search matches everything with the same score", () => {
    const r = run("");
    expect(r.every((x) => x.isMatch && x.score === 1)).toBe(true);
  });

  it("a nonsense word matches nothing", () => {
    expect(matches("zzzqqqxx")).toHaveLength(0);
  });
});

describe("search: spelling mistakes", () => {
  it.each([["helmt", "helmet"], ["marlinn", "marlin"], ["cannondal", "cannondale"], ["mrida", "merida"]])('"%s" still finds products named "%s", ahead of unrelated matches', (typo, word) => {
    const list = ranked(typo);
    const intended = list.filter((r) => hasNameWord(r.p, word) || (word === "helmet" && /helmet/i.test(r.p.name)));
    expect(intended.length).toBeGreaterThan(0);
    const others = list.filter((r) => !intended.includes(r));
    if (others.length) expect(Math.min(...intended.map((r) => r.score))).toBeGreaterThan(Math.max(...others.map((r) => r.score)));
  });
});

describe("search: several words", () => {
  it('"trek marlin": products with both words outrank products with only one', () => {
    const list = ranked("trek marlin");
    const both = list.filter((r) => hasNameWord(r.p, "trek") && hasNameWord(r.p, "marlin"));
    const one = list.filter((r) => !(hasNameWord(r.p, "trek") && hasNameWord(r.p, "marlin")) && (hasNameWord(r.p, "trek") || hasNameWord(r.p, "marlin")));
    expect(both.length).toBeGreaterThan(0);
    expect(one.length).toBeGreaterThan(0);
    expect(Math.min(...both.map((r) => r.score))).toBeGreaterThan(Math.max(...one.map((r) => r.score)));
  });

  it('"giro helmet": Giro helmets outrank everything else', () => {
    const list = ranked("giro helmet");
    const giroHelmets = list.filter((r) => r.p.brand === "Giro" && /helmet/i.test(`${r.p.name} ${r.p.category}`));
    const rest = list.filter((r) => !giroHelmets.includes(r));
    expect(giroHelmets.length).toBeGreaterThan(0);
    expect(Math.min(...giroHelmets.map((r) => r.score))).toBeGreaterThan(Math.max(...rest.map((r) => r.score)));
  });
});

describe("search: known weaknesses (documented in docs/testing/)", () => {
  // `mentions()` lists every field computeSearchRelevance actually searches (matching the e2e oracle's
  // `allText()` in tests/e2e/search-and-filters.e2e.mjs) so "allowed" here means the same thing it means
  // in the browser tests: a real word (or a plural/truncation of it, `w.startsWith(q)`) somewhere in the
  // product's own data, never a loose letter-pair similarity to an unrelated word (the padding bug fixed
  // below: merida~riders, light~high, tape~shape, helmt~help, mount~country, helmets~meets).
  const unrelated = (q: string, allowed: (p: P) => boolean) => matches(q).filter((r) => !allowed(r.p)).map((r) => r.p.name);
  const mentions = (q: string) => (p: P) => words(`${p.name} ${p.brand} ${p.category} ${p.type} ${p.tag ?? ""} ${p.color ?? ""} ${p.size ?? ""} ${p.description ?? ""} ${Object.values(p.specifications ?? {}).join(" ")}`).some((w) => w === q || w.startsWith(q));

  // Fixed: computeSearchRelevance now only matches a whole word, a plural/truncation of one (>=4
  // letters), or a small typo of one (one edit, two for queries of 7+ letters) — never a loose
  // letter-pair similarity to an unrelated word. These four used to be `it.fails`; they now hold.
  it('"merida" only matches products that contain the word merida', () => {
    expect(unrelated("merida", mentions("merida"))).toEqual([]);
  });
  it('"light" only matches products that contain the word light', () => {
    expect(unrelated("light", mentions("light"))).toEqual([]);
  });
  it('"tape" only matches products that contain the word tape', () => {
    expect(unrelated("tape", mentions("tape"))).toEqual([]);
  });
  it('"mount" only matches products that contain the word mount', () => {
    expect(unrelated("mount", mentions("mount"))).toEqual([]);
  });
  it.fails("a search with several words requires ALL of them (today ANY one word is enough)", () => {
    const got = matches("trek helmet").map((r) => r.p);
    expect(got.filter((p) => !(hasNameWord(p, "trek") && /helmet/i.test(`${p.name} ${p.category}`)))).toEqual([]);
  });
});
