/**
 * Preview of the KB30833 draft (scripts/add-kb30833.mjs) in the running dev site, WITHOUT touching
 * the live database: the browser's Supabase db_products reads get the draft row added to them, and
 * every write request (POST/PATCH/PUT/DELETE) to db_products is aborted.
 *
 * The real price is not confirmed, so the page shows "Price to be confirmed" instead of any number
 * (the row carries price 0 internally only because the app formats price as a number). A banner
 * marks the page as an unpublished preview. Images stay empty until an authorised image is supplied.
 *
 * Usage (dev server on http://localhost:8080)
 *   node scripts/preview-kb30833.mjs                 automated check + screenshots (desktop + mobile)
 *   node scripts/preview-kb30833.mjs --open          opens a browser window on the draft for manual review
 *   optional: --out <dir> for screenshots (default: ./preview-kb30833)
 */
import puppeteer from "puppeteer";
import fs from "fs";
import { product } from "./add-kb30833.mjs";

const BASE = "http://localhost:8080";
const TEST_ID = "00000000-0000-4000-8000-000000b30833";
const args = process.argv.slice(2);
const open = args.includes("--open");
const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : "preview-kb30833";

const row = { ...product, id: TEST_ID, price: 0, created_at: new Date().toISOString() };
const CORS = { "access-control-allow-origin": BASE, "access-control-allow-credentials": "true", "access-control-expose-headers": "content-range" };

// Runs inside the page: replaces the draft's numeric price with a label and adds the preview banner.
function markDraft(testId) {
  const LABEL = "Price to be confirmed";
  const apply = () => {
    const onDraftPage = location.pathname.endsWith(testId);
    for (const el of document.querySelectorAll("span,p,div")) {
      if (el.children.length || !/^(Rs\.\s?|₹)0$/.test(el.textContent.trim())) continue;
      // Smallest ancestor holding both this price and a product name = that product's card.
      let scope = el.parentElement;
      for (let i = 0; scope && i < 8 && !onDraftPage && !/synapse carbon|rs\.\s?\d.*rs\.\s?\d/is.test(scope.textContent); i++) scope = scope.parentElement;
      if (onDraftPage || (scope && /synapse carbon 4/i.test(scope.textContent))) el.textContent = LABEL;
    }
    if (document.body && !document.getElementById("kb30833-preview-banner")) {
      const b = document.createElement("div");
      b.id = "kb30833-preview-banner";
      b.textContent = "PREVIEW · KB30833 draft · not published · price and image pending";
      b.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#b45309;color:#fff;font:600 12px/1 system-ui;letter-spacing:.06em;text-align:center;padding:8px;pointer-events:none";
      document.body.appendChild(b);
    }
  };
  new MutationObserver(apply).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener("DOMContentLoaded", apply);
}

async function preparePage(page, stats) {
  await page.evaluateOnNewDocument(markDraft, TEST_ID);
  await page.setRequestInterception(true);
  page.on("request", async (req) => {
    const u = req.url();
    if (!u.includes("/rest/v1/db_products")) return req.continue();
    const m = req.method();
    if (m === "OPTIONS" || m === "HEAD") return req.continue(); // CORS preflight / count queries
    if (m !== "GET") { stats.blockedWrites++; return req.abort(); } // nothing is ever written
    if (u.includes(`id=eq.${TEST_ID}`)) {
      const single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
      return req.respond({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(single ? row : [row]) });
    }
    try {
      const r = await fetch(u, { headers: req.headers() });
      let body = await r.text();
      if (r.ok && body.trim().startsWith("[")) body = JSON.stringify([row, ...JSON.parse(body)]);
      req.respond({ status: r.status, headers: { ...CORS, "content-range": r.headers.get("content-range") || "" }, contentType: r.headers.get("content-type") || "application/json", body });
    } catch { req.continue(); }
  });
}

if (open) {
  const browser = await puppeteer.launch({ headless: false, defaultViewport: null });
  const [page] = await browser.pages();
  await preparePage(page, { blockedWrites: 0 });
  await page.goto(`${BASE}/db-product/${TEST_ID}`);
  console.log(`Preview open: ${BASE}/db-product/${TEST_ID} (also listed on /shop). Close the window to exit.`);
} else {
  fs.mkdirSync(out, { recursive: true });
  const browser = await puppeteer.launch({ headless: true });
  const results = {};
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, isMobile: w < 768, hasTouch: w < 1024 });
    const stats = { blockedWrites: 0, errors: [] };
    page.on("pageerror", (e) => stats.errors.push(e.message));
    await preparePage(page, stats);

    await page.goto(`${BASE}/shop`, { waitUntil: "networkidle2", timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1500));
    const card = await page.evaluate(() => {
      const el = [...document.querySelectorAll("h2,h3,div,span")].find((e) => !e.children.length && /synapse carbon 4/i.test(e.textContent));
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      let c = el;
      while (c.parentElement && !/Rs\.|Price to be confirmed/.test(c.innerText)) c = c.parentElement;
      return c.innerText.replace(/\s+/g, " ");
    });
    await new Promise((r) => setTimeout(r, 600));
    await page.screenshot({ path: `${out}/shop-${w}.png` });

    await page.goto(`${BASE}/db-product/${TEST_ID}`, { waitUntil: "networkidle2", timeout: 60000 });
    await new Promise((r) => setTimeout(r, 1500));
    const detail = await page.evaluate(() => {
      const txt = document.body.innerText;
      return {
        title: document.querySelector("h1.product-title")?.textContent,
        price: document.querySelector(".product-price")?.textContent,
        inStock: /In Stock/i.test(txt), sku: /KB30833/.test(txt), size: [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "M"),
        images: document.querySelectorAll(".product-media img").length,
        hscroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    await page.screenshot({ path: `${out}/detail-${w}.png` });
    results[w] = { card, detail, ...stats };
    await page.close();
  }
  await browser.close();
  console.log(JSON.stringify(results, null, 1));
  const ok = Object.values(results).every((r) =>
    r.card?.includes("Price to be confirmed") && !/Rs\.\s?0\b/.test(r.card) && r.detail.price === "Price to be confirmed" &&
    r.detail.title === product.name && r.detail.sku && r.detail.inStock && !r.errors.length && !r.blockedWrites);
  console.log(ok ? `PASS — screenshots in ${out}/` : "FAIL — see results above");
  process.exitCode = ok ? 0 : 1;
}
