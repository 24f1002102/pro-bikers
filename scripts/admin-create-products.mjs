/**
 * Creates products by driving the real Admin Panel form in a headless browser (the same validation and insert path a
 * staff member uses). Products are saved UNPUBLISHED. Existing products are never edited or deleted.
 *
 *   node scripts/admin-create-products.mjs <plan.json> --dry            fake Supabase: nothing is written; checks the form
 *   node scripts/admin-create-products.mjs <plan.json> --live [--only PB-001,PB-002]
 *
 * plan.json: [{ masterId, name, brand, type, category, price, mrp, size, color, qty, description, images: [url], specs: {k: v} }]
 * Results are appended to <plan>.results.json: { masterId, status, productId, payload, error }.
 * A product whose masterId already has a "created" result is skipped, so a run can be resumed without duplicates.
 *
 * Admin credentials: PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD, else VITE_ADMIN_EMAIL / VITE_ADMIN_PASSWORD from .env. Never printed.
 */
import fs from "fs";
import puppeteer from "puppeteer";
import { ensureServer, sleep } from "../tests/e2e/lib/harness.mjs";

const args = process.argv.slice(2);
const planFile = args.find((a) => a.endsWith(".json"));
const LIVE = args.includes("--live");
const DRY = args.includes("--dry");
if (!planFile || LIVE === DRY) { console.error("usage: <plan.json> --dry | --live [--only IDs]"); process.exit(2); }
const only = (args[args.indexOf("--only") + 1] || "").split(",").filter((x) => args.includes("--only") && x);
const BASE = process.env.TEST_BASE_URL || "http://localhost:8080";
const resultsFile = planFile.replace(/\.json$/, LIVE ? ".results.json" : ".dry-results.json");

const plan = JSON.parse(fs.readFileSync(planFile, "utf8")).filter((p) => !only.length || only.includes(p.masterId));
const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, "utf8")) : [];
const done = new Set(results.filter((r) => r.status === "created").map((r) => r.masterId));
const save = () => fs.writeFileSync(resultsFile, JSON.stringify(results, null, 1));

function credentials() {
  if (process.env.PB_ADMIN_EMAIL && process.env.PB_ADMIN_PASSWORD) return [process.env.PB_ADMIN_EMAIL, process.env.PB_ADMIN_PASSWORD];
  // the login page compares against VITE_ADMIN_EMAIL / VITE_ADMIN_PASSWORD from .env
  const env = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "";
  const get = (n) => (env.match(new RegExp(`^\\s*${n}\\s*=\\s*["']?([^"'\\r\\n]*)["']?\\s*$`, "m")) || [])[1];
  return [get("VITE_ADMIN_EMAIL"), get("VITE_ADMIN_PASSWORD")];
}

/* ------------------------------------------------------------------ page helpers (form controls located by their labels/placeholders) */
const typeInto = async (page, selector, text) => {
  await page.$eval(selector, (el) => { el.focus(); el.select?.(); });
  await page.keyboard.press("Backspace");
  if (text !== "" && text !== null && text !== undefined) await page.type(selector, String(text), { delay: 2 });
};
const clickButton = (page, text, scope = "body") => page.evaluate((text, scope) => {
  const b = [...document.querySelector(scope).querySelectorAll("button")].find((x) => x.textContent.replace(/\s+/g, " ").trim() === text && x.offsetParent !== null);
  if (!b) return false; b.click(); return true;
}, text, scope);
/** The <select>/<input>/<textarea> that follows a form <label> with this text. */
const fieldByLabel = (page, label, tag) => page.evaluateHandle((label, tag) => {
  const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith(label));
  return l ? l.parentElement.querySelector(tag) || l.closest("div").parentElement.querySelector(tag) : null;
}, label, tag);
const setSelect = async (page, label, value) => {
  const ok = await page.evaluate((label, value) => {
    const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith(label));
    const s = l?.parentElement.querySelector("select");
    if (!s || ![...s.options].some((o) => o.value === value)) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    setter.call(s, value); s.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, label, value);
  if (!ok) throw new Error(`option "${value}" not available in "${label}"`);
  await sleep(150);
};

async function login(page) {
  const [email, password] = credentials();
  if (!email || !password) throw new Error("admin credentials not available");
  await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[type="password"]', { timeout: 20000 });
  await page.type('input[type="email"], input[type="text"]', email);
  await page.type('input[type="password"]', password);
  await Promise.all([page.waitForFunction(() => location.pathname.includes("/admin/dashboard"), { timeout: 20000 }), page.keyboard.press("Enter")]);
  await sleep(800);
  if (!(await clickButton(page, "Products"))) {
    const ok = await page.evaluate(() => { const a = [...document.querySelectorAll("a, button, div[role=button]")].find((x) => x.textContent.trim() === "Products"); if (a) { a.click(); return true; } return false; });
    if (!ok) throw new Error("Products section not found");
  }
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Add Product/.test(b.textContent)), { timeout: 20000 });
}

async function createOne(page, p) {
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Add Product/.test(b.textContent)).click());
  await page.waitForSelector('form input[placeholder="e.g. Trek Domane SL5"]', { timeout: 10000 });
  await typeInto(page, 'input[placeholder="e.g. Trek Domane SL5"]', p.name);
  await typeInto(page, 'input[placeholder="e.g. Trek"]', p.brand);
  await setSelect(page, "Type", p.type);
  await setSelect(page, "Category", p.category);
  await typeInto(page, 'form input[placeholder="0"][required]', p.price);
  if (p.mrp) await typeInto(page, 'input[placeholder="Manufacturer / importer MRP"]', p.mrp);
  // visibility: untick "Published"
  await page.$eval('input[aria-label="Published"]', (el) => { if (el.checked) el.click(); });
  if (p.size) { await typeInto(page, 'input[placeholder="Custom size..."]', p.size); await page.keyboard.press("Enter"); await sleep(100); }
  if (p.color) { await typeInto(page, 'input[placeholder="Custom color..."]', p.color); await page.keyboard.press("Enter"); await sleep(100); }
  // stock: with a size or colour the form keeps stock per variant; otherwise in the quantity field
  const variantInputs = await page.$$('form h4 + div input[type="number"]');
  if (variantInputs.length === 1) { await variantInputs[0].click({ clickCount: 3 }); await variantInputs[0].type(String(p.qty)); }
  else if (variantInputs.length > 1) throw new Error(`unexpected ${variantInputs.length} variant rows`);
  else {
    const qty = await fieldByLabel(page, "Stock Quantity", "input");
    await qty.click({ clickCount: 3 }); await qty.type(String(p.qty));
  }
  if (p.description) await typeInto(page, 'textarea[placeholder="Product description..."]', p.description);
  for (const url of p.images || []) { await typeInto(page, 'input[placeholder^="Paste image URL"]', url); await clickButton(page, "Add URL", "form"); await sleep(100); }
  for (const [k, v] of Object.entries(p.specs || {})) {
    await typeInto(page, 'input[placeholder="Key (e.g. Frame)"]', k);
    await typeInto(page, 'input[placeholder="Value (e.g. Carbon)"]', v);
    await clickButton(page, "Add", "form");
    await sleep(60);
  }

  // submit and capture the insert response (the created row with its ID)
  const insert = page.waitForResponse((r) => /\/rest\/v1\/db_products/.test(r.url()) && r.request().method() === "POST", { timeout: 30000 });
  await page.$eval('form button[type="submit"]', (b) => b.click());
  const res = await insert;
  const body = await res.json().catch(() => null);
  if (!res.ok()) throw new Error(`insert refused (${res.status()}): ${JSON.stringify(body).slice(0, 300)}`);
  const row = Array.isArray(body) ? body[0] : body;
  await page.waitForFunction(() => !document.querySelector('form input[placeholder="e.g. Trek Domane SL5"]'), { timeout: 15000 }).catch(() => {});
  return row;
}

/** Compares what was saved with what the plan asked for. */
function verify(p, row) {
  const problems = [];
  const eq = (k, a, b) => { if (String(a ?? "") !== String(b ?? "")) problems.push(`${k}: saved "${a}" expected "${b}"`); };
  eq("name", row.name, p.name); eq("brand", row.brand, p.brand); eq("type", row.type, p.type); eq("category", row.category, p.category);
  eq("price", row.price, p.price); eq("is_active", row.is_active, false); eq("on_sale", row.on_sale, false);
  eq("stock_quantity", row.stock_quantity, p.qty); eq("size", row.size || "", p.size || ""); eq("color", row.color || "", p.color || "");
  eq("images", JSON.stringify(row.images || []), JSON.stringify(p.images || []));
  if (p.mrp) eq("MRP spec", row.specifications?.["MRP (₹)"], p.mrp);
  for (const [k, v] of Object.entries(p.specs || {})) eq(`spec ${k}`, row.specifications?.[k], v);
  if (row.original_price) problems.push(`original_price set (${row.original_price})`);
  return problems;
}

/* ------------------------------------------------------------------ main */
const server = await ensureServer();
const browser = await puppeteer.launch({ headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(e.message));
if (DRY) {
  // fake Supabase: reads return nothing, the product insert echoes the row back with a fake ID, nothing leaves the machine
  await page.setRequestInterception(true);
  let n = 0;
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith(BASE) || url.startsWith("http://localhost") || url.startsWith("ws://") || url.startsWith("data:") || url.startsWith("blob:")) return req.continue();
    if (!/\.supabase\.co\//.test(url)) return req.abort();
    if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: CORS });
    if (/\/rest\/v1\/db_products/.test(url) && req.method() === "POST") {
      const rows = JSON.parse(req.postData() || "[]");
      return req.respond({ status: 201, headers: CORS, contentType: "application/json", body: JSON.stringify(rows.map((r) => ({ ...r, id: `dry-${++n}`, created_at: new Date().toISOString() }))) });
    }
    return req.respond({ status: req.method() === "GET" ? 200 : 201, headers: CORS, contentType: "application/json", body: "[]" });
  });
}

let created = 0, failed = 0, skipped = 0;
try {
  await login(page);
  for (const p of plan) {
    if (done.has(p.masterId)) { skipped++; continue; }
    const rec = { masterId: p.masterId, at: new Date().toISOString(), mode: LIVE ? "live" : "dry" };
    try {
      const row = await createOne(page, p);
      const problems = verify(p, row);
      Object.assign(rec, { status: "created", productId: row.id, verification: problems.length ? problems : "OK" });
      created++;
    } catch (e) {
      Object.assign(rec, { status: "failed", error: e.message.slice(0, 400) });
      failed++;
      await page.keyboard.press("Escape").catch(() => {});
      await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" }).catch(() => {});
      await login(page).catch(() => {});
    }
    results.push(rec); save();
    console.log(`${rec.status.toUpperCase().padEnd(8)} ${p.masterId} ${p.brand} ${p.name}${rec.productId ? ` → ${rec.productId}` : ""}${rec.error ? ` (${rec.error})` : ""}${Array.isArray(rec.verification) ? ` VERIFY: ${rec.verification.join("; ")}` : ""}`);
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}
console.log(`\n${created} created, ${failed} failed, ${skipped} skipped (already created). Page errors: ${pageErrors.length}`);
process.exitCode = failed ? 1 : 0;
