/**
 * Storefront hygiene checks (Phase 8, Slice A — T-P08-A1-01):
 *   - the old /product/{component,apparel,accessory}/:id routes land on the real DB product page
 *     (/db-product/:id) instead of the always-empty static ApparelAccessoryPage;
 *   - the Header's bike mega-menu (previously built from the permanently-empty src/data/bikes.ts list)
 *     now shows real db_products when a category has matches, and hides cleanly (no empty box) when it
 *     doesn't;
 *   - every WhatsApp (`wa.me`) / `tel:` link and every "Enquire Now" button (window.open) on the pages
 *     exercised here uses the single STORE.whatsappNumber/STORE.phoneNumber source of truth
 *     (src/lib/storeInfo.ts), not a stray hard-coded number;
 *   - the home page and a DB product page have no horizontal overflow at 390px and 1440px.
 *
 *   VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key \
 *   TEST_BASE_URL=http://localhost:8153 node tests/e2e/storefront-hygiene.e2e.mjs
 *
 * Runs against the fake Supabase from ./lib/harness.mjs (the live database is never contacted; writes
 * are refused). Note: src/components/home/{HotDealsGrid,NewArrivalsGrid,SummerSaleBanner}.tsx were also
 * fixed (phase-08-contract.md Slice A item 2) to read db_products and hide cleanly when empty, but none
 * of the three is mounted on any route (confirmed pre-existing dead code — see
 * docs/performance/asset-delivery-notes.md #9 and docs/probikers-product-system-audit.md), so there is
 * no page for an e2e test to exercise them against. The Header mega-menu is the one instance of this
 * defect that is actually live on every page, so it is the one this test drives end-to-end.
 */
import fs from "fs";
import { FIXTURE, launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

/**
 * R-07: this test used to hard-code "919876543210", which went stale the moment the owner's real number
 * (`src/lib/storeInfo.ts`) changed and silently stopped protecting against a future stray number. Node can't
 * `import` a .ts file directly without a loader, so the two numbers are read out of the actual source file
 * instead of being duplicated here -- if the owner changes either number again, this test tracks it
 * automatically rather than needing a matching edit.
 */
const storeInfoSrc = fs.readFileSync(new URL("../../src/lib/storeInfo.ts", import.meta.url), "utf8");
const readStoreInfoField = (key) => {
  const m = storeInfoSrc.match(new RegExp(`${key}:\\s*"([^"]+)"`));
  if (!m) throw new Error(`Could not find "${key}" in src/lib/storeInfo.ts`);
  return m[1];
};
/** wa.me links (STORE.whatsappUrl()). */
const STORE_WHATSAPP_NUMBER = readStoreInfoField("whatsappNumber");
/** tel: links (STORE.telUrl()) -- a different number from WhatsApp's. */
const STORE_PHONE_NUMBER = readStoreInfoField("phoneNumber");
const STORE_ADDRESS = ["addressLine", "city", "region", "country"].map(readStoreInfoField).join(", ");

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/**
 * Simulates hovering the deepest visible element whose own trimmed text equals `text` (same matcher as
 * harness.mjs's clickText). Dispatches real `mouseover`/`mousemove` with `bubbles: true` instead of using
 * Puppeteer's native `elementHandle.hover()`: in this headless run, a native hover's synthesized CDP mouse
 * move did not reliably trigger React's mouseenter handlers on the Header's dropdown wrappers (the Link is
 * nested a level below the `onMouseEnter`), whereas a bubbling `mouseover` dispatched on the Link itself
 * does, deterministically. Returns true if a matching element was found and dispatched on.
 */
async function hoverText(page, text) {
  return page.evaluate((t) => {
    const same = (e) => e.textContent.replace(/\s+/g, " ").trim() === t;
    const el = [...document.querySelectorAll("div, a, span, button, p")].find(
      (e) => same(e) && e.offsetParent !== null && ![...e.children].some(same)
    );
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2, relatedTarget: document.body };
    el.dispatchEvent(new MouseEvent("mouseover", opts));
    el.dispatchEvent(new MouseEvent("mousemove", opts));
    return true;
  }, text);
}

/** Captures every window.open(url) call made on the current page from here on. */
async function captureWindowOpen(page) {
  await page.evaluateOnNewDocument(() => {
    window.__opened = [];
    window.open = (url) => {
      window.__opened.push(url);
      return null;
    };
  });
}

const ACCESSORY = FIXTURE.find((p) => p.type === "accessory" && p.is_active);
if (!ACCESSORY) throw new Error("Fixture has no active accessory product for the redirect test");

const server = await ensureServer();
const browser = await launch();
try {
  /* ---------------- Dead route redirect: /product/accessory/:id -> /db-product/:id ---------------- */
  await server.ensureAlive();
  {
    const { page, stats } = await openPage(browser, { width: 1440, height: 900 });
    try {
      await captureWindowOpen(page);
      await page.goto(`${BASE}/product/accessory/${ACCESSORY.id}`, { waitUntil: "load" });
      await sleep(600);
      const url = new URL(page.url());
      check(
        "/product/accessory/:id redirects to /db-product/:id",
        url.pathname === `/db-product/${ACCESSORY.id}`,
        url.pathname
      );

      await page.waitForSelector(".enquire-now-button", { timeout: 15000 }).catch(() => {});
      const heading = await page.evaluate(() => document.querySelector("h1")?.textContent?.trim() || "");
      check("the DB product page actually renders the product (not a broken page)", heading === ACCESSORY.name, heading);

      const enquireBtn = await page.$(".enquire-now-button");
      check("DB product page has an Enquire Now button", !!enquireBtn);
      if (enquireBtn) {
        await enquireBtn.click();
        await sleep(200);
        const opened = await page.evaluate(() => window.__opened || []);
        check(
          "Enquire Now opens the STORE whatsapp number",
          opened.length === 1 && opened[0].startsWith(`https://wa.me/${STORE_WHATSAPP_NUMBER}`),
          opened.join(", ")
        );
      }
      check("no page errors / writes on the redirected product page", stats.pageErrors.length === 0 && stats.writes === 0, stats.pageErrors.join(" | "));
    } finally {
      await page.close();
    }
  }

  /* ---------------- Dead route redirect: /product/apparel/:id and /product/component/:id ---------------- */
  for (const type of ["apparel", "component"]) {
    await server.ensureAlive();
    const product = FIXTURE.find((p) => p.type === type && p.is_active);
    if (!product) continue;
    const { page } = await openPage(browser, { width: 1440, height: 900 });
    try {
      await page.goto(`${BASE}/product/${type}/${product.id}`, { waitUntil: "load" });
      await sleep(400);
      const url = new URL(page.url());
      check(`/product/${type}/:id redirects to /db-product/:id`, url.pathname === `/db-product/${product.id}`, url.pathname);
    } finally {
      await page.close();
    }
  }

  /* ---------------- Home page: WhatsApp/tel links, overflow, both viewports ---------------- */
  for (const vp of [
    { label: "390", width: 390, height: 844 },
    { label: "1440", width: 1440, height: 900 },
  ]) {
    await server.ensureAlive();
    const { page, stats } = await openPage(browser, { width: vp.width, height: vp.height });
    try {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.goto(`${BASE}/`, { waitUntil: "load" });
      await sleep(1200);

      const waLinks = await page.$$eval('a[href^="https://wa.me/"]', (as) => as.map((a) => a.getAttribute("href")));
      check(
        `[${vp.label}] home: every wa.me link uses the STORE whatsapp number`,
        waLinks.length > 0 && waLinks.every((h) => h.startsWith(`https://wa.me/${STORE_WHATSAPP_NUMBER}`)),
        waLinks.join(", ")
      );

      const telLinks = await page.$$eval('a[href^="tel:+"]', (as) => as.map((a) => a.getAttribute("href")));
      check(
        `[${vp.label}] home: every tel link uses the STORE whatsapp number`,
        telLinks.length > 0 && telLinks.every((h) => h === `tel:+${STORE_PHONE_NUMBER}`),
        telLinks.join(", ")
      );

      check(`[${vp.label}] home has no horizontal overflow`, await noOverflow(page));
      check(`[${vp.label}] home: no page errors / writes`, stats.pageErrors.length === 0 && stats.writes === 0, stats.pageErrors.join(" | "));

      if (vp.label === "1440") {
        // Header mega-menu is only rendered at the xl breakpoint — exercise it at desktop width only.
        const openedBikes = await hoverText(page, "Bikes");
        if (openedBikes) {
          await sleep(300);

          // Category with real published bikes in the fixture (type=bike, category=mtb): must show real items.
          const hoveredMtb = await hoverText(page, "Mountain Bikes");
          await sleep(300);
          const bikeNames = await page.$$eval("a[href^='/db-product/']", (as) => as.map((a) => a.textContent.trim()));
          check(
            "mega-menu shows real db_products for a category with matches (Mountain Bikes)",
            hoveredMtb && bikeNames.length > 0,
            `${bikeNames.length} items`
          );

          // Re-open the dropdown (hovering a category can let the sibling list re-render) before the next category.
          await hoverText(page, "Bikes");
          await sleep(300);

          // Category with no matching bikes in the fixture: must hide cleanly (fallback text), not an empty box.
          const hoveredFramesets = await hoverText(page, "Frame sets");
          await sleep(300);
          const fallbackVisible = await page.evaluate(() =>
            document.body.innerText.toLowerCase().includes("explore our collection online or at the store")
          );
          check("mega-menu hides cleanly (fallback text, no empty shell) for a category with no matches", hoveredFramesets && fallbackVisible);
        } else {
          check("mega-menu shows real db_products for a category with matches (Mountain Bikes)", false, "Bikes nav not found");
          check("mega-menu hides cleanly (fallback text, no empty shell) for a category with no matches", false, "Bikes nav not found");
        }
      }
    } finally {
      await page.close();
    }
  }

  /* ---------------- Contact page: address + phone come from STORE ---------------- */
  await server.ensureAlive();
  {
    const { page } = await openPage(browser, { width: 1440, height: 900 });
    try {
      await page.goto(`${BASE}/contact`, { waitUntil: "load" });
      await sleep(400);
      const telLinks = await page.$$eval('a[href^="tel:+"]', (as) => as.map((a) => a.getAttribute("href")));
      check(
        "contact page tel link uses the STORE whatsapp number",
        telLinks.length > 0 && telLinks.every((h) => h === `tel:+${STORE_PHONE_NUMBER}`),
        telLinks.join(", ")
      );
      const addressText = await page.evaluate(() => document.body.innerText);
      check("contact page shows the centralised store address", addressText.includes(STORE_ADDRESS));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
