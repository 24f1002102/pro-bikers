import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  normalizeImages, normalizeSpecs, parseKeyFeatures, parseInTheBox, splitOptions, leadText,
  detectProductKind, getProductProfile, buildSpecSections, pickHighlights, buildFaqs,
  bikeSizeRange, recommendBikeSize, colourSwatch, pickComplementary,
} from "@/lib/productDetail";
import type { DbProduct } from "@/lib/supabase";

const FIXTURE: DbProduct[] = Object.values(
  JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/fixtures/catalogue.fixture.json"), "utf8"))
);

describe("normalisers", () => {
  it("normalizeImages handles arrays, JSON strings, Postgres literals, single URLs and junk", () => {
    expect(normalizeImages(["a.jpg", "", "  ", null, "b.jpg"])).toEqual(["a.jpg", "b.jpg"]);
    expect(normalizeImages('["a.jpg","b.jpg"]')).toEqual(["a.jpg", "b.jpg"]);
    expect(normalizeImages('{"a.jpg","b.jpg"}')).toEqual(["a.jpg", "b.jpg"]);
    expect(normalizeImages("https://x/y.png")).toEqual(["https://x/y.png"]);
    expect(normalizeImages(null)).toEqual([]);
    expect(normalizeImages(42)).toEqual([]);
  });

  it("normalizeSpecs accepts objects and JSON strings, drops empty values, never throws on bad JSON", () => {
    expect(normalizeSpecs({ Frame: "Carbon", Empty: "", Nil: null, List: ["a", "b"] })).toEqual([
      ["Frame", "Carbon"],
      ["List", "a · b"],
    ]);
    expect(normalizeSpecs('{"Vents":"26"}')).toEqual([["Vents", "26"]]);
    expect(normalizeSpecs("{not json")).toEqual([]);
    expect(normalizeSpecs(["a"])).toEqual([]);
    expect(normalizeSpecs(undefined)).toEqual([]);
  });

  it("parses key features and in-the-box lists", () => {
    const specs = normalizeSpecs({ "Key Features": "Light | Stiff |  | Fast", Includes: "Pump, mount + hose" });
    expect(parseKeyFeatures(specs)).toEqual(["Light", "Stiff", "Fast"]);
    expect(parseInTheBox(specs)).toEqual(["Pump", "mount", "hose"]);
    expect(parseKeyFeatures([])).toEqual([]);
  });

  it("splitOptions and leadText", () => {
    expect(splitOptions("S / M / L")).toEqual(["S", "M", "L"]);
    expect(splitOptions("")).toEqual([]);
    expect(splitOptions(null)).toEqual([]);
    expect(leadText("One. Two. " + "x".repeat(300), 20)).toBe("One. Two.");
    expect(leadText("short")).toBe("short");
    expect(leadText(undefined)).toBe("");
  });
});

describe("detectProductKind", () => {
  const k = (type: DbProduct["type"], category: string, name = "", tag: string | null = null) =>
    detectProductKind({ type, category, name, tag });

  it("maps every fixture category to a sensible kind", () => {
    expect(k("bike", "road")).toBe("bike");
    expect(k("accessory", "road-helmets")).toBe("helmet");
    expect(k("accessory", "kids-helmets")).toBe("helmet");
    expect(k("accessory", "lights")).toBe("light");
    expect(k("accessory", "pumps")).toBe("pump");
    expect(k("accessory", "tools")).toBe("tool");
    expect(k("apparel", "shoes")).toBe("shoe");
    expect(k("component", "tyres-tubes")).toBe("wheel-tyre");
    expect(k("accessory", "bar-tape")).toBe("accessory");
  });

  it("handles categories not in the fixture (bottles, groupsets, generic components/apparel)", () => {
    expect(k("accessory", "bottles")).toBe("bottle");
    expect(k("accessory", "bottle-cages")).toBe("bottle");
    expect(k("component", "groupsets")).toBe("drivetrain");
    expect(k("component", "derailleurs")).toBe("drivetrain");
    expect(k("component", "saddles")).toBe("component");
    expect(k("apparel", "jerseys")).toBe("apparel");
  });

  it("falls back to whole words in the name, never substrings", () => {
    expect(k("accessory", "misc", "Elite Fly Bottle 750ml")).toBe("bottle");
    expect(k("accessory", "misc", "Flashlight-ish thing")).toBe("accessory");
  });

  it("classifies every fixture row without throwing", () => {
    for (const p of FIXTURE) expect(typeof detectProductKind(p)).toBe("string");
  });
});

describe("spec sections and highlights", () => {
  const bike = FIXTURE.find((p) => p.name.startsWith("Wilier GTR Team Ultegra Disc"))!;
  const helmet = FIXTURE.find((p) => p.category === "road-helmets" && normalizeSpecs(p.specifications).length > 3)!;

  it("groups bike specs into frameset/drivetrain/brakes/wheels/cockpit without losing any row", () => {
    const profile = getProductProfile(bike);
    const specs = normalizeSpecs(bike.specifications);
    const sections = buildSpecSections(specs, profile);
    const titles = sections.map((s) => s.title);
    expect(titles.slice(0, 5)).toEqual(["Frameset", "Drivetrain", "Brakes", "Wheels & tyres", "Cockpit & contact points"]);
    const total = sections.reduce((n, s) => n + s.rows.length, 0);
    expect(total).toBe(specs.length);
    expect(sections.find((s) => s.title === "Brakes")!.rows.map(([k]) => k)).toContain("Braking System");
  });

  it("excludes Key Features from the table and drops empty groups", () => {
    const profile = getProductProfile(helmet);
    const sections = buildSpecSections(normalizeSpecs(helmet.specifications), profile);
    expect(sections.flatMap((s) => s.rows.map(([k]) => k))).not.toContain("Key Features");
    expect(sections.every((s) => s.rows.length > 0)).toBe(true);
    expect(buildSpecSections([], profile)).toEqual([]);
  });

  it("picks bike highlights from the preferred keys", () => {
    const h = pickHighlights(normalizeSpecs(bike.specifications), getProductProfile(bike), []);
    expect(h).toEqual([
      { value: "Carbon", label: "Frame Material" },
      { value: "Shimano Ultegra", label: "Groupset" },
      { value: "11 Speed", label: "Gears" },
    ]);
  });

  it("tops up thin specs with key features and returns [] when there is nothing", () => {
    const profile = getProductProfile({ type: "accessory", category: "bottles", name: "Bottle" });
    expect(pickHighlights([["Capacity", "750 ml"]], profile, ["BPA free", "Leak-proof valve"])).toEqual([
      { value: "750 ml", label: "Capacity" },
      { value: "BPA free", label: "Key feature" },
      { value: "Leak-proof valve", label: "Key feature" },
    ]);
    expect(pickHighlights([], profile, [])).toEqual([]);
  });
});

describe("profiles and FAQs", () => {
  it("only bikes get the size finder and EMI note; components get a workshop CTA", () => {
    expect(getProductProfile({ type: "bike", category: "road", name: "x" }).showBikeSizeFinder).toBe(true);
    expect(getProductProfile({ type: "accessory", category: "helmets", name: "x" }).showBikeSizeFinder).toBe(false);
    expect(getProductProfile({ type: "accessory", category: "helmets", name: "x" }).showEmiNote).toBe(false);
    expect(getProductProfile({ type: "component", category: "groupsets", name: "x" }).service.href).toBe("/servicing/schedule");
  });

  it("helmet FAQ mentions the certification only when the spec exists", () => {
    const profile = getProductProfile({ type: "accessory", category: "helmets", name: "H" });
    const withCert = buildFaqs({ name: "H", size: "M (55–59 cm)" }, profile, [["Certification", "CE EN1078"]]);
    expect(withCert.some((f) => f.a.includes("CE EN1078"))).toBe(true);
    expect(withCert[0].a).toContain("M (55–59 cm)");
    const noCert = buildFaqs({ name: "H" }, profile, []);
    expect(noCert.some((f) => /certified/.test(f.a))).toBe(false);
  });
});

describe("bike size finder", () => {
  it("maps letter, road-cm and MTB-inch sizes; rejects others", () => {
    expect(bikeSizeRange("M")).toEqual({ min: 168, max: 176 });
    expect(bikeSizeRange("xl")).toEqual({ min: 184, max: 193 });
    expect(bikeSizeRange("54")).toEqual({ min: 171, max: 179 });
    expect(bikeSizeRange("17")).not.toBeNull();
    expect(bikeSizeRange("700c")).toBeNull();
    expect(bikeSizeRange("One Size")).toBeNull();
  });

  it("recommends the containing size, else the nearest", () => {
    expect(recommendBikeSize(172, ["S", "M", "L", "XL"])).toBe("M");
    expect(recommendBikeSize(150, ["S", "M", "L"])).toBe("S");
    expect(recommendBikeSize(199, ["M", "L"])).toBe("L");
    expect(recommendBikeSize(180, ["52", "54", "56"])).toBe("56");
    expect(recommendBikeSize(170, ["One Size"])).toBeNull();
  });
});

describe("colourSwatch", () => {
  it("returns a colour, a two-tone gradient, or null", () => {
    expect(colourSwatch("Black")).toBe("#111111");
    expect(colourSwatch("Red/Grey")).toContain("linear-gradient");
    expect(colourSwatch("Matte Navy")).toBe("#1e2a4a");
    expect(colourSwatch("Chameleon")).toBeNull();
  });
});

describe("pickComplementary", () => {
  it("returns one product per category, in-stock first, excluding the current product", () => {
    const mk = (id: string, category: string, stock: number) =>
      ({ id, category, stock_quantity: stock, stock_status: stock > 0 ? "In Stock" : "Out of Stock" }) as DbProduct;
    const pool = [mk("1", "road-helmets", 0), mk("2", "road-helmets", 3), mk("3", "lights", 2), mk("4", "grips", 5), mk("5", "pumps", 1)];
    const out = pickComplementary(pool, /\b(helmets?|lights?|pumps?)\b/i, "5");
    expect(out.map((p) => p.id)).toEqual(["2", "3"]);
    expect(pickComplementary(pool, null, undefined)).toEqual([]);
  });
});
