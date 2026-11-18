/**
 * Record of images added and products published after onboarding (local files only).
 *   node scripts/build-publication-report.mjs → docs/probikers-images-and-publication.md
 */
import fs from "fs";
const D = "data/onboarding-research/";
const j = (f) => (fs.existsSync(D + f) ? JSON.parse(fs.readFileSync(D + f, "utf8")) : []);
const plan = Object.fromEntries(j("creation-plan.json").map((p) => [p.masterId, p]));
const created = j("creation-plan.results.json").filter((r) => r.status === "created");
const research = Object.fromEntries(fs.readdirSync(D).filter((f) => /^batch-\d+\.json$/.test(f)).flatMap((f) => j(f)).map((r) => [r.masterId, r]));
const added = Object.fromEntries(j("add-images.json").map((x) => [x.masterId, x]));
const fixes = Object.fromEntries(j("fix-images.json").map((x) => [x.masterId, x]));
const pub = new Set(j("publish.results.json").filter((r) => r.status === "published").map((r) => r.masterId));
const imageOf = (id) => (fixes[id]?.replace ? fixes[id].image : added[id]?.image || plan[id].images[0]) || null;
const sourceOf = (id) => fixes[id]?.imageSourcePage || added[id]?.imageSourcePage || research[id]?.imageSourcePage || "";
const HOLD = {
  "PB-003": "mount version (Garmin vs Wahoo/Bryton) not confirmed", "PB-036": "label to confirm Espresso glove 4525023 (MRP/padding doubt)", "PB-037": "label to confirm Espresso glove 4525023 (MRP/padding doubt)",
  "PB-038": "black colour not confirmed (image may be Dark Grey)", "PB-079": "colour: barcode says Grey, stock says Black", "PB-110": "Valkyrie Elite vs Pro: check the sidewall",
  "PB-116": "yellow colour not confirmed", "PB-117": "item code not found; MRP differs from same cage (PB-120)", "PB-126": "product not identified online", "PB-129": "edition differs from image",
  "PB-134": "exact teal colourway unknown", "PB-136": "Podium vs Podium Chill not confirmed", "PB-138": "barcode belongs to another bottle", "PB-140": "edition differs from image",
  "PB-142": "barcode belongs to the Jayco bottle", "PB-144": "edition/capacity unconfirmed", "PB-146": "part number RD-300 vs RD-500 to check", "PB-152": "only image source blocks embedding; no other image found",
};
const rows = created.map((c) => ({ id: c.masterId, p: plan[c.masterId], productId: c.productId, img: imageOf(c.masterId), src: sourceOf(c.masterId), pub: pub.has(c.masterId) }));
const esc = (s) => String(s ?? "").replace(/\|/g, "\|");
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const t = (h, rs) => [`| ${h.join(" | ")} |`, `| ${h.map(() => "---").join(" | ")} |`, ...rs.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
const published = rows.filter((r) => r.pub), heldImg = rows.filter((r) => !r.pub && r.img), noImg = rows.filter((r) => !r.img);
const md = `# ProBikers: images and publication

Written for: the ProBikers owner, to see which new products are live and what is still needed for the rest.

| | Products |
|---|---|
| **Published (live, with image and price)** | **${published.length}** |
| Have an image but held unpublished (open question) | ${heldImg.length} |
| Created, unpublished, no image yet | ${noImg.length} |
| Not created (no price available) | 22 |

All changes were made through the Admin Panel. Every image was looked at against the stocked product (model and colour) before use, and tested to load inside the website (images from sites that block embedding were replaced). Published products were checked on the site as a customer: product page shows name, price and image, and the product is in its listing.

## Published (${published.length})
${t(["Master", "Product", "Price ₹", "Image source"], published.map((r) => [r.id, `${r.p.brand} ${r.p.name}${r.p.size ? ` (${r.p.size})` : ""}${r.p.color ? ` – ${r.p.color}` : ""}`, r.p.price, host(r.src)]))}

## Held unpublished, image attached (${heldImg.length})
${t(["Master", "Product", "Why held"], heldImg.map((r) => [r.id, `${r.p.brand} ${r.p.name}`, HOLD[r.id] || ""]))}

## Still without an image (${noImg.length})
No image of the exact product and colour could be found or confirmed (or the only one is blocked from embedding). Your own photos are the reliable fix; the pages that do exist are in \`docs/probikers-no-image-product-websites.md\`.
${t(["Master", "Product", "Note"], noImg.map((r) => [r.id, `${r.p.brand} ${r.p.name}${r.p.color ? ` – ${r.p.color}` : ""}`, HOLD[r.id] || ""]))}

## Important
- **Image rights:** the images are linked from manufacturer, distributor and retailer pages (listed above). Usage permission was not confirmed; ask the brand/Indian distributor, or replace with your own photos. If a source site changes or removes an image, it will disappear from your product page.
- **Prices** are the importer MRP (never above it) or, where there was none, a current Indian retailer price; they can be edited in the Admin Panel.
- **The code changes are not deployed.** Published products appear on the live site now (the live site already lists only published products). But until the updated code is deployed, an *unpublished* product can still be opened on the live site by its direct link or appear under "Similar products", and the Admin Panel there has no Published switch or MRP field.
`;
fs.writeFileSync("docs/probikers-images-and-publication.md", md);
console.log(`published ${published.length}, held with image ${heldImg.length}, no image ${noImg.length}`);
