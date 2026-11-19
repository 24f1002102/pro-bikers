/**
 * Proves that an unpublished product (is_active = false) cannot be reached by a customer.
 *
 *   node tests/e2e/unpublished-visibility.e2e.mjs
 *
 * A test product is added to the fake Supabase (the live database is never contacted). Every customer surface is
 * checked twice: first with the product PUBLISHED (control: it must be visible, so the check is not vacuous), then
 * UNPUBLISHED (it must be invisible everywhere, including its direct URLs).
 */
import { FIXTURE, launch, openPage, ensureServer, settle, readAllResults, BASE, sleep } from "./lib/harness.mjs";

const TEST = {
  id: "00000000-0000-4000-8000-00000000beef",
  name: "Zzqx Visibility Probe Light",
  brand: "Ravemen",
  category: "lights",
  type: "accessory",
  price: 1234,
  original_price: null,
  description: "Visibility test product",
  images: [],
  specifications: { "MRP (₹)": "1500" },
  stock_quantity: 3,
  stock_status: "In Stock",
  tag: null,
  size: null,
  color: "Black",
  is_active: true,
  created_at: "2099-01-01T00:00:00Z", // newest, so it heads every "order by created_at desc" list
  on_sale: false,
  variant_stock: {},
};
FIXTURE.unshift(TEST); // first row, so an unfiltered "limit 4" query (similar products) would include it

// Similar products rank by sub-category, then brand (src/lib/similarProducts.ts), so probe from a product the
// probe is genuinely similar to: same category and brand when the fixture has one, else same category.
const other =
  FIXTURE.find((p) => p.type === "accessory" && p.id !== TEST.id && p.category === TEST.category && p.brand === TEST.brand) ||
  FIXTURE.find((p) => p.type === "accessory" && p.id !== TEST.id && p.category === TEST.category);
const results = [];
const go = async (page, path) => { await page.goto(BASE + path, { waitUntil: "domcontentloaded" }); await settle(page); };
// textContent, not innerText: card titles are styled uppercase and innerText returns the transformed text
const has = (page, name) => page.evaluate((n) => document.body.textContent.toLowerCase().includes(n.toLowerCase()), name);

// The home page and brand pages list bikes only, so those surfaces are probed with a bike.
const BIKE = { ...TEST, id: "00000000-0000-4000-8000-00000000b1ce", name: "Zzqx Visibility Probe Bike", brand: "Trek", type: "bike", category: "race-road", price: 99999 };
FIXTURE.unshift(BIKE);
const otherBike = FIXTURE.find((p) => p.type === "bike" && p.id !== BIKE.id);

const SURFACES = [
  ["Shop search (?q=)", TEST, async (page) => { await go(page, `/shop?q=${encodeURIComponent("Zzqx")}`); return (await readAllResults(page)).some((c) => c.title.toLowerCase().includes(TEST.name.toLowerCase())); }],
  ["Shop bike listing (all pages)", BIKE, async (page) => { await go(page, "/shop"); return (await readAllResults(page)).some((c) => c.title.toLowerCase().includes(BIKE.name.toLowerCase())); }],
  ["Accessories listing (all pages)", TEST, async (page) => { await go(page, "/accessories"); return (await readAllResults(page)).some((c) => c.title.toLowerCase().includes(TEST.name.toLowerCase())); }],
  ["Brand page /brand/trek", BIKE, async (page) => { await go(page, "/brand/trek"); await sleep(800); return has(page, BIKE.name); }],
  ["Home page (featured gear)", BIKE, async (page) => { await go(page, "/"); await sleep(2500); return has(page, BIKE.name); }],
  ["Similar products on another accessory's page", TEST, async (page) => { await go(page, `/db-product/${other.id}`); await sleep(1200); return has(page, TEST.name); }],
  ["Similar products on another bike's page", BIKE, async (page) => { await go(page, `/db-product/${otherBike.id}`); await sleep(1200); return has(page, BIKE.name); }],
  ["Direct URL /db-product/:id (accessory)", TEST, async (page) => { await go(page, `/db-product/${TEST.id}`); await sleep(1200); return (await has(page, TEST.name)) && new URL(page.url()).pathname.includes(TEST.id); }],
  ["Direct URL /product/:id (bike)", BIKE, async (page) => { await go(page, `/product/${BIKE.id}`); await sleep(1500); return (await has(page, BIKE.name)) && new URL(page.url()).pathname.includes(BIKE.id); }],
];

const server = await ensureServer();
const browser = await launch();
try {
  for (const published of [true, false]) {
    TEST.is_active = published;
    BIKE.is_active = published;
    for (const [name, , probe] of SURFACES) {
      await server.ensureAlive();
      const { page, stats } = await openPage(browser);
      try {
        const visible = await probe(page);
        // published: visible everywhere; unpublished: nowhere. Exception (existing behaviour, unrelated to publishing):
        // /product/:id redirects every database bike to /shop on first render; customers reach them via /db-product/:id.
        const expectVisible = published && !name.startsWith("Direct URL /product/");
        const pass = visible === expectVisible && stats.writes === 0;
        results.push({ published, name, visible, pass });
        console.log(`${pass ? "PASS" : "FAIL"}  [${published ? "published  " : "UNPUBLISHED"}] ${name}: ${visible ? "visible" : "hidden"}${stats.writes ? ` (${stats.writes} write attempts!)` : ""}`);
      } finally { await page.close(); }
    }
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
