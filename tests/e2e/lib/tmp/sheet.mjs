// usage: node sheet.mjs out.png "label|url" ...   (renders images in a row, inside the site's origin to mimic embedding)
import puppeteer from "puppeteer"; import { ensureServer, BASE } from "../harness.mjs";
const [out, ...items] = process.argv.slice(2);
const srv = await ensureServer(); const b = await puppeteer.launch({ headless: true }); const p = await b.newPage();
await p.setViewport({ width: Math.min(1500, 250 * Math.min(items.length, 6)), height: 270 * Math.ceil(items.length / 6) });
await p.goto(BASE + "/about", { waitUntil: "domcontentloaded" });
await p.evaluate((items) => { document.body.innerHTML = `<div style="display:flex;flex-wrap:wrap;background:#111">${items.map((s) => { const [l, u] = s.split("|"); return `<div style="width:248px;height:268px;border:1px solid #555;background:#fff"><div style="font:11px sans-serif;background:#222;color:#fff;height:26px">${l}</div><img src="${u}" style="width:246px;height:238px;object-fit:contain"></div>`; }).join("")}</div>`; }, items);
await new Promise((r) => setTimeout(r, 5000));
const broken = await p.evaluate(() => [...document.querySelectorAll("img")].map((i, k) => (i.naturalWidth ? null : k)).filter((x) => x !== null));
await p.screenshot({ path: out }); console.log("broken tiles:", broken.join(",") || "none");
await b.close(); await srv.stop();
