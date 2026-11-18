/**
 * Asset delivery checks (Phase 8): the hero image is fetched first, below-the-fold images and the About video are
 * deferred, and the pages have no horizontal overflow at 390px and 1440px.
 *
 *   VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-fake-anon-key \
 *   TEST_BASE_URL=http://localhost:8193 node tests/e2e/asset-loading.e2e.mjs
 *
 * The two VITE_ values are placeholders, not credentials: they only matter when no .env is present (e.g. a fresh
 * worktree), because the Supabase client refuses an empty URL. Every *.supabase.co request is answered by the harness.
 * Pick any free port for TEST_BASE_URL if 8080 is used by another dev server.
 *
 * Runs against the fake Supabase from ./lib/harness.mjs (the live database is never contacted; writes are refused).
 * prefers-reduced-motion is emulated so the intro animation is skipped and screenshots are repeatable.
 * Screenshots are written to docs/testing/asset-delivery/.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { launch, openPage, ensureServer, settle, BASE, sleep } from "./lib/harness.mjs";

const SHOTS = fileURLToPath(new URL("../../docs/testing/asset-delivery/", import.meta.url));
const shot = (name) => path.join(SHOTS, name);
fs.mkdirSync(SHOTS, { recursive: true });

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
  // Only real image/video downloads count (the dev server also serves `asset.jpg?import` JS modules, which are not).
  const requested = [];
  page.on("request", (r) => { if (["image", "media"].includes(r.resourceType())) requested.push(decodeURIComponent(r.url())); });
  return { page, stats, requested };
}

const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const imgAttrs = (page, selector) =>
  page.$eval(selector, (img) => ({
    loading: img.getAttribute("loading"),
    decoding: img.getAttribute("decoding"),
    fetchpriority: img.getAttribute("fetchpriority"),
    complete: img.complete,
    naturalWidth: img.naturalWidth,
  }));

const server = await ensureServer();
const browser = await launch();
try {
  for (const vp of VIEWPORTS) {
    /* ---------------- Home */
    await server.ensureAlive();
    {
      const { page, stats, requested } = await open(browser, vp);
      try {
        await page.goto(BASE + "/", { waitUntil: "load" });
        await page.waitForSelector("img[data-hero-img]", { timeout: 60000 });
        await page.waitForFunction(() => document.querySelector("img[data-hero-img]").complete, { timeout: 30000 }).catch(() => {});
        await sleep(1000);

        const hero = await imgAttrs(page, "img[data-hero-img]");
        check(`[${vp.label}] home hero image is eager + fetchpriority=high`, hero.loading === "eager" && hero.fetchpriority === "high" && hero.decoding === "async", JSON.stringify(hero));
        check(`[${vp.label}] home hero image has loaded`, hero.complete && hero.naturalWidth > 0);

        const store = await imgAttrs(page, 'img[alt^="ProBikers Storefront"]');
        check(`[${vp.label}] storefront image is lazy`, store.loading === "lazy" && store.decoding === "async", JSON.stringify(store));
        const storeFetchedEarly = requested.some((u) => u.includes("probikers_storefront"));
        check(`[${vp.label}] storefront image not fetched before scrolling`, !storeFetchedEarly);

        const brandLogos = await page.$$eval("[data-brand-logo] img", (imgs) => imgs.map((i) => i.getAttribute("loading")));
        check(`[${vp.label}] featured brand logos are lazy`, brandLogos.length > 0 && brandLogos.every((l) => l === "lazy"), `${brandLogos.length} logos`);

        check(`[${vp.label}] home has no horizontal overflow`, await noOverflow(page));
        await page.screenshot({ path: shot(`home-${vp.label}.png`) });

        // Scroll the storefront into view: the deferred image must now load.
        await page.$eval('img[alt^="ProBikers Storefront"]', (el) => el.scrollIntoView({ block: "center" }));
        await page.waitForFunction(() => {
          const i = document.querySelector('img[alt^="ProBikers Storefront"]');
          return i && i.complete && i.naturalWidth > 0;
        }, { timeout: 15000 }).then(() => true, () => false).then((ok) => check(`[${vp.label}] storefront image loads once scrolled into view`, ok));
        check(`[${vp.label}] home: no page errors / writes`, stats.pageErrors.length === 0 && stats.writes === 0, stats.pageErrors.join(" | "));
      } finally { await page.close(); }
    }

    /* ---------------- Shop listing */
    await server.ensureAlive();
    {
      const { page, stats } = await open(browser, vp);
      try {
        // Product photos are external URLs, which the harness blocks; the card then swaps the <img> for a placeholder.
        // Record each card <img> as it is inserted, before that happens.
        await page.evaluateOnNewDocument(() => {
          window.__cardImgs = [];
          new MutationObserver((muts) => {
            for (const m of muts) for (const n of m.addedNodes) {
              if (!(n instanceof Element)) continue;
              const imgs = n.tagName === "IMG" ? [n] : [...n.querySelectorAll("img")];
              for (const i of imgs) if (i.closest(".product-card, .bike-product-card")) window.__cardImgs.push([i.getAttribute("loading"), i.getAttribute("decoding")]);
            }
          }).observe(document, { childList: true, subtree: true });
        });
        await page.goto(BASE + "/shop", { waitUntil: "load" });
        await page.waitForSelector(".product-card, .bike-product-card", { timeout: 30000 }).catch(() => {});
        await settle(page);
        const cardImgs = await page.evaluate(() => window.__cardImgs);
        check(`[${vp.label}] shop card images are lazy + async`, cardImgs.length > 0 && cardImgs.every(([l, d]) => l === "lazy" && d === "async"), `${cardImgs.length} cards`);
        check(`[${vp.label}] shop has no horizontal overflow`, await noOverflow(page));
        await page.screenshot({ path: shot(`shop-${vp.label}.png`) });
        check(`[${vp.label}] shop: no page errors / writes`, stats.pageErrors.length === 0 && stats.writes === 0, stats.pageErrors.join(" | "));
      } finally { await page.close(); }
    }

    /* ---------------- About (30 MB video must not preload) */
    await server.ensureAlive();
    {
      const { page, requested } = await open(browser, vp);
      try {
        await page.goto(BASE + "/about", { waitUntil: "load" });
        await page.waitForSelector("video", { timeout: 60000 });
        await sleep(1500);
        const video = await page.$eval("video", (v) => ({ preload: v.getAttribute("preload"), poster: v.getAttribute("poster") }));
        check(`[${vp.label}] about video is preload=none with a poster`, video.preload === "none" && !!video.poster, JSON.stringify(video));
        check(`[${vp.label}] about video bytes not requested on load`, !requested.some((u) => u.includes("sudhir_video.mp4")));
        check(`[${vp.label}] about has no horizontal overflow`, await noOverflow(page));
      } finally { await page.close(); }
    }

    /* ---------------- Community hero */
    await server.ensureAlive();
    {
      const { page } = await open(browser, vp);
      try {
        await page.goto(BASE + "/community", { waitUntil: "load" });
        await page.waitForSelector('img[alt="ProBikers rider pausing on a ride"]', { timeout: 60000 });
        await page.waitForFunction(() => document.querySelector('img[alt="ProBikers rider pausing on a ride"]').complete, { timeout: 30000 }).catch(() => {});
        await sleep(500);
        const hero = await imgAttrs(page, 'img[alt="ProBikers rider pausing on a ride"]');
        check(`[${vp.label}] community hero is fetchpriority=high and loaded`, hero.fetchpriority === "high" && hero.complete && hero.naturalWidth > 0, JSON.stringify(hero));
        check(`[${vp.label}] community has no horizontal overflow`, await noOverflow(page));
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
