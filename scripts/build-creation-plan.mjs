/**
 * Turns the product research (data/onboarding-research/batch-*.json) into the Admin Panel creation plan.
 *
 *   node scripts/build-creation-plan.mjs     writes data/onboarding-research/creation-plan.json + pending.json
 *
 * A product goes into the plan only when it has a price the form can accept (importer MRP from the master, or an
 * Indian market price found by research). Image URLs are checked (HTTP 200 and an image content type) and used only
 * when research matched the exact model; otherwise the product is created without an image and flagged.
 * Nothing is invented: the master inventory is the source of identity, quantity and MRP.
 */
import fs from "fs";

const DIR = "data/onboarding-research";
const input = JSON.parse(fs.readFileSync(`${DIR}/input-new-products.json`, "utf8"));
const research = Object.fromEntries(
  fs.readdirSync(DIR).filter((f) => /^batch-\d+\.json$/.test(f)).flatMap((f) => JSON.parse(fs.readFileSync(`${DIR}/${f}`, "utf8"))).map((r) => [r.masterId, r]),
);

/** Master subcategory → Admin Panel type + category key. */
const CATEGORY = {
  "Lights": ["accessory", "lights"], "Bike Security": ["accessory", "locks"], "Phone Mounts": ["accessory", "mounts"],
  "Bottle Cages / Bottles": ["accessory", "hydration"], "Bottle Cages": ["accessory", "hydration"], "Water Bottles": ["accessory", "hydration"], "Other": ["accessory", "hydration"],
  "Multi-Tools": ["accessory", "tools"], "Tyre Levers": ["accessory", "tools"], "Inflators & Repair Kits": ["accessory", "tools"],
  "Cleaning Tools / Brushes": ["accessory", "bike-care"], "Bike Pumps": ["accessory", "pumps"], "Cockpit / Riser Kits": ["component", "cockpit"],
  "Pedals": ["component", "pedals"], "Handlebar Tape": ["accessory", "bar-tape"], "Handlebar Grips": ["accessory", "grips"],
  "Mudguards & Fenders": ["accessory", "fenders"], "Saddles": ["component", "saddles"], "Tyres": ["component", "tyres-tubes"],
  "Rim Tape": ["component", "tyres-tubes"], "Brake Pads": ["component", "brakes"], "Cycling Gloves": ["apparel", "gloves"],
  "Bib Shorts": ["apparel", "bib-shorts"], "Insoles": ["apparel", "insoles"],
};
const categoryOf = (m) => {
  const sub = m.category.split(" / ").slice(1).join(" / ");
  if (sub === "Cycling Accessories") return /shoe ?cover/i.test(m.name) ? ["apparel", "shoe-covers"] : ["apparel", "headwear"];
  return CATEGORY[sub];
};

async function imageOk(url) {
  try {
    const r = await fetch(url, { method: "GET", redirect: "follow", headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(15000) });
    const type = r.headers.get("content-type") || "";
    return r.ok && type.startsWith("image/") ? { ok: true, type } : { ok: false, why: `HTTP ${r.status} ${type}` };
  } catch (e) { return { ok: false, why: e.message }; }
}
/* The form treats " / " in size or colour as several variants, so single values must not contain it. */
const single = (s) => String(s || "").replace(/\s*\/\s*/g, "/").trim();
/** Colour for the customer: research colour without research notes; the master's own variant text when research only annotated it. */
function cleanColor(rColor, masterVariant) {
  let c = String(rColor || "");
  if (/input|retailer|per |listing|possibly|closest|not stated|unclear/i.test(c)) {
    // fall back to the stock-count colour (first part of the master variant that is not a size)
    c = (masterVariant || "").split(/[;/]/).map((x) => x.trim()).find((x) => x && !/^size\b|^\d|mm$|^[SMLX]{1,3}L?$|^2XL$/i.test(x)) || "";
  }
  if (/livery/i.test(c)) return ""; // a team design, not a colour name
  c = c.replace(/\s*\(.*?\)\s*/g, " ").trim();
  return single(c).slice(0, 30);
}
/** Size only where customers choose by size (apparel, tyres, saddles); otherwise it stays in the specifications. */
const cleanSize = (rSize, type, category) => (type === "apparel" || ["tyres-tubes", "saddles"].includes(category) ? single(String(rSize || "").replace(/\s*\(.*?\)/g, "")).slice(0, 25) : "");
/** Shorter titles for official names that read like catalogue descriptions (wording taken from the official name). */
const NAME_OVERRIDE = {
  "PB-023": "Kit Crono CX Fiberglass (Cage + 500 ml Aero Bottle)",
  "PB-026": "70J2 Y-Wrench (4/5 mm Hex + PH2 Screwdriver)",
  "PB-070": "S-Guard Rear Mudguard",
  "PB-071": "Road Expert VexGel Bar Tape (White)",
  "PB-078": "Novus Superflow Endurance TM Saddle (Black, L3)",
  "PB-080": "VT30C Saddle (Black)",
  "PB-104": "Vector 4Seasons Tubeless Complete Tyre",
  "PB-153": "A812F AirFill CO2 Inflator & Tubeless Repair Kit",
};
/** Product title without the brand prefix, part numbers or the size (the site shows brand and size separately). */
function cleanName(raw, brand, masterName) {
  let n = String(raw || masterName);
  const b = brand.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (n.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().startsWith(b + " ")) n = n.slice(brand.length + 1);
  n = n.replace(/\s*\((?=[^)]*\d{4,})[^)]*\)/g, "")              // "(4525022)", "(HL-EL1700RC)"
    .replace(/\s*[-–,]\s*(Men's|Women's|Size)\s+\S+.*$/i, "")   // "- Black - Size S", ", Men's XS"
    .replace(/\s*[-–]\s*\d{3}x\d{2}c.*$/i, "")                   // "– 700x25c, Tan/Black, …"
    .replace(/\s+/g, " ").trim();
  return n.length >= 6 ? n : `${masterName}`;
}

const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n) : null; };

const plan = [], pending = [];
for (const m of input) {
  const r = research[m.masterId] || { status: "missing" };
  const cat = categoryOf(m);
  const mrp = num(m.importerMrpINR) ?? num(r.mrpINR);
  const price = num(r.suggestedPriceINR) ?? mrp;
  const notes = [];
  if (!cat) { pending.push({ masterId: m.masterId, name: `${m.brand} ${m.name}`, reason: `no category mapping for "${m.category}"` }); continue; }
  if (!price) { pending.push({ masterId: m.masterId, name: `${m.brand} ${m.name}`, reason: "no price: master has no importer MRP and research found no Indian price", research: r.status, foreignPrice: r.foreignPrice || null, sources: r.sources || [] }); continue; }
  if (price > (mrp ?? Infinity)) notes.push(`suggested price above MRP; capped at MRP`);

  let images = [];
  if (r.imageUrl && r.imageVariantMatch === "exact") {
    const chk = await imageOk(r.imageUrl);
    if (chk.ok) images = [r.imageUrl]; else notes.push(`image URL not usable (${chk.why})`);
  } else if (r.imageUrl) notes.push(`image not used: variant match "${r.imageVariantMatch}"`);
  else notes.push("no verified image found");

  const verified = r.status === "verified";
  const specs = {};
  // research notes about where a fact came from stay in the sources, not in what customers read
  const unsourced = (s) => String(s).replace(/\s*\([^)]*(per |retailer|listing|snippet|\.com)[^)]*\)/gi, "").trim();
  for (const [k, v] of Object.entries(r.specifications || {})) {
    if (v === "" || v === null || k.length >= 60 || /retailer|snippet/i.test(k)) continue;
    specs[k] = unsourced(v).slice(0, 200);
  }
  const partNo = m.sku || m.model;
  if (partNo && /\d/.test(partNo) && !Object.values(specs).includes(partNo)) specs["Part No."] = partNo; // "Carbon Rim" etc. are not part numbers

  plan.push({
    masterId: m.masterId,
    name: NAME_OVERRIDE[m.masterId] || cleanName(verified ? r.verifiedName : "", (verified && r.brand) || m.brand, /^pump$/i.test(m.name) && m.model ? `${m.model} ${m.name}` : m.name),
    brand: (verified && r.brand) || m.brand,
    type: cat[0], category: cat[1],
    price: Math.min(price, mrp ?? Infinity),
    mrp: mrp ? String(mrp) : "",
    size: cleanSize(r.size, cat[0], cat[1]), color: cleanColor(r.color, m.variant),
    qty: m.qty,
    description: String(r.description || "")
      .replace(/,?\s*(sold|listed) by (Indian )?retailers[^.]*/gi, "")
      .split(/(?<=\.)\s+/).filter((s) => !/^retailers\b/i.test(s)).join(" ").trim(),
    images, specs,
    _research: { status: r.status, imageSourcePage: r.imageSourcePage || null, imageSourceType: r.imageSourceType || null, priceRationale: r.priceRationale || null, marketPriceINR: r.marketPriceINR ?? null, marketPriceSource: r.marketPriceSource || null, sources: r.sources || [], issues: r.issues || "", notes },
  });
}
fs.writeFileSync(`${DIR}/creation-plan.json`, JSON.stringify(plan, null, 1));
fs.writeFileSync(`${DIR}/pending.json`, JSON.stringify(pending, null, 1));
const c = (f) => plan.filter(f).length;
console.log(`plan: ${plan.length} (with image ${c((p) => p.images.length)}, research verified ${c((p) => p._research.status === "verified")}), pending: ${pending.length}`);
for (const p of pending) console.log(`  PENDING ${p.masterId} ${p.name}: ${p.reason}`);
