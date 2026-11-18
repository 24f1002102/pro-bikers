/**
 * Final onboarding record: what was created through the Admin Panel, with which sources, and what is still pending.
 *
 *   node scripts/build-onboarding-results.mjs
 *     → data/onboarding-research/onboarding-results.csv   (one row per master product in scope, opens in Excel)
 *     → docs/probikers-onboarding-execution-report.md
 *
 * Reads only local files (plan, results, research, onboarding report). No database access.
 */
import fs from "fs";

const DIR = "data/onboarding-research";
const plan = JSON.parse(fs.readFileSync(`${DIR}/creation-plan.json`, "utf8"));
const pending = JSON.parse(fs.readFileSync(`${DIR}/pending.json`, "utf8"));
const input = JSON.parse(fs.readFileSync(`${DIR}/input-new-products.json`, "utf8"));
const results = JSON.parse(fs.readFileSync(`${DIR}/creation-plan.results.json`, "utf8"));
const research = Object.fromEntries(fs.readdirSync(DIR).filter((f) => /^batch-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(`${DIR}/${f}`, "utf8"))).map((r) => [r.masterId, r]));
const lastResult = Object.fromEntries(results.map((r) => [r.masterId, r])); // later entries win
const planBy = Object.fromEntries(plan.map((p) => [p.masterId, p]));
const pendingBy = Object.fromEntries(pending.map((p) => [p.masterId, p]));

const rows = input.map((m) => {
  const p = planBy[m.masterId], res = lastResult[m.masterId], r = research[m.masterId] || {};
  const created = res?.status === "created";
  const status = created ? "CREATED (unpublished)" : p ? `FAILED: ${res?.error || "not run"}` : `PENDING: ${pendingBy[m.masterId]?.reason || "?"}`;
  const flags = [];
  if (r.status && r.status !== "verified") flags.push(`identity ${r.status === "not_found" ? "not found online" : "only partly verified"}`);
  if (p && !p.images.length) flags.push("no image");
  if (p && !p.mrp) flags.push("price from Indian market listing (no importer MRP)");
  return {
    masterId: m.masterId, brand: p?.brand || m.brand, name: p?.name || m.name, variant: m.variant, qty: m.qty,
    status, productId: created ? res.productId : "", verification: created ? (res.verification === "OK" ? "OK" : JSON.stringify(res.verification)) : "",
    typeCategory: p ? `${p.type}/${p.category}` : "", price: p?.price ?? "", mrp: p?.mrp || m.importerMrpINR || "",
    priceRationale: r.priceRationale || "", marketPrice: r.marketPriceINR ?? "", marketPriceSource: r.marketPriceSource || "", foreignPrice: r.foreignPrice || "",
    image: p?.images[0] || "", imageSourcePage: r.imageSourcePage || "", imageSourceType: r.imageSourceType || "", imageVariantMatch: r.imageVariantMatch || "",
    researchStatus: r.status || "", identityEvidence: r.identityEvidence || "", sources: (r.sources || []).join(" "), issues: [r.issues, ...(p?._research.notes || [])].filter(Boolean).join(" | "),
    flags: flags.join("; "),
  };
});

const cols = Object.keys(rows[0]);
const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`).join(","))].join("\r\n");
fs.writeFileSync(`${DIR}/onboarding-results.csv`, "﻿" + csv);

const created = rows.filter((r) => r.status.startsWith("CREATED"));
const failed = rows.filter((r) => r.status.startsWith("FAILED"));
const pend = rows.filter((r) => r.status.startsWith("PENDING"));
const count = (arr, f) => arr.filter(f).length;
const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const table = (h, rs) => [`| ${h.join(" | ")} |`, `| ${h.map(() => "---").join(" | ")} |`, ...rs.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");

const md = `# ProBikers: product onboarding, execution report

Written for: the ProBikers owner, to review the products created and decide what is needed before publication.
Scope: the 117 products classified NEW_WEBSITE_PRODUCT in \`docs/probikers-master-onboarding-report.md\`.
Per-product detail (IDs, prices, image and information source URLs, issues): \`${DIR}/onboarding-results.csv\`.

## Outcome

| | Products |
|---|---|
| Created through the Admin Panel, **unpublished** | **${created.length}** |
| Failed during creation | ${failed.length} |
| Pending (not created) | ${pend.length} |
| Total in scope | ${rows.length} |

Nothing was published. Not processed, as instructed: the 21 stock updates, 7 possible duplicates, 2 variant mismatches, 10 incomplete products and the other existing website products.

### Quality of the ${created.length} created products
- Identity verified online (exact part number/EAN/colour on an official or authorised page): ${count(created, (r) => r.researchStatus === "verified")}; partly verified: ${count(created, (r) => r.researchStatus === "partial")}; not found online (created from the stock-count data only): ${count(created, (r) => r.researchStatus === "not_found")}.
- With an image: ${count(created, (r) => r.image)} (only exact-variant matches whose URL loaded as an image were used); **without an image: ${count(created, (r) => !r.image)}**.
- Price = importer MRP: ${count(created, (r) => r.mrp)}; price from a current Indian market listing (no importer MRP): ${count(created, (r) => !r.mrp)}. MRP is stored as "MRP (₹)" information, never as a sale price; no product is marked on sale.
- Each created row was read back after saving and compared field by field (name, brand, type, category, price, MRP, stock, size, colour, images, specifications, unpublished): ${count(created, (r) => r.verification === "OK")} of ${created.length} matched.

## Pending (${pend.length}): no price available
The Admin Panel requires a price above ₹0. These products have no importer MRP in the master and research found no current Indian price (a foreign price is not converted into a suggested price).
${table(["Master", "Product", "Qty", "Research", "Foreign price found"], pend.map((r) => [r.masterId, `${r.brand} ${r.name}${r.variant ? ` (${r.variant})` : ""}`, r.qty, r.researchStatus || "—", r.foreignPrice || "—"]))}
${failed.length ? `\n## Failed (${failed.length})\n${table(["Master", "Product", "Reason"], failed.map((r) => [r.masterId, `${r.brand} ${r.name}`, r.status]))}\n` : ""}
## Before publishing: what needs a human check
1. **Images (${count(created, (r) => !r.image)} products have none).** Official images were often unavailable (sites blocked automated access or showed a different colour). Image usage rights were not assumed: the images used are hotlinked from the source pages listed in the CSV; confirm permission with the brand/distributor or replace them with your own photos.
2. **Identity checks found in research** (labels vs official data), for example: Reacto SP part no. 2129002103 vs official 2128002103; Kool-Stop barcode vs official UPC; Selle Italia Gravel saddle EAN listed as Grey (stock count: Black); Castelli "Brown" gloves (no official brown; nearest Clay / Deep Bordeaux); Giyo "GMC-04 L" pumps (model code not found, possibly GM-04L); Scotia tyres (brand not found online); Elite Tudor bottle barcode matches a Jayco bottle; Kenda K1160A tied to Valkyrie Pro, not Elite. Full list: CSV column "issues".
3. **Prices.** Suggested price = importer MRP where the master has one (never above MRP). ${count(created, (r) => !r.mrp)} prices come from Indian retailer listings, several read from search results because the pages refused access; confirm them. Trek cage MRPs (₹1,209–1,399) are above Trek India's online price (₹929).
4. **Quantities** are as recorded in the master stock count (not independently verified).

## Application changes made (Phase 1)
- Admin Panel product form: **Published / Unpublished** switch (default Published, so existing behaviour is unchanged); **MRP (₹, reference only)** field stored with the specifications and never creating a sale badge; new categories Bar Tape, Fenders, Grips, Mounts (accessories) and Insoles, Headwear (apparel); "Unpublished" badge in the product list. Price remains editable.
- Customer pages: product detail (\`/db-product/:id\`, \`/product/:id\`) and "Similar products" now exclude unpublished products (listings, search, brand pages, home page and sale page already did).
- Tested before creating anything: \`tests/e2e/unpublished-visibility.e2e.mjs\`, 18/18 (a published probe product is visible on every customer surface; unpublished, it is hidden on all of them including its direct URL). Unit tests 43/43. After creation, opening a created product's direct URL on the real site redirected to /shop.
- Code backup before the change: \`backups/code-before-publish-switch-2026-11-16/\`. Nothing committed or deployed.

## Limits and risks to know
- "Hidden" means hidden **in the website**. The database's public access rule still lets anyone with the site's public API key read unpublished rows directly; fixing that needs a Supabase policy change (not made).
- The admin login email/password are read from \`VITE_\` variables, which Vite builds into the public JavaScript; anyone can extract them. Recommend moving admin login to Supabase Auth.
- Existing issue found while testing (not changed): \`/product/:id\` redirects every database bike to /shop; the shop itself links to \`/db-product/:id\`, so customers are not affected.

Regenerate this report: \`node scripts/build-onboarding-results.mjs\`.
`;
fs.writeFileSync("docs/probikers-onboarding-execution-report.md", md);
console.log(`created ${created.length}, failed ${failed.length}, pending ${pend.length} of ${rows.length}`);
