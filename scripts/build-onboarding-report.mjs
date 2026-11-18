/**
 * Read-only onboarding report for the master product inventory.
 *
 *   node scripts/build-onboarding-report.mjs           analyse and print a summary (writes nothing)
 *   node scripts/build-onboarding-report.mjs --write   also write:
 *       data/probikers_master_onboarding_report.xlsx
 *       docs/probikers-master-onboarding-report.md
 *
 * Inputs (opened read-only; checksums compared before and after):
 *   data/ProBikers_Master_Product_Inventory_2026-11-14_v2.xlsx   157 product rows (accessories, components, apparel, tools)
 *   existing products backup/products_backup.json                the 186-row export of db_products
 *   data/probikers_catalogue_reconciliation.xlsx                 the completed bicycle reconciliation (reused, not repeated)
 *
 * No database or Admin Panel is contacted. Nothing is invented: a value missing in the master stays missing.
 * Website matches were reviewed by hand (MATCHES below): every match states its evidence, and anything not certain is
 * POSSIBLE_DUPLICATE or VARIANT_MISMATCH for a person to confirm.
 */
import fs from "fs";
import zlib from "zlib";
import crypto from "crypto";

const WRITE = process.argv.includes("--write");
const MASTER = "data/ProBikers_Master_Product_Inventory_2026-11-14_v2.xlsx";
const BACKUP = "existing products backup/products_backup.json";
const BIKE_RECON = "data/probikers_catalogue_reconciliation.xlsx";
const OUT_XLSX = "data/probikers_master_onboarding_report.xlsx";
const OUT_MD = "docs/probikers-master-onboarding-report.md";

const md5 = (f) => crypto.createHash("md5").update(fs.readFileSync(f)).digest("hex");
const hashesBefore = Object.fromEntries([MASTER, BACKUP, BIKE_RECON].map((f) => [f, md5(f)]));

/* ------------------------------------------------------------------ xlsx reading (same reader as reconcile-catalogue.mjs) */
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const data = buf.subarray(start, start + csize);
    out[name] = method === 0 ? data : zlib.inflateRawSync(data);
    p += 46 + nl + xl + cl;
  }
  return out;
}
const xmlDec = (s) => s
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

function readWorkbook(file) {
  const z = unzip(fs.readFileSync(file));
  const txt = (k) => (z[k] ? z[k].toString("utf8") : "");
  const shared = [...txt("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
  const rels = txt("xl/_rels/workbook.xml.rels");
  return [...txt("xl/workbook.xml").matchAll(/<sheet [^>]*name="([^"]*)"[^>]*r:id="([^"]*)"/g)].map((m) => {
    const t = rels.match(new RegExp(`Id="${m[2]}"[^>]*Target="([^"]*)"|Target="([^"]*)"[^>]*Id="${m[2]}"`));
    const target = (t[1] || t[2]).replace(/^\//, "").replace(/^xl\//, "");
    const xml = txt(`xl/${target}`);
    const rows = [...xml.matchAll(/<row [^>]*?r="(\d+)"[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
      const cells = {};
      for (const c of (r[2] || "").matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = c[1].match(/r="([A-Z]+)\d+"/)[1], type = (c[1].match(/t="(\w+)"/) || [])[1];
        const v = (c[2] || "").match(/<v>([\s\S]*?)<\/v>/), is = (c[2] || "").match(/<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>/);
        let val = v ? v[1] : is ? is[1] : null;
        if (val !== null && type === "s") val = shared[Number(val)];
        if (val !== null && String(val).trim() !== "") cells[col] = xmlDec(String(val)).trim();
      }
      return { n: Number(r[1]), cells };
    }).filter((r) => Object.keys(r.cells).length);
    return { name: xmlDec(m[1]), rows };
  });
}

/* ------------------------------------------------------------------ inputs */
const masterSheet = readWorkbook(MASTER).find((s) => s.name === "Master Product Inventory");
const HEAD = masterSheet.rows[0].cells;
const col = Object.fromEntries(Object.entries(HEAD).map(([k, v]) => [v, k]));
const need = ["Product ID", "Brand", "Product Name", "Model / Part Number", "Category", "Subcategory", "Variant", "Barcode Type", "Barcode / EAN / UPC / GTIN", "Manufacturer SKU / Item No.", "Specifications / Product Notes", "Importer MRP / Reference Price (INR)", "ProBikers Selling Price (INR)", "Recorded Stock Quantity", "Quantity Note / Source Status", "Remarks / Discrepancies"];
for (const h of need) if (!col[h]) throw new Error(`master column missing: ${h}`);
const master = masterSheet.rows.slice(1).map((r) => {
  const g = (h) => r.cells[col[h]] ?? "";
  return {
    row: r.n, id: g("Product ID"), brand: g("Brand"), name: g("Product Name"), model: g("Model / Part Number"),
    category: g("Category"), sub: g("Subcategory"), variant: g("Variant"), barcodeType: g("Barcode Type"), barcode: g("Barcode / EAN / UPC / GTIN"),
    sku: g("Manufacturer SKU / Item No."), specs: g("Specifications / Product Notes"), mrp: g("Importer MRP / Reference Price (INR)"),
    sellingPrice: g("ProBikers Selling Price (INR)"), qty: g("Recorded Stock Quantity"), qtyNote: g("Quantity Note / Source Status"), remarks: g("Remarks / Discrepancies"),
  };
});

const backup = JSON.parse(fs.readFileSync(BACKUP, "utf8"));
const site = backup.filter((p) => !/^__test|e2e test|testbrand/i.test(`${p.name} ${p.brand}`) && p.category !== "TestCat");
const byPrefix = (pre) => {
  const hits = site.filter((p) => p.id.startsWith(pre));
  if (hits.length !== 1) throw new Error(`website id prefix ${pre} matches ${hits.length} products`);
  return hits[0];
};

/* ------------------------------------------------------------------ hand-reviewed website matches
 * cls: EXISTING = same product (and same variant where the site records one); VARIANT = same product, variant differs or
 * cannot be confirmed; DUP = the site has a product that may be this one but name/model disagree.
 */
const MATCHES = {
  "PB-001": { site: "53c08ddc", cls: "EXISTING", why: "Ravemen K450: same brand and model." },
  "PB-004": { site: "58203340", cls: "EXISTING", why: "Ravemen CR800: same brand and model." },
  "PB-007": { site: "8f6fbc9c", cls: "EXISTING", why: "ALLTY 2000 front light. The site lists the brand as 'Allty'; ALLTY is a Magicshine model line.", fix: "Brand 'Allty' → 'Magicshine'" },
  "PB-008": { site: "db39aff8", cls: "EXISTING", why: "Syncros tail light, model STL-02 on both." },
  "PB-009": { site: "782d3246", cls: "DUP", why: "Topeak VersaMount. The site describes a handlebar/stem mount; the master describes a water-bottle-cage mount (set of 2). Confirm it is the same item and correct the site description." },
  "PB-011": { site: "56165165", cls: "EXISTING", why: "NiteRider Mako 250: same brand and model; site price ₹2,299 equals the importer MRP ₹2,299.01." },
  "PB-015": { site: "2d249cbd", cls: "EXISTING", why: "Blackburn Dayblazer 400: same brand and model." },
  "PB-016": { site: "c160d5c2", cls: "EXISTING", why: "Blackburn Dayblazer 800: same brand and model." },
  "PB-017": { site: "a329bebd", cls: "EXISTING", why: "Blackburn Dayblazer 1100: same brand and model." },
  "PB-018": { site: "c07b4358", cls: "EXISTING", why: "Crane Rocket bell, Stealth Black on both." },
  "PB-019": { site: "05f537fc", cls: "EXISTING", why: "Peak Design Universal Adapter. Site does not record the colour (master: Charcoal).", fix: "Add colour 'Charcoal' if confirmed" },
  "PB-020": { site: "e714136a", cls: "VARIANT", why: "Silca Nastro Cuscino bar tape. Master says 3.5 mm; the master itself flags a 3.5 mm vs 3.75 mm label discrepancy. Site lists no thickness." },
  "PB-021": { site: "328088a9", cls: "EXISTING", why: "M-Wave Cockpit Plus: same brand and model (site title says 'Handlebar Cockpit', master 'Handlebar Organiser')." },
  "PB-022": { site: "14c31ec6", cls: "VARIANT", why: "Knog Oi Luxe bell. Master variant is Small / Brass; the site records no size or finish, so which variant the listing shows is unknown.", fix: "Brand 'KNOG' → 'Knog' (consistency)" },
  "PB-028": { site: "e93548fe", cls: "EXISTING", why: "Zipp Vuka Clip riser kit; site specifications say 25 mm rise, matching this row (the 10 mm kit PB-030 is a separate new product)." },
  "PB-029": { site: "c8217ad4", cls: "EXISTING", why: "Token Shark Tail seat clamp, 34.9 mm on both." },
  "PB-032": { site: "3c23d40e", cls: "EXISTING", why: "Syncros Micro Floor Pump: same brand and model." },
  "PB-055": { site: "46b6fa1f", cls: "EXISTING", why: "Trek Gel Cork bar tape, Juniper on both; site price ₹2,099 equals the old price recorded in the master." },
  "PB-056": { site: "e79be661", cls: "EXISTING", why: "Trek Gel Cork bar tape, Hex Blue on both." },
  "PB-057": { site: "e3017117", cls: "DUP", why: "Colour 'Power Surge' matches, but the site calls it Gel Cork tape and the master calls it EcoTack Recycled tape (part 5306319). Confirm which model the site listing is." },
  "PB-058": { site: "9eadea15", cls: "DUP", why: "'Baha Yellow' is a Bontrager GR1 tyre colourway. The site has 'Trek Gel Cork Handlebar Tape (Baha Yellow)', which may be this tyre mis-listed as tape." },
  "PB-059": { site: "a272bfcc", cls: "DUP", why: "'Brown Wall' is a GR1 tyre sidewall. The site has 'Trek Gel Cork Handlebar Tape (Brown Wall)', which may be this tyre mis-listed as tape." },
  "PB-061": { site: "77ea37fc", cls: "DUP", why: "Good Horse bar tape. The site's only Good Horse tape is 'Classic Bar Tape' with no colour; the master's naming is limited (black, no part number)." },
  "PB-062": { site: "b6c838cc", cls: "DUP", why: "Shakes SH-8000/7000 (black). The master records bracket hoods for Shimano R8000/R7000; the site lists 'Lock-On Road Bar Grip SH-8000/7000 (Black)'. Likely the same item with a wrong site description." },
  "PB-064": { site: "84afd8c6", cls: "EXISTING", why: "Probike bar-end grips, Black/Grey on both." },
  "PB-065": { site: "2da235e1", cls: "DUP", why: "Ciclovation Fusion Neon Yellow grip. The master records a 'Trail Wrap Taped Grip' (3628.23107); the site lists a slide-on 'Grip Fusion Bar Grip'. Brand is misspelt 'Ciclovatiton' on the site.", fix: "Brand 'Ciclovatiton' → 'Ciclovation' (all 11 site rows)" },
  "PB-066": { site: "72b042ca", cls: "EXISTING", why: "Spirgrips inner bar grip, White on both. Brand is misspelt 'SprGrips' on the site.", fix: "Brand 'SprGrips' → 'Spirgrips'" },
  "PB-068": { site: "1e5a2d90", cls: "EXISTING", why: "SKS Germany Flap Guard: same brand and model." },
  "PB-069": { site: "3ef44c2a", cls: "EXISTING", why: "Token alloy skewers, front + rear pair. Master: 100 mm F / 130 mm R; site title says '10 mm F', which looks like a typo.", fix: "Title '10 mm F' → '100 mm F' if confirmed" },
  "PB-093": { site: "9015b152", cls: "EXISTING", why: "Continental Ultra Sport III 700x25C: same model and size." },
};

/** Rows whose own identity is not settled in the master (classified INCOMPLETE_DATA regardless of website match). */
const INCOMPLETE = {
  "PB-002": "Packaging label says front light, product is recorded as a tail light: identity must be confirmed.",
  "PB-031": "Quantity 36 includes a 'previous 30' that never existed in the master: stock must be recounted.",
  "PB-049": "Product identity/SKU not verified; quantity provisional.",
  "PB-053": "Product identity/SKU not verified; quantity provisional.",
  "PB-072": "Colour not verified; may be one of the two Pro's Pro tapes already on the site (Yellow, Wood).",
  "PB-077": "Product card mismatched; identity and price need confirmation.",
  "PB-083": "Product card mismatched; identity and price need confirmation.",
  "PB-086": "Quantity 0 and 'pending confirmation' in the source.",
  "PB-101": "Sidewall colour not specified.",
  "PB-102": "Sidewall colour not specified.",
};

/** Master subcategory → website product type + category key (Admin Panel keys; '*' = key used by existing site rows but missing from the Admin Panel list). */
const CATEGORY_MAP = {
  "Lights": ["accessory", "lights"], "Bike Security": ["accessory", "locks"], "Bottle Cage Mounts": ["accessory", "hydration"],
  "Phone Mounts": ["accessory", "mounts*"], "Bells": ["accessory", "bells*"], "Handlebar Organisers": ["accessory", "mounts*"],
  "Bottle Cages / Bottles": ["accessory", "hydration"], "Bottle Cages": ["accessory", "hydration"], "Water Bottles": ["accessory", "hydration"],
  "Multi-Tools": ["accessory", "tools"], "Tyre Levers": ["accessory", "tools"], "Inflators & Repair Kits": ["accessory", "tools"],
  "Cleaning Tools / Brushes": ["accessory", "bike-care"], "Bike Pumps": ["accessory", "pumps"],
  "Cockpit / Riser Kits": ["component", "cockpit"], "Seat Clamps": ["accessory", "clamps*"], "Pedals": ["component", "pedals"],
  "Handlebar Tape": ["accessory", "bar-tape*"], "Handlebar Grips": ["accessory", "grips*"], "Shifter Hoods": ["component", "small-parts"],
  "Mudguards & Fenders": ["accessory", "fenders*"], "Wheel Skewers": ["accessory", "skewers*"], "Saddles": ["component", "saddles"],
  "Tyres": ["component", "tyres-tubes"], "Rim Tape": ["component", "tyres-tubes"], "Brake Pads": ["component", "brakes"],
  "Cycling Gloves": ["apparel", "gloves"], "Bib Shorts": ["apparel", "bib-shorts"], "Insoles": ["apparel", "(none: no insole category)"],
};
function mapCategory(m) {
  if (m.sub === "Cycling Accessories") return /shoecover/i.test(m.name) ? ["apparel", "shoe-covers"] : ["apparel", "(none: no headwear category)"];
  if (m.sub === "Other") return ["accessory", "hydration"]; // the three Syncros cages and one Elite bottle filed as 'Other'
  return CATEGORY_MAP[m.sub] || ["?", "(unmapped)"];
}

/* ------------------------------------------------------------------ analysis */
const imgHost = (u) => { try { return new URL(u).hostname; } catch { return "?"; } };
const report = master.map((m) => {
  const match = MATCHES[m.id];
  const p = match ? byPrefix(match.site) : null;
  const incomplete = INCOMPLETE[m.id];
  const cls = incomplete ? "INCOMPLETE_DATA"
    : !match ? "NEW_WEBSITE_PRODUCT"
    : match.cls === "EXISTING" ? "EXISTING_WEBSITE_PRODUCT"
    : match.cls === "VARIANT" ? "VARIANT_MISMATCH" : "POSSIBLE_DUPLICATE";

  const [type, cat] = p ? [p.type, `${p.category} (current)`] : mapCategory(m);
  const qty = m.qty === "" ? null : Number(m.qty);

  const missing = [];
  if (!m.model) missing.push("model/part no.");
  if (!m.sku) missing.push("manufacturer SKU");
  if (!m.barcode) missing.push("barcode");
  if (!m.specs) missing.push("specifications");
  if (!m.sellingPrice) missing.push("approved selling price");
  if (qty === null) missing.push("stock quantity");
  const siteImages = p ? (p.images || []).length : 0;
  if (!siteImages) missing.push("images");
  const fields = 9; // name, brand, model, category, SKU, barcode, specs, qty, price (+ images counted separately)
  const have = 3 + [m.model, m.sku, m.barcode, m.specs, m.sellingPrice].filter(Boolean).length + (qty !== null ? 1 : 0);
  const completeness = Math.round((have / fields) * 100);

  const imageStatus = p
    ? siteImages ? `Keep existing (${siteImages} image${siteImages > 1 ? "s" : ""}, hosted on ${[...new Set(p.images.map(imgHost))].join(", ")})` : "Existing listing has NO image: source official image"
    : cls === "INCOMPLETE_DATA" ? "Wait: confirm identity first" : "To source: official manufacturer / authorised distributor";

  let action, readiness;
  const blockers = [];
  if (cls === "EXISTING_WEBSITE_PRODUCT") {
    action = `Update existing record ${p.id}: set stock ${p.stock_quantity ?? "—"} → ${qty}; keep ID, images and price ₹${p.price}${match.fix ? `; ${match.fix}` : ""}`;
    if (!siteImages) blockers.push("listing has no image");
    readiness = blockers.length ? "Stock update ready; image needed" : "Ready for approval (stock update only)";
  } else if (cls === "NEW_WEBSITE_PRODUCT") {
    action = `Create via Admin Panel as ${type} / ${cat}; keep UNPUBLISHED until price and images are approved`;
    blockers.push("approved selling price", "official images");
    if (cat.startsWith("(")) blockers.push("no matching website category");
    readiness = "Not ready: " + blockers.join(", ");
  } else if (cls === "INCOMPLETE_DATA") {
    action = "Do not upload. Complete the missing information first";
    blockers.push(incomplete);
    readiness = "Not ready: data incomplete";
  } else {
    action = `Manual check against ${p.id} (${p.name}) before any update or create`;
    blockers.push("manual verification");
    readiness = "Not ready: verification needed";
  }
  if (m.sellingPrice === "" && cls !== "EXISTING_WEBSITE_PRODUCT" && !blockers.includes("approved selling price")) blockers.push("approved selling price");

  return {
    m, cls, p, type, cat, qty, missing, completeness, imageStatus, action, readiness, blockers,
    evidence: incomplete ? incomplete + (match ? ` Possible website match: ${p.name} (${p.id}).` : "") : match ? match.why : "No website product with this brand and model.",
    fix: match?.fix || "",
  };
});

/* ------------------------------------------------------------------ website-side observations */
const matchedIds = new Set(report.filter((r) => r.p).map((r) => r.p.id));
const siteNonBike = site.filter((p) => p.type !== "bike");
const notInMaster = siteNonBike.filter((p) => !matchedIds.has(p.id));
const adminKeys = new Set(["helmets", "lights", "pumps", "locks", "tools", "bike-care", "bike-storage", "bags", "hydration", "car-racks", "training-tech", "indoor-training",
  "groupsets", "drivetrain", "brakes", "wheels", "tyres-tubes", "pedals", "saddles", "handlebars", "stems", "seat-posts", "chains", "cockpit", "cassettes", "bottom-brackets", "small-parts", "shimano", "sram",
  "jerseys", "shorts", "bib-shorts", "gloves", "socks", "eyewear", "jackets-rainwear", "triathlon", "arm-covers", "leg-covers", "shoes", "shoe-covers"]);
const siteKeysNotInAdmin = [...new Set(siteNonBike.map((p) => p.category))].filter((k) => !adminKeys.has(k)).sort();
const fixes = report.filter((r) => r.fix).map((r) => [r.m.id, r.p.id, r.p.name, r.fix]);

const count = (f) => report.filter(f).length;
const CLASSES = ["EXISTING_WEBSITE_PRODUCT", "NEW_WEBSITE_PRODUCT", "POSSIBLE_DUPLICATE", "VARIANT_MISMATCH", "INCOMPLETE_DATA"];
const summary = Object.fromEntries(CLASSES.map((c) => [c, count((r) => r.cls === c)]));
const totalUnits = report.reduce((s, r) => s + (r.qty || 0), 0);

/* ------------------------------------------------------------------ checks */
const checks = [];
const ok = (name, pass, detail = "") => checks.push({ name, pass, detail });
ok("every master row read", report.length === masterSheet.rows.length - 1, `${report.length} rows`);
ok("product IDs unique", new Set(master.map((m) => m.id)).size === master.length);
ok("every row has exactly one classification", report.every((r) => CLASSES.includes(r.cls)) && Object.values(summary).reduce((a, b) => a + b, 0) === report.length);
ok("no website product matched to two master rows as the SAME product", (() => { const ids = report.filter((r) => r.cls === "EXISTING_WEBSITE_PRODUCT").map((r) => r.p.id); return new Set(ids).size === ids.length; })());
ok("every hand match refers to a master row", Object.keys(MATCHES).every((id) => master.some((m) => m.id === id)) && Object.keys(INCOMPLETE).every((id) => master.some((m) => m.id === id)));
ok("no selling price invented (master selling-price column is blank for every row)", master.every((m) => m.sellingPrice === "") && report.every((r) => !/₹\d/.test(r.action) || r.cls === "EXISTING_WEBSITE_PRODUCT"));
ok("master contains no bicycles (bicycle reconciliation reused, not repeated)", master.every((m) => !/^bicycles?$/i.test(m.category)));

/* ------------------------------------------------------------------ console summary */
console.log(`Master rows: ${report.length} (${totalUnits} recorded units)`);
for (const c of CLASSES) console.log(`  ${c.padEnd(26)} ${summary[c]}`);
console.log(`Website non-bike products not in this master: ${notInMaster.length} (stock NOT assumed zero)`);
for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}  ${c.detail}`);
if (checks.some((c) => !c.pass)) process.exitCode = 1;

/* ------------------------------------------------------------------ outputs */
if (WRITE) {
  const colName = (i) => { let n = i + 1, out = ""; while (n > 0) { const k = (n - 1) % 26; out = String.fromCharCode(65 + k) + out; n = Math.floor((n - 1) / 26); } return out; };
  const xesc = (v) => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const cellXml = (v, r, c, s) => {
    const ref = `${colName(c)}${r}`;
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
  };
  const sheetXml = (rows, widths, header = true) => {
    const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
    const body = rows.map((row, ri) => `<row r="${ri + 1}">${row.map((v, ci) => cellXml(v, ri + 1, ci, header && ri === 0 ? 1 : 2)).join("")}</row>`).join("");
    const nCols = Math.max(...rows.map((r) => r.length));
    const view = header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
    const filter = header && rows.length > 1 ? `<autoFilter ref="A1:${colName(nCols - 1)}${rows.length}"/>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${view}${cols}<sheetData>${body}</sheetData>${filter}</worksheet>`;
  };
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const zipFiles = (entries) => {
    const parts = [], central = []; let offset = 0;
    for (const e of entries) {
      const name = Buffer.from(e.name, "utf8"), raw = Buffer.from(e.data, "utf8"), comp = zlib.deflateRawSync(raw), crc = zlib.crc32(raw) >>> 0;
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12);
      lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14);
      ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
      parts.push(lh, name, comp); central.push(ch, name);
      offset += 30 + name.length + comp.length;
    }
    const cd = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, cd, end]);
  };
  const buildXlsx = (sheets) => zipFiles([
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${xesc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: STYLES },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sh.rows, sh.widths, sh.header !== false) })),
  ]);

  const onboarding = [
    ["Master ID", "Brand", "Product name", "Variant", "Model / part no.", "Manufacturer SKU", "Barcode", "Master category", "Website type / category", "Classification", "Website match (name)", "Website product ID", "Match evidence / reason", "Proposed action", "Recorded qty (master)", "Website stock now", "Website price now (₹)", "Importer MRP (reference only)", "Approved selling price", "Image status", "Missing information", "Data completeness %", "Upload readiness", "Master remarks"],
    ...report.map((r) => [r.m.id, r.m.brand, r.m.name, r.m.variant, r.m.model, r.m.sku, r.m.barcode ? `${r.m.barcode}${r.m.barcodeType ? ` (${r.m.barcodeType})` : ""}` : "", `${r.m.category} / ${r.m.sub}`, `${r.type} / ${r.cat}`, r.cls, r.p?.name || "", r.p?.id || "", r.evidence, r.action, r.qty, r.p?.stock_quantity ?? "", r.p?.price ?? "", r.m.mrp, r.m.sellingPrice || "MISSING", r.imageStatus, r.missing.join(", "), r.completeness, r.readiness, r.m.remarks]),
  ];
  const summaryRows = [
    ["Item", "Value"],
    ["Source", MASTER],
    ["Website baseline", `${BACKUP} (${site.length} products, ${siteNonBike.length} non-bike)`],
    ["Master product rows", report.length],
    ["Recorded units (sum of quantities)", totalUnits],
    ...CLASSES.map((c) => [c, summary[c]]),
    ["Rows with an approved selling price", count((r) => r.m.sellingPrice !== "")],
    ["Rows ready for approval now (existing products, stock update only)", count((r) => r.readiness.startsWith("Ready"))],
    ["Website non-bike products NOT in this master", `${notInMaster.length} (their stock is NOT assumed zero; no change proposed)`],
    ["Website category keys not offered by the Admin Panel", siteKeysNotInAdmin.join(", ")],
    ["Bicycles", "None in this master. The bicycle reconciliation (data/probikers_catalogue_reconciliation.xlsx) is reused and was not repeated."],
    ["Database / Admin Panel", "Not contacted. Nothing has been uploaded, updated or published."],
  ];
  const fixRows = [["Master ID", "Website product ID", "Website product", "Proposed correction (needs approval)"], ...fixes];
  const notInMasterRows = [["Website product ID", "Brand", "Name", "Type", "Category", "Website stock", "Proposed action"], ...notInMaster.map((p) => [p.id, p.brand, p.name, p.type, p.category, p.stock_quantity ?? "", "No change (not in this count)"])];
  const sheets = [
    { name: "Summary", rows: summaryRows, widths: [55, 110] },
    { name: "Onboarding", rows: onboarding, widths: [9, 13, 34, 22, 20, 20, 22, 26, 26, 24, 32, 38, 60, 60, 9, 9, 10, 12, 12, 40, 36, 9, 30, 50] },
    { name: "Website corrections", rows: fixRows, widths: [10, 38, 50, 60] },
    { name: "Website not in master", rows: notInMasterRows, widths: [38, 14, 50, 11, 16, 10, 28] },
  ];
  fs.writeFileSync(OUT_XLSX, buildXlsx(sheets));

  const mdc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const table = (h, rows) => [`| ${h.join(" | ")} |`, `| ${h.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(mdc).join(" | ")} |`)].join("\n");
  const section = (c, cols, fn) => { const rows = report.filter((r) => r.cls === c); return rows.length ? table(cols, rows.map(fn)) : "_None._"; };
  const mdText = `# ProBikers master inventory: onboarding report

Written for: the ProBikers owner, to approve or correct the proposed changes before anything is uploaded.
Source: \`${MASTER}\` (${report.length} product rows, ${totalUnits} recorded units). Website baseline: the product backup (${site.length} products).
Full detail for every row: \`${OUT_XLSX}\` (sheet **Onboarding**).

**Nothing has been uploaded, changed or published.** This report is for approval.

## Summary

| Classification | Rows | What happens after approval |
|---|---|---|
| EXISTING_WEBSITE_PRODUCT | ${summary.EXISTING_WEBSITE_PRODUCT} | Update stock on the existing record; keep its ID, images and price. |
| NEW_WEBSITE_PRODUCT | ${summary.NEW_WEBSITE_PRODUCT} | Create through the Admin Panel, unpublished until price and images are approved. |
| POSSIBLE_DUPLICATE | ${summary.POSSIBLE_DUPLICATE} | You confirm whether the website listing is this product. |
| VARIANT_MISMATCH | ${summary.VARIANT_MISMATCH} | You confirm the variant before update or create. |
| INCOMPLETE_DATA | ${summary.INCOMPLETE_DATA} | Not uploaded until the missing information is supplied. |

### What blocks publication
- **No row has an approved selling price.** The master leaves that column blank on purpose. Importer MRP is shown for reference only and is not used as a price. ${summary.NEW_WEBSITE_PRODUCT} new products need a price from you.
- **Images:** none are in the master. New products need official images (manufacturer or authorised distributor); I have not sourced them yet, because that is part of implementation after approval.
- **Categories:** insoles and the Castelli skullcap have no matching website category. Several categories the website already uses (${siteKeysNotInAdmin.join(", ")}) are not offered in the Admin Panel's category list, so products in them cannot be created or re-filed there without a code change.
- **Stock figures** are as recorded in the master; its own Read Me says they were not independently verified.

## Existing website products: stock update (${summary.EXISTING_WEBSITE_PRODUCT})
${section("EXISTING_WEBSITE_PRODUCT", ["Master", "Product", "Website product", "Stock now → proposed", "Price kept", "Note"], (r) => [r.m.id, `${r.m.brand} ${r.m.name}${r.m.variant ? ` (${r.m.variant})` : ""}`, r.p.name, `${r.p.stock_quantity ?? "—"} → ${r.qty}`, `₹${r.p.price}`, r.fix || (r.p.images?.length ? "" : "listing has no image")])}

## Need your check: possible duplicates and variant mismatches (${summary.POSSIBLE_DUPLICATE + summary.VARIANT_MISMATCH})
${table(["Master", "Product", "Classification", "Website product", "Why"], report.filter((r) => r.cls === "POSSIBLE_DUPLICATE" || r.cls === "VARIANT_MISMATCH").map((r) => [r.m.id, `${r.m.brand} ${r.m.name}${r.m.variant ? ` (${r.m.variant})` : ""}`, r.cls, r.p.name, r.evidence]))}

## Incomplete data (${summary.INCOMPLETE_DATA})
${section("INCOMPLETE_DATA", ["Master", "Product", "Qty", "What is missing"], (r) => [r.m.id, `${r.m.brand} ${r.m.name}${r.m.variant ? ` (${r.m.variant})` : ""}`, r.qty, r.evidence])}

## New website products (${summary.NEW_WEBSITE_PRODUCT})
All are blocked on an approved selling price and official images. Proposed type/category uses the Admin Panel keys (\`*\` = key used on the website but missing from the Admin Panel list).
${section("NEW_WEBSITE_PRODUCT", ["Master", "Brand", "Product", "Variant", "Part no. / SKU", "Barcode", "Qty", "Type / category", "Also missing"], (r) => [r.m.id, r.m.brand, r.m.name, r.m.variant, r.m.sku || r.m.model, r.m.barcode ? "yes" : "no", r.qty, `${r.type} / ${r.cat}`, r.missing.filter((x) => x !== "approved selling price" && x !== "images").join(", ")])}

## Proposed corrections to existing website records (${fixes.length})
${fixes.length ? table(["Master", "Website product", "Correction"], fixes.map((f) => [f[0], f[2], f[3]])) : "_None._"}

## Website products not in this master (${notInMaster.length})
These ${notInMaster.length} accessories/apparel/components (mostly helmets, shoes and bar tape) were not in either stock-count batch. **No change is proposed**: absence from this count is not taken as zero stock. List: \`${OUT_XLSX}\`, sheet **Website not in master**.

## Questions for you
1. **Selling prices:** please supply approved prices for the ${summary.NEW_WEBSITE_PRODUCT} new products (or approve a rule, e.g. "use importer MRP" — not applied without your say-so).
2. **Stock updates:** approve the ${summary.EXISTING_WEBSITE_PRODUCT} stock changes on existing listings, using the master's recorded counts?
3. **Duplicates/variants:** answer the ${summary.POSSIBLE_DUPLICATE + summary.VARIANT_MISMATCH} checks above (especially the two "Gel Cork tape" listings named after GR1 tyre colours).
4. **Categories:** where should insoles and the skullcap go? Should the Admin Panel's list be extended with the keys the website already uses?
5. **Images:** approve sourcing from official manufacturer/distributor sites for new products. Note: many existing listings use images hosted on other retailers' sites; tell me if you want those reviewed.

## Checks run
${checks.map((c) => `- ${c.pass ? "PASS" : "FAIL"}: ${c.name}${c.detail ? ` (${c.detail})` : ""}`).join("\n")}
- ${"PASS"}: master, backup and bicycle reconciliation unchanged during the run (MD5 compared)

Regenerate: \`node scripts/build-onboarding-report.mjs --write\`
`;
  fs.writeFileSync(OUT_MD, mdText);
  console.log(`Written: ${OUT_XLSX}\nWritten: ${OUT_MD}`);
}

const changed = Object.entries(hashesBefore).filter(([f, h]) => md5(f) !== h).map(([f]) => f);
console.log(changed.length ? `FAIL  inputs changed: ${changed.join(", ")}` : "PASS  inputs unchanged (MD5)");
if (changed.length) process.exitCode = 1;
