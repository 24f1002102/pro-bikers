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

/**
 * Computes search relevance score for a product based on a query.
 * Splits the query into tokens, matches against key product fields using
 * exact, substring, and bigram similarity matching, and weights results accordingly.
 */
export function computeSearchRelevance(item: any, query: string): SearchRelevanceResult {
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
      // 1. Check exact word match or substring match
      if (field.raw === qToken) {
        const matchScore = field.weight * 12;
        if (matchScore > bestTokenScore) {
          bestTokenScore = matchScore;
        }
      } else if (field.raw.includes(qToken)) {
        const matchScore = field.weight * 6;
        if (matchScore > bestTokenScore) {
          bestTokenScore = matchScore;
        }
      }

      // 2. Token-by-token comparison for similarity/typos
      for (const fToken of field.tokens) {
        if (fToken === qToken) {
          const matchScore = field.weight * 10;
          if (matchScore > bestTokenScore) {
            bestTokenScore = matchScore;
          }
        } else {
          const similarity = stringSimilarity(qToken, fToken);
          if (similarity >= 0.55) {
            const simScore = field.weight * similarity * 5;
            if (simScore > bestTokenScore) {
              bestTokenScore = simScore;
            }
          }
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
