/**
 * Writes data/onboarding-research/publish-batch-<n>.json for admin-add-images.mjs from a short spec.
 *   node scripts/make-publish-batch.mjs <n> '<json array of {masterId, publish?, image?, replace?, newName?, why}>'
 * Product ID, current name, size and colour (used to find the row) are filled in from the onboarding records.
 */
import fs from "fs";
const D = "data/onboarding-research/";
const [n, spec] = process.argv.slice(2);
const plan = Object.fromEntries(JSON.parse(fs.readFileSync(D + "creation-plan.json", "utf8")).map((p) => [p.masterId, p]));
const ids = Object.fromEntries(JSON.parse(fs.readFileSync(D + "creation-plan.results.json", "utf8")).filter((r) => r.status === "created").map((r) => [r.masterId, r.productId]));
// current name = latest newName applied, else the created name
const names = {}, colors = {};
for (const f of fs.readdirSync(D).filter((x) => /^publish-batch-\d+\.results\.json$/.test(x))) {
  const asked = Object.fromEntries(JSON.parse(fs.readFileSync(D + f.replace(".results", ""), "utf8")).map((x) => [x.masterId, x]));
  for (const r of JSON.parse(fs.readFileSync(D + f, "utf8"))) if (["updated", "published"].includes(r.status)) { if (asked[r.masterId].newName) names[r.masterId] = asked[r.masterId].newName; if (asked[r.masterId].newColor) colors[r.masterId] = asked[r.masterId].newColor; }
}
const out = JSON.parse(spec).map((s) => ({ ...s, productId: ids[s.masterId], name: names[s.masterId] || plan[s.masterId].name, size: plan[s.masterId].size, color: colors[s.masterId] ?? plan[s.masterId].color, qty: plan[s.masterId].qty }));
fs.writeFileSync(`${D}publish-batch-${n}.json`, JSON.stringify(out, null, 1));
console.log(out.length, "items →", `${D}publish-batch-${n}.json`);
