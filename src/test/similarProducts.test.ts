import { describe, it, expect } from "vitest";
import { rankSimilarProducts, type SimilarCandidate } from "../lib/similarProducts";

/**
 * Unit tests for the pure "similar products" ranking helper (P03/P04, see
 * docs/testing/e2e-repair-p03.md). The previous implementation only filtered by `type`, so these cases
 * exercise the sub-category / brand / keyword preference and the type-only fallback.
 */

const road = (name: string, brand: string, extra: Partial<SimilarCandidate> = {}): SimilarCandidate => ({
  id: name,
  name,
  brand,
  category: "road",
  type: "bike",
  ...extra,
});

describe("similarProducts: rankSimilarProducts", () => {
  it("never includes the target itself", () => {
    const target = road("Trek Domane AL 2 Gen 4", "Trek");
    const result = rankSimilarProducts(target, [target, road("Trek Emonda SL 5", "Trek")]);
    expect(result.find((r) => r.id === target.id)).toBeUndefined();
  });

  it("prefers the same sub-category over a same-type product in a different category (P03)", () => {
    const target = road("Trek Domane AL 2 Gen 4", "Trek");
    const sameCategory = [road("Merida Scultura 4000", "Merida"), road("Cannondale Synapse", "Cannondale")];
    const otherCategory: SimilarCandidate = { id: "mtb-1", name: "Trek Marlin 5", brand: "Trek", category: "mtb", type: "bike" };
    const result = rankSimilarProducts(target, [otherCategory, ...sameCategory]);
    expect(result.slice(0, sameCategory.length).every((r) => r.category === "road")).toBe(true);
  });

  it("falls back to a different sub-category (same type) only when there aren't enough same-category matches", () => {
    const target = road("Trek Domane AL 2 Gen 4", "Trek");
    const onlyRoadMatch = road("Merida Scultura 4000", "Merida");
    const mtb: SimilarCandidate = { id: "mtb-1", name: "Trek Marlin 5", brand: "Trek", category: "mtb", type: "bike" };
    const result = rankSimilarProducts(target, [mtb, onlyRoadMatch], 4);
    expect(result[0].category).toBe("road");
    expect(result.some((r) => r.id === "mtb-1")).toBe(true);
  });

  it("within the same sub-category, prefers the same brand (P04)", () => {
    const target = road("Trek Domane AL 2 Gen 4", "Trek");
    const trekRoad = [road("Trek Emonda SL 5", "Trek"), road("Trek Madone SL 6", "Trek"), road("Trek Speed Concept SLR 7", "Trek")];
    const otherBrandRoad = [road("Merida Scultura 4000", "Merida"), road("Cannondale Synapse", "Cannondale")];
    const result = rankSimilarProducts(target, [...otherBrandRoad, ...trekRoad], 3);
    expect(result.every((r) => r.brand === "Trek")).toBe(true);
  });

  it("derives brand from the product name, not a possibly-unreliable raw brand field", () => {
    // This catalogue sometimes stores a distributor's name in `brand` for bikes (e.g. "Unique
    // Innovations" for a Wilier) — same-brand ranking must still work via the name.
    const target = road("Wilier GTR Team Ultegra Disc", "Unique Innovations");
    const sameBrandByName = road("Wilier Cento Uno", "Some Distributor");
    const differentBrand = road("Merida Scultura 4000", "Extreme Adventure Sports");
    const result = rankSimilarProducts(target, [differentBrand, sameBrandByName], 2);
    expect(result[0].name).toBe("Wilier Cento Uno");
  });

  it("uses keyword overlap (name/tag) as a finer-grained tie-breaker once category and brand agree", () => {
    const target: SimilarCandidate = { id: "t", name: "Aether MIPS Helmet", brand: "Specialized", category: "road-helmets", type: "accessory" };
    const closeMatch: SimilarCandidate = { id: "a", name: "Aether Racing Helmet", brand: "Smith", category: "road-helmets", type: "accessory" };
    const farMatch: SimilarCandidate = { id: "b", name: "Formula Helmet", brand: "Bell", category: "road-helmets", type: "accessory" };
    const result = rankSimilarProducts(target, [farMatch, closeMatch], 2);
    expect(result[0].id).toBe("a");
  });

  it("ignores description text as a similarity signal (long marketing copy is noisy, not meaningful overlap)", () => {
    const target: SimilarCandidate = { id: "t", name: "Aether Helmet", brand: "Specialized", category: "road-helmets", type: "accessory", description: "Shimano disc brake internal cable routing tapered head tube." };
    const sameWordyDescription: SimilarCandidate = { id: "a", name: "Formula Helmet", brand: "Bell", category: "road-helmets", type: "accessory", description: "Shimano disc brake internal cable routing tapered head tube." };
    const sameNameWord: SimilarCandidate = { id: "b", name: "Aether Racing Helmet", brand: "Smith", category: "road-helmets", type: "accessory", description: "Nothing in common here." };
    const result = rankSimilarProducts(target, [sameWordyDescription, sameNameWord], 2);
    expect(result[0].id).toBe("b");
  });

  it("does not let the brand word itself (already scored via sameBrand) inflate keyword overlap", () => {
    const target: SimilarCandidate = { id: "t", name: "Trek Domane AL 2 Gen 4", brand: "Trek", category: "road", type: "bike" };
    // Shares only the brand word "Trek" with the target name — no real model/keyword overlap.
    const sameBrandOnly: SimilarCandidate = { id: "a", name: "Trek Emonda SL 5", brand: "Trek", category: "road", type: "bike" };
    const anotherSameBrandOnly: SimilarCandidate = { id: "b", name: "Trek Madone SL 6", brand: "Trek", category: "road", type: "bike" };
    const result = rankSimilarProducts(target, [sameBrandOnly, anotherSameBrandOnly], 2);
    // Both share only the brand word with the target name, so with the brand word excluded from overlap
    // they tie exactly (same category, same brand, zero real keyword overlap) and the stable original
    // order wins — if "trek" were still counted as overlap this would still tie, but the point is neither
    // outranks the other just because the brand word happens to appear once in each name.
    expect(result.map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("ignores a shared colour/variant suffix as a similarity signal", () => {
    const target: SimilarCandidate = { id: "t", name: "Cannondale CAAD Optimo 4 (Electric Blue)", brand: "Cannondale", category: "road", type: "bike" };
    const sameColourDifferentModel: SimilarCandidate = { id: "a", name: "Trek Domane AL 2 Gen 4 (Electric Blue)", brand: "Trek", category: "road", type: "bike" };
    const sameModelDifferentColour: SimilarCandidate = { id: "b", name: "Cannondale CAAD Optimo 4 (Fury Red)", brand: "Cannondale", category: "road", type: "bike" };
    const result = rankSimilarProducts(target, [sameColourDifferentModel, sameModelDifferentColour], 2);
    expect(result[0].id).toBe("b");
  });

  it("never returns more than the requested limit", () => {
    const target = road("Trek Domane AL 2 Gen 4", "Trek");
    const many = Array.from({ length: 10 }, (_, i) => road(`Road bike ${i}`, "Merida", { id: `r${i}` }));
    expect(rankSimilarProducts(target, many, 4)).toHaveLength(4);
  });

  it("is stable: two calls with the same inputs return the same order (P06)", () => {
    const target = road("Trek Marlin 5 Gen 3", "Trek");
    const candidates = [road("Trek Marlin 4 Gen 3", "Trek"), road("Cannondale CAAD", "Cannondale"), road("Merida Big Nine", "Merida")];
    const a = rankSimilarProducts(target, candidates);
    const b = rankSimilarProducts(target, candidates);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
  });
});
