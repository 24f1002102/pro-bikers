/**
 * Read-only check of the onboarded products in the live database (GET requests with the site's public key).
 *   node scripts/verify-onboarded-products.mjs   → prints mismatches; exit code 1 if any
 */
import fs from "fs";
const DIR = "data/onboarding-research";
const env = fs.readFileSync(".env", "utf8");
const get = (n) => (env.match(new RegExp(`^\s*${n}\s*=\s*["']?([^"'\r\n]*)`, "m")) || [])[1];
const url = get("VITE_SUPABASE_URL"), key = get("VITE_SUPABASE_ANON_KEY") || get("VITE_SUPABASE_PUBLISHABLE_KEY");
const H = { apikey: key, authorization: `Bearer ${key}` };
const plan = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/creation-plan.json`, "utf8")).map((p) => [p.masterId, p]));
const created = JSON.parse(fs.readFileSync(`${DIR}/creation-plan.results.json`, "utf8")).filter((r) => r.status === "created");
// expected images and visibility = creation plan, then each later Admin Panel change in the order it was made
const images = Object.fromEntries(Object.values(plan).map((p) => [p.masterId, [...p.images]]));
const published = new Set();
const names = {}, colors = {};
const changeFiles = ["add-images", "fix-images", "publish", ...fs.readdirSync(DIR).filter((x) => /^publish-batch-\d+\.json$/.test(x)).sort().map((x) => x.replace(/\.json$/, ""))];
for (const f of changeFiles) {
  const file = `${DIR}/${f}.results.json`, req = `${DIR}/${f}.json`;
  if (!fs.existsSync(file)) continue;
  const asked = Object.fromEntries(JSON.parse(fs.readFileSync(req, "utf8")).map((x) => [x.masterId, x]));
  for (const r of JSON.parse(fs.readFileSync(file, "utf8")).filter((r) => r.status === "updated" || r.status === "published")) {
    const a = asked[r.masterId];
    if (a.replace) images[r.masterId] = [];
    if (a.image) images[r.masterId].push(a.image);
    if (a.newName) names[r.masterId] = a.newName;
    if (a.newColor) colors[r.masterId] = a.newColor;
    if (a.publish === true) published.add(r.masterId); else if (a.publish === false) published.delete(r.masterId);
  }
}
const rows = Object.fromEntries((await (await fetch(`${url}/rest/v1/db_products?select=*&id=in.(${created.map((c) => c.productId).join(",")})`, { headers: H })).json()).map((r) => [r.id, r]));
const total = (await (await fetch(`${url}/rest/v1/db_products?select=id`, { headers: H })).json()).length;
const problems = [];
for (const c of created) {
  const p = plan[c.masterId], r = rows[c.productId];
  if (!r) { problems.push(`${c.masterId}: row missing`); continue; }
  const expImages = images[c.masterId];
  const chk = (k, a, b) => { if (String(a ?? "") !== String(b ?? "")) problems.push(`${c.masterId} ${k}: "${a}" ≠ "${b}"`); };
  chk("name", r.name, names[c.masterId] || p.name); chk("brand", r.brand, p.brand); chk("category", r.category, p.category); chk("price", r.price, p.price);
  chk("stock", r.stock_quantity, p.qty); chk("color", r.color || "", colors[c.masterId] ?? p.color ?? ""); chk("on_sale", r.on_sale, false); chk("is_active", r.is_active, published.has(c.masterId));
  chk("images", JSON.stringify(r.images), JSON.stringify(expImages)); if (p.mrp) chk("MRP", r.specifications?.["MRP (₹)"], p.mrp);
}
console.log(`checked ${created.length} rows; total products ${total}; with image ${Object.values(rows).filter((r) => r.images?.length).length}; published ${Object.values(rows).filter((r) => r.is_active).length}`);
console.log(problems.length ? problems.join("\n") : "no mismatches");
process.exitCode = problems.length ? 1 : 0;
