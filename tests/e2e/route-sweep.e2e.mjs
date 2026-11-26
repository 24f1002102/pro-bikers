/**
 * Route sweep: every route declared in src/App.tsx renders at 390px and 1440px with no page errors, no console
 * errors, no horizontal overflow and exactly one <h1>. Several of these routes are not covered by any other suite.
 * The 404 route is checked separately: it must show its 404 message (it logs an error on purpose).
 *
 *   node tests/e2e/route-sweep.e2e.mjs   (see tests/e2e/README.md for the required env vars)
 */
import { FIXTURE, launch, openPage, ensureServer, settle, sleep, clickText, BASE } from "./lib/harness.mjs";

const bike = FIXTURE.find((p) => p.type === "bike" && p.is_active !== false);
const accessory = FIXTURE.find((p) => p.type === "accessory" && p.is_active !== false);

// One concrete URL per <Route> in src/App.tsx. Protected pages redirect when logged out; the page they land on is checked.
const ROUTES = [
  "/", "/shop", `/shop/${bike.category}`, "/sales", "/components", "/apparels", "/accessories", "/services",
  "/servicing", "/servicing/schedule", "/servicing/schedule/hybrid-safety-check", "/rental", "/community", "/about",
  "/contact", "/pre-owned", "/admin", "/admin/dashboard", "/auth", "/dashboard", `/product/${bike.id}`,
  `/product/accessory/${accessory.id}`, "/brand/trek", `/db-product/${accessory.id}`,
];

// Signed-in passes: a fake session (no network). Unknown tables answer [] in the harness.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const session = (sub, email) => JSON.stringify({
  access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub, email, aud: "authenticated", role: "authenticated", exp: 9999999999 })}.sig`,
  token_type: "bearer", expires_in: 3600, expires_at: 9999999999, refresh_token: "e2e-fake-refresh-token",
  user: { id: sub, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
});
const signIn = (page, raw) => page.evaluateOnNewDocument((v) => { try { localStorage.setItem("sb-e2e-fake-auth-token", v); } catch { /* ignore */ } }, raw);
const ADMIN_SECTIONS = ["Overview", "Products", "Sales", "Orders", "Services", "Queries", "Reviews", "Community Events", "Notifications", "Accounting Export", "Activity Logs"];
const problemsOf = (stats, facts) => [
  ...stats.pageErrors.map((e) => `page error: ${e}`),
  ...stats.consoleErrors.map((e) => `console error: ${e}`),
  ...(facts.overflow ? ["horizontal overflow"] : []),
  ...(facts.h1 > 1 ? [`${facts.h1} <h1> elements`] : []),
];
const pageFacts = (page) => page.evaluate(() => ({
  h1: document.querySelectorAll("h1").length,
  overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
  path: location.pathname,
}));

/**
 * Opens an admin section and reads pageFacts once the page has settled. Under load a click can coincide with a full
 * document navigation (seen once at "Community Events" @1440, cause unproven), which destroys the execution context.
 * In that case, and only that case, the WHOLE step (open menu, click the section, read facts) is retried ONCE after the
 * navigation settles: a reload resets the dashboard to Overview, so only re-reading facts would check the wrong section.
 * A second failure, or any other error, propagates and fails the suite. Each retry is logged as a NOTE.
 */
async function openAdminSection(page, section, width) {
  const attempt = async () => {
    if (width < 1024) {
      // The sidebar is a slide-out menu on small screens: open it first.
      await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-menu"))?.click());
      await sleep(300);
    }
    let opened = true;
    await clickText(page, section, "aside").catch((e) => { if (/Execution context was destroyed/.test(e.message)) throw e; opened = false; });
    await sleep(700);
    await page.waitForFunction(() => document.readyState === "complete", { timeout: 10000 }).catch(() => {});
    return { opened, facts: await pageFacts(page) };
  };
  try {
    return await attempt();
  } catch (e) {
    if (!/Execution context was destroyed/.test(e.message)) throw e;
    console.log(`NOTE  admin "${section}" @${width}px: execution context destroyed by a navigation; waiting for it to settle and retrying the step once`);
    await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 10000 }).catch(() => {});
    await page.waitForFunction(() => document.readyState === "complete", { timeout: 10000 }).catch(() => {});
    await sleep(1500);
    return attempt();
  }
}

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

  // Signed-in customer: the dashboard renders cleanly.
  for (const width of [390, 1440]) {
    const { page, stats } = await openPage(browser, { width, height: 900 });
    await signIn(page, session("00000000-0000-4000-8000-0000000000d1", "sweep-customer@example.com"));
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await sleep(1500);
    const facts = await pageFacts(page);
    const problems = [...problemsOf(stats, facts), ...(facts.path === "/dashboard" ? [] : [`redirected to ${facts.path}`])];
    check(`signed-in /dashboard @${width}px`, problems.length === 0, problems.join("; "));
    await page.close();
  }

  // Admin: every admin section renders without errors, overflow or duplicate <h1>.
  for (const width of [390, 1440]) {
    const { page, stats } = await openPage(browser, { width, height: 900, rpcHandlers: { is_admin: () => ({ status: 200, body: true }) } });
    await signIn(page, session("00000000-0000-4000-8000-0000000000d2", "sweep-admin@example.com"));
    await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await sleep(1500);
    for (const section of ADMIN_SECTIONS) {
      const before = stats.consoleErrors.length + stats.pageErrors.length;
      const { opened, facts } = await openAdminSection(page, section, width);
      const fresh = { pageErrors: stats.pageErrors.slice(), consoleErrors: stats.consoleErrors.slice() };
      const newCount = fresh.consoleErrors.length + fresh.pageErrors.length - before;
      const problems = [
        ...(opened ? [] : ["section link not found"]),
        ...(newCount > 0 ? [`${newCount} new error(s): ${[...fresh.pageErrors, ...fresh.consoleErrors].slice(-newCount).join(" | ").slice(0, 160)}`] : []),
        ...(facts.overflow ? ["horizontal overflow"] : []),
        ...(facts.h1 > 1 ? [`${facts.h1} <h1> elements`] : []),
      ];
      check(`admin "${section}" @${width}px`, problems.length === 0, problems.join("; "));
    }
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
