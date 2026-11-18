/**
 * Adds ONE bike to db_products: Cannondale Synapse Carbon 4 (Cream), dealer SKU KB30833.
 *
 * Source data
 *   - data/Bikes Stock List.xlsx, sheet "Road Bike", row 31:
 *       Item ID KB30833 | CANNONDALE | Synapse Carbon 4 | M | In stock | Cream | 105 Di2
 *       (MRP Price, Sold by, Selling Price, Incentive, Date Sold: empty)
 *   - Specifications: official Cannondale product page, model C12075U (2025)
 *       https://www.cannondale.com/en-us/bikes/road/endurance/synapse-carbon/synapse-carbon-4
 *   - Colour kept as the spreadsheet's "Cream" until the dealer confirms the official colour name.
 *
 * Follows the existing Cannondale rows (e.g. "Cannondale Synapse Carbon 5 (Phoenix Yellow)"):
 * brand = Indian distributor, colour in the name, tag "Road Bike". The schema has no SKU column,
 * so the dealer SKU is stored as specifications.SKU and used for duplicate protection.
 *
 * Usage
 *   node scripts/add-kb30833.mjs                          dry run (read-only): prints payload + duplicate check
 *   node scripts/add-kb30833.mjs --apply --price 123456   insert (requires the real selling price in INR)
 *   optional: --image <url> (repeatable) — only for images whose reuse is authorised
 */
import { createClient } from "@supabase/supabase-js";
import fs from "fs";

const SKU = "KB30833";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const priceArg = args.includes("--price") ? Number(args[args.indexOf("--price") + 1]) : null;
const images = args.flatMap((a, i) => (a === "--image" ? [args[i + 1]] : []));

export const product = {
  name: "Cannondale Synapse Carbon 4 (Cream)",
  brand: "Ensign Sports IGL",
  category: "road",
  type: "bike",
  price: priceArg,
  original_price: null,
  description:
    "Endurance road bike with a Synapse Carbon frame built for long-distance comfort, wireless 12-speed Shimano 105 Di2 electronic shifting with hydraulic disc brakes, DT Swiss R470 wheels on 32mm Vittoria Rubino Pro tyres, and integrated StashPort downtube storage with fender mounts.",
  images,
  specifications: {
    SKU,
    "Model Code": "C12075U",
    "Model Year": "2025",
    Frame:
      "Synapse Carbon, Proportional Response construction, integrated cable routing, downtube Stashport, 12x142 thru-axle, UDH, BSA 68mm threaded BB, flat mount disc, integrated seat binder, SmartSense Gen 2.0 compatible, fender mounts",
    Fork: 'Synapse Carbon, integrated crown race, 12x100mm thru-axle, flat mount disc, internal routing, 1-1/8" to 1-1/5" Delta steerer, 55mm offset, fender mounts',
    Groupset: "Shimano 105 Di2",
    Gears: "12 Speed",
    "Shift Levers": "Shimano 105 Di2 R7170, wireless, 12-speed",
    "Front Derailleur": "Shimano 105 Di2 7150, braze-on",
    "Rear Derailleur": "Shimano 105 Di2 7150",
    Chain: "Shimano 105 7100, 12-speed",
    Crank: "Shimano 105 7100, BSA, 50/34: 165mm (44cm), 170mm (48-51cm), 172.5 (54-56cm), 175mm (58-61)",
    Cassette: "Shimano 105 7100, 11-34, 12-speed",
    "Bottom Bracket": "Shimano BSA 68",
    "Front Brake": "Shimano 105 7170 hydraulic disc, 160/160mm RT70 rotors",
    "Rear Brake": "Shimano 105 7170 hydraulic disc, 160/160mm RT70 rotors",
    "Braking System": "Hydraulic Disc",
    "Front Wheel": "DT Swiss R470 DB, 28h, Shimano RS470 hub, 12x100mm centerlock",
    "Rear Wheel": "DT Swiss R470 DB, 28h, Shimano RS470 hub, 12x142mm centerlock",
    "Wheel Size": "700c",
    Tire: "Vittoria Rubino Pro IV, 700x32c",
    Handlebar: "Vision Trimax Aero Alloy: 400mm (44-51cm), 420mm (54-61cm)",
    Stem: "Cannondale C1 Conceal, Alloy, 31.8, -6°: 80mm (44-48m), 90mm (51cm), 100mm (54-56cm), 110mm (58-61cm)",
    "Grips/Bartape": "Cannondale Bar Tape, 3.5mm",
    Saddle: "Fizik Vento Argo X5, 140mm",
    Seatpost: "Cannondale C1 Aero 27 Carbon, SmartSense compatible, 330mm length, 0mm offset (44-48cm), 15mm offset (51-61cm)",
    "Frame Material": "Carbon",
    "Fork Material": "Carbon",
    "Intended Use": "Road",
  },
  stock_quantity: 1,
  stock_status: "In Stock",
  tag: "Road Bike",
  size: "M",
  color: null,
  variant_stock: {},
  is_active: true,
  on_sale: false,
};

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("scripts/add-kb30833.mjs");
if (isMain) {
  const env = Object.fromEntries(
    fs.readFileSync(".env", "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]),
  );
  const sb = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);

  // Duplicate protection: same dealer SKU, or same model name already listed.
  const { data: existing, error } = await sb.from("db_products").select("id,name,specifications").eq("type", "bike");
  if (error) throw new Error("Duplicate check failed: " + error.message);
  const dupes = existing.filter((p) => p.specifications?.SKU === SKU || /synapse carbon 4\b/i.test(p.name));
  console.log(JSON.stringify({ ...product, price: product.price ?? "(missing: pass --price)" }, null, 2));
  console.log(dupes.length ? `DUPLICATE: ${dupes.map((d) => `${d.id} ${d.name}`).join(", ")}` : `No existing product with SKU ${SKU}.`);

  if (!apply) {
    console.log("Dry run only — nothing written.");
  } else if (dupes.length) {
    console.log("Not inserting: a product with this SKU/model already exists.");
    process.exitCode = 1;
  } else if (!Number.isFinite(product.price) || product.price <= 0) {
    console.log("Not inserting: the spreadsheet has no price for KB30833. Pass the real selling price with --price <INR>.");
    process.exitCode = 1;
  } else {
    const { data, error: insErr } = await sb.from("db_products").insert(product).select("id,name").single();
    if (insErr) throw new Error("Insert failed: " + insErr.message);
    console.log(`Inserted ${data.id} ${data.name}`);
  }
}
