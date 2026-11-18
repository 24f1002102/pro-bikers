/**
 * Images chosen after visual review (contact sheets of the candidates): master ID → index into that product's
 * candidates in image-candidates.json. Only images that show the same model AND the stocked colour/variant are listed.
 *   node scripts/build-image-plan.mjs   → data/onboarding-research/add-images.json
 */
import fs from "fs";
const DIR = "data/onboarding-research";
const CHOSEN = {
  "PB-014": 0, "PB-027": 0, "PB-030": 1, "PB-037": 20, "PB-038": 10, "PB-048": 2, "PB-051": 2, "PB-052": 0, "PB-067": 0, "PB-078": 1,
  "PB-079": 0, "PB-108": 0, "PB-109": 0, "PB-110": 3, "PB-117": 1, "PB-126": 0, "PB-127": 0, "PB-129": 1, "PB-132": 0, "PB-134": 0,
  "PB-136": 0, "PB-138": 1, "PB-140": 0, "PB-141": 1, "PB-142": 1, "PB-144": 0, "PB-146": 0, "PB-147": 1, "PB-148": 0, "PB-154": 0,
};
const cands = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/image-candidates.json`, "utf8")).map((r) => [r.masterId, r.candidates.filter((c) => c.image)]));
const plan = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/creation-plan.json`, "utf8")).map((p) => [p.masterId, p]));
const ids = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/creation-plan.results.json`, "utf8")).filter((r) => r.status === "created").map((r) => [r.masterId, r.productId]));
const out = [];
for (const [id, i] of Object.entries(CHOSEN)) {
  const c = cands[id][i], p = plan[id];
  const image = c.image.replace(/^http:\/\//, "https://");
  const r = await fetch(image, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) }).catch((e) => ({ ok: false, status: e.message, headers: new Map() }));
  const type = r.headers.get?.("content-type") || "";
  if (!r.ok || !type.startsWith("image/")) { console.log("UNUSABLE", id, r.status, type, image); continue; }
  out.push({ masterId: id, productId: ids[id], name: p.name, size: p.size, color: p.color, image, imageSourcePage: c.page, imageLabel: c.label });
}
fs.writeFileSync(`${DIR}/add-images.json`, JSON.stringify(out, null, 1));
console.log(out.length, "images ready");
