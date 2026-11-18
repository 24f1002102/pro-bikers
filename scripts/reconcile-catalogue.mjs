/**
 * Read-only reconciliation of the dealer's bicycle stock workbooks against the website's bike products.
 *
 *   node scripts/reconcile-catalogue.mjs            analyse and print a summary (writes nothing)
 *   node scripts/reconcile-catalogue.mjs --write    also write the two deliverables:
 *       data/probikers_catalogue_reconciliation.xlsx
 *       docs/probikers-catalogue-reconciliation.md
 *   node scripts/reconcile-catalogue.mjs --verify   re-read the written .xlsx and check it against the analysis
 *
 * Inputs (opened read-only; their checksums are compared before and after the run):
 *   data/Bikes Stock List.xlsx
 *   Probikers Bikes Stock List.xlsx
 *   existing products backup/products_backup.json   (the 186-row export of db_products; no database access)
 *
 * No database is contacted. Internal columns (purchase cost, sold-for, sold-by, incentive, paid, selling price,
 * date sold) are never copied into the output; only the fact that a sale-record column is populated is noted.
 * No price, SKU, colour, model year, specification or image is invented: missing values are reported as missing.
 *
 * Pure Node (zlib + fs); no packages.
 */
import fs from "fs";
import path from "path";
import zlib from "zlib";
import crypto from "crypto";

const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const VERIFY = args.includes("--verify");

const WORKBOOKS = [
  { id: "data", file: "data/Bikes Stock List.xlsx", note: "placed on disk 2026-10-23 (not in Git)" },
  { id: "root", file: "Probikers Bikes Stock List.xlsx", note: "committed to Git 2026-05-30" },
];
const BACKUP = "existing products backup/products_backup.json";
const OUT_XLSX = "data/probikers_catalogue_reconciliation.xlsx";
const OUT_MD = "docs/probikers-catalogue-reconciliation.md";

const md5 = (f) => crypto.createHash("md5").update(fs.readFileSync(f)).digest("hex");
const hashesBefore = Object.fromEntries([...WORKBOOKS.map((w) => w.file), BACKUP].map((f) => [f, md5(f)]));

/* ------------------------------------------------------------------ xlsx reading (zip + XML) */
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
const xmlDec = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** Returns [{ name, rows: [{ n, cells: { A: "text", ... } }] }]; rows with no cell content are dropped. */
function readWorkbook(file) {
  const z = unzip(fs.readFileSync(file));
  const txt = (k) => (z[k] ? z[k].toString("utf8") : "");
  const shared = [...txt("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlDec([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")));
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
        if (val !== null && String(val).trim() !== "") cells[col] = xmlDec(String(val));
      }
      return { n: Number(r[1]), cells };
    }).filter((r) => Object.keys(r.cells).length);
    return { name: xmlDec(m[1]), rows };
  });
}

/* ------------------------------------------------------------------ normalisation helpers */
const lc = (s) => String(s ?? "").toLowerCase();
const alnum = (s) => lc(s).replace(/[^a-z0-9]+/g, "");
const BRAND_ALIAS = { lappier: "lapierre", willier: "wilier", gueercotti: "guerciotti", gueercoddi: "guerciotti", bottachia: "bottecchia", cannonadle: "cannondale", surley: "surly", pheonix: "phoenix", montauge: "montague", schwin: "schwinn" };
const brandKey = (raw) => { const k = alnum(raw); return BRAND_ALIAS[k] || k; };
const TYPO = { sluctura: "scultura", doamne: "domane", strattos: "stratos", super6: "supersix" };

/** Model text → { core (spaces removed), sorted (token-order independent), gen, year, embedded } */
function modelInfo(raw) {
  let s = lc(raw).replace(/\(.*?\)/g, " ").replace(/[–—]/g, " ").replace(/\s+/g, " ").trim();
  const info = { raw: String(raw ?? "").trim(), gen: null, year: null, embeddedSize: null, embeddedCode: null };
  let m = s.match(/\bgen\.?\s*(\d+)\b/);
  if (m) { info.gen = m[1]; s = s.replace(m[0], " "); }
  m = s.match(/\b(20[12]\d)\b/);
  if (m) { info.year = m[1]; s = s.replace(m[0], " "); }
  s = s.replace(/\s+/g, " ").trim();
  const e1 = s.match(/\s(4[4-9]|5\d|6[0-2])(\s+([a-z]{2}(?:-[a-z]{2})?))?$/);
  if (e1 && s.split(" ").length >= 3) { info.embeddedSize = e1[1]; info.embeddedCode = e1[3] || null; s = s.slice(0, e1.index); }
  const e2 = s.match(/\s(xs|s|m|l|xl|xxl)$/);
  if (e2 && s.split(" ").length >= 4) { info.embeddedSize = e2[1].toUpperCase(); s = s.slice(0, e2.index); }
  const tokens = s.split(/[^a-z0-9.]+/).filter(Boolean).map((t) => TYPO[t] || t).map((t) => t.replace(/\./g, ""));
  info.core = tokens.join("");
  info.sorted = [...tokens].sort().join("");
  info.tokens = tokens;
  return info;
}

const SIZE_LETTERS = /(?<![a-z0-9])(3xs|2xs|xxs|xs|s|m|l|xl|xxl|3xl)(?![a-z0-9])/g;
function sizeInfo(raw) {
  const s = lc(raw);
  return { raw: String(raw ?? "").trim(), letters: new Set(s.match(SIZE_LETTERS) || []), nums: new Set((s.match(/\d+(?:\.\d+)?/g) || []).map(Number)) };
}
function sizeRel(a, b) {
  if (a.letters.size && b.letters.size) return [...a.letters].some((x) => b.letters.has(x)) ? "equal" : "differs";
  if (a.nums.size && b.nums.size && !a.letters.size && !b.letters.size) return [...a.nums].some((x) => b.nums.has(x)) ? "equal" : "differs";
  return "unknown";
}

const BASE = ["black", "white", "red", "blue", "green", "grey", "silver", "yellow", "orange", "purple", "brown", "gold", "cream", "pink", "olive", "charcoal", "crimson", "maroon", "titanium", "bronze", "navy", "turquoise", "lime", "copper", "cement", "tan", "beige"];
const COLOUR_SYN = { gray: "grey", blk: "black", balck: "black", turqoise: "turquoise" };
function colourInfo(raw) {
  const words = lc(raw).split(/[^a-z]+/).filter(Boolean).map((w) => COLOUR_SYN[w] || w);
  return { raw: String(raw ?? "").trim(), base: new Set(words.filter((w) => BASE.includes(w))) };
}
function colourRel(a, b) {
  if (!a.base.size || !b.base.size) return "unknown";
  const inter = [...a.base].filter((x) => b.base.has(x)).length;
  if (inter === a.base.size && inter === b.base.size) return "equal";
  return inter ? "overlap" : "differs";
}
const groupsetKey = (raw) => lc(raw).replace(/\.0\b/g, "").replace(/speed/g, "").replace(/[^a-z0-9]+/g, "");

/** "MRP 6,00,000" / "224990.0" → number, only when the cell is clearly a plain amount; otherwise null. */
function parsePrice(raw) {
  if (raw == null) return null;
  const t = String(raw).replace(/mrp/gi, "").replace(/[,\s₹]/g, "").replace(/^rs\.?/i, "");
  return /^\d+(\.\d+)?$/.test(t) && Number(t) > 0 ? Number(t) : null;
}

/* ------------------------------------------------------------------ website bikes (from the backup) */
const backup = JSON.parse(fs.readFileSync(BACKUP, "utf8"));
const DB_PARSE = {
  "Trek FX 3 Gen 4 (Lunar Silver)": { brand: "Trek", model: "FX 3 Gen 4", colour: "Lunar Silver" },
  "Trek Marlin 4 Gen 3 (Purple Flip/Black Fade)": { brand: "Trek", model: "Marlin 4 Gen 3", colour: "Purple Flip/Black Fade" },
  "Marin Sky Trail 27.5 Red/Charcoal": { brand: "Marin", model: "Sky Trail 27.5", colour: "Red/Charcoal" },
  "Merida Reacto 4000 (Mineral Gold)": { brand: "Merida", model: "Reacto 4000", colour: "Mineral Gold" },
  "Merida Scultura 4000 (Heritage Red/Grey)": { brand: "Merida", model: "Scultura 4000", colour: "Heritage Red/Grey" },
  "Trek Dual Sport 3 Gen 5 (Pennyflake)": { brand: "Trek", model: "Dual Sport 3 Gen 5", colour: "Pennyflake" },
  "Argon 18 SUM": { brand: "Argon 18", model: "SUM", colour: "Red Gloss" },
  "Cannondale SuperSix EVO 3 (Black)": { brand: "Cannondale", model: "SuperSix EVO 3", colour: "Black" },
  "Marin Rift Zone 1 2023 (Orange/Blue)": { brand: "Marin", model: "Rift Zone 1 2023", colour: "Orange/Blue" },
  "Wilier GTR Team Ultegra Disc (Red/Grey)": { brand: "Wilier", model: "GTR Team Ultegra Disc", colour: "Red/Grey" },
  "Trek Marlin 4 Gen 3": { brand: "Trek", model: "Marlin 4 Gen 3", colour: "Matte red" },
  "Trek Emonda SL 5 (Solid Charcoal)": { brand: "Trek", model: "Emonda SL 5", colour: "Solid Charcoal" },
  "Trek Emonda ALR 5 (Prismatic/Black Prismatic Fade)": { brand: "Trek", model: "Emonda ALR 5", colour: "Prismatic/Black Prismatic Fade" },
  "Trek Madone SL 6 Gen 8 (Gloss Fury Red/Matte Deep Smoke)": { brand: "Trek", model: "Madone SL 6 Gen 8", colour: "Gloss Fury Red/Matte Deep Smoke" },
  "Cannondale Synapse Carbon 5 (Phoenix Yellow)": { brand: "Cannondale", model: "Synapse Carbon 5", colour: "Phoenix Yellow" },
  "Polygon Path 3 2026 - Green": { brand: "Polygon", model: "Path 3 2026", colour: "Green" },
  "Trek Speed Concept SLR 7 (Emerald Iris/Trek Black)": { brand: "Trek", model: "Speed Concept SLR 7", colour: "Emerald Iris/Trek Black" },
  "Trek Domane AL 2 Gen 4 (Fury Red)": { brand: "Trek", model: "Domane AL 2 Gen 4", colour: "Fury Red" },
  "Cannondale CAAD Optimo 4 (Electric Blue)": { brand: "Cannondale", model: "CAAD Optimo 4", colour: "Electric Blue" },
  "Trek Domane AL 5 Gen 4 (Litchen Green)": { brand: "Trek", model: "Domane AL 5 Gen 4", colour: "Litchen Green" },
  "Trek Marlin 5 Gen 3 (Fury Red)": { brand: "Trek", model: "Marlin 5 Gen 3", colour: "Fury Red" },
  "Avanti Giro F2 - Blue": { brand: "Avanti", model: "Giro F2", colour: "Blue" },
};
const isTestProduct = (r) => /^__test|e2e test|testbrand/i.test(`${r.name} ${r.brand}`) || r.category === "TestCat";
const siteBikes = backup.filter((r) => r.type === "bike").map((r) => {
  const parsed = DB_PARSE[r.name.trim()];
  const test = isTestProduct(r);
  if (!parsed && !test) throw new Error(`No parse entry for website bike: ${r.name}`);
  const mi = parsed ? modelInfo(parsed.model) : null;
  return {
    id: r.id, name: r.name.trim(), brandField: r.brand, brand: parsed?.brand ?? r.brand, brandKey: brandKey(parsed?.brand ?? r.brand),
    modelText: parsed?.model ?? "", model: mi, colourText: parsed?.colour ?? "", colour: colourInfo(parsed?.colour ?? ""), size: sizeInfo(r.size), sizeText: r.size ?? "",
    price: r.price, qty: r.stock_quantity, status: r.stock_status, active: r.is_active, category: r.category, test,
    groupset: r.specifications?.Groupset || "",
  };
});

/* ------------------------------------------------------------------ dealer records */
const SHEET_KIND = (name) => { const n = lc(name); return /used|pre-owned/.test(n) ? "Pre-owned" : /clearance/.test(n) ? "Clearance" : /road/.test(n) ? "Road" : /hybrid/.test(n) ? "Hybrid" : /mtb|mountain/.test(n) ? "MTB" : /kid/.test(n) ? "Kids" : "Other"; };
const SALE_COL = /sold for|sold by|selling price|date sold|^paid$|incentive/i;
const COST_COL = /bought for/i;

const internalValues = new Set(); // internal cell values: used ONLY by the leak test in --write; never written to any output
const records = [];   // dealer bike records
const excluded = [];  // rows that are not bike records
const sheetInventory = [];

for (const wb of WORKBOOKS) {
  const sheets = readWorkbook(wb.file);
  for (const sheet of sheets) {
    const hdr = sheet.rows[0].cells;
    const colOf = (re) => Object.entries(hdr).find(([, h]) => re.test(h.trim()))?.[0];
    const C = { ref: "A", brand: "B", model: colOf(/bike model/i) || "C", size: colOf(/^size/i) || "D", status: colOf(/^status/i) || "E", colour: colOf(/colou?r/i) || "F", groupset: colOf(/group ?set/i) || "G", price: colOf(/^(mrp price|price)$/i) };
    const saleCols = Object.entries(hdr).filter(([, h]) => SALE_COL.test(h.trim())).map(([c]) => c);
    const costCols = Object.entries(hdr).filter(([, h]) => COST_COL.test(h.trim())).map(([c]) => c);
    const known = new Set(Object.keys(hdr));
    let section = null, prevN = 1, inv = { workbook: wb.file, sheet: sheet.name, contentRows: sheet.rows.length - 1, records: 0, excluded: 0, headerRow: 1, saleCols: saleCols.map((c) => hdr[c].trim()), costCols: costCols.map((c) => hdr[c].trim()), priceColumn: C.price ? hdr[C.price].trim() : "(none)" };
    for (const r of sheet.rows.slice(1)) {
      const gap = r.n - prevN - 1; prevN = r.n;
      const cell = (c) => (c && r.cells[c] != null ? String(r.cells[c]).trim() : "");
      const brandRaw = cell(C.brand), modelRaw = cell(C.model), refRaw = cell(C.ref);
      const onlyA = Object.keys(r.cells).every((c) => c === "A");
      if (section && section.kind === "location" && gap >= 2) section = null;
      if (!brandRaw) {
        let reason = "Stray value with no brand/model (not a bike record)";
        if (onlyA && /^(hybrid|road|mtb|in box|andha showroom)$/i.test(refRaw)) {
          reason = `Section label "${refRaw}" (applies to the rows below it)`;
          section = { label: refRaw, kind: /andha/i.test(refRaw) ? "location" : /^in box$/i.test(refRaw) ? "status" : "category" };
        }
        excluded.push({ workbook: wb.file, sheet: sheet.name, row: r.n, reason, content: Object.entries(r.cells).map(([c, v]) => `${c}=${v}`).join(" | ").slice(0, 120) });
        inv.excluded++;
        continue;
      }
      if (/^(type|brand)$/i.test(brandRaw)) {
        excluded.push({ workbook: wb.file, sheet: sheet.name, row: r.n, reason: "Repeated header row inside the sheet (empty template block)", content: Object.entries(r.cells).map(([c, v]) => `${c}=${v}`).join(" | ").slice(0, 120) });
        inv.excluded++;
        continue;
      }
      const priceRaw = cell(C.price);
      const unlabelled = Object.keys(r.cells).filter((c) => !known.has(c)); // column letters only: an unlabelled value could be internal, so it is never copied
      const salePopulated = saleCols.filter((c) => cell(c)).map((c) => hdr[c].trim());
      [...saleCols, ...costCols].forEach((c) => cell(c) && internalValues.add(cell(c)));
      const refIsCode = /\d/.test(refRaw) && refRaw.length >= 5 && !/\s/.test(refRaw);
      const rec = {
        recId: records.length + 1, workbook: wb.file, wbId: wb.id, sheet: sheet.name, kind: SHEET_KIND(sheet.name), row: r.n,
        section: section && (section.kind !== "location" || gap < 2) ? section.label : "",
        dealerRef: refIsCode ? refRaw : "", refNote: !refIsCode && refRaw ? refRaw : "",
        brandRaw, modelRaw, sizeRaw: cell(C.size), statusRaw: cell(C.status), colourRaw: cell(C.colour), groupsetRaw: cell(C.groupset),
        priceRaw, price: parsePrice(priceRaw), unlabelled, salePopulated, hasCostColumn: costCols.some((c) => cell(c)),
        brandKey: brandKey(brandRaw), model: modelInfo(modelRaw), size: sizeInfo(cell(C.size)), colour: colourInfo(cell(C.colour)),
      };
      records.push(rec); inv.records++;
    }
    sheetInventory.push(inv);
  }
}

/* status → availability class */
function availability(rec) {
  const s = lc(rec.statusRaw).replace(/\s+/g, " ").trim();
  const flags = [];
  let cls, label;
  if (s === "in stock" || s === "available") { cls = "stated"; label = "In stock / available (dealer-stated)"; }
  else if (s === "sold" || s === "sold out") { cls = "sold"; label = "Sold"; }
  else if (s === "in box") { cls = "unclear"; label = "IN BOX (meaning unconfirmed)"; }
  else if (s === "advance booked") { cls = "unclear"; label = "Advance booked (reserved?)"; }
  else if (s === "sparingly used bike") { cls = "unclear"; label = "Sparingly used bike (condition, not availability)"; }
  else if (s === "yet to service") { cls = "unclear"; label = "Yet to service (not ready?)"; }
  else if (!s) { cls = "unclear"; label = "No status given"; }
  else { cls = "unclear"; label = `Unrecognised status "${rec.statusRaw}"`; }
  if (cls === "stated") {
    if (rec.kind === "Clearance") {
      if (rec.salePopulated.length) flags.push(`Clearance sheet has a populated ${rec.salePopulated.join("/")} cell (clearance offer vs completed sale is unclear)`);
    } else if (rec.salePopulated.length) {
      cls = "unclear"; label += " — conflicting";
      flags.push(`Status says available but sale-record column(s) are populated (${rec.salePopulated.join(", ")}); values not copied`);
    }
    if (/booked/i.test(rec.priceRaw)) { cls = "unclear"; flags.push(`Price column says "${rec.priceRaw}" (reserved?)`); }
  }
  return { cls, label, flags };
}

/* ------------------------------------------------------------------ duplicates (within and between workbooks) */
const dupKeyOf = (r) => [r.brandKey, r.model.sorted, r.model.gen || "", r.model.year || "", [...r.size.letters].sort().join("") + [...r.size.nums].join(","), [...r.colour.base].sort().join("") || alnum(r.colourRaw), groupsetKey(r.groupsetRaw)].join("|");
records.forEach((r) => { r.avail = availability(r); r.hasIdentity = !!(r.brandRaw && r.model.core); r.dupKey = r.hasIdentity ? dupKeyOf(r) : null; });
const dupGroups = new Map();
for (const r of records) if (r.dupKey) (dupGroups.get(r.dupKey) || dupGroups.set(r.dupKey, []).get(r.dupKey)).push(r);
for (const g of dupGroups.values()) {
  g.forEach((r, i) => { r.dupFirst = i === 0; r.dupOf = i === 0 ? null : g[0]; });
}
const dupGroupList = [...dupGroups.values()].filter((g) => g.length > 1);

/* ------------------------------------------------------------------ matching against the website bikes */
function compare(rec, p) {
  if (p.test || rec.brandKey !== p.brandKey) return null;
  const a = rec.model, b = p.model;
  const lenOK = Math.min(a.core.length, b.core.length) >= 4;
  const trailNum = (s) => s.match(/(\d+)$/)?.[1] || "";
  const base = (s) => s.replace(/\d+$/, "");
  let modelRel = "none";
  if (a.core === b.core || a.sorted === b.sorted) modelRel = "exact";
  else if (base(a.core) === base(b.core) && trailNum(a.core) && trailNum(b.core) && trailNum(a.core) !== trailNum(b.core)) modelRel = "conflict";
  else if (lenOK && (b.core.startsWith(a.core) || b.core.includes(a.core) || a.core.includes(b.core)) && a.core.length >= 4) modelRel = "partial";
  if (modelRel === "none" || modelRel === "conflict") return null;
  const gen = a.gen && b.gen ? (a.gen === b.gen ? "equal" : "differs") : a.gen ? "site-missing" : b.gen ? "dealer-missing" : "none";
  const year = a.year && b.year ? (a.year === b.year ? "equal" : "differs") : "none";
  if (gen === "differs" || year === "differs") return null;
  const size = sizeRel(rec.size, p.size), colour = colourRel(rec.colour, p.colour);
  const siteHasGenYear = !!(b.gen || b.year);
  const dealerStatesIt = (!b.gen || gen === "equal") && (!b.year || year === "equal");
  let level, confidence;
  if (modelRel === "exact") {
    if (size === "equal" && colour === "equal" && (!siteHasGenYear || dealerStatesIt)) { level = "confirmed"; confidence = "High"; }
    // This site lists each colour as its own product, so a *known* colour difference means a different listing.
    // A link also needs one positive corroboration beyond the model name (colour agrees, or size agrees when
    // the colour cannot be compared); otherwise it is only "same model, different/unknown variant".
    else if (colour === "equal" || colour === "overlap" || (size === "equal" && colour === "unknown")) { level = "probable"; confidence = colour === "equal" && size !== "differs" ? "Medium" : "Low"; }
    else { level = "same-model-variant"; confidence = "Low"; }
  } else {
    const positive = colour === "equal" || colour === "overlap" || (size === "equal" && colour !== "differs");
    if (!positive) return null;
    level = "probable"; confidence = "Low";
  }
  const ev = [`brand ${p.brand} ✓`, modelRel === "exact" ? `model "${rec.model.raw}" = "${p.modelText}" ✓` : `model "${rec.model.raw}" is only part of / near "${p.modelText}" (partial)`];
  ev.push(gen === "dealer-missing" ? `site name says Gen ${b.gen}; dealer row gives no generation` : gen === "equal" ? `generation Gen ${a.gen} ✓` : "");
  if (b.year) ev.push(year === "equal" ? `year ${b.year} ✓` : `site name says ${b.year}; dealer row gives no year`);
  ev.push(size === "equal" ? `size ${rec.sizeRaw || "—"} ≈ site "${p.sizeText}" ✓` : size === "differs" ? `size differs: dealer ${rec.sizeRaw} vs site "${p.sizeText}"` : `size not comparable: dealer "${rec.sizeRaw || "blank"}" vs site "${p.sizeText || "blank"}"`);
  ev.push(colour === "equal" ? `colour "${rec.colourRaw}" ≈ site "${p.colourText}" ✓` : colour === "overlap" ? `colour partly overlaps: "${rec.colourRaw}" vs "${p.colourText}"` : colour === "differs" ? `colour differs: "${rec.colourRaw}" vs "${p.colourText}"` : `colour not comparable: dealer "${rec.colourRaw || "blank"}" vs site "${p.colourText || "blank"}"`);
  ev.push("no product code on either side");
  const score = { confirmed: 4, probable: 2, "same-model-variant": 1 }[level] + (modelRel === "exact" ? 1 : 0) + (size === "equal" ? 0.5 : 0) + (colour === "equal" ? 0.5 : colour === "overlap" ? 0.25 : 0);
  return { p, level, confidence, modelRel, size, colour, gen, year, evidence: ev.filter(Boolean).join("; "), score };
}
for (const r of records) {
  r.candidates = r.hasIdentity ? siteBikes.map((p) => compare(r, p)).filter(Boolean).sort((x, y) => y.score - x.score) : [];
  r.best = r.candidates[0] || null;
}

/* ------------------------------------------------------------------ classification */
const CL = {
  CONFIRMED: "Confirmed existing product match",
  PROBABLE: "Probable match requiring review",
  NEW: "Potential new website product",
  DUP: "Possible duplicate",
  UNMATCHED_SITE: "Existing website product not matched to the supplied stock",
  UNCLEAR: "Availability or status unclear",
  MISSING: "Missing information prevents publication",
  SOLD: "Sold - not available (no listing action)",
};
for (const r of records) {
  const blockers = [];
  if (!r.brandRaw) blockers.push("brand");
  if (!r.model.core) blockers.push("model");
  if (r.price == null) blockers.push(r.priceRaw && !/booked/i.test(r.priceRaw) ? `price (cell holds "${r.priceRaw}", not an amount)` : "price");
  if (!r.sizeRaw) blockers.push("size");
  if (!r.colourRaw) blockers.push("colour");
  else if (/^\d+(\.\d+)?$/.test(r.colourRaw)) blockers.push(`colour (cell holds the number ${r.colourRaw})`);
  blockers.push("model year (never stated)", "manufacturer code / SKU (not supplied)", "images (none supplied)");
  r.missing = blockers;
  const flags = [...r.avail.flags];
  if (r.unlabelled.length) flags.push(`Unlabelled cell(s) in column ${r.unlabelled.join(", ")} (value not copied: meaning unknown, could be internal; not used as a price)`);
  if (r.section) flags.push(`Listed under section "${r.section}"`);
  if (r.refNote) flags.push(`Reference cell says "${r.refNote}"`);
  if (r.kind === "Pre-owned") flags.push("Pre-owned/used bike (condition and photos needed; the sheet also holds purchase/sale columns, not copied)");
  if (r.model.embeddedSize || r.model.embeddedCode) flags.push(`Model text contains an embedded size/colour code (${[r.model.embeddedSize, r.model.embeddedCode].filter(Boolean).join(" ")})`);
  if (/^\d+(\.\d+)?$/.test(r.colourRaw)) flags.push("Colour column holds a number (possible quantity)");
  if (r.dupOf) flags.push(`Same brand/model/size/colour/groupset as ${r.dupOf.workbook} › ${r.dupOf.sheet.trim()} row ${r.dupOf.row}`);
  r.flags = flags;

  if (!r.hasIdentity) { r.classification = CL.MISSING; r.next = "Dealer to supply the missing brand/model before this row can be matched or listed."; }
  else if (r.dupOf) { r.classification = CL.DUP; r.next = `Ask the dealer whether this is a second physical unit or a repeat entry of ${r.dupOf.workbook} › ${r.dupOf.sheet.trim()} row ${r.dupOf.row}. Do not count it as a separate product until confirmed.`; }
  else if (r.best && (r.best.level === "confirmed" || r.best.level === "probable")) {
    r.classification = r.best.level === "confirmed" ? CL.CONFIRMED : CL.PROBABLE;
    r.next = r.best.level === "confirmed" ? `Compare quantity, size and price with website product "${r.best.p.name}"; update only after owner approval.` : `Owner to confirm whether this row is the same product as "${r.best.p.name}" (or a different size/colour of it).`;
  } else if (r.avail.cls === "sold") { r.classification = CL.SOLD; r.next = "Sold stock: no website action; use only for history."; }
  else if (r.avail.cls === "unclear") { r.classification = CL.UNCLEAR; r.next = `Ask the dealer what "${r.statusRaw || "(blank)"}" means and whether the bike can be sold online before listing.`; }
  else { r.classification = CL.NEW; r.next = "If the dealer confirms it is for online sale: obtain price, colour name, model year and authorised images, then create a draft listing after the import rules are agreed."; }
  if (r.best && r.best.level === "same-model-variant" && r.classification === CL.NEW) r.next += ` Note: same model as website product "${r.best.p.name}" in a different size and colour.`;
}

/* website-side results */
for (const p of siteBikes) {
  p.links = records.filter((r) => r.best && r.best.p === p && (r.best.level === "confirmed" || r.best.level === "probable"));
  p.variantRows = records.filter((r) => r.best && r.best.p === p && r.best.level === "same-model-variant");
  if (p.test) { p.classification = "Test record (not a real product)"; p.next = "Owner to review: appears to be a test product visible to customers; consider removal after owner approval."; }
  else if (p.links.length) { p.classification = "Probably linked to dealer rows (not confirmed)"; p.next = "Review the linked dealer rows with the dealer; confirm size, colour and quantity before any stock, price or listing change."; }
  else {
    p.classification = CL.UNMATCHED_SITE;
    p.next = p.qty === 0 || p.status === "Out of Stock" ? "Listed as out of stock and absent from the dealer lists: owner to confirm whether it is discontinued, a special order, or should stay listed." : "Listed as in stock but absent from the dealer lists: owner to confirm current availability.";
    if (p.variantRows.length) p.next += ` The dealer lists the same model in other size/colour combinations (${p.variantRows.length} row${p.variantRows.length === 1 ? "" : "s"}), none matching this listing.`;
  }
}

/* ------------------------------------------------------------------ product candidates (brand + model + colour) */
const candKey = (r) => [r.brandKey, r.model.sorted, r.model.gen || "", [...r.colour.base].sort().join("") || alnum(r.colourRaw)].join("|");
const candMap = new Map();
for (const r of records) {
  if (!r.hasIdentity) continue;
  const k = candKey(r);
  if (!candMap.has(k)) candMap.set(k, { key: k, brand: r.brandRaw, model: r.modelRaw, colour: r.colourRaw, rows: [] });
  candMap.get(k).rows.push(r);
}
const candidates = [...candMap.values()];
for (const c of candidates) {
  c.live = c.rows.filter((r) => r.avail.cls !== "sold");
  c.sizes = [...new Set(c.rows.map((r) => r.sizeRaw).filter(Boolean))];
  c.priced = c.rows.some((r) => r.price != null);
  c.matched = [...new Set(c.rows.filter((r) => r.best && ["confirmed", "probable"].includes(r.best.level)).map((r) => r.best.p.name))];
}

/* ------------------------------------------------------------------ summary numbers */
const count = (arr, f) => arr.filter(f).length;
const byClass = Object.fromEntries(Object.values(CL).filter((v) => v !== CL.UNMATCHED_SITE).map((v) => [v, count(records, (r) => r.classification === v)]));
const summary = {
  workbooks: WORKBOOKS.map((w) => ({ file: w.file, sheets: sheetInventory.filter((s) => s.workbook === w.file).length, contentRows: sheetInventory.filter((s) => s.workbook === w.file).reduce((a, s) => a + s.contentRows, 0), records: count(records, (r) => r.workbook === w.file), excluded: count(excluded, (e) => e.workbook === w.file) })),
  totalContentRows: sheetInventory.reduce((a, s) => a + s.contentRows, 0),
  totalRecords: records.length, totalExcluded: excluded.length,
  byClass,
  uniqueCandidates: candidates.length,
  uniqueCandidatesWithStockedRow: count(candidates, (c) => c.live.length),
  uniqueCandidatesNotMatched: count(candidates, (c) => c.live.length && !c.matched.length),
  dupGroups: dupGroupList.length, rowsFlaggedDuplicate: count(records, (r) => r.dupOf),
  crossWorkbookDupGroups: count(dupGroupList, (g) => new Set(g.map((r) => r.wbId)).size > 1),
  statusConflictDupGroups: count(dupGroupList, (g) => new Set(g.map((r) => r.avail.cls)).size > 1),
  availability: { stated: count(records, (r) => r.avail.cls === "stated"), sold: count(records, (r) => r.avail.cls === "sold"), unclear: count(records, (r) => r.avail.cls === "unclear") },
  missingPrice: count(records, (r) => r.price == null), withPrice: count(records, (r) => r.price != null),
  missingModel: count(records, (r) => !r.model.core), missingSize: count(records, (r) => !r.sizeRaw), missingColour: count(records, (r) => !r.colourRaw),
  dealerRefCodes: count(records, (r) => r.dealerRef),
  siteBikes: siteBikes.length, siteTest: count(siteBikes, (p) => p.test), siteMatched: count(siteBikes, (p) => p.links.length), siteUnmatched: count(siteBikes, (p) => p.classification === CL.UNMATCHED_SITE),
  nonBikeWebsiteProducts: backup.filter((r) => r.type !== "bike").length, websiteProducts: backup.length,
};


/* ================================================================== OUTPUT STAGE */
const TODAY = new Date().toISOString().slice(0, 10);
const shortRef = (r) => `${r.wbId === "data" ? "data/" : "root/"}${r.sheet.trim()} #${r.row}`;
const wbShort = (file) => (file.startsWith("data/") ? "data/Bikes Stock List.xlsx" : file);

/* extra statistics used by the report */
const statusCounts = {};
records.forEach((r) => { const k = r.avail.label.replace(/ — conflicting/, ""); statusCounts[k] = (statusCounts[k] || 0) + 1; });
const refGroups = new Map();
records.filter((r) => r.dealerRef).forEach((r) => (refGroups.get(r.dealerRef) || refGroups.set(r.dealerRef, []).get(r.dealerRef)).push(r));
const refConflicts = [...refGroups.entries()].filter(([, rs]) => new Set(rs.map((r) => r.dupKey)).size > 1);
const stats = {
  inBox: count(records, (r) => /in box/i.test(r.statusRaw)),
  advanceBooked: count(records, (r) => /advance booked/i.test(r.statusRaw)),
  sparingly: count(records, (r) => /sparingly/i.test(r.statusRaw)),
  yetToService: count(records, (r) => /yet to service/i.test(r.statusRaw)),
  noStatus: count(records, (r) => !r.statusRaw),
  conflictingStatus: count(records, (r) => r.avail.flags.some((f) => /sale-record/.test(f))),
  clearanceNote: count(records, (r) => /clearance/i.test(r.refNote) || r.kind === "Clearance"),
  andha: count(records, (r) => /andha/i.test(r.section) || /andha/i.test(r.refNote)),
  preOwned: count(records, (r) => r.kind === "Pre-owned"),
  numericColour: count(records, (r) => /^\d+(\.\d+)?$/.test(r.colourRaw)),
  unlabelled: count(records, (r) => r.unlabelled.length),
  embedded: count(records, (r) => r.model.embeddedSize || r.model.embeddedCode),
  unclearOrConflict: count(records, (r) => r.avail.cls === "unclear"),
  newWithPrice: count(records, (r) => r.classification === CL.NEW && r.price != null),
  newMissingPrice: count(records, (r) => r.classification === CL.NEW && r.price == null),
  probableConf: Object.fromEntries(["High", "Medium", "Low"].map((c) => [c, count(records, (r) => r.classification === CL.PROBABLE && r.best.confidence === c)])),
  sameModelVariantRows: count(records, (r) => r.best && r.best.level === "same-model-variant"),
  refConflicts,
};
const dupsByWb = (g) => new Set(g.map((r) => r.wbId)).size > 1;

/* ------------------------------------------------------------------ xlsx writing */
const colName = (i) => { let n = i + 1, out = ""; while (n > 0) { const m = (n - 1) % 26; out = String.fromCharCode(65 + m) + out; n = Math.floor((n - 1) / 26); } return out; };
const xesc = (v) => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cellXml = (v, r, c, style) => {
  const ref = `${colName(c)}${r}`;
  if (v === null || v === undefined || v === "") return style ? `<c r="${ref}" s="${style}"/>` : "";
  if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xesc(String(v).slice(0, 32000))}</t></is></c>`;
};
/** rows: array of arrays; the first row is the header when opts.header. Styles: 1 header, 2 wrapped, 3 bold, 4 title. */
function sheetXml(rows, opts = {}) {
  const widths = opts.widths || [];
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const nCols = Math.max(...rows.map((r) => r.length));
  const body = rows.map((row, ri) => {
    const style = (ci) => (opts.styleFn ? opts.styleFn(ri, ci, row[ci]) : opts.header && ri === 0 ? 1 : 2);
    return `<row r="${ri + 1}">${row.map((v, ci) => cellXml(v, ri + 1, ci, style(ci))).join("")}</row>`;
  }).join("");
  const view = opts.header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
  const filter = opts.header && rows.length > 1 ? `<autoFilter ref="A1:${colName(nCols - 1)}${rows.length}"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${view}${cols}<sheetData>${body}</sheetData>${filter}</worksheet>`;
}
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function zipFiles(entries) {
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
}
function buildXlsx(sheets) {
  const entries = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sh, i) => `<sheet name="${xesc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: STYLES },
    ...sheets.map((sh, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(sh.rows, sh.opts) })),
  ];
  return zipFiles(entries);
}
/** Crude well-formedness check: every tag is closed in order. */
function wellFormed(xml) {
  const stack = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)([^>]*?)(\/?)>/g)) {
    if (m[1]) { if (stack.pop() !== m[2]) return false; } else if (!m[4]) stack.push(m[2]);
  }
  return stack.length === 0;
}

/* ------------------------------------------------------------------ questions for the owner / dealer */
const exampleRefs = (arr, n = 3) => arr.slice(0, n).map(shortRef).join("; ");
const QUESTIONS = [
  ["Source of truth", "Which workbook is the current stock list: `data/Bikes Stock List.xlsx` or `Probikers Bikes Stock List.xlsx`? Should the other be retired?", `${summary.crossWorkbookDupGroups} duplicate groups appear in both files and ${summary.statusConflictDupGroups} of them disagree on status (e.g. in stock in one, sold in the other).`, "All"],
  ["Row meaning", "Does each spreadsheet row represent exactly one physical bike? There is no quantity column.", `Identical rows exist (${summary.rowsFlaggedDuplicate} rows share brand/model/size/colour/groupset with an earlier row). The colour column holds a bare number on ${stats.numericColour} rows (quantity?).`, exampleRefs(records.filter((r) => /^\d+(\.\d+)?$/.test(r.colourRaw)))],
  ["Status words", "What do these statuses mean for the shop: IN BOX, Advance booked, Sparingly Used bike, Yet to service, and a blank status? Which may be sold online?", `IN BOX ${stats.inBox} rows, Advance booked ${stats.advanceBooked}, Sparingly used ${stats.sparingly}, Yet to service ${stats.yetToService}, blank ${stats.noStatus}.`, "Availability or status unclear"],
  ["Status conflicts", "Rows marked In stock/Available also have sale-record columns filled. Are they sold?", `${stats.conflictingStatus} rows. Values were not copied.`, exampleRefs(records.filter((r) => r.avail.flags.some((f) => /sale-record/.test(f))))],
  ["Prices", `Which price may the shop show? ${summary.missingPrice} of ${summary.totalRecords} rows have no price; ${summary.withPrice} have one (MRP/Price column). Who supplies the rest?`, "Prices are never invented. The Clearance sheet also has a 'Selling price' column and some sheets have an unlabelled number: are those clearance offers, completed sales, or something else?", "All"],
  ["Clearance", "Are rows flagged 'Clearance' to be sold online, and at what price?", `${stats.clearanceNote} rows are on or flagged for the Clearance list.`, "Clearance sheet; refs in Road Bike"],
  ["Item IDs / SKUs", "What is the authoritative item ID or SKU? Which column holds it?", `Only ${summary.dealerRefCodes} rows carry a code-like reference, and the reference column is headed Item ID, SKU, "\\", "t" or "Column 1". The website has no SKU field.`, exampleRefs(records.filter((r) => r.dealerRef), 5)],
  ["Repeated reference", stats.refConflicts.length ? `Reference ${stats.refConflicts.map(([k]) => k).join(", ")} appears on more than one row for different bikes. Which is right?` : "Do any references repeat?", stats.refConflicts.map(([k, rs]) => `${k}: ${rs.map((r) => `${shortRef(r)} = ${r.brandRaw} ${r.modelRaw} ${r.sizeRaw} ${r.colourRaw}`).join(" vs ")}`).join(" | ") || "none found", "Cannondale Synapse"],
  ["Colours and model years", "Please confirm official colour names and model years/generations. The sheets give plain colours (some misspelt) and never a model year.", "Example: 'Cream' on the Synapse Carbon 4 row: is it Cannondale's 'Chalk'? Website names use manufacturer colours (e.g. 'Lunar Silver').", "All"],
  ["Variants", "Keep one website listing per model + colour with sizes combined (the current convention), or one per size?", `${candidates.length} model/colour candidates come from ${records.length} rows.`, "Product candidates sheet"],
  ["Brand field", "For distributor-supplied brands, should the website `brand` be the maker (Cannondale) or the distributor (Ensign Sports IGL)?", "Existing products are inconsistent (7 of 24 bikes use the distributor).", "Website bikes sheet"],
  ["Second location", "Are the 'Andha Showroom' rows in a different location? Can they be sold online?", `${stats.andha} rows.`, exampleRefs(records.filter((r) => /andha/i.test(r.section) || /andha/i.test(r.refNote)))],
  ["Pre-owned bikes", "Will used/pre-owned bikes be sold online? If so, who supplies condition notes, photos and prices?", `${stats.preOwned} rows come from the Used/Pre-owned sheets, which also hold purchase and sale columns that were deliberately not copied.`, "Pre-owned sheets"],
  ["Website products not in the lists", "What should happen to website bikes that appear in neither workbook (and the two test products)?", `${summary.siteUnmatched} real products unmatched, ${summary.siteTest} test products.`, "Website bikes sheet"],
  ["Images and rights", "Where will authorised photos come from for new listings?", "No image or image URL exists in either workbook.", "All new candidates"],
  ["Rows with no identity", "Please supply the missing models.", `${summary.missingModel} rows have no model (some also lack size/colour).`, exampleRefs(records.filter((r) => !r.model.core), 5)],
];

/* ------------------------------------------------------------------ workbook content */
const sortedRecords = [...records].sort((a, b) => WORKBOOKS.findIndex((w) => w.id === a.wbId) - WORKBOOKS.findIndex((w) => w.id === b.wbId) || sheetInventory.findIndex((s) => s.workbook === a.workbook && s.sheet === a.sheet) - sheetInventory.findIndex((s) => s.workbook === b.workbook && s.sheet === b.sheet) || a.row - b.row);
const RECORD_HEADERS = ["#", "Source workbook", "Worksheet", "Source row", "Section / location label", "Dealer reference (code-like)", "Reference-cell note", "Sheet type", "Brand (as written)", "Model (as written)", "Size", "Colour", "Groupset", "Dealer status", "Availability reading", "Dealer list price text (MRP/Price column only)", "Price as number", "Classification", "Best website match", "Website product ID", "Match level", "Confidence", "Matching evidence", "Other candidate products", "Possible duplicate of", "Missing / unconfirmed fields", "Flags", "Recommended next action"];
const recordRows = sortedRecords.map((r, i) => [
  i + 1, wbShort(r.workbook), r.sheet, r.row, r.section, r.dealerRef, r.refNote, r.kind, r.brandRaw, r.modelRaw, r.sizeRaw, r.colourRaw, r.groupsetRaw, r.statusRaw, r.avail.label, r.priceRaw, r.price ?? "",
  r.classification, r.best ? r.best.p.name : "", r.best ? r.best.p.id : "",
  r.best ? { confirmed: "Confirmed", probable: "Probable", "same-model-variant": "Same model, different/unconfirmed variant (not a match)" }[r.best.level] : "", r.best ? r.best.confidence : "",
  r.best ? r.best.evidence : "", r.candidates.slice(1).map((c) => `${c.p.name} (${c.level})`).join("; "),
  r.dupOf ? `${wbShort(r.dupOf.workbook)} › ${r.dupOf.sheet.trim()} row ${r.dupOf.row}` : "",
  r.missing.join("; "), r.flags.join(" | "), r.next,
]);
const SITE_HEADERS = ["#", "Website product ID", "Product name", "Brand field", "Size", "Website price (₹)", "Stock qty", "Stock status", "Active", "Result", "Linked dealer rows (confirmed / probable)", "Same model in dealer lists, different size or colour (not linked)", "Recommended next action"];
const siteRows = siteBikes.map((p, i) => [i + 1, p.id, p.name, p.brandField, p.sizeText, p.price, p.qty, p.status, p.active ? "yes" : "no", p.classification, p.links.map(shortRef).join("; "), p.variantRows.map((r) => `${shortRef(r)} (${r.sizeRaw || "?"}, ${r.colourRaw || "?"}, ${r.statusRaw || "?"})`).join("; "), p.next]);
const DUP_HEADERS = ["Group #", "Role", "Source workbook", "Worksheet", "Source row", "Brand", "Model", "Size", "Colour", "Groupset", "Dealer status", "Group spans both workbooks", "Statuses disagree within group", "Note"];
const dupRows = dupGroupList.flatMap((g, gi) => g.map((r, i) => [gi + 1, i === 0 ? "First occurrence (kept)" : "Possible duplicate", wbShort(r.workbook), r.sheet, r.row, r.brandRaw, r.modelRaw, r.sizeRaw, r.colourRaw, r.groupsetRaw, r.statusRaw, dupsByWb(g) ? "yes" : "no", new Set(g.map((x) => x.avail.cls)).size > 1 ? "yes" : "no", i === 0 ? "Order: data workbook first, then root workbook; within a workbook by sheet and row. Which row is newer is unconfirmed." : "May be a second physical unit or a repeat entry: owner to confirm."]));
const CAND_HEADERS = ["#", "Brand", "Model", "Colour", "Dealer rows", "Rows not marked sold", "Sizes seen", "Statuses seen", "Source rows", "Any price supplied", "Linked website product(s) (probable)", "Status of candidate"];
const candRows = candidates.map((c, i) => [i + 1, c.brand, c.model, c.colour, c.rows.length, c.live.length, c.sizes.join(", "), [...new Set(c.rows.map((r) => r.statusRaw || "(blank)"))].join(", "), c.rows.map(shortRef).join("; "), c.priced ? "yes" : "no", c.matched.join("; "), !c.live.length ? "All rows sold" : c.matched.length ? "Possibly already on the website: review" : "Not on the website (by this analysis)"]);
const EXC_HEADERS = ["Source workbook", "Worksheet", "Source row", "Why it is not a bike record", "Content (non-internal cells)"];
const excRows = excluded.map((e) => [wbShort(e.workbook), e.sheet, e.row, e.reason, e.content]);
const Q_HEADERS = ["#", "Topic", "Question to answer before any import", "Evidence / why it matters", "Examples / where"];
const qRows = QUESTIONS.map((q, i) => [i + 1, ...q]);

const summaryRows = [
  ["ProBikers catalogue reconciliation (read-only)", ""],
  [`Generated ${TODAY}. Nothing was imported, written to Supabase or published. See the report docs/probikers-catalogue-reconciliation.md.`, ""],
  ["", ""],
  ["Sources", ""],
  ...WORKBOOKS.map((w, i) => [w.file, `${summary.workbooks[i].sheets} worksheets · ${summary.workbooks[i].contentRows} content rows · ${summary.workbooks[i].records} bike records · ${summary.workbooks[i].excluded} non-record rows (${w.note})`]),
  [BACKUP, `${summary.websiteProducts} website products of which ${summary.siteBikes} are bikes (${summary.siteTest} test products); the other ${summary.nonBikeWebsiteProducts} are out of scope`],
  ["", ""],
  ["Totals", ""],
  ["Content rows in both workbooks", summary.totalContentRows],
  ["Bike records analysed", summary.totalRecords],
  ["Non-record rows (labels, repeated headers, stray values)", summary.totalExcluded],
  ["Unique product candidates (brand + model + colour)", summary.uniqueCandidates],
  ["…of which with at least one row not marked sold", summary.uniqueCandidatesWithStockedRow],
  ["…of which not linked to any website product", summary.uniqueCandidatesNotMatched],
  ["", ""],
  ["Classification of dealer records (each record has exactly one)", "Records"],
  ...Object.entries(summary.byClass).map(([k, v]) => [k, v]),
  ["Total", summary.totalRecords],
  ["", ""],
  ["Website bikes (24)", "Count"],
  ["Linked to at least one dealer row (probable)", summary.siteMatched],
  [CL.UNMATCHED_SITE, summary.siteUnmatched],
  ["Test records", summary.siteTest],
  ["", ""],
  ["Other counts", "Records"],
  ["Possible duplicates: groups / rows flagged", `${summary.dupGroups} groups / ${summary.rowsFlaggedDuplicate} rows (${summary.crossWorkbookDupGroups} groups span both workbooks; ${summary.statusConflictDupGroups} disagree on status)`],
  ["Records with no price", summary.missingPrice],
  ["Records with a price", summary.withPrice],
  ["Availability reading unclear (any classification)", summary.availability.unclear],
  ["Availability reading sold", summary.availability.sold],
  ["Records with a code-like dealer reference", summary.dealerRefCodes],
  ["", ""],
  ["How to read the classification", ""],
  [CL.CONFIRMED, "Brand, model, size and colour all agree with one website product, and generation/year do not conflict. No product codes exist, so this needs all four. None qualified."],
  [CL.PROBABLE, "Brand and model agree and colour agrees (or size agrees when colour cannot be compared), but something is unconfirmed. A known colour difference is never a match (the site lists each colour separately)."],
  [CL.DUP, "Same brand, model, size, colour and groupset as an earlier row (in either workbook). Could be a repeat entry or a second unit. The match columns still show the underlying result."],
  [CL.SOLD, "Dealer status is Sold/Sold out and nothing links it to a website product. Added because sold rows are not publishing candidates."],
  [CL.UNCLEAR, "Status is IN BOX, Advance booked, Sparingly used, Yet to service, blank, or contradicts sale-record columns."],
  [CL.MISSING, "No model (or brand), so the row cannot be matched or listed."],
  [CL.NEW, "Not on the website by this analysis and stated as in stock/available. Missing price, year, code and images are listed per row; none can be published as is."],
  [CL.UNMATCHED_SITE + " (Website bikes sheet)", "A website bike with no dealer row linked to it."],
  ["", ""],
  ["Business-data protection", "Purchase cost, sold-for, sold-by (salesperson), incentive, paid, selling-price and date-sold columns were never copied. Only the fact that a sale-record column is populated is noted."],
  ["Not invented", "No price, SKU, colour, model year, specification, quantity or image URL was added. Missing values are listed per row."],
];
const methodRows = [
  ["Topic", "Detail"],
  ["Matching evidence", "Brand (spelling variants normalised), exact model (case, spacing and listed typos normalised; embedded size/colour codes such as 'DOMANE AL 2 52 BK-CH' stripped), generation/year, size, colour. The website has no product code or SKU and the dealer rows have almost none, so codes could not be used."],
  ["Model rules", "Exact = same model after normalisation. Partial = one model name contains the other (e.g. 'Optimo' vs 'CAAD Optimo 4'); needs colour or size agreement. Different trailing model numbers (Synapse Carbon 4 vs 5) never match."],
  ["Size", "Letter sizes compared as sets (M/L covers M and L). Numeric sizes compared as numbers. A letter size is never converted to centimetres, so S vs 51cm is 'not comparable'."],
  ["Colour", "Compared by base colour words only (gray = grey; Blk/Balck = black). Manufacturer names (Mineral Gold) are reduced to their base colour. Crimson, maroon and red are different words and are not treated as the same."],
  ["Precedence", "1 non-record rows are excluded · 2 no model/brand → Missing information · 3 repeats an earlier row → Possible duplicate · 4 linked to a website product → Confirmed/Probable · 5 sold → Sold · 6 unclear status → Availability unclear · 7 otherwise Potential new product."],
  ["Duplicate order", "data workbook first, then the root workbook (the data file was placed on disk later; the root file was committed to Git on 2026-05-30). This ordering is an assumption."],
  ["Columns used", "Reference/ID (column A), brand ('Type'/'BRAND'), Bike Model, Size, Status, Colour, Group Set, and the MRP/Price column."],
  ["Columns never copied", "Bought for, Sold for, SOLD BY / Sold by, Incentive / Incentive price, PAID, Selling Price / Selling price, Date Sold. For the Clearance sheet the 'Selling price' meaning is unclear and is flagged for the owner."],
  ["Website data", "existing products backup/products_backup.json (the 24 type='bike' rows). Brand and model were read from the product names (the brand field sometimes holds a distributor)."],
  ["Row numbers", "Source row = the row number shown in Excel in the original workbook."],
  ["Limitations", "No database or dashboard access; the backup reflects what the public key could read. Matching is evidence-based but not proof. Sheet names keep their trailing spaces."],
];

function buildSheets() {
  return [
    { name: "Summary", rows: summaryRows, opts: { widths: [62, 100], styleFn: (ri, ci, v) => (ri === 0 ? 4 : ci === 0 && v && (summaryRows[ri][1] === "" || summaryRows[ri][1] === "Records" || summaryRows[ri][1] === "Count") && ri > 1 ? 3 : 2) } },
    { name: "Dealer records", rows: [RECORD_HEADERS, ...recordRows], opts: { header: true, widths: [5, 26, 20, 8, 14, 18, 16, 11, 16, 22, 9, 16, 16, 14, 24, 16, 11, 34, 38, 38, 22, 11, 70, 40, 28, 46, 60, 60] } },
    { name: "Website bikes", rows: [SITE_HEADERS, ...siteRows], opts: { header: true, widths: [5, 38, 44, 22, 12, 12, 8, 14, 7, 36, 60, 70, 60] } },
    { name: "Possible duplicates", rows: [DUP_HEADERS, ...dupRows], opts: { header: true, widths: [8, 22, 26, 20, 8, 14, 22, 9, 16, 16, 14, 12, 12, 50] } },
    { name: "Product candidates", rows: [CAND_HEADERS, ...candRows], opts: { header: true, widths: [5, 16, 24, 18, 8, 10, 22, 22, 60, 10, 40, 34] } },
    { name: "Excluded rows", rows: [EXC_HEADERS, ...excRows], opts: { header: true, widths: [26, 22, 9, 52, 50] } },
    { name: "Questions", rows: [Q_HEADERS, ...qRows], opts: { header: true, widths: [5, 22, 70, 70, 50] } },
    { name: "Method", rows: methodRows, opts: { header: true, widths: [22, 130] } },
  ];
}

/* ------------------------------------------------------------------ verification of the written workbook */
function verifyXlsx(file) {
  const checks = [];
  const ok = (name, pass, detail = "") => { checks.push({ name, pass, detail }); return pass; };
  const buf = fs.readFileSync(file), z = unzip(buf);
  const parts = Object.keys(z);
  ok("zip opens and contains the required parts", ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/styles.xml"].every((p) => parts.includes(p)), `${parts.length} parts`);
  ok("every XML part is well-formed", parts.every((p) => wellFormed(z[p].toString("utf8"))));
  const back = readWorkbook(file);
  const expected = buildSheets();
  ok("sheet names and order", JSON.stringify(back.map((s) => s.name)) === JSON.stringify(expected.map((s) => s.name)), back.map((s) => s.name).join(" | "));
  for (const sh of expected) {
    const b = back.find((x) => x.name === sh.name);
    const nonEmptyRows = sh.rows.filter((r) => r.some((v) => v !== "" && v != null)).length;
    ok(`"${sh.name}": row count`, b && b.rows.length === nonEmptyRows, `${b ? b.rows.length : "missing"} read back vs ${nonEmptyRows} written`);
  }
  const dr = back.find((x) => x.name === "Dealer records");
  const clsCol = colName(RECORD_HEADERS.indexOf("Classification"));
  const tally = {};
  dr.rows.slice(1).forEach((r) => { const c = r.cells[clsCol]; tally[c] = (tally[c] || 0) + 1; });
  ok("classification counts read back equal the analysis", Object.entries(summary.byClass).every(([k, v]) => (tally[k] || 0) === v) && Object.values(tally).reduce((a, b) => a + b, 0) === summary.totalRecords, JSON.stringify(tally));
  const rowCol = colName(RECORD_HEADERS.indexOf("Source row")), wbCol = colName(RECORD_HEADERS.indexOf("Source workbook")), shCol = colName(RECORD_HEADERS.indexOf("Worksheet"));
  const seen = new Set(dr.rows.slice(1).map((r) => `${r.cells[wbCol]}|${r.cells[shCol]}|${r.cells[rowCol]}`));
  ok("every dealer record appears once (workbook + worksheet + row unique)", seen.size === records.length, `${seen.size} unique of ${records.length}`);
  // every record's source row exists in the original workbook with the same brand text
  const originals = Object.fromEntries(WORKBOOKS.map((wb) => [wbShort(wb.file), Object.fromEntries(readWorkbook(wb.file).map((s) => [s.name, Object.fromEntries(s.rows.map((r) => [r.n, r.cells]))]))]));
  const brandCol = colName(RECORD_HEADERS.indexOf("Brand (as written)"));
  const bad = dr.rows.slice(1).filter((r) => { const orig = originals[r.cells[wbCol]]?.[r.cells[shCol]]?.[r.cells[rowCol]]; return !orig || String(orig.B || "").trim() !== (r.cells[brandCol] || ""); });
  ok("source row numbers point at the same brand in the original workbooks", bad.length === 0, `${bad.length} mismatches`);
  const wbs = back.find((x) => x.name === "Website bikes");
  ok("website bikes: all 24 present with their database IDs", wbs.rows.length - 1 === siteBikes.length && siteBikes.every((p) => wbs.rows.some((r) => Object.values(r.cells).includes(p.id))), `${wbs.rows.length - 1} rows`);
  // price provenance: every price cell must equal the MRP/Price cell of its own source row
  const priceColOf = Object.fromEntries(sheetInventory.map((si) => [si.workbook + "|" + si.sheet, si.priceColumn]));
  const hdrOf = Object.fromEntries(WORKBOOKS.flatMap((wb) => readWorkbook(wb.file).map((sh) => [wb.file + "|" + sh.name, sh.rows[0].cells])));
  const priceTextCol = colName(RECORD_HEADERS.indexOf("Dealer list price text (MRP/Price column only)")), priceNumCol = colName(RECORD_HEADERS.indexOf("Price as number"));
  const wbFileOf = (short) => WORKBOOKS.find((w) => wbShort(w.file) === short).file;
  const badPrice = dr.rows.slice(1).filter((r) => {
    const key = wbFileOf(r.cells[wbCol]) + "|" + r.cells[shCol];
    const pc = Object.entries(hdrOf[key]).find(([, h]) => h.trim() === priceColOf[key])?.[0];
    const orig = pc ? String(originals[r.cells[wbCol]][r.cells[shCol]][r.cells[rowCol]]?.[pc] ?? "").trim() : "";
    return (r.cells[priceTextCol] || "") !== orig;
  });
  ok("every price cell equals the MRP/Price cell of its own source row (no other column used)", badPrice.length === 0, `${badPrice.length} mismatches`);
  // leak test: no internal value may appear in any cell other than the price columns (which are checked above)
  const priceCols = new Set([priceTextCol, priceNumCol]);
  const cellsToScan = back.flatMap((sh) => sh.rows.flatMap((r) => Object.entries(r.cells).filter(([c]) => !(sh.name === "Dealer records" && priceCols.has(c))).map(([, v]) => String(v))));
  const lowerAll = cellsToScan.map((t) => t.toLowerCase());
  const leaks = [...internalValues].filter((v) => {
    const t = String(v).trim().toLowerCase();
    if (/^[d,.]+$/.test(t)) { const n = parseFloat(t.replace(/,/g, "")); return n >= 1000 && cellsToScan.some((x) => x.trim() === String(v).trim() || x.trim() === String(n) || x.includes(String(v).trim())); }
    if (t.length < 3) return false;
    return lowerAll.some((x) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[]\]/g, "\$&")}([^a-z0-9]|$)`).test(x));
  });
  ok("no internal cost / sale / salesperson / incentive value appears in the output (outside the verified price columns)", leaks.length === 0, leaks.length ? `${leaks.length} value(s) collide: ${leaks.slice(0, 8).join(", ")}` : `${internalValues.size} internal values checked (numbers ≥ 1000 and all text)`);
  return checks;
}

/* ------------------------------------------------------------------ markdown report */
const md = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const mdTable = (headers, rows) => [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(md).join(" | ")} |`)].join("\n");
function buildMarkdown(checks) {
  const L = [];
  const probable = sortedRecords.filter((r) => r.classification === CL.PROBABLE);
  L.push("# ProBikers — Catalogue Reconciliation (read-only)", "");
  L.push(`| | |\n|---|---|\n| **Date** | ${TODAY} |\n| **Scope** | Dealer bicycle stock (two workbooks) compared with the ${summary.siteBikes} bike products on the website |\n| **Nothing changed** | No import, no Supabase access or write, no product created, edited, deleted or published. The website, the backup and both workbooks are untouched (checksums verified, section 9). |\n| **Companion file** | \`${OUT_XLSX}\` — every record with its match, evidence and next action (8 sheets) |\n| **Reproduce** | \`node scripts/reconcile-catalogue.mjs --write\` (pure Node, read-only on the inputs) |`, "");
  L.push("## 1. Summary", "");
  L.push(`- **Source rows:** ${summary.totalContentRows} content rows across ${sheetInventory.length} worksheets in two workbooks → **${summary.totalRecords} bike records** (+ ${summary.totalExcluded} non-record rows: section labels, repeated header rows, stray values).`);
  L.push(`- **Unique product candidates** (brand + model + colour): **${summary.uniqueCandidates}**, of which ${summary.uniqueCandidatesWithStockedRow} have at least one row not marked sold, and ${summary.uniqueCandidatesNotMatched} of those are not linked to any website product.`);
  L.push(`- **Confirmed matches: ${summary.byClass[CL.CONFIRMED]}.** Nothing qualified: the website has no product codes, and no dealer row agreed with a website product on brand, model, size *and* colour at once. This is a finding, not a gap in the method.`);
  L.push(`- **Probable matches needing review: ${summary.byClass[CL.PROBABLE]}** records, linked to ${summary.siteMatched} website products (${stats.probableConf.High} High, ${stats.probableConf.Medium} Medium, ${stats.probableConf.Low} Low confidence).`);
  L.push(`- **Potential new website products: ${summary.byClass[CL.NEW]}** records (${stats.newMissingPrice} have no price; ${stats.newWithPrice} have one).`);
  L.push(`- **Possible duplicates: ${summary.rowsFlaggedDuplicate}** records in ${summary.dupGroups} groups; ${summary.crossWorkbookDupGroups} groups span both workbooks and ${summary.statusConflictDupGroups} of those disagree on availability.`);
  L.push(`- **Missing price:** ${summary.missingPrice} of ${summary.totalRecords} records. **Unclear or conflicting availability:** ${summary.availability.unclear} records. **No model (cannot be listed):** ${summary.missingModel}. **Sold:** ${summary.availability.sold} records.`);
  L.push(`- **Website bikes needing owner review: ${summary.siteUnmatched + summary.siteTest}** of ${summary.siteBikes} (${summary.siteUnmatched} real products absent from the dealer lists, ${summary.siteTest} test products).`);
  L.push(`- **Nothing is ready to import.** Every candidate lacks at least a price, model year, manufacturer code and an authorised image; the answers in section 8 come first.`, "");

  L.push("## 2. Sources inspected", "");
  L.push(mdTable(["Workbook", "Worksheet (exact name)", "Price column", "Content rows", "Bike records", "Non-record rows"], sheetInventory.map((s) => [wbShort(s.workbook), `"${s.sheet}"`, s.priceColumn, s.contentRows, s.records, s.excluded])));
  L.push("", "Column layouts (row 1 of each sheet) are consistent apart from the first column, whose header is `Item ID`, `SKU`, `\\`, `t` or `Column 1`, and which is blank for almost every row. Worksheet names keep their trailing spaces.", "");
  L.push(`- The two files are different documents (different sheets, different dates), not copies: \`data/Bikes Stock List.xlsx\` was placed on disk on 2026-10-23 and is not in Git; \`Probikers Bikes Stock List.xlsx\` was committed on 2026-05-30. Which is newer in business terms is unconfirmed. Fingerprints are in section 9.`);
  L.push(`- Website products: ${summary.websiteProducts} in the backup; ${summary.siteBikes} are bikes (${summary.siteTest} are test products). The other ${summary.nonBikeWebsiteProducts} (accessories, apparel, components) are outside this comparison because the workbooks contain only bicycles.`, "");

  L.push("## 3. Method and definitions", "");
  L.push("Each dealer record was compared with each website bike on: brand, exact model (typos and embedded size/colour codes normalised), generation/year, size and colour. No manufacturer code exists on the website and almost none in the workbooks, so codes could not decide a match. The full rules are in the workbook's *Method* sheet.", "");
  L.push(mdTable(["Classification", "Meaning"], [
    [CL.CONFIRMED, "Brand, model, size and colour all agree with one website product; no generation/year conflict."],
    [CL.PROBABLE, "Brand and model agree and colour agrees (or size agrees where colour cannot be compared), but something is unconfirmed. A known colour difference is never a match, because the site lists each colour as its own product."],
    [CL.NEW, "Not on the website by this analysis and stated as in stock/available. Still needs the missing information below."],
    [CL.DUP, "Same brand, model, size, colour and groupset as an earlier row. May be a repeat entry or a second unit; not counted as a separate product until confirmed."],
    [CL.UNCLEAR, "Status is IN BOX, Advance booked, Sparingly used, Yet to service, blank, or contradicts sale-record columns."],
    [CL.MISSING, "No model (or brand): cannot be matched or listed."],
    [CL.SOLD + " *(added)*", "Sold / Sold out with no website link. Added to the requested set because sold stock is not a publishing candidate."],
    [CL.UNMATCHED_SITE, "Applies to website bikes (section 5): no dealer row is linked to them."],
  ]));
  L.push("", "A record gets exactly one classification, by this order: non-record rows are excluded → no model/brand → repeats an earlier row → linked to a website product → sold → unclear status → potential new product. Missing price, colour, year, code and images are shown as separate columns, so a record can be both, for example, a potential new product *and* missing its price. The match columns are filled for duplicates too.", "");
  L.push("**Assumptions to confirm:** one row = one physical bike (there is no quantity column); the `data/` workbook is read first when ordering duplicates; the dealer's plain colour words correspond to the base colour of the website's manufacturer colour names.", "");

  L.push("## 4. Results", "");
  L.push(mdTable(["Classification", "Records", "`data/` workbook", "root workbook"], Object.entries(summary.byClass).map(([k, v]) => [k, v, count(records, (r) => r.classification === k && r.wbId === "data"), count(records, (r) => r.classification === k && r.wbId === "root")]).concat([["**Total**", summary.totalRecords, count(records, (r) => r.wbId === "data"), count(records, (r) => r.wbId === "root")]])));
  L.push("", "### 4.1 Probable matches requiring review", "");
  L.push("None is certain. In every case something differs or cannot be compared (usually size, since the site often records a frame size in cm). The list is complete; the full evidence for every record is in the workbook.", "");
  L.push(mdTable(["Dealer row", "Dealer bike", "Status", "Website product", "Conf.", "What is not confirmed"], probable.map((r) => [shortRef(r), `${r.brandRaw} ${r.modelRaw} · ${r.sizeRaw || "no size"} · ${r.colourRaw || "no colour"}`, r.statusRaw || "—", `${r.best.p.name} (${r.best.p.id.slice(0, 8)}…)`, r.best.confidence, r.best.evidence.split("; ").filter((e) => !/✓$/.test(e) && !/no product code/.test(e)).join("; ")])));
  L.push("", "### 4.2 Same model, different variant (not matches)", "");
  L.push(`${stats.sameModelVariantRows} dealer rows are the same model as a website product but a different colour, or a variant that cannot be corroborated. They are *not* linked, and (unless sold, duplicate or unclear) are classed as potential new products. Example: the dealer lists Trek FX3 in Grey/Maroon (S, L, XL) while the website has the FX 3 in Lunar Silver (M). The workbook's *Website bikes* sheet lists them per product.`, "");
  L.push("### 4.3 Possible duplicates", "");
  L.push(`${summary.dupGroups} groups (${summary.rowsFlaggedDuplicate} later rows). ${summary.crossWorkbookDupGroups} span both workbooks, which suggests the two files overlap heavily rather than describing different stock. ${summary.statusConflictDupGroups} groups disagree on availability, for example one workbook says In stock and the other says Sold. Full list: *Possible duplicates* sheet. The groups that disagree on status:`, "");
  const confl = dupGroupList.filter((g) => new Set(g.map((r) => r.avail.cls)).size > 1);
  L.push(mdTable(["Bike", "Rows (status)"], confl.map((g) => [`${g[0].brandRaw} ${g[0].modelRaw} · ${g[0].sizeRaw || "—"} · ${g[0].colourRaw || "—"}`, g.map((r) => `${shortRef(r)} (${r.statusRaw || "blank"})`).join("; ")])));
  L.push("", "### 4.4 Availability and status", "");
  L.push(mdTable(["Reading", "Records"], Object.entries(statusCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v])));
  L.push("", `A dealer row is **not** proof that a bike can be sold online. Specifically: IN BOX (${stats.inBox}), Advance booked (${stats.advanceBooked}), Sparingly used (${stats.sparingly}), Yet to service (${stats.yetToService}) and blank (${stats.noStatus}) are unclear; ${stats.conflictingStatus} rows say In stock/Available while a sale-record column is also filled (values not copied); ${stats.numericColour} rows hold a number where the colour should be (possibly a quantity).`, "");
  L.push("### 4.5 Missing information", "");
  L.push(mdTable(["Missing", "Records"], [["Price", summary.missingPrice], ["Model (cannot be listed)", summary.missingModel], ["Size", summary.missingSize], ["Colour", summary.missingColour], ["Model year", `all ${summary.totalRecords} (never stated)`], ["Manufacturer code / SKU", `${summary.totalRecords - summary.dealerRefCodes} (only ${summary.dealerRefCodes} rows carry a code-like reference)`], ["Images", `all ${summary.totalRecords} (none supplied)`]]));
  L.push("", `Only ${summary.withPrice} records carry a price (MRP/Price column), written in different styles (\`224990.0\`, \`MRP 6,00,000\`); it was read only where the cell is clearly an amount. The Clearance sheet also has a "Selling price" column, and one hybrid-sheet row has an unlabelled number; their meaning is unconfirmed and they are not used as prices.`, "");
  L.push("### 4.6 Repeated dealer reference", "");
  L.push(stats.refConflicts.length ? stats.refConflicts.map(([k, rs]) => `Reference **${k}** is on ${rs.length} rows for different bikes: ${rs.map((r) => `${shortRef(r)} = ${r.brandRaw} ${r.modelRaw}, size ${r.sizeRaw}, ${r.colourRaw}`).join("; ")}. A dealer reference cannot be used as a unique key until the dealer explains this. (The earlier prototype for KB30833 used the \`data/\` row: Synapse Carbon 4, M, Cream.)`).join("\n\n") : "No reference is repeated across different bikes.", "");

  L.push("## 5. Existing website bikes", "");
  L.push(mdTable(["Website product", "ID", "Size", "Price ₹", "Qty / status", "Result", "Dealer rows"], siteBikes.map((p) => [p.name, p.id, p.sizeText || "—", p.price, `${p.qty} / ${p.status}`, p.classification, p.links.length ? p.links.map(shortRef).join("; ") : p.variantRows.length ? `none linked; ${p.variantRows.length} same-model row(s) in other variants` : "—"])));
  L.push("", "**Needing owner review** (also in the workbook, with a suggested action each):", "");
  L.push(siteBikes.filter((p) => p.classification === CL.UNMATCHED_SITE || p.test).map((p) => `- **${p.name}** — ${p.next}`).join("\n"), "");
  L.push("The linked products above are linked only *probably*; none has been confirmed, so no stock, price or listing should change on this basis.", "");

  L.push("## 6. Potential new products", "");
  L.push(`${summary.byClass[CL.NEW]} records (${candidates.filter((c) => c.live.length && !c.matched.length).length} model/colour candidates when grouped) are not on the website by this analysis. They are listed with sizes, statuses and source rows in the workbook's *Product candidates* sheet. None can be published yet: ${stats.newMissingPrice} have no price, and all lack a model year, a manufacturer code and an authorised image. Brand spellings in the sheets (e.g. Lappier/Lapierre, Willier/Wilier, Gueercoddi/Guerciotti) were normalised only for matching; the raw spelling is kept in the workbook.`, "");

  L.push("## 7. Business-data protection", "");
  L.push("The Used Bike, Pre-owned, Road Bike, Kids and Clearance sheets contain internal columns (purchase cost, sold-for, salesperson, incentive, paid, selling price, date sold). **None of their values appears in the workbook or this report**; the workbook only notes that a sale-record column is populated where that contradicts an 'available' status. The verification (section 9) checks every internal value against the whole output. Pre-owned and used bikes are flagged because their sheets are mostly internal sale records.", "");

  L.push("## 8. Questions that must be answered before any import", "");
  L.push(mdTable(["#", "Topic", "Question", "Evidence"], QUESTIONS.map((q, i) => [i + 1, q[0], q[1], q[2]])));
  L.push("", "## 9. Verification performed", "");
  L.push(mdTable(["Check", "Result", "Detail"], checks.map((c) => [c.name, c.pass ? "pass" : "FAIL", c.detail])));
  L.push("", mdTable(["Original file", "MD5 before", "MD5 after", "Unchanged"], Object.entries(hashesBefore).map(([file, h]) => [file, h, md5(file), md5(file) === h ? "yes" : "NO"])));
  L.push("", "## 10. Limitations", "");
  L.push([
    "No database, dashboard or live site was accessed. The website side is the public-key backup of 2026-10-27; rows hidden from that key would be missing. Live database permissions were not verified.",
    "Matching is evidence-based, not proof: with no product codes, even the strongest links need a person to confirm. Colour comparison uses base colour words only, and size comparison cannot translate S/M/L to centimetres.",
    "Which workbook is newer, whether one row is one bike, and what the unusual status words mean are assumptions listed above; changing them changes the duplicate and availability counts.",
    "A row counts as a record when it has a brand. Section labels, repeated header rows and stray values are listed on the *Excluded rows* sheet.",
    "The Excel file was written by a small built-in writer (no Excel was available to open it); it was verified by re-reading it and checking every part is well-formed. Open it once in Excel or LibreOffice to confirm it displays as expected.",
  ].map((x) => `- ${x}`).join("\n"), "");
  L.push("## 11. Recommended next step", "");
  L.push("Send the dealer the *Questions* sheet (it needs short answers, mostly about status words, prices and the two overlapping files), and have the owner decide the website-only bikes and test products. Once answered, re-run `node scripts/reconcile-catalogue.mjs --write` and review the Probable and Duplicate rows together before designing any import.", "");
  return L.join("\n");
}

/* ------------------------------------------------------------------ main */
async function main() {
  console.log(JSON.stringify({ summary, stats: { ...stats, refConflicts: stats.refConflicts.map(([k, rs]) => [k, rs.map(shortRef)]) } }, null, 1));
  if (!WRITE) { console.log("\n(analysis only; run with --write to create the deliverables)"); return; }
  fs.mkdirSync(path.dirname(OUT_XLSX), { recursive: true }); fs.mkdirSync(path.dirname(OUT_MD), { recursive: true });
  fs.writeFileSync(OUT_XLSX, buildXlsx(buildSheets()));
  const checks = verifyXlsx(OUT_XLSX);
  const unchanged = Object.entries(hashesBefore).every(([file, h]) => md5(file) === h);
  checks.push({ name: "original workbooks and the backup unchanged during the run", pass: unchanged, detail: "MD5 compared before and after" });
  checks.push({ name: "classification counts add up to the record count", pass: Object.values(summary.byClass).reduce((a, b) => a + b, 0) === summary.totalRecords, detail: `${Object.values(summary.byClass).reduce((a, b) => a + b, 0)} of ${summary.totalRecords}` });
  checks.push({ name: "records + non-record rows equal the content rows read", pass: summary.totalRecords + summary.totalExcluded === summary.totalContentRows, detail: `${summary.totalRecords} + ${summary.totalExcluded} = ${summary.totalContentRows}` });
  fs.writeFileSync(OUT_MD, buildMarkdown(checks));
  console.log("\nVERIFICATION"); checks.forEach((c) => console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.name}  ${c.detail}`));
  if (checks.some((c) => !c.pass)) { process.exitCode = 1; console.log("\nOne or more checks FAILED — review before relying on the output."); }
  console.log(`\nWritten: ${OUT_XLSX}\nWritten: ${OUT_MD}`);
}
if (process.argv[1] && /reconcile-catalogue\.mjs$/.test(process.argv[1].replace(/\\/g, "/"))) await main();
export { records, excluded, siteBikes, candidates, dupGroupList, sheetInventory, summary, stats, CL, buildSheets, buildXlsx, verifyXlsx };
