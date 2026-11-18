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
