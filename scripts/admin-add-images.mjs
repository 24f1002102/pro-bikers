/**
 * Adds verified images to products created earlier, through the Admin Panel's Edit form (same path as staff).
 * Nothing else is changed: the form is saved with the product's existing values plus the image URL.
 * Safety: the save request is intercepted and blocked unless it targets exactly the expected product ID.
 *
 *   node scripts/admin-add-images.mjs <images.json> --dry | --live
 *   images.json: [{ masterId, productId, name, size, color, image, replace?, publish? }]
 *     replace: true removes the current image(s) first (image may then be null to only remove a broken one);
 *     publish: true/false sets the Published switch (omitted: unchanged); newName: corrected title (evidence-backed).
 * Results: <images>.results.json (resumable; already-updated products are skipped).
 */
import fs from "fs";
import puppeteer from "puppeteer";
import { ensureServer, sleep } from "../tests/e2e/lib/harness.mjs";

const args = process.argv.slice(2);
const file = args.find((a) => a.endsWith(".json"));
const LIVE = args.includes("--live"), DRY = args.includes("--dry");
if (!file || LIVE === DRY) { console.error("usage: <images.json> --dry | --live"); process.exit(2); }
const BASE = process.env.TEST_BASE_URL || "http://localhost:8080";
const resultsFile = file.replace(/\.json$/, LIVE ? ".results.json" : ".dry-results.json");
const items = JSON.parse(fs.readFileSync(file, "utf8"));
const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, "utf8")) : [];
const done = new Set(results.filter((r) => r.status === "updated" || r.status === "published").map((r) => r.masterId));

function credentials() {
  const env = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "";
  const get = (n) => (env.match(new RegExp(`^\\s*${n}\\s*=\\s*["']?([^"'\\r\\n]*)["']?\\s*$`, "m")) || [])[1];
  return [process.env.PB_ADMIN_EMAIL || get("VITE_ADMIN_EMAIL"), process.env.PB_ADMIN_PASSWORD || get("VITE_ADMIN_PASSWORD")];
}
async function login(page) {
  const [email, password] = credentials();
  await page.goto(`${BASE}/admin`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[type="password"]', { timeout: 20000 });
  await page.type('input[type="email"], input[type="text"]', email);
  await page.type('input[type="password"]', password);
  await Promise.all([page.waitForFunction(() => location.pathname.includes("/admin/dashboard"), { timeout: 20000 }), page.keyboard.press("Enter")]);
  await sleep(800);
  await page.evaluate(() => [...document.querySelectorAll("a, button")].find((x) => x.textContent.trim() === "Products")?.click());
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Add Product/.test(b.textContent)), { timeout: 20000 });
  await sleep(1500);
}
const formValue = (page) => page.evaluate(() => {
  const chips = (label) => { const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith(label)); return l ? [...l.parentElement.querySelectorAll("div.flex-wrap > span.inline-flex")].map((s) => s.textContent.trim()).join(" / ") : ""; };
  return { name: document.querySelector('input[placeholder="e.g. Trek Domane SL5"]')?.value, size: chips("Size"), color: chips("Colo") };
});

let expectedId = null; // the only product a save may target
const server = await ensureServer();
const browser = await puppeteer.launch({ headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 1000 });
await page.setRequestInterception(true);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
page.on("request", (req) => {
  const url = req.url(), m = req.method();
  if (!/\.supabase\.co\//.test(url)) return req.continue();
  if (/\/rest\/v1\/db_products/.test(url) && ["PATCH", "POST", "DELETE", "PUT"].includes(m)) {
    const target = decodeURIComponent(url).match(/id=eq\.([0-9a-f-]{36})/)?.[1];
    if (m !== "PATCH" || !expectedId || target !== expectedId) { console.log(`  BLOCKED ${m} to ${target || "?"} (expected ${expectedId})`); return req.abort(); }
    if (DRY) return req.respond({ status: 204, headers: CORS, body: "" });
  }
  return req.continue();
});

let updated = 0, failed = 0;
try {
  await login(page);
  for (const it of items) {
    if (done.has(it.masterId)) continue;
    const rec = { masterId: it.masterId, productId: it.productId, image: it.image, at: new Date().toISOString(), mode: LIVE ? "live" : "dry" };
    try {
      // find the product: search by name, then open each matching row until name/size/colour all match
      await page.$eval('input[placeholder^="Search by name"]', (el) => { el.focus(); el.select(); });
      await page.keyboard.press("Backspace");
      await page.type('input[placeholder^="Search by name"]', it.name);
      await sleep(500);
      const n = await page.evaluate((name) => [...document.querySelectorAll("tbody tr")].filter((tr) => tr.querySelector("p.font-semibold")?.childNodes[0]?.textContent.trim() === name).length, it.name);
      let opened = false;
      for (let k = 0; k < n && !opened; k++) {
        await page.evaluate((name, k) => [...document.querySelectorAll("tbody tr")].filter((tr) => tr.querySelector("p.font-semibold")?.childNodes[0]?.textContent.trim() === name)[k].querySelector("button").click(), it.name, k);
        await page.waitForSelector('form input[placeholder="e.g. Trek Domane SL5"]', { timeout: 10000 });
        await sleep(300);
        const v = await formValue(page);
        if ((v.size || "") === (it.size || "") && (v.color || "") === (it.color || "")) opened = true;
        else { await page.evaluate(() => [...document.querySelectorAll("h3")].find((h) => /Edit Product/.test(h.textContent)).parentElement.querySelector("button").click()); await sleep(400); }
      }
      if (!opened) throw new Error(`no row matched name+size+colour (${n} rows named "${it.name}")`);
      const already = await page.evaluate(() => [...document.querySelectorAll("form img")].length);
      if (already && it.image && !it.replace) throw new Error("product already has an image; not changed");
      if (it.replace) {
        // remove every current image (red delete buttons in the image grid), then check none is left
        for (let k = 0; k < already; k++) { await page.evaluate(() => document.querySelector("form button.bg-red-600")?.click()); await sleep(150); }
        if (await page.evaluate(() => document.querySelectorAll("form img").length)) throw new Error("could not remove the existing image");
      }
      if (it.image) {
        await page.$eval('input[placeholder^="Paste image URL"]', (el) => { el.focus(); });
        await page.type('input[placeholder^="Paste image URL"]', it.image);
        await page.evaluate(() => [...document.querySelectorAll("form button")].find((b) => b.textContent.trim() === "Add URL").click());
        await sleep(200);
      }
      if (it.newName) {
        await page.$eval('input[placeholder="e.g. Trek Domane SL5"]', (el) => { el.focus(); el.select(); });
        await page.keyboard.press("Backspace");
        await page.type('input[placeholder="e.g. Trek Domane SL5"]', it.newName);
      }
      if (it.newColor) {
        // replace the single colour chip; the form keys stock by size/colour, so re-enter the same quantity for the new variant
        const chips = await page.evaluate(() => { const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith("Colo")); return [...l.parentElement.querySelectorAll("div.flex-wrap > span.inline-flex")].length; });
        if (chips !== 1) throw new Error(`expected one colour chip, found ${chips}`);
        await page.evaluate(() => { const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith("Colo")); l.parentElement.querySelector("div.flex-wrap > span.inline-flex button").click(); });
        await sleep(150);
        await page.type('input[placeholder="Custom color..."]', it.newColor); await page.keyboard.press("Enter"); await sleep(200);
        const v = await page.$$('form h4 + div input[type="number"]');
        if (v.length !== 1) throw new Error(`expected one stock row after colour change, found ${v.length}`);
        await v[0].click({ clickCount: 3 }); await v[0].type(String(it.qty)); await sleep(150);
        const total = await page.evaluate(() => { const l = [...document.querySelectorAll("form label")].find((x) => x.textContent.trim().startsWith("Stock Quantity")); return Number(l.closest("div").parentElement.querySelector("input").value); });
        if (total !== it.qty) throw new Error(`stock would change to ${total} (expected ${it.qty}); not saved`);
      }
      if (it.publish !== undefined) await page.$eval('input[aria-label="Published"]', (el, want) => { if (el.checked !== want) el.click(); }, it.publish);
      expectedId = it.productId;
      const resP = page.waitForResponse((r) => /\/rest\/v1\/db_products/.test(r.url()) && r.request().method() === "PATCH", { timeout: 20000 }).catch(() => null);
      await page.$eval('form button[type="submit"]', (b) => b.click());
      const res = await resP;
      expectedId = null;
      if (!res) throw new Error("save was blocked or did not happen (wrong product?)");
      if (!res.ok()) throw new Error(`update refused (${res.status()})`);
      await page.waitForFunction(() => !document.querySelector('form input[placeholder="e.g. Trek Domane SL5"]'), { timeout: 15000 }).catch(() => {});
      Object.assign(rec, { status: it.publish ? "published" : "updated" }); updated++;
    } catch (e) {
      expectedId = null;
      Object.assign(rec, { status: "failed", error: e.message.slice(0, 300) }); failed++;
      await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" }).catch(() => {});
      await login(page).catch(() => {});
    }
    results.push(rec); fs.writeFileSync(resultsFile, JSON.stringify(results, null, 1));
    console.log(`${rec.status.toUpperCase().padEnd(8)} ${it.masterId} ${it.name}${rec.error ? ` (${rec.error})` : ""}`);
  }
} finally { await browser.close(); if (server.started) await server.stop(); }
console.log(`\n${updated} updated, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
