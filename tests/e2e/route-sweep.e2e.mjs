/**
 * Route sweep: every route declared in src/App.tsx renders at 390px and 1440px with no page errors, no console
 * errors, no horizontal overflow and exactly one <h1>. Several of these routes are not covered by any other suite.
 * The 404 route is checked separately: it must show its 404 message (it logs an error on purpose).
 *
 *   node tests/e2e/route-sweep.e2e.mjs   (see tests/e2e/README.md for the required env vars)
 */
import { FIXTURE, launch, openPage, ensureServer, settle, sleep, BASE } from "./lib/harness.mjs";

const bike = FIXTURE.find((p) => p.type === "bike" && p.is_active !== false);
const accessory = FIXTURE.find((p) => p.type === "accessory" && p.is_active !== false);

// One concrete URL per <Route> in src/App.tsx. Protected pages redirect when logged out; the page they land on is checked.
const ROUTES = [
  "/", "/shop", `/shop/${bike.category}`, "/sales", "/components", "/apparels", "/accessories", "/services",
  "/servicing", "/servicing/schedule", "/servicing/schedule/hybrid-safety-check", "/rental", "/community", "/about",
  "/contact", "/pre-owned", "/admin", "/admin/dashboard", "/auth", "/dashboard", `/product/${bike.id}`,
  `/product/accessory/${accessory.id}`, "/brand/trek", `/db-product/${accessory.id}`,
];

// Product pages must render, not bounce back to /shop.
const MUST_STAY = new Set([`/product/${bike.id}`, `/db-product/${accessory.id}`]);

const results = [];
const check = (name, pass, detail = "") => {
  results.push(pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${detail})`}`);
};

const server = await ensureServer();
const browser = await launch();
try {
  for (const width of [390, 1440]) {
    for (const route of ROUTES) {
      const { page, stats } = await openPage(browser, { width, height: 900 });
      await page.goto(BASE + route, { waitUntil: "domcontentloaded" });
      await settle(page);
      await sleep(600);
      const facts = await page.evaluate(() => ({
        h1: document.querySelectorAll("h1").length,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        path: location.pathname,
      }));
      const problems = [
        ...stats.pageErrors.map((e) => `page error: ${e}`),
        ...stats.consoleErrors.map((e) => `console error: ${e}`),
        ...(facts.overflow ? ["horizontal overflow"] : []),
        ...(facts.h1 === 1 ? [] : [`${facts.h1} <h1> elements`]),
        ...(MUST_STAY.has(route) && facts.path !== route ? [`redirected to ${facts.path}`] : []),
      ];
      check(`${route} @${width}px (landed on ${facts.path})`, problems.length === 0, problems.join("; "));
      await page.close();
    }
    const { page } = await openPage(browser, { width, height: 900 });
    await page.goto(`${BASE}/no-such-page-xyz`, { waitUntil: "domcontentloaded" });
    await sleep(800);
    check(`unknown route shows the 404 page @${width}px`, /404/.test(await page.evaluate(() => document.body.innerText)));
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
