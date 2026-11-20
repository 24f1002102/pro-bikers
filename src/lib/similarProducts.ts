/**
 * Pure helper for ranking a product page's "Similar Products" section (P03/P04, see
 * docs/testing/e2e-repair-p03.md).
 *
 * The previous implementation (`DBProductPage.tsx`) only filtered candidates by `type`
 * (bike/accessory/apparel/component) and showed whatever four rows Supabase happened to return first —
 * no notion of sub-category, brand or keyword relevance. This module ranks an already type-filtered
 * candidate pool so a shopper sees the most relevant products first:
 *   1. same sub-category (`category`) — e.g. a road bike page prefers other road bikes.
 *   2. same brand — derived with `getProductBrand`, not the raw `brand` field, because this catalogue's
 *      `brand` column is unreliable for bikes (it sometimes holds a distributor's name instead of the
 *      bike brand; `getProductBrand` reads the actual brand out of the product name first).
 *   3. keyword overlap (name/tag — see `keywordSet` for why `description` is deliberately excluded).
 * A product outside the viewed product's sub-category is only shown once the same-sub-category pool is
 * exhausted (callers must still pass only same-`type` candidates; this module does not re-check `type`).
 */
import { getProductBrand } from "./utils";
import { stripVariantSuffix } from "./catalogFilters";

/** Loose shape covering `DbProduct`/`Bike`/`Product` — every field this module reads is optional. */
export interface SimilarCandidate {
  id?: string | number | null;
  name?: string | null;
  category?: string | null;
  type?: string | null;
  brand?: string | null;
  description?: string | null;
  tag?: string | null;
  [key: string]: unknown;
}

const STOPWORDS = new Set(["the", "a", "an", "and", "or", "for", "with", "of", "in", "on", "gen", "size"]);

function tokenize(text: unknown): string[] {
  if (typeof text !== "string") return [];
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOPWORDS.has(w));
}

/**
 * Keywords are drawn from `name` and `tag` only — never `description`. A product description here is a
 * long marketing paragraph (specs, boilerplate phrases like "internal cable routing" or "disc brake")
 * that two otherwise-unrelated products routinely share just by virtue of being long and similarly
 * structured; it is a noisy, unreliable similarity signal compared to the name (which carries the actual
 * model). `excludeTokens` additionally drops the brand's own word(s) (e.g. "trek") from the set: the
 * brand match is already scored separately (`sameBrand`), so leaving it in here would double-count it
 * and let it swamp the finer-grained model-keyword signal this function is meant to capture. The name is
 * also run through `stripVariantSuffix` so a colour/variant suffix (e.g. "(Electric Blue)") never
 * contributes a spurious "shared keyword" between two products that merely share a paint colour.
 */
function keywordSet(item: SimilarCandidate, excludeTokens: ReadonlySet<string>): Set<string> {
  const tokens = [...tokenize(stripVariantSuffix(item.name)), ...tokenize(item.tag)];
  return new Set(tokens.filter((t) => !excludeTokens.has(t)));
}

function keywordOverlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

/**
 * Ranks `candidates` (expected to already be filtered to the same `type` as `target`) by relevance to
 * `target` and returns the top `limit`, excluding `target` itself (matched by `id`, falling back to
 * reference equality when either side has no `id`).
 *
 * Ties are broken by each candidate's original position in `candidates`, so the result is stable and
 * deterministic across repeated calls with the same inputs (P06).
 */
export function rankSimilarProducts<T extends SimilarCandidate>(
  target: SimilarCandidate,
  candidates: readonly T[],
  limit = 4
): T[] {
  const targetBrand = getProductBrand(target);
  const brandTokens = new Set(tokenize(targetBrand));
  const targetKeywords = keywordSet(target, brandTokens);

  const pool = candidates.filter((c) => {
    if (c === (target as unknown)) return false;
    if (target.id != null && c.id != null) return c.id !== target.id;
    return true;
  });

  const scored = pool.map((item, index) => {
    const sameCategory = Boolean(target.category) && item.category === target.category;
    const sameBrand = Boolean(targetBrand) && getProductBrand(item) === targetBrand;
    const overlap = keywordOverlap(targetKeywords, keywordSet(item, brandTokens));
    // Category match dominates; brand match is the next tie-breaker; keyword overlap is a fine-grained
    // nudge within those. This is what makes a type-only fallback happen automatically: once the
    // same-category pool is exhausted, items scored purely on brand/keyword fill the remaining slots.
    const score = (sameCategory ? 1000 : 0) + (sameBrand ? 100 : 0) + overlap;
    return { item, index, score };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.slice(0, limit).map((s) => s.item);
}
