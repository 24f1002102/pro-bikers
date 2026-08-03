import { describe, it, expect } from "vitest";
import { stringSimilarity, computeSearchRelevance } from "../lib/search";

describe("Search Utility - stringSimilarity", () => {
  it("should match identical strings perfectly", () => {
    expect(stringSimilarity("electric", "electric")).toBe(1.0);
  });

  it("should be case and whitespace insensitive", () => {
    expect(stringSimilarity("  Electric  ", "eLeCtRiC")).toBe(1.0);
  });

  it("should calculate high similarity for single character typos", () => {
    const sim = stringSimilarity("elctric", "electric");
    expect(sim).toBeGreaterThanOrEqual(0.6);
  });

  it("should return zero or low similarity for completely different strings", () => {
    expect(stringSimilarity("road", "helmet")).toBeLessThan(0.2);
  });
});

describe("Search Utility - computeSearchRelevance", () => {
  const mockBikes = [
    {
      id: 1,
      name: "Specialized Rockhopper Sport 29",
      brand: "Specialized",
      category: "Mountain",
      bikeType: "MTB",
      color: "Red",
      description: "A hardtail mountain bike built for trail adventures.",
    },
    {
      id: 2,
      name: "Trek Domane AL 2",
      brand: "Trek",
      category: "Road",
      bikeType: "Endurance",
      color: "Blue",
      description: "Smooth, stable, and super-fun road bike.",
    },
    {
      id: 3,
      name: "Specialized Align II Helmet",
      brand: "Specialized",
      category: "Helmets",
      type: "accessory",
      color: "Black",
      description: "Certified protection, clean aesthetics, comfortable fit.",
    }
  ];

  it("should match empty queries for all items", () => {
    mockBikes.forEach(bike => {
      const result = computeSearchRelevance(bike, "");
      expect(result.isMatch).toBe(true);
      expect(result.score).toBe(1.0);
    });
  });

  it("should find exact match in brand", () => {
    const results = mockBikes.map(b => ({ bike: b, res: computeSearchRelevance(b, "Specialized") }));
    
    // Bike 1 and 3 should match
    expect(results[0].res.isMatch).toBe(true);
    expect(results[2].res.isMatch).toBe(true);
    
    // Bike 2 should not match
    expect(results[1].res.isMatch).toBe(false);
  });

  it("should rank multi-token match higher than single token match", () => {
    // If we search "Specialized Helmet"
    const bike1Res = computeSearchRelevance(mockBikes[0], "Specialized Helmet"); // Specialized brand but not helmet
    const bike3Res = computeSearchRelevance(mockBikes[2], "Specialized Helmet"); // Specialized brand AND helmet
    
    expect(bike3Res.isMatch).toBe(true);
    expect(bike1Res.isMatch).toBe(true); // matches specialized
    expect(bike3Res.score).toBeGreaterThan(bike1Res.score);
  });

  it("should handle spelling typos in the search query", () => {
    const result = computeSearchRelevance(mockBikes[0], "specilized"); // typo: missing 'a'
    expect(result.isMatch).toBe(true);
    expect(result.score).toBeGreaterThan(0);
  });
});
