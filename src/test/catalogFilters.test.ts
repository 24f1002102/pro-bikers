import { describe, it, expect } from "vitest";
import { matchesSidebarCategory, containsWord, stripVariantSuffix } from "../lib/catalogFilters";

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
