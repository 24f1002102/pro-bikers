/**
 * Calculates string similarity using Sørensen-Dice coefficient.
 * It is extremely robust to single typos, character transpositions, and deletions.
 */
export function stringSimilarity(str1: string, str2: string): number {
  const s1 = str1.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
  const s2 = str2.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
  
  if (s1 === s2) return 1.0;
  if (s1.length < 2 || s2.length < 2) {
    return s1.includes(s2) || s2.includes(s1) ? 0.5 : 0;
  }

  const pairs1 = getBigrams(s1);
  const pairs2 = getBigrams(s2);
  
  const union = pairs1.length + pairs2.length;
  let hitCount = 0;
  
  const map = new Map<string, number>();
  for (const pair of pairs1) {
    map.set(pair, (map.get(pair) || 0) + 1);
  }
  
  for (const pair of pairs2) {
    const count = map.get(pair) || 0;
    if (count > 0) {
      hitCount++;
      map.set(pair, count - 1);
    }
  }
  
  return (2.0 * hitCount) / union;
}

function getBigrams(str: string): string[] {
  const bigrams: string[] = [];
  for (let i = 0; i < str.length - 1; i++) {
    bigrams.push(str.substring(i, i + 2));
  }
  return bigrams;
}

export interface SearchRelevanceResult {
  score: number;
  isMatch: boolean;
}

/** Plain Levenshtein edit distance (insertions, deletions, substitutions). */
function levenshteinDistance(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return rows[a.length][b.length];
}

/**
 * True when `fieldWord` is a whole-word plural/truncation of `queryToken` (or vice versa): the
 * shorter word, at least 4 letters, is a prefix of the longer one. Covers "helmet" <-> "helmets"
 * and a shortened brand like "cannondal" -> "cannondale".
 */
function isPrefixMatch(fieldWord: string, queryToken: string): boolean {
  const [shorter, longer] = fieldWord.length <= queryToken.length ? [fieldWord, queryToken] : [queryToken, fieldWord];
  return shorter.length >= 4 && longer.startsWith(shorter);
}

/**
 * True when `fieldWord` is a small typo of `queryToken` — one or two edits (insertions/deletions),
 * longer queries tolerating a second edit the way a longer typo naturally can. Two rules keep this
 * from over-matching: the words must actually differ in length (so a same-length word such as
 * "count" is never treated as a typo of "mount" — that is a substitution of an unrelated word, not
 * a typo), and the edit budget never exceeds the length difference.
 */
function isSingleEditTypo(fieldWord: string, queryToken: string): boolean {
  if (Math.min(fieldWord.length, queryToken.length) < 4) return false;
  const lengthDiff = Math.abs(fieldWord.length - queryToken.length);
  if (lengthDiff === 0) return false;
  const maxEdits = queryToken.length >= 7 ? 2 : 1;
  if (lengthDiff > maxEdits) return false;
  return levenshteinDistance(fieldWord, queryToken) <= maxEdits;
}

/**
 * Computes search relevance score for a product based on a query.
 * Splits the query into tokens and matches each one against key product fields as a whole word:
 * an exact word, a plural/truncation (prefix, >=4 letters), or a single-letter typo (one
 * insertion/deletion, >=4 letters). Unlike a raw substring or a loose letter-pair similarity
 * score, this never matches a word buried inside another word or an unrelated same-length word,
 * so results actually mention the query while typo tolerance (helmt -> helmet, marlinn ->
 * marlin, cannondal -> cannondale) still works.
 */
export interface SearchableItem {
  name?: string;
  brand?: string;
  category?: string;
  subcategory?: string;
  bikeType?: string;
  type?: string;
  color?: string;
  size?: string;
  description?: string;
  frameMaterial?: string;
  tag?: string;
  specifications?: unknown;
}

export function computeSearchRelevance(item: SearchableItem, query: string): SearchRelevanceResult {
  if (!query || query.trim() === "") {
    return { score: 1.0, isMatch: true };
  }

  const cleanQuery = query.toLowerCase().trim();
  const queryTokens = cleanQuery.split(/\s+/).filter(t => t.length > 0);
  if (queryTokens.length === 0) {
    return { score: 1.0, isMatch: true };
  }

  const name = item.name || "";
  const brand = item.brand || "";
  const category = item.category || "";
  const subcategory = item.subcategory || item.bikeType || "";
  const type = item.type || "";
  const color = item.color || "";
  const size = item.size || "";
  const description = item.description || "";
  const frameMaterial = item.frameMaterial || "";
  const tag = item.tag || "";
  
  let specsStr = "";
  if (item.specifications) {
    if (typeof item.specifications === "string") {
      specsStr = item.specifications;
    } else {
      specsStr = Object.values(item.specifications).join(" ");
    }
  }

  const fields = [
    { text: name, weight: 12 },
    { text: brand, weight: 10 },
    { text: category, weight: 6 },
    { text: subcategory, weight: 6 },
    { text: type, weight: 5 },
    { text: color, weight: 4 },
    { text: size, weight: 2 },
    { text: tag, weight: 4 },
    { text: frameMaterial, weight: 4 },
    { text: description, weight: 2 },
    { text: specsStr, weight: 1 }
  ];

  const fieldTexts = fields.map(f => ({
    tokens: f.text.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 0),
    raw: f.text.toLowerCase(),
    weight: f.weight
  }));

  let totalScore = 0;
  let matchedTokensCount = 0;

  for (const qToken of queryTokens) {
    let bestTokenScore = 0;

    for (const field of fieldTexts) {
      // Whole-word matching only: a query token must equal, be a plural/truncation of, or be a
      // single-letter typo of an actual word in the field — never a substring buried inside an
      // unrelated word (the padding bug this replaces) and never an unrelated same-length word.
      for (const fToken of field.tokens) {
        let matchScore = 0;
        if (fToken === qToken) {
          matchScore = field.weight * 12;
        } else if (isPrefixMatch(fToken, qToken)) {
          matchScore = field.weight * 8;
        } else if (isSingleEditTypo(fToken, qToken)) {
          matchScore = field.weight * 7;
        }
        if (matchScore > bestTokenScore) {
          bestTokenScore = matchScore;
        }
      }
    }

    if (bestTokenScore > 0) {
      totalScore += bestTokenScore;
      matchedTokensCount++;
    }
  }

  const matchRatio = matchedTokensCount / queryTokens.length;
  const isMatch = matchedTokensCount > 0;
  const score = totalScore * (1 + matchRatio);

  return { score, isMatch };
}
