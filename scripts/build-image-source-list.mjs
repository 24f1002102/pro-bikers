/**
 * For every product without an image, lists the web pages where it can be seen (official brand site, Indian bike
 * shops, international shops), from the URLs found during research. Local files only; nothing is fetched.
 *
 *   node scripts/build-image-source-list.mjs
 *     → data/onboarding-research/no-image-product-websites.csv
 *     → docs/probikers-no-image-product-websites.md
 */
import fs from "fs";
const DIR = "data/onboarding-research";
const plan = JSON.parse(fs.readFileSync(`${DIR}/creation-plan.json`, "utf8"));
const pending = JSON.parse(fs.readFileSync(`${DIR}/pending.json`, "utf8"));
const input = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/input-new-products.json`, "utf8")).map((m) => [m.masterId, m]));
const results = Object.fromEntries(JSON.parse(fs.readFileSync(`${DIR}/creation-plan.results.json`, "utf8")).filter((r) => r.status === "created").map((r) => [r.masterId, r.productId]));
const research = Object.fromEntries(fs.readdirSync(DIR).filter((f) => /^batch-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(`${DIR}/${f}`, "utf8"))).map((r) => [r.masterId, r]));

const OFFICIAL = ["blackburndesign.com", "rockbros", "castelli-cycling.com", "zefal.com", "selleitalia.com", "sellesmp.com", "kendatire.com", "camelbak.com", "trekbikes.com", "elite-it.com", "ashima.com.tw", "superfeet.com", "brompton.com", "syncros.com", "scott-sports.com", "pro-bikegear.com", "vittoria.com", "pirelli.com", "sks-germany.com", "decathlon.in"];
const INDIA = ["bumsonthesaddle.com", "thebikeaffair.com", "cyclingboutique.in", "cobbledclimbs.com", "decathlon.in", "trekbikes.com/in/", "scott-sports.com/in/", "poshace.com"];
const host = (u) => { try { return new URL(u).hostname.replace(/^www\.|^shop\./, ""); } catch { return ""; } };
const kind = (u) => INDIA.some((d) => u.includes(d)) ? "india" : OFFICIAL.some((d) => host(u).includes(d)) ? "official" : /ebay|cyclingnews|bikerumor|\.pdf$|api\./.test(u) ? "skip" : "intl";

const ids = [...plan.filter((p) => !p.images.length).map((p) => p.masterId), ...pending.map((p) => p.masterId)];
const rows = ids.map((id) => {
  const m = input[id], r = research[id] || {}, p = plan.find((x) => x.masterId === id);
  const urls = [...new Set([r.imageSourcePage, ...(r.sources || [])].filter((u) => /^https?:\/\//.test(u || "")))];
  const by = (k) => urls.filter((u) => kind(u) === k);
  return {
    masterId: id, product: `${p?.brand || m.brand} ${p?.name || m.name}`, variant: m.variant,
    websiteStatus: results[id] ? `created, unpublished (${results[id]})` : "pending (not created: no price)",
    official: by("official"), india: by("india"), international: by("intl").slice(0, 3),
    note: urls.length ? (/same model/i.test(r.imageVariantMatch || "") ? "pages show the model; check the colour/variant" : "") : "no web page found for this product",
  };
});

const cols = ["masterId", "product", "variant", "websiteStatus", "official", "india", "international", "note"];
fs.writeFileSync(`${DIR}/no-image-product-websites.csv`, "﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => `"${String(Array.isArray(r[c]) ? r[c].join(" ") : r[c]).replace(/"/g, '""')}"`).join(","))].join("\r\n"));

const links = (a) => a.length ? a.map((u) => `[${host(u)}](${u})`).join("<br>") : "—";
const esc = (s) => String(s).replace(/\|/g, "\|");
const table = (rs) => ["| ID | Product | Official site | Indian shops | International shops |", "|---|---|---|---|---|",
  ...rs.map((r) => `| ${r.masterId} | ${esc(r.product)}${r.variant ? ` (${esc(r.variant)})` : ""}${r.note ? `<br>_${r.note}_` : ""} | ${links(r.official)} | ${links(r.india)} | ${links(r.international)} |`)].join("\n");
const created = rows.filter((r) => r.websiteStatus.startsWith("created")), pend = rows.filter((r) => !r.websiteStatus.startsWith("created"));
const md = `# Websites for products without images

Written for: ProBikers staff collecting product photos.
${rows.length} products have no image: ${created.length} already created (unpublished) and ${pend.length} pending.
Links come from the product research. Many of these sites blocked automated access, so open them in a normal browser.

**Before using any photo:** check the colour and variant matches the item in stock, and confirm you may use it. Brand and authorised-distributor images are safest; ask the brand or Indian distributor, or take your own photos.

**Indian shops worth checking for any product:** Bums on the Saddle (bumsonthesaddle.com), The Bike Affair (thebikeaffair.com), Cycling Boutique (cyclingboutique.in), Cobbled Climbs (cobbledclimbs.com), Decathlon India (decathlon.in), Trek India (trekbikes.com/in), Scott India (scott-sports.com/in).

## Created products without an image (${created.length})
${table(created)}

## Pending products (${pend.length})
${table(pend)}

Full list with all URLs: \`${DIR}/no-image-product-websites.csv\`. Regenerate: \`node scripts/build-image-source-list.mjs\`.
`;
fs.writeFileSync("docs/probikers-no-image-product-websites.md", md);
console.log(`${rows.length} products: ${created.length} created, ${pend.length} pending; with official page ${rows.filter((r) => r.official.length).length}, with Indian shop ${rows.filter((r) => r.india.length).length}, no page at all ${rows.filter((r) => !r.official.length && !r.india.length && !r.international.length).length}`);
console.log("no page:", rows.filter((r) => !r.official.length && !r.india.length && !r.international.length).map((r) => r.masterId + " " + r.product).join("; "));
