/**
 * Builds tests/fixtures/catalogue.fixture.json: a frozen, representative slice of the website catalogue
 * for the search/filter tests. Reads the read-only export in "existing products backup/" (never the database).
 *
 *   node tests/fixtures/build-catalogue-fixture.mjs
 *
 * Selection is deterministic: every real bike, plus up to N products per accessory/apparel/component category
 * (sorted by name). Test records (`__TEST_PROD__`, `Veloce E2E Test Bike 2026`) are excluded.
 */
import fs from "fs";

const SRC = "existing products backup/products_backup.json";
const OUT = "tests/fixtures/catalogue.fixture.json";
const PER_CATEGORY = { "road-helmets": 8, "bar-tape": 5, lights: 5, mounts: 4, "mtb-helmets": 4, grips: 3, pumps: 3, "kids-helmets": 3, helmets: 4, tools: 2, bells: 2, clamps: 1, skewers: 1, "aero-helmets": 2, mirrors: 2, fenders: 1, locks: 1, shoes: 6, "tyres-tubes": 1 };

const all = JSON.parse(fs.readFileSync(SRC, "utf8"));
const isTest = (p) => /^__test|e2e test|testbrand/i.test(`${p.name} ${p.brand}`) || p.category === "TestCat";
const byName = (a, b) => a.name.localeCompare(b.name);

const bikes = all.filter((p) => p.type === "bike" && !isTest(p)).sort(byName);
const others = [];
for (const [cat, n] of Object.entries(PER_CATEGORY)) others.push(...all.filter((p) => p.type !== "bike" && p.category === cat && !isTest(p)).sort(byName).slice(0, n));
// keep the original newest-first order the site uses
const picked = [...bikes, ...others].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || a.id.localeCompare(b.id));
fs.writeFileSync(OUT, JSON.stringify(picked, null, 1) + "\n");
const count = (f) => picked.filter(f).length;
console.log(JSON.stringify({ written: OUT, total: picked.length, bikes: count((p) => p.type === "bike"), accessories: count((p) => p.type === "accessory"), apparel: count((p) => p.type === "apparel"), components: count((p) => p.type === "component") }));
