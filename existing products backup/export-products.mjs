/**
 * Read-only export of the Supabase `db_products` table to products_backup.json.
 *
 * Run from the project root:   node "existing products backup/export-products.mjs"
 *
 * Reads VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from .env (never printed or written to any output).
 * Only GET requests are made: it cannot insert, update or delete anything.
 * Output: products_backup.json (every row, every column) and db_products_columns_observed.json (columns and value
 * types seen in the data), both next to this script, plus a verification summary on the console.
 * Note: the API's own schema description needs an admin key, so columns are derived from the exported rows.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const TABLE = "db_products";
const PAGE = 500;
const dir = path.dirname(fileURLToPath(import.meta.url));

const env = Object.fromEntries(
  fs.readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
);
const base = `${env.VITE_SUPABASE_URL}/rest/v1`;
const headers = { apikey: env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}` };
if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) throw new Error("VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing from .env");

const get = async (url, extra = {}) => {
  const r = await fetch(url, { method: "GET", headers: { ...headers, ...extra } });
  if (!r.ok) throw new Error(`GET failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r;
};
const sourceCount = async () => {
  const r = await get(`${base}/${TABLE}?select=id`, { Prefer: "count=exact", Range: "0-0" });
  return Number(r.headers.get("content-range").split("/")[1]);
};

// 2. Count, then every row (all columns), paged with a stable order
const countBefore = await sourceCount();
const rows = [];
for (let from = 0; ; from += PAGE) {
  const page = await (await get(`${base}/${TABLE}?select=*&order=id.asc`, { Range: `${from}-${from + PAGE - 1}` })).json();
  rows.push(...page);
  if (page.length < PAGE) break;
}
const countAfter = await sourceCount();

// 3. Columns observed in the data (the anon key cannot read the database's own schema)
const observed = {};
for (const r of rows) for (const [k, v] of Object.entries(r)) {
  const t = v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
  (observed[k] ||= { types: new Set(), rowsWithValue: 0 }).types.add(t);
  if (v !== null) observed[k].rowsWithValue++;
}
const columns = Object.entries(observed).map(([name, o]) => ({ name, valueTypes: [...o.types].sort(), rowsWithNonNullValue: o.rowsWithValue }));
fs.writeFileSync(path.join(dir, "db_products_columns_observed.json"), JSON.stringify({ table: TABLE, rowCount: rows.length, columns }, null, 2) + "\n");

// 4. Write and verify
const file = path.join(dir, "products_backup.json");
fs.writeFileSync(file, JSON.stringify(rows, null, 2) + "\n");
const text = fs.readFileSync(file, "utf8");
const parsed = JSON.parse(text);
const ids = new Set(parsed.map((r) => r.id));
const missingCols = columns.filter((c) => parsed.some((r) => !(c.name in r))).map((c) => c.name); // a row lacking a column seen elsewhere
console.log(JSON.stringify({
  table: TABLE,
  exportedAt: new Date().toISOString(),
  columns: columns.map((c) => c.name),
  sourceCountBefore: countBefore,
  sourceCountAfter: countAfter,
  exportedCount: rows.length,
  parsedCount: parsed.length,
  uniqueIds: ids.size,
  rowsMissingAColumn: missingCols,
  bytes: Buffer.byteLength(text),
  sha256: crypto.createHash("sha256").update(text).digest("hex"),
  countsMatch: countBefore === rows.length && countAfter === rows.length && parsed.length === rows.length && ids.size === rows.length,
}, null, 2));
