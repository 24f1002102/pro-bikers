/**
 * Category-aware product detail page (/db-product/:id), against the fake Supabase built from the catalogue fixture.
 *
 * For one representative product per category (bike, helmet, light without images, pump, shoe with variants, tyre,
 * tool, bar tape without specs), at 390px and 1440px:
 *   - no page errors, no console errors, no writes, no horizontal overflow, exactly one <h1> carrying the product name;
 *   - the category's own sections are shown (bike build sheet + frameset group, helmet "Protection & fit", …) and the
 *     sections of other categories are not (no bike size finder or EMI note on accessories);
 *   - missing data degrades cleanly (no image → placeholder; no specs → no spec card).
 * Plus: the sticky buy bar appears after scrolling past the buy buttons, and the shoe's variant buttons still add the
 * right line to the cart.
 *
 * Screenshots: docs/testing/pdp-redesign/.
 */
import fs from "fs";
import { fileURLToPath } from "url";
import { FIXTURE, launch, openPage, ensureServer, sleep, BASE, clickText } from "./lib/harness.mjs";

const SHOTS = new URL("../../docs/testing/pdp-redesign/", import.meta.url);
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name, fullPage = true) => page.screenshot({ path: fileURLToPath(new URL(name, SHOTS)), fullPage });

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const active = FIXTURE.filter((p) => p.is_active !== false);
const specCount = (p) => Object.keys(p.specifications || {}).length;
const imgCount = (p) => (Array.isArray(p.images) ? p.images.filter(Boolean).length : 0);
const find = (label, fn) => {
  const p = active.find(fn);
  if (!p) throw new Error(`Fixture has no product for case "${label}"`);
  return p;
};

const CASES = [
  { slug: "bike", product: find("bike", (p) => p.name.startsWith("Wilier GTR Team Ultegra Disc")), expect: ["The build sheet", "Frameset", "Drivetrain", "Book a test ride", "Get fitted"], absent: [] },
  { slug: "helmet", product: find("helmet", (p) => /helmets/.test(p.category) && specCount(p) >= 4 && imgCount(p) > 0), expect: ["Protection & fit", "Helmet size", "How do I choose my size?"], absent: ["Find my size", "EMI options", "Book a test ride"] },
  { slug: "light-no-image", product: find("light", (p) => p.category === "lights" && imgCount(p) === 0), expect: ["Image coming soon", "Tech specs", "See and"], absent: ["Find my size", "EMI options"] },
  { slug: "pump", product: find("pump", (p) => p.category === "pumps"), expect: ["Pressure,", "Performance"], absent: ["Find my size"] },
  { slug: "shoe-variants", product: find("shoe", (p) => p.category === "shoes" && Object.keys(p.variant_stock || {}).length >= 2), expect: ["Shoe size (EU)", "Colour"], absent: ["Find my size", "EMI options"] },
  { slug: "tyre", product: find("tyre", (p) => p.category === "tyres-tubes"), expect: ["Tech specs", "Need it installed?", "Will it fit my bike?"], absent: ["Find my size"] },
  { slug: "tool", product: find("tool", (p) => p.category === "tools" && specCount(p) > 0), expect: ["The right tool", "Fit & range"], absent: [] },
  { slug: "bar-tape-no-specs", product: find("no specs", (p) => specCount(p) === 0 && p.type === "accessory"), expect: ["Good to know"], absent: ["Specs", "The build sheet"] },
];

const server = await ensureServer();
const browser = await launch();
try {
  for (const c of CASES) {
    for (const width of [390, 1440]) {
      const { page, stats } = await openPage(browser, { width, height: 900 });
      await page.goto(`${BASE}/db-product/${c.product.id}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
      await sleep(1500);
      const info = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        h1s: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim()),
        text: document.body.innerText,
        specCard: !!document.querySelector("#pdp-spec-title"),
      }));
      const tag = `${c.slug} @${width}`;
      check(`${tag}: one <h1> with the product name`, info.h1s.length === 1 && info.h1s[0] === c.product.name, info.h1s.join(" | "));
      check(`${tag}: no horizontal overflow`, info.overflow <= 1, `${info.overflow}px`);
      const lower = info.text.toLowerCase();
      const missing = c.expect.filter((t) => !lower.includes(t.toLowerCase()));
      check(`${tag}: category sections present`, missing.length === 0, missing.join(", "));
      const leaked = c.absent.filter((t) => (t === "Specs" ? /\bSpecs\b/.test(info.text) : lower.includes(t.toLowerCase())));
      check(`${tag}: other categories' sections absent`, leaked.length === 0, leaked.join(", "));
      if (c.slug === "bar-tape-no-specs") check(`${tag}: no spec card without specs`, !info.specCard || !info.text.includes("Other details"));
      await shot(page, `${c.slug}-${width}.png`);
      check(`${tag}: no page/console errors and no writes`, stats.pageErrors.length === 0 && stats.consoleErrors.length === 0 && stats.writes === 0, [...stats.pageErrors, ...stats.consoleErrors].join(" | "));
      await page.close();
    }
  }

  // Sticky buy bar appears once the buy buttons scroll out of view.
  {
    const bike = CASES[0].product;
    const { page } = await openPage(browser, { width: 1440, height: 900 });
    await page.goto(`${BASE}/db-product/${bike.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
    await sleep(800);
    const before = await page.$("[data-testid=pdp-sticky-bar]");
    await page.evaluate(() => window.scrollTo(0, 1800));
    // Wait for the bar instead of a fixed pause: on a loaded machine the observer callback can land late.
    const after = await page.waitForSelector("[data-testid=pdp-sticky-bar]", { timeout: 5000 }).catch(() => null);
    check("sticky buy bar hidden at top, shown after scrolling past the buy buttons", !before && !!after);
    await shot(page, "sticky-bar-1440.png", false);
    await page.close();
  }

  // Variant buttons still drive the cart (shoe: size + colour → one line with that variant).
  {
    const shoe = CASES.find((c) => c.slug === "shoe-variants").product;
    const [size, color] = Object.entries(shoe.variant_stock).find(([, q]) => q > 0)[0].split(" / ");
    const { page } = await openPage(browser, { width: 390, height: 900 });
    await page.goto(`${BASE}/db-product/${shoe.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
    await sleep(800);
    await clickText(page, size, ".product-options");
    await clickText(page, color, ".product-options");
    await clickText(page, "Add to Cart", ".product-options");
    await sleep(500);
    const cart = await page.evaluate(() => JSON.parse(localStorage.getItem("pb_cart_v2") || "{}").items || []);
    check("shoe: selected size/colour is added to the cart", cart.length === 1 && cart[0].size === size && cart[0].color === color, JSON.stringify(cart.map((i) => [i.size, i.color])));
    await page.close();
  }
} finally {
  await browser.close();
  await server.stop?.();
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
