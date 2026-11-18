/**
 * Route-level code splitting (Phase 8): the home page does not download other pages' code, other pages load
 * their code on demand (both by in-app navigation and by direct link), and unknown URLs still reach the 404 page.
 * Checked at 390px and 1440px.
 *
 *   VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key \
 *   TEST_BASE_URL=http://localhost:8198 node tests/e2e/route-splitting.e2e.mjs
 *
 * The two VITE_ values are placeholders for worktrees without a .env. Pick your own free port for TEST_BASE_URL:
 * ensureServer reuses whatever server is already on it.
 *
 * Runs against the fake Supabase from ./lib/harness.mjs (the live database is never contacted; writes are refused).
 * The dev server serves each page as its own module, so "a page's code was fetched" is observed as a request for
 * /src/pages/<Page>.tsx.
 */
import { launch, openPage, ensureServer, settle, readCards, BASE, sleep } from "./lib/harness.mjs";

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};

const VIEWPORTS = [
  { label: "390", width: 390, height: 844 },
  { label: "1440", width: 1440, height: 900 },
];

async function open(browser, vp) {
  const { page, stats } = await openPage(browser, { width: vp.width, height: vp.height });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  const pagesFetched = new Set();
  page.on("request", (r) => {
    const m = r.url().match(/\/src\/pages\/(\w+)\.tsx/);
    if (m) pagesFetched.add(m[1]);
  });
  return { page, stats, pagesFetched };
}

const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

const server = await ensureServer();
const browser = await launch();
try {
  for (const vp of VIEWPORTS) {
    /* ---------------- Home, then in-app navigation to the shop */
    await server.ensureAlive();
    {
      const { page, stats, pagesFetched } = await open(browser, vp);
      try {
        await page.goto(BASE + "/", { waitUntil: "load" });
        await page.waitForSelector("img[data-hero-img]", { timeout: 60000 });
        await sleep(1000);
        const others = [...pagesFetched].filter((p) => p !== "Index");
        check(`[${vp.label}] home loads no other page's code`, pagesFetched.has("Index") && others.length === 0, others.join(", "));

        // Client-side navigation (React Router link), not a full page load.
        const clicked = await page.evaluate(() => {
          const a = document.querySelector('a[href="/shop"]');
          if (!a) return false;
          a.click();
          return true;
        });
        check(`[${vp.label}] home has a link to /shop`, clicked);
        await page.waitForFunction(() => location.pathname === "/shop", { timeout: 10000 }).catch(() => {});
        await settle(page);
        const cards = await readCards(page);
        check(`[${vp.label}] shop code is fetched on navigation`, pagesFetched.has("Shop"));
        check(`[${vp.label}] shop renders products after lazy load`, cards.length > 0, `${cards.length} cards`);
        check(`[${vp.label}] shop has no horizontal overflow`, await noOverflow(page));
        check(`[${vp.label}] home→shop: no page errors / writes`, stats.pageErrors.length === 0 && stats.writes === 0, stats.pageErrors.join(" | "));
      } finally { await page.close(); }
    }

    /* ---------------- Direct link to a lazy page */
    await server.ensureAlive();
    {
      const { page, stats, pagesFetched } = await open(browser, vp);
      try {
        await page.goto(BASE + "/contact", { waitUntil: "load" });
        await page.waitForFunction(() => !document.querySelector('[role="status"]') && document.querySelector("main, h1"), { timeout: 60000 }).catch(() => {});
        await sleep(500);
        check(`[${vp.label}] direct link loads the contact page code`, pagesFetched.has("Contact"));
        check(`[${vp.label}] contact page rendered (no loading or error screen)`, await page.evaluate(() => !document.querySelector('[role="status"], [role="alert"]') && document.body.innerText.length > 200));
        check(`[${vp.label}] contact has no horizontal overflow`, await noOverflow(page));
        check(`[${vp.label}] contact: no page errors`, stats.pageErrors.length === 0, stats.pageErrors.join(" | "));
      } finally { await page.close(); }
    }

    /* ---------------- Unknown URL still reaches the 404 page */
    await server.ensureAlive();
    {
      const { page, pagesFetched } = await open(browser, vp);
      try {
        await page.goto(BASE + "/no-such-page", { waitUntil: "load" });
        const found = await page.waitForFunction(() => /Page not found/i.test(document.body.innerText), { timeout: 60000 }).then(() => true, () => false);
        check(`[${vp.label}] unknown URL shows the lazy 404 page`, found && pagesFetched.has("NotFound"));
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
