/**
 * Safe construction of PostgREST `.or(...)` filter strings from user-supplied search text.
 *
 * `supabase-js`'s `.or()` takes a raw PostgREST filter string (e.g. `name.ilike.%foo%,brand.ilike.%bar%`).
 * Interpolating a search box's text into that string directly lets a user inject extra clauses or operators via
 * `,`, `(` and `)`, or widen an `ilike` match with their own `%`/`_` wildcards (see
 * docs/orchestration/phase-08-contract.md "Slice B": SalesManagement.tsx:74 interpolates raw search text into
 * `.or(...)`). `sanitizeOrLikeTerm` strips every character that is meaningful to `.or()` or to `ilike` before the
 * caller wraps the result in `%...%`; `buildOrIlikeFilter` does that wrapping for a fixed set of columns.
 */

/** Characters with special meaning inside a PostgREST `.or()` filter string or an `ilike` pattern. */
const UNSAFE_CHARS = /[,()%_*"\\]/g; // also PostgREST's * wildcard and quoting characters (ORCH)

/**
 * Strips `,`, `(`, `)` (PostgREST `.or()` clause separators/grouping) and `%`, `_` (`ilike` wildcards) from
 * `input`, then trims surrounding whitespace. The result is always safe to interpolate into a single `.or()`
 * filter clause or an `ilike` pattern.
 */
export function sanitizeOrLikeTerm(input: string | null | undefined): string {
  if (!input) return "";
  return input.replace(UNSAFE_CHARS, "").trim();
}

/**
 * Builds a PostgREST `.or()` filter string that matches `term` (sanitised) against every column in `columns`
 * using a case-insensitive substring `ilike`, e.g. `buildOrIlikeFilter(["name", "brand"], "Trek") ===
 * "name.ilike.%Trek%,brand.ilike.%Trek%"`. Returns `null` when the sanitised term is empty, since an empty
 * `ilike.%%` clause matches every row and the caller should skip the `.or()` call entirely in that case.
 */
export function buildOrIlikeFilter(columns: string[], term: string | null | undefined): string | null {
  const safe = sanitizeOrLikeTerm(term);
  if (!safe) return null;
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(",");
}
