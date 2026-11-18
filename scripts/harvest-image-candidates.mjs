/**
 * Collects candidate product images for products without one, from the pages found in research.
 * Read-only web requests (one per page, polite delay). Shopify shops expose /products/<handle>.js with every variant
 * and its own image, so the colour can be matched; other pages give their og:image.
 *
 *   node scripts/harvest-image-candidates.mjs   → data/onboarding-research/image-candidates.json
 */
import fs from "fs";
const DIR = "data/onboarding-research";
const rows = fs.readFileSync(`${DIR}/no-image-product-websites.csv`, "utf8").replace(/^﻿/, "").split("\r\n").slice(1).filter(Boolean)
  .map((l) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"')))
  .map(([masterId, product, variant, websiteStatus, official, india, international]) => ({ masterId, product, variant, websiteStatus, urls: [official, india, international].join(" ").split(" ").filter(Boolean) }));
const UA = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36", accept: "text/html,application/json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abs = (u, base) => { try { return new URL(u.startsWith("//") ? "https:" + u : u, base).href; } catch { return null; } };

async function candidatesFrom(url) {
  const out = [];
  const m = url.match(/^(https?:\/\/[^/]+)(?:\/[a-z-]+)?\/(?:collections\/[^/]+\/)?products\/([^/?#]+)/i);
  if (m) {
    const r = await fetch(`${m[1]}/products/${m[2]}.js`, { headers: UA, signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (r?.ok && (r.headers.get("content-type") || "").includes("json")) {
      const j = await r.json();
      for (const v of j.variants || []) if (v.featured_image?.src) out.push({ image: abs(v.featured_image.src, url), label: `${j.title} — variant: ${v.title}`, page: url, via: "shopify-variant" });
      if (!out.length) for (const img of (j.images || []).slice(0, 3)) out.push({ image: abs(img, url), label: `${j.title} (product gallery)`, page: url, via: "shopify-gallery" });
      return out;
    }
  }
  const r = await fetch(url, { headers: UA, redirect: "follow", signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!r?.ok) return [{ error: `HTTP ${r?.status ?? "fail"}`, page: url }];
  const html = await r.text();
  const og = html.match(/<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image/i);
  const title = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || html.match(/<title>([^<]+)/i) || [])[1];
  if (og) out.push({ image: abs(og[1].replace(/&amp;/g, "&"), url), label: (title || "").trim().slice(0, 140), page: url, via: "og:image" });
  return out.length ? out : [{ error: "no og:image", page: url }];
}

const result = [];
for (const row of rows) {
  const cands = [];
  for (const u of row.urls.slice(0, 6)) { cands.push(...(await candidatesFrom(u).catch((e) => [{ error: e.message, page: u }]))); await sleep(400); }
  result.push({ ...row, candidates: cands });
  console.log(row.masterId, cands.filter((c) => c.image).length, "candidates");
}
fs.writeFileSync(`${DIR}/image-candidates.json`, JSON.stringify(result, null, 1));
