import { describe, it, expect } from "vitest";
import { servicePackages } from "../data/services";

describe("Service Packages Data", () => {
  it("should have all required service packages defined", () => {
    expect(servicePackages.length).toBeGreaterThanOrEqual(7);

    const hybridPackages = servicePackages.filter((p) => p.category === "hybrid-mtb");
    const roadPackages = servicePackages.filter((p) => p.category === "road");

    expect(hybridPackages.length).toBe(3);
    expect(roadPackages.length).toBe(4);
  });

  it("should have valid structure for every package", () => {
    servicePackages.forEach((pkg) => {
      expect(pkg.id).toBeTruthy();
      expect(pkg.name).toBeTruthy();
      expect(pkg.price).toBeGreaterThan(0);
      expect(Array.isArray(pkg.features)).toBe(true);
      expect(pkg.features.length).toBeGreaterThan(0);
      expect(["hybrid-mtb", "road"]).toContain(pkg.category);
    });
  });

  it("should find specific packages by ID", () => {
    const safetyCheck = servicePackages.find((p) => p.id === "hybrid-safety-check");
    expect(safetyCheck).toBeDefined();
    expect(safetyCheck?.price).toBe(500);

    const performanceTune = servicePackages.find((p) => p.id === "hybrid-performance-tune");
    expect(performanceTune).toBeDefined();
    expect(performanceTune?.popular).toBe(true);

    const roadCarbon = servicePackages.find((p) => p.id === "road-precision-overhaul-carbon");
    expect(roadCarbon).toBeDefined();
    expect(roadCarbon?.price).toBe(5000);
  });
});

