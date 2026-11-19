/**
 * Pure category-matching helpers shared by the Shop and category-listing pages.
 *
 * Extracted from `Shop.tsx`'s `matchesSidebarCategory()` (APP-1, see docs/testing/e2e-repair-p03.md): several
 * sidebar/pill categories used to match on a loose substring of the name, description or tag instead of the
 * product's actual category/type field, so "Gravel Bikes" accepted every road bike, "Triathlon / TT Bikes"
 * matched the colour word "Matte", "E-Bikes" matched the colour "Electric Blue" and marketing copy that merely
 * mentions "electric", "Frame Sets" matched marketing copy ("carbon frameset") on complete bikes, and
 * "Pre-Owned Bikes" matched "race-focused" (which contains "used" as a substring, not a word).
 *
 * The fix: match on the product's structured category/tag/type fields first, and only fall back to the name
 * or description when the field is unavailable — and even then, only as a whole word (never a substring buried
 * inside another word, and never against a colour/variant name, which this catalogue writes as a trailing
 * "(Colour Variant)" suffix on the product name).
 */

/** Loose shape covering `Bike`, `Product` and `DbProduct` — every field this module reads is optional. */
export interface CatalogMatchable {
  name?: string | null;
  category?: string | null;
  tag?: string | null;
  description?: string | null;
  bikeType?: string | null;
  size?: string | null;
  gears?: string | null;
  price?: number | null;
  originalPrice?: number | null;
  original_price?: number | null;
  wheelSize?: string | null;
  color?: string | null;
  specifications?: Record<string, string> | string | null;
  [key: string]: unknown;
}

const lower = (s: unknown): string => (typeof s === "string" ? s.toLowerCase() : "");

/** Escapes a string for safe use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * True when `text` contains `phrase` as a whole word (or whole phrase), never as a substring
 * buried inside a longer word — this is what stops "tt" from matching "Matte" or "used" from
 * matching "focused".
 */
export function containsWord(text: unknown, phrase: string): boolean {
  const haystack = lower(text);
  if (!haystack) return false;
  return new RegExp(`\\b${escapeRegExp(phrase.toLowerCase())}\\b`).test(haystack);
}

/**
 * This catalogue writes a product's colour/variant as a trailing "(Colour Variant)" suffix on the
 * name, e.g. "Cannondale CAAD Optimo 4 (Electric Blue)". Category matching must never key off a
 * colour name, so this strips every parenthesised segment before any name-based check.
 */
export function stripVariantSuffix(name: unknown): string {
  return lower(name).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

/** Every specification value joined into one lowercase string, independent of the shape it is stored in. */
function specsText(item: CatalogMatchable): string {
  const specs = item.specifications;
  if (!specs) return "";
  if (typeof specs === "string") return specs.toLowerCase();
  return Object.values(specs).join(" ").toLowerCase();
}

/** Every specification value whose *key* matches one of `keys` (case-insensitive), joined into one string. */
function specsTextForKeys(item: CatalogMatchable, keys: string[]): string {
  const specs = item.specifications;
  if (!specs || typeof specs === "string") return "";
  return Object.entries(specs)
    .filter(([key]) => keys.includes(key.toLowerCase()))
    .map(([, value]) => (typeof value === "string" ? value : JSON.stringify(value)))
    .join(" ");
}

/**
 * The text to search for a frame-material synonym (F38/F39, "C10" — see docs/testing/e2e-repair-p03.md).
 * Database products don't carry the static bikes' plain `frameMaterial` field, so this reads the
 * specification keys they actually carry ("Frame", "Frame Material", "Material", case-insensitive) and
 * falls back to the name/description only when none of those are present.
 */
export function frameMaterialText(item: CatalogMatchable): string {
  const legacy = typeof item.frameMaterial === "string" ? item.frameMaterial : "";
  const specsStr = specsTextForKeys(item, ["frame", "frame material", "material"]);
  const structured = `${legacy} ${specsStr}`.trim();
  if (structured) return structured;
  // Only fall back to the name/description when there is no specifications object to search at all —
  // a product whose `specifications` is present but simply doesn't list a frame material (an empty `{}`,
  // which several real catalogue entries have) must not match on unrelated marketing copy that happens
  // to mention a material word (e.g. "...carbon layup..." on a bike with no recorded frame material).
  if (item.specifications == null) return `${item.name || ""} ${item.description || ""}`.trim();
  return "";
}

/** Synonyms a shopper would expect a frame-material filter option to also match. */
const FRAME_MATERIAL_SYNONYMS: Record<string, string[]> = {
  aluminum: ["aluminum", "aluminium", "alloy"],
  aluminium: ["aluminum", "aluminium", "alloy"],
  alloy: ["aluminum", "aluminium", "alloy"],
  "carbon fiber": ["carbon", "carbon fiber", "carbon fibre"],
  "carbon fibre": ["carbon", "carbon fiber", "carbon fibre"],
};

/**
 * True when `item`'s frame material (read from whatever field actually carries it, see
 * `frameMaterialText`) matches the selected filter option `material`, as a whole word, including the
 * aluminium/aluminum/alloy synonyms.
 */
export function matchesFrameMaterial(item: CatalogMatchable, material: string): boolean {
  const text = frameMaterialText(item);
  if (!text) return false;
  const key = material.trim().toLowerCase();
  const synonyms = FRAME_MATERIAL_SYNONYMS[key] || [key];
  return synonyms.some((syn) => containsWord(text, syn));
}

/** Case/whitespace-insensitive grouping key for a brand name (C08, see docs/testing/e2e-repair-p03.md). */
export function normalizeBrandKey(brand: unknown): string {
  return typeof brand === "string" ? brand.trim().toLowerCase().replace(/\s+/g, " ") : "";
}

/**
 * Groups raw brand strings (as stored on each product) by case/whitespace-insensitive spelling (so
 * "Token" and "TOKEN" are one group, not two — C08) and returns one representative label per group: the
 * spelling used most often, ties broken by whichever spelling was seen first (stable/deterministic).
 * Empty/blank brands are dropped. The result is sorted alphabetically.
 */
export function dedupeBrands(rawBrands: Array<string | null | undefined>): string[] {
  const spellingCounts = new Map<string, Map<string, number>>();
  for (const raw of rawBrands) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) continue;
    const key = normalizeBrandKey(trimmed);
    if (!spellingCounts.has(key)) spellingCounts.set(key, new Map());
    const spellings = spellingCounts.get(key)!;
    spellings.set(trimmed, (spellings.get(trimmed) || 0) + 1);
  }
  const labels: string[] = [];
  for (const spellings of spellingCounts.values()) {
    let best = "";
    let bestCount = -1;
    for (const [spelling, count] of spellings) {
      if (count > bestCount) {
        best = spelling;
        bestCount = count;
      }
    }
    labels.push(best);
  }
  return labels.sort((a, b) => a.localeCompare(b));
}

/** True when `itemBrand` matches one of the `selected` brand options, ignoring case and whitespace. */
export function brandMatches(selected: string[], itemBrand: unknown): boolean {
  if (selected.length === 0) return true;
  const key = normalizeBrandKey(itemBrand);
  if (!key) return false;
  return selected.some((s) => normalizeBrandKey(s) === key);
}

/**
 * The price slider's ceiling (C9 on Shop.tsx, the same fix applied to `CategoryListingPage.tsx` — see
 * docs/testing/e2e-repair-p03.md): derived from the catalogue's own highest price, rounded up to `step`,
 * instead of a hardcoded cap that silently makes anything above it unreachable from the default listing,
 * every search and every filter on the page. Falls back to `defaultCeiling` before the catalogue has
 * loaded, or if every price happens to already be at or below it.
 */
export function catalogPriceCeiling(prices: number[], defaultCeiling: number, step: number): number {
  const highest = prices.length ? Math.max(...prices) : 0;
  return highest > defaultCeiling ? Math.ceil(highest / step) * step : defaultCeiling;
}

/**
 * Matches the sidebar/pill bike categories used on `Shop.tsx` (`sidebarCategories`/`topCategories`) against a
 * bike-like item. Mirrors the previous `matchesSidebarCategory`/`matchesCategory` behaviour for every category
 * except the five APP-1 cases, which are fixed:
 *  - "gravel": only the structured category field (no longer falls back to accepting every "road" bike).
 *  - "triathlon": adds the structured `specifications["Intended Use"]` text so a bike correctly filed under
 *    category "road" but intended for triathlon/TT (e.g. a Speed Concept) is still found, while "tt" is only
 *    ever matched as a whole word (never the "tt" inside "Matte").
 *  - "ebikes"/"electric": the structured field plus a whole-word check on the name only (colour/variant
 *    suffix stripped first) — description is never checked here, since this catalogue's marketing copy for
 *    ordinary bikes genuinely contains the word "electric" without the bike being electric.
 *  - "framesets": the structured field (and an exact tag match) only — a bike's description mentioning a
 *    "carbon frameset" does not mean the listing is a frame-only product.
 *  - "pre-owned": the structured field/tag plus a whole-word ("used"/"pre-owned") check, so "race-focused"
 *    no longer matches (its substring "used" is not a whole word).
 */
export function matchesSidebarCategory(item: CatalogMatchable, appliedCategory: string): boolean {
  if (appliedCategory === "all") return true;

  const pCat = lower(item.category);

  if (appliedCategory === "triathlon") {
    const bikeType = lower(item.bikeType);
    const specs = specsText(item);
    return (
      pCat === "triathlon" ||
      containsWord(item.tag, "triathlon") ||
      containsWord(item.name, "triathlon") ||
      containsWord(item.name, "plasma") ||
      containsWord(item.name, "tt") ||
      containsWord(item.name, "time trial") ||
      bikeType.includes("triathlon") ||
      bikeType.includes("time trial") ||
      containsWord(item.description, "triathlon") ||
      containsWord(item.description, "time trial") ||
      containsWord(specs, "triathlon") ||
      containsWord(specs, "tt") ||
      containsWord(specs, "time trial")
    );
  }
  if (appliedCategory === "track") {
    const name = lower(item.name);
    const desc = lower(item.description);
    const tag = lower(item.tag);
    const bikeType = lower(item.bikeType);
    return (
      pCat === "track" ||
      tag.includes("track") ||
      tag.includes("velodrome") ||
      name.includes("track") ||
      name.includes("pista") ||
      bikeType.includes("track") ||
      desc.includes("track") ||
      desc.includes("velodrome") ||
      desc.includes("fixed gear")
    );
  }
  if (appliedCategory === "ebikes" || appliedCategory === "electric") {
    const bikeType = lower(item.bikeType);
    const baseName = stripVariantSuffix(item.name);
    return (
      pCat === "ebikes" ||
      pCat === "electric" ||
      containsWord(baseName, "electric") ||
      containsWord(baseName, "e-bike") ||
      bikeType.includes("electric") ||
      bikeType.includes("e-bike")
    );
  }
  if (appliedCategory === "framesets") {
    const tag = lower(item.tag);
    return pCat === "framesets" || pCat === "frameset" || tag === "frameset" || tag === "frame set";
  }
  if (appliedCategory === "folding") {
    const name = lower(item.name);
    return name.includes("folding") || name.includes("fold");
  }
  if (appliedCategory === "bmx") {
    return lower(item.name).includes("bmx");
  }
  if (appliedCategory === "single-speed") {
    const name = lower(item.name);
    const gears = lower(item.gears);
    return gears.includes("1 speed") || gears.includes("single speed") || name.includes("single speed") || name.includes("fixed gear");
  }
  if (appliedCategory === "junior") {
    const name = lower(item.name);
    return item.category === "kids" || item.size === "24" || name.includes("junior");
  }
  if (appliedCategory === "womens") {
    const name = lower(item.name);
    return name.includes("women") || name.includes("womens") || name.includes("liv") || name.includes("female");
  }

  const baseName = stripVariantSuffix(item.name);
  return (
    pCat === appliedCategory ||
    (appliedCategory === "road" && (pCat === "road" || pCat === "race-road" || pCat === "endurance-road" || pCat === "race road" || pCat === "endurance road")) ||
    (appliedCategory === "city-fitness" && (pCat === "hybrid" || pCat === "city & fitness" || pCat === "city fitness" || pCat === "city-fitness")) ||
    (appliedCategory === "hybrid" && (pCat === "hybrid" || pCat === "city-fitness")) ||
    (appliedCategory === "race-road" && (pCat === "road" || pCat === "race-road" || pCat === "race road")) ||
    (appliedCategory === "endurance-road" && (pCat === "road" || pCat === "endurance-road" || pCat === "endurance road")) ||
    (appliedCategory === "gravel" && pCat === "gravel") ||
    (appliedCategory === "mtb" && (pCat === "mtb" || pCat === "mountain")) ||
    (appliedCategory === "kids" && (item.size === "20" || item.size === "24" || lower(item.name).includes("kids") || lower(item.name).includes("junior") || pCat === "kids")) ||
    (appliedCategory === "pre-owned" && (item.tag === "Pre-Owned" || pCat === "pre-owned" || containsWord(baseName, "pre-owned") || containsWord(baseName, "used") || containsWord(item.description, "used"))) ||
    (appliedCategory === "restoration" && (item.tag === "Restoration" || pCat === "restoration"))
  );
}
