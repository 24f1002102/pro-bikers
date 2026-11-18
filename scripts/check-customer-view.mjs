/**
 * Customer-eye check against the LIVE data (read-only: the browser only browses).
 * Every published onboarded product must open on /db-product/:id with its name, price and a loaded image, and appear
 * in its listing page; every unpublished one must not open.
 *   node scripts/check-customer-view.mjs
 */
import fs from "fs";
import puppeteer from "puppeteer";
import { ensureServer, sleep, BASE } from "../tests/e2e/lib/harness.mjs";
const D = "data/onboarding-research/";
const plan = Object.fromEntries(JSON.parse(fs.readFileSync(D + "creation-plan.json", "utf8")).map((p) => [p.masterId, p]));
const created = JSON.parse(fs.readFileSync(D + "creation-plan.results.json", "utf8")).filter((r) => r.status === "created");
// published set and current names: the first publication plus every later publish-batch (in order)
const pub = new Set(), names = {};
for (const f of ["publish", ...fs.readdirSync(D).filter((x) => /^publish-batch-\d+\.json$/.test(x)).sort().map((x) => x.replace(/\.json$/, ""))]) {
  if (!fs.existsSync(D + f + ".results.json")) continue;
  const asked = Object.fromEntries(JSON.parse(fs.readFileSync(D + f + ".json", "utf8")).map((x) => [x.masterId, x]));
  for (const r of JSON.parse(fs.readFileSync(D + f + ".results.json", "utf8")).filter((r) => r.status === "published" || r.status === "updated")) {
    if (asked[r.masterId].publish === true) pub.add(r.masterId); else if (asked[r.masterId].publish === false) pub.delete(r.masterId);
    if (asked[r.masterId].newName) names[r.masterId] = asked[r.masterId].newName;
  }
}
for (const [id, n] of Object.entries(names)) plan[id] = { ...plan[id], name: n };
const only = process.argv[2] ? new Set(process.argv[2].split(",")) : null; // optional: check only these master IDs
const srv = await ensureServer(); const b = await puppeteer.launch({ headless: true }); const page = await b.newPage();
await page.setViewport({ width: 1440, height: 900 });
const problems = []; let okPub = 0, okHidden = 0;
const LIST = { accessory: "/accessories", apparel: "/apparels", component: "/components" };
const listed = {};
for (const [type, path] of Object.entries(LIST)) {
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" }); await sleep(3500);
  const names = [];
  for (let g = 0; g < 40; g++) {
    names.push(...(await page.evaluate(() => [...document.querySelectorAll(".product-card, .bike-product-card")].map((c) => (c.querySelector(".product-card-title, .bike-card-title")?.textContent || "").trim().toLowerCase()))));
    const moved = await page.evaluate(() => { const nav = [...document.querySelectorAll("div")].find((d) => d.className.includes("justify-center") && d.className.includes("mt-12") && d.querySelector("button")); const bt = nav ? [...nav.querySelectorAll("button")].pop() : null; if (!bt || bt.disabled) return false; bt.click(); return true; });
    if (!moved) break; await sleep(700);
  }
  listed[type] = names;
}
for (const c of created.filter((c) => !only || only.has(c.masterId))) {
  const p = plan[c.masterId];
  await page.goto(`${BASE}/db-product/${c.productId}`, { waitUntil: "domcontentloaded" }); await sleep(2500);
  const v = await page.evaluate((name) => {
    const t = document.body.textContent.toLowerCase();
    const imgs = [...document.querySelectorAll("img")].filter((i) => i.complete && i.naturalWidth > 50 && !/logo/i.test(i.src));
    return { here: location.pathname, hasName: t.includes(name.toLowerCase()), price: t.replace(/,/g, ""), imgs: imgs.map((i) => i.src) };
  }, p.name);
  if (pub.has(c.masterId)) {
    const errs = [];
    if (!v.here.includes(c.productId)) errs.push("page redirected");
    if (!v.hasName) errs.push("name not shown");
    if (!v.price.includes(String(p.price))) errs.push(`price ${p.price} not shown`);
    const want = (await (async () => p.images[0])()) ;
    if (!v.imgs.length) errs.push("no image loaded");
    if (!listed[p.type].some((n) => n.includes(p.name.toLowerCase().slice(0, 18)))) errs.push(`not in ${LIST[p.type]} listing`);
    if (errs.length) problems.push(`${c.masterId} ${p.name}: ${errs.join(", ")}`); else okPub++;
  } else {
    if (v.here.includes(c.productId) || listed[p.type].includes(p.name.toLowerCase())) problems.push(`${c.masterId} UNPUBLISHED but visible`); else okHidden++;
  }
}
await b.close(); await srv.stop();
console.log(`published OK: ${okPub}/${only ? [...only].filter((x) => pub.has(x)).length : pub.size}; unpublished hidden: ${okHidden}/${created.length - pub.size}`);
console.log(problems.length ? problems.join("\n") : "no problems");
process.exitCode = problems.length ? 1 : 0;
