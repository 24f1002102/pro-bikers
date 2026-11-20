import { describe, it, expect } from "vitest";
import {
  matchesSidebarCategory,
  containsWord,
  stripVariantSuffix,
  frameMaterialText,
  matchesFrameMaterial,
  normalizeBrandKey,
  dedupeBrands,
  brandMatches,
  catalogPriceCeiling,
} from "../lib/catalogFilters";

/**
 * Unit tests for the pure category-matching helper extracted from Shop.tsx's matchesSidebarCategory
 * (APP-1, docs/testing/e2e-repair-p03.md). Each defect gets its own regression case.
 */

describe("catalogFilters: containsWord", () => {
  it("matches a whole word", () => {
    expect(containsWord("Triathlon/TT", "tt")).toBe(true);
  });
  it("does not match a substring buried inside another word (the APP-1 bugs)", () => {
    expect(containsWord("Matte Deep Smoke", "tt")).toBe(false);
    expect(containsWord("...race-focused...", "used")).toBe(false);
  });
  it("is case-insensitive", () => {
    expect(containsWord("FULL CARBON FRAMESET", "frameset")).toBe(true);
  });
});

describe("catalogFilters: stripVariantSuffix", () => {
  it("removes a trailing colour/variant suffix", () => {
    expect(stripVariantSuffix("Cannondale CAAD Optimo 4 (Electric Blue)")).toBe("cannondale caad optimo 4");
  });
  it("leaves a name with no suffix untouched (besides lowercasing)", () => {
    expect(stripVariantSuffix("Trek Marlin 4 Gen 3")).toBe("trek marlin 4 gen 3");
  });
});

describe("catalogFilters: matchesSidebarCategory", () => {
  it("all: matches everything", () => {
    expect(matchesSidebarCategory({ category: "road" }, "all")).toBe(true);
  });

  describe("APP-1: gravel no longer accepts every road bike", () => {
    it("does not match a road bike", () => {
      expect(matchesSidebarCategory({ category: "road", name: "Trek Domane AL 2" }, "gravel")).toBe(false);
    });
    it("still matches a bike actually filed under gravel", () => {
      expect(matchesSidebarCategory({ category: "gravel", name: "Some Gravel Bike" }, "gravel")).toBe(true);
    });
  });

  describe("APP-1: Triathlon / TT no longer matches \"Matte\"", () => {
    it("does not match a colour named Matte", () => {
      expect(
        matchesSidebarCategory({ category: "road", name: "Trek Madone SL 6 Gen 8 (Gloss Fury Red/Matte Deep Smoke)" }, "triathlon")
      ).toBe(false);
    });
    it("still finds a bike filed as road but intended for triathlon/TT via its specifications", () => {
      expect(
        matchesSidebarCategory(
          { category: "road", name: "Trek Speed Concept SLR 7", specifications: { "Intended Use": "Triathlon/TT" } },
          "triathlon"
        )
      ).toBe(true);
    });
    it("still matches the word triathlon in a description", () => {
      expect(matchesSidebarCategory({ category: "road", description: "Built for triathlon racing." }, "triathlon")).toBe(true);
    });
  });

  describe("APP-1: E-Bikes / Electric Bikes no longer match a colour or marketing copy", () => {
    it("does not match the colour \"Electric Blue\" in the name", () => {
      expect(matchesSidebarCategory({ category: "road", name: "Cannondale CAAD Optimo 4 (Electric Blue)" }, "ebikes")).toBe(false);
      expect(matchesSidebarCategory({ category: "road", name: "Cannondale CAAD Optimo 4 (Electric Blue)" }, "electric")).toBe(false);
    });
    it("does not match generic marketing copy that merely mentions \"electric\"", () => {
      expect(
        matchesSidebarCategory(
          { category: "mtb", name: "Trek Marlin 4 Gen 3", description: "...durability across a range of both electric and standard bikes." },
          "ebikes"
        )
      ).toBe(false);
    });
    it("still matches a bike structurally filed as an e-bike", () => {
      expect(matchesSidebarCategory({ category: "ebikes", name: "Some E-Bike" }, "ebikes")).toBe(true);
    });
    it("still matches the word electric in the name itself (not a colour)", () => {
      expect(matchesSidebarCategory({ category: "mtb", name: "Trek Allant+ Electric Commuter" }, "electric")).toBe(true);
    });
  });

  describe("APP-1: Frame Sets no longer match marketing copy on complete bikes", () => {
    it("does not match a complete bike whose description mentions a \"carbon frameset\"", () => {
      expect(
        matchesSidebarCategory(
          { category: "road", tag: "Road Bike", description: "Lightweight, low-drag SuperSix EVO carbon frameset." },
          "framesets"
        )
      ).toBe(false);
    });
    it("still matches a product structurally filed as a frameset", () => {
      expect(matchesSidebarCategory({ category: "framesets", name: "Some Frame" }, "framesets")).toBe(true);
      expect(matchesSidebarCategory({ category: "road", tag: "Frameset", name: "Some Frame" }, "framesets")).toBe(true);
    });
  });

  describe("APP-1: Pre-Owned Bikes no longer match \"race-focused\"", () => {
    it("does not match \"race-focused\" (used is not a whole word in it)", () => {
      expect(
        matchesSidebarCategory(
          { category: "road", name: "Trek Madone SL 6 Gen 8", description: "...our lightest, most race-focused Madone ever." },
          "pre-owned"
        )
      ).toBe(false);
    });
    it("still matches a bike actually tagged or described as used/pre-owned", () => {
      expect(matchesSidebarCategory({ category: "road", tag: "Pre-Owned", name: "Some Bike" }, "pre-owned")).toBe(true);
      expect(matchesSidebarCategory({ category: "road", name: "Trek Domane - Used" }, "pre-owned")).toBe(true);
      expect(matchesSidebarCategory({ category: "road", name: "Some Bike", description: "Gently used, one owner." }, "pre-owned")).toBe(true);
    });
  });

  it("unaffected categories keep their previous behaviour (road synonyms)", () => {
    expect(matchesSidebarCategory({ category: "race-road" }, "road")).toBe(true);
    expect(matchesSidebarCategory({ category: "endurance-road" }, "road")).toBe(true);
    expect(matchesSidebarCategory({ category: "mtb" }, "road")).toBe(false);
  });
});

/**
 * F38/F39 ("C10"): database products don't carry the static bikes' plain `frameMaterial` field, so the
 * frame-material filter has to read it out of the specification keys they actually carry.
 */
describe("catalogFilters: frameMaterialText / matchesFrameMaterial (F38/F39, C10)", () => {
  it("reads a static bike's plain frameMaterial field", () => {
    expect(frameMaterialText({ frameMaterial: "Carbon" })).toBe("Carbon");
  });

  it("reads a DB product's specifications, case-insensitively by key", () => {
    expect(frameMaterialText({ specifications: { "Frame Material": "Aluminium" } })).toContain("Aluminium");
    expect(frameMaterialText({ specifications: { frame: "Alpha Gold Aluminium, internal routing" } })).toContain("Aluminium");
    expect(frameMaterialText({ specifications: { Material: "Carbon" } })).toContain("Carbon");
  });

  it("falls back to name/description only when there is no specifications object at all", () => {
    expect(frameMaterialText({ name: "Some Carbon Bike" })).toContain("Carbon");
  });

  it("does NOT fall back to name/description when specifications is present but just empty of frame info", () => {
    // Regression for the fixture's Argon 18 SUM (description mentions "...carbon layup...") and Polygon
    // Path 3 (description mentions "...Alloy rigid fork...") — both have specifications: {}, and neither
    // has a recorded frame material, so the filter must not match them on marketing copy alone.
    expect(frameMaterialText({ name: "Argon 18 SUM", specifications: {}, description: "...carbon layup..." })).toBe("");
    expect(frameMaterialText({ specifications: { "Wheel Size": "700c" } })).toBe("");
  });

  it("matches a DB product's Carbon frame (previously unreachable)", () => {
    const item = { specifications: { "Frame Material": "Carbon", Frame: "SuperSix EVO Carbon" } };
    expect(matchesFrameMaterial(item, "Carbon")).toBe(true);
    expect(matchesFrameMaterial(item, "Aluminum")).toBe(false);
  });

  it("matches aluminium/aluminum/alloy as synonyms for the Aluminum filter option", () => {
    expect(matchesFrameMaterial({ specifications: { "Frame Material": "Aluminium" } }, "Aluminum")).toBe(true);
    expect(matchesFrameMaterial({ specifications: { Frame: "SmartForm C2 Alloy, SAVE" } }, "Aluminum")).toBe(true);
  });

  it("matches whole words only (never a substring of an unrelated word)", () => {
    expect(matchesFrameMaterial({ specifications: { Frame: "Titanium" } }, "Aluminum")).toBe(false);
  });

  it("does not match when there is no frame-material information at all", () => {
    expect(matchesFrameMaterial({ name: "Polygon Path 3", specifications: {} }, "Carbon")).toBe(false);
  });

  it("does not match marketing copy when specifications is present but empty of frame info (fixture regression)", () => {
    expect(matchesFrameMaterial({ name: "Argon 18 SUM", specifications: {}, description: "...carbon layup..." }, "Carbon")).toBe(false);
    expect(matchesFrameMaterial({ name: "Polygon Path 3", specifications: {}, description: "Lightweight ALX Urban Fitness alloy frame." }, "Aluminum")).toBe(false);
  });
});

/** C08: brand lists must not contain duplicates differing only in case or whitespace. */
describe("catalogFilters: normalizeBrandKey / dedupeBrands / brandMatches (C08)", () => {
  it("normalizes case and surrounding/internal whitespace", () => {
    expect(normalizeBrandKey("  TOKEN ")).toBe("token");
    expect(normalizeBrandKey("Token")).toBe("token");
    expect(normalizeBrandKey("Giro  Sport")).toBe("giro sport");
  });

  it("groups brands that only differ by case or whitespace into one option", () => {
    const result = dedupeBrands(["TOKEN", "Token", "Giro", "giro", "Trek"]);
    expect(result.length).toBe(3);
    expect(result.map((b) => b.toLowerCase())).toEqual(["giro", "token", "trek"]);
  });

  it("picks the most common spelling, not just the first one seen", () => {
    const result = dedupeBrands(["Token", "TOKEN", "Token"]);
    expect(result).toEqual(["Token"]);
  });

  it("drops blank/empty brand values", () => {
    expect(dedupeBrands(["Trek", "", "  ", null, undefined])).toEqual(["Trek"]);
  });

  it("brandMatches is case/whitespace-insensitive and empty selection matches everything", () => {
    expect(brandMatches([], "Anything")).toBe(true);
    expect(brandMatches(["Token"], "TOKEN")).toBe(true);
    expect(brandMatches(["Token"], "Giro")).toBe(false);
    expect(brandMatches(["Giro"], "")).toBe(false);
  });
});

/**
 * CategoryListingPage.tsx hardcoded its price slider's ceiling at ₹5,00,000 (and Shop.tsx, before the C9
 * fix, at ₹4,50,000) — the same defect in both places: anything priced above the hardcoded cap is
 * unreachable from the default listing, every search and every filter, since the slider itself can never
 * move past it. `catalogPriceCeiling` derives the real ceiling from the catalogue instead.
 */
describe("catalogFilters: catalogPriceCeiling", () => {
  it("falls back to the default ceiling when the catalogue is empty or every price is at/below it", () => {
    expect(catalogPriceCeiling([], 500000, 1000)).toBe(500000);
    expect(catalogPriceCeiling([100000, 250000], 500000, 1000)).toBe(500000);
  });

  it("raises the ceiling, rounded up to the step, so an item priced above the default is reachable", () => {
    // A category-page item priced above ₹5,00,000 (the previous hardcoded cap) must not be silently
    // unreachable: the slider's own max must be raised at least that high.
    const ceiling = catalogPriceCeiling([120000, 612345], 500000, 1000);
    expect(ceiling).toBeGreaterThanOrEqual(612345);
    expect(ceiling).toBe(613000); // rounded up to the nearest ₹1,000 step
  });

  it("rounds up to the given step, not down (never clips the highest price)", () => {
    expect(catalogPriceCeiling([865799], 450000, 5000)).toBe(870000);
  });
});
