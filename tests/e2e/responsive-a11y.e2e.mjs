/**
 * Responsive and tap-target regressions from the sprint 2026-11-26 S3 flow audit:
 *   - bike product pages (/db-product/:id and /product/:id) have no horizontal overflow at 320/390/768/1440px, even for the
 *     longest product name in the catalogue (a 1fr grid track used to push the page 5-6px past a 320px viewport);
 *   - controls fixed for WCAG 2.2 SC 2.5.8 (target size, minimum) are at least 24x24 CSS px where visible;
 *   - an empty Contact or service-booking submit sends no write to any table (only the cart's own RPC calls are allowed).
 * Screenshots: docs/testing/responsive-a11y/.
 *
 *   node tests/e2e/responsive-a11y.e2e.mjs   (see tests/e2e/README.md for the required env vars)
 */
import fs from "fs";
import { fileURLToPath } from "url";
import { FIXTURE, launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = new URL("../../docs/testing/responsive-a11y/", import.meta.url);
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(name, SHOTS)) });

const results = [];
const check = (name, pass, detail = "") => {
  results.push(pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${detail})`}`);
};

const active = FIXTURE.filter((p) => p.is_active !== false);
const longBike = active.filter((p) => p.type === "bike").sort((a, b) => b.name.length - a.name.length)[0];
const accessory = active.find((p) => p.type === "accessory");

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const ADMIN = JSON.stringify({
  access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "00000000-0000-4000-8000-0000000000b3", email: "a11y-admin@example.com", aud: "authenticated", role: "authenticated", exp: 9999999999 })}.sig`,
  token_type: "bearer", expires_in: 3600, expires_at: 9999999999, refresh_token: "e2e-fake-refresh-token",
  user: { id: "00000000-0000-4000-8000-0000000000b3", aud: "authenticated", role: "authenticated", email: "a11y-admin@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
});

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** Size of the first VISIBLE element matching `sel` (null when none is visible). */
const size = (page, sel) => page.evaluate((sel) => {
  const e = [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(x).visibility !== "hidden"; });
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
}, sel);
const target = async (page, label, sel, width) => {
  const s = await size(page, sel);
  check(`[${width}px] ${label} is at least 24x24`, !!s && s.w >= 24 && s.h >= 24, s ? `${s.w}x${s.h}` : "not found");
};

const server = await ensureServer();
const browser = await launch();
try {
  // 1. No horizontal overflow on bike product pages, longest name.
  for (const width of [320, 390, 768, 1440]) {
    for (const path of [`/db-product/${longBike.id}`, `/product/${longBike.id}`]) {
      const { page, stats } = await openPage(browser, { width, height: 860 });
      await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
      await page.waitForFunction((n) => document.body.innerText.toLowerCase().includes(n.toLowerCase().slice(0, 12)), { timeout: 20000 }, longBike.name).catch(() => {});
      await sleep(1200);
      const over = await overflow(page);
      check(`[${width}px] ${path.split("/")[1]} page for "${longBike.name}" has no horizontal overflow`, over <= 1 && stats.pageErrors.length === 0, `overflow=${over}px ${stats.pageErrors.join(" | ")}`);
      if (path.startsWith("/db-product") && [320, 390, 1440].includes(width)) await shot(page, `bike-page-${width}.png`);
      await page.close();
    }
  }

  // 2. Tap targets fixed in the audit (390 and 1440 required; 320 for the shrinking header logo).
  for (const width of [320, 390, 1440]) {
    const { page } = await openPage(browser, { width, height: 860 });
    await page.goto(`${BASE}/shop`, { waitUntil: "domcontentloaded" }); await sleep(2500);
    await target(page, "Header logo link", "header a[href='/']", width);
    if (width !== 320) await target(page, "Shop sort select", "main select, select", width);
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"))?.click());
    await sleep(1200);
    await target(page, "Cart drawer close button", "[role=dialog] button.absolute.right-4", width);
    await page.close();
  }
  for (const width of [390, 1440]) {
    const { page } = await openPage(browser, { width, height: 860 });
    await page.goto(`${BASE}/db-product/${accessory.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {}); await sleep(1500);
    await target(page, "Product page Back button", "main button.inline-flex.items-center.gap-1\\.5, button.inline-flex.items-center.gap-1\\.5", width);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(1200);
    await target(page, "Similar products View All link", "a.absolute.right-0", width);
    await page.close();
  }
  for (const width of [390, 1440]) {
    const { page } = await openPage(browser, { width, height: 860, rpcHandlers: { is_admin: () => ({ body: true }) } });
    await page.evaluateOnNewDocument((v) => { try { localStorage.setItem("sb-e2e-fake-auth-token", v); } catch { /* ignore */ } }, ADMIN);
    await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" }); await sleep(2500);
    await target(page, "Admin View Website link", "a[href='/'][target='_blank']", width);
    if (width < 1024) {
      await target(page, "Admin open-menu button", "button.lg\\:hidden.text-gray-500", width);
      await page.evaluate(() => document.querySelector("button.lg\\:hidden.text-gray-500")?.click()); await sleep(500);
      await target(page, "Admin close-menu button", "aside button.lg\\:hidden, button.text-gray-400.lg\\:hidden", width);
      await shot(page, `admin-menu-${width}.png`);
    }
    await page.close();
  }

  // 3. Empty Contact / booking submits write nothing (with a cart item present, as in the audit).
  for (const [label, path] of [["Contact", "/contact"], ["Service booking", "/servicing/schedule/hybrid-safety-check"]]) {
    const { page } = await openPage(browser, { width: 390, height: 860 });
    // Pages share one browser profile: drop any session an earlier step stored, so only the form's own requests are seen
    // (a signed-in page legitimately upserts `profiles` and claims guest orders on load).
    await page.evaluateOnNewDocument(() => { try { localStorage.removeItem("sb-e2e-fake-auth-token"); } catch { /* ignore */ } });
    await page.evaluateOnNewDocument((id) => { try { localStorage.setItem("pb_cart_v2", JSON.stringify({ version: 2, items: [{ id: `${id}`, productId: id, name: "x", price: 1, quantity: 1, image: "" }] })); } catch { /* ignore */ } }, accessory.id);
    const writes = [];
    page.on("request", (r) => { if (/\.supabase\.co\//.test(r.url()) && !["GET", "OPTIONS", "HEAD"].includes(r.method())) writes.push(r.url().replace(/^.*\/(rest|auth|functions)\/v1\//, "$1:").split("?")[0]); });
    await page.goto(BASE + path, { waitUntil: "domcontentloaded" }); await sleep(2000);
    await page.evaluate(() => { const f = [...document.querySelectorAll("form")].pop(); f?.querySelector('button[type="submit"]')?.click(); });
    await sleep(1500);
    const tableWrites = writes.filter((w) => !w.startsWith("rest:rpc/"));
    console.log(`      ${label} empty submit: write requests seen = ${JSON.stringify(writes)}`);
    check(`${label}: an empty submit writes to no table`, tableWrites.length === 0, tableWrites.join(", "));
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
