/**
 * Brand gallery (/brand/:slug), sprint 2026-11-26 S3 (F-DC): the empty state is honest, a failed catalogue load gets its own error
 * state with a working retry, and only published bikes of the brand are listed. Checked at 390px and 1440px, with screenshots
 * in docs/testing/brand-gallery/.
 *
 *   node tests/e2e/brand-gallery.e2e.mjs   (see tests/e2e/README.md for the required env vars)
 */
import fs from "fs";
import { fileURLToPath } from "url";
import { FIXTURE, launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = new URL("../../docs/testing/brand-gallery/", import.meta.url);
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, pass, detail = "") => {
  results.push(pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${detail})`}`);
};
const text = (page) => page.evaluate(() => document.body.innerText);
const waitText = (page, re, timeout = 15000) =>
  page.waitForFunction((src) => new RegExp(src, "i").test(document.body.innerText), { timeout }, re.source).then(() => true, () => false);
const facts = (page) => page.evaluate(() => ({
  overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  h1: document.querySelectorAll("h1").length,
  cards: document.querySelectorAll(".product-card, .bike-product-card").length,
}));

// Trek bikes in the fixture, as the page itself identifies a brand (name first). An unpublished Trek row is added so the
// suite proves it is NOT listed.
const HIDDEN = { ...FIXTURE.find((p) => p.type === "bike" && /^trek /i.test(p.name)), id: "e2e-brand-hidden-0001", name: "Trek E2E Unpublished Prototype", is_active: false };
FIXTURE.push(HIDDEN);
const activeTrek = FIXTURE.filter((p) => p.type === "bike" && p.is_active !== false && /^trek /i.test(p.name));

const server = await ensureServer();
const browser = await launch();
try {
  for (const width of [390, 1440]) {
    // 1. A brand with bikes: lists them, never the unpublished one.
    {
      const { page, stats } = await openPage(browser, { width, height: 900 });
      await page.goto(`${BASE}/brand/trek`, { waitUntil: "domcontentloaded" });
      await waitText(page, /bikes? available/);
      await sleep(400);
      const f = await facts(page);
      const t = await text(page);
      check(`[${width}px] /brand/trek lists the brand's published bikes`, activeTrek.length > 0 && f.cards === activeTrek.length, `cards=${f.cards}, expected=${activeTrek.length}`);
      check(`[${width}px] /brand/trek never lists an unpublished bike`, !t.includes(HIDDEN.name));
      check(`[${width}px] /brand/trek: one <h1>, no overflow, no page errors`, f.h1 === 1 && !f.overflow && stats.pageErrors.length === 0, JSON.stringify({ ...f, errors: stats.pageErrors }));
      await sleep(1500); // let the entrance fade-ins finish so the screenshot shows the final state
      await page.screenshot({ path: fileURLToPath(new URL(`trek-${width}.png`, SHOTS)) });
      await page.close();
    }
    // 2. A brand with no bikes: an honest empty state, no "Coming Soon" promise.
    {
      const { page, stats } = await openPage(browser, { width, height: 900 });
      await page.goto(`${BASE}/brand/specialized`, { waitUntil: "domcontentloaded" });
      const shown = await waitText(page, /No Specialized bikes listed online right now/);
      const t = await text(page);
      check(`[${width}px] empty brand shows the factual empty state`, shown);
      check(`[${width}px] empty brand makes no "Coming Soon" / "working on adding" claim`, !/coming soon|working on adding/i.test(t));
      check(`[${width}px] empty brand offers Browse All Bikes and Contact Us`, /Browse All Bikes/.test(t) && /Contact Us/.test(t));
      const f = await facts(page);
      check(`[${width}px] empty brand: one <h1>, no overflow, no page errors`, f.h1 === 1 && !f.overflow && stats.pageErrors.length === 0, JSON.stringify({ ...f, errors: stats.pageErrors }));
      await sleep(1500); // let the entrance fade-ins finish so the screenshot shows the final state
      await page.screenshot({ path: fileURLToPath(new URL(`empty-${width}.png`, SHOTS)) });
      await page.close();
    }
    // 3. The catalogue request fails: an error state (not the empty state), and "Try again" recovers.
    {
      let fail = true;
      let calls = 0;
      const { page } = await openPage(browser, {
        width, height: 900,
        restHandlers: {
          db_products: () => {
            calls++;
            return fail ? { status: 500, body: { message: "e2e: simulated outage" } } : { status: 200, body: FIXTURE.filter((p) => p.is_active !== false && p.type === "bike") };
          },
        },
      });
      await page.goto(`${BASE}/brand/trek`, { waitUntil: "domcontentloaded" });
      const errShown = await waitText(page, /We couldn't load these bikes/);
      const t = await text(page);
      check(`[${width}px] a failed load shows the error state`, errShown);
      check(`[${width}px] a failed load does not claim the brand has no bikes`, !/listed online right now/i.test(t));
      check(`[${width}px] the error state is announced (role=alert)`, await page.evaluate(() => !!document.querySelector('[role="alert"]')));
      await sleep(1500); // let the entrance fade-ins finish so the screenshot shows the final state
      await page.screenshot({ path: fileURLToPath(new URL(`error-${width}.png`, SHOTS)) });
      fail = false;
      const before = calls;
      await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Try again")?.click());
      const recovered = await waitText(page, /bikes? available/);
      check(`[${width}px] "Try again" refetches and shows the bikes`, recovered && calls > before && (await facts(page)).cards === activeTrek.length);
      await page.close();
    }
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
