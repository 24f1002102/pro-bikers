/**
 * About page ride (src/components/about/ride), against the fake Supabase harness.
 *
 * At 1440x900, 1280x720, 390x844 and 360x740:
 *   - one <h1>, ride mode with a live WebGL canvas, no page/console errors, no writes, no horizontal overflow;
 *   - every beat (all About sections) becomes visible at its scroll position, its content sits fully inside the
 *     stage and clear of the HUD, and every photo is shown whole (rendered aspect = natural aspect, loaded);
 *   - the odometer rolls with the milestones, the impact counters reach their final numbers, scrolling back
 *     rewinds both;
 *   - the stage unpins straight into the footer.
 * Header deep links (#journey, #stats, #timeline, #owner, #achievements, #customers, #team) land on their beat.
 * Reduced motion: no canvas, every section's copy present as a plain page, final numbers shown.
 *
 * Screenshots (JPEG): docs/testing/about-ride/.
 */
import fs from "fs";
import { fileURLToPath } from "url";
import { launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = new URL("../../docs/testing/about-ride/", import.meta.url);
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(name.replace(/\.png$/, ".jpg"), SHOTS)), type: "jpeg", quality: 72 });

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

/** Copy that must be on the page (one or more strings per About section). */
const COPY = [
  "Our Journey",
  "Established 1975",
  "Balaji Cycles by Mr. L Bala Sundaram",
  "Heritage & Key Milestones",
  "Original Spares Pioneer",
  "Mr. Viswanath (Vissu) Joins",
  "Co-founded Tamil Nadu Cycling Club",
  "GCN Award Winner",
  "most trusted premium cycling destinations",
  "Happy Cyclists",
  "Authorized Dealer",
  "Recognized Hub",
  "National Winner 2025",
  "Diamond Category Performer",
  "Carrying Forward a 50-Year Legacy",
  "cycling is truly in our blood",
  "Recognized Nationally & Globally",
  "Scott Week 2026 Awards",
  "Suncross Bikes Milestone 2026",
  "Cannondale LAB71 Limited Edition",
  "5x Trek Dealer Awards 2025",
  "Times of India & GCN Features",
  "Decades of Trust & Community Stories",
  "Ramesh Chandran",
  "Dr. Arvind Nathan",
  "Priya Sundaram",
  "Ajith Kumar",
  "M.K. Stalin",
  "Trisha Krishnan",
  "Meet Our Expert Team",
  "The Pro-Bikers Technical Staff",
  "Retül Fit Specialists",
  "Customer Support",
  "Visit the store",
];

const scrollToTime = (page, t) =>
  page.evaluate((t) => {
    const root = document.querySelector("#journey");
    const stage = root.querySelector("[data-beat]").parentElement;
    const header = innerWidth >= 1024 ? 96 : 80;
    const top = root.getBoundingClientRect().top + scrollY - header;
    scrollTo({ top: top + (t / 100) * stage.clientHeight, behavior: "instant" });
  }, t);

const beatState = (page, id, mobile) =>
  page.evaluate(
    (id, mobile) => {
      const stage = document.querySelector("#journey [data-beat]").parentElement;
      const sr = stage.getBoundingClientRect();
      const beat = document.querySelector(`[data-beat="${id}"]`);
      const visibleBeats = [...document.querySelectorAll("[data-beat]")].filter((b) => getComputedStyle(b).visibility === "visible").map((b) => b.dataset.beat);
      const items = [...beat.querySelectorAll("[data-r]")].filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed");
      const shown = items.filter((el) => el.getBoundingClientRect().width > 0);
      const minOpacity = Math.min(...shown.map((el) => Number(getComputedStyle(el).opacity)));
      // the HUD's top band (pills, and the radar on mobile) must stay clear of content
      const hudBottom = sr.top + (mobile ? 132 : 58);
      const outside = shown
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.left < sr.left - 1 || r.right > sr.right + 1 || r.bottom > sr.bottom + 1 || r.top < hudBottom - 1)
        .map(({ el, r }) => `${el.tagName}.${(el.textContent || "").trim().slice(0, 24)}@${Math.round(r.top - sr.top)},${Math.round(r.bottom - sr.top)}`);
      const photos = [...beat.querySelectorAll("img")]
        .filter((img) => img.getBoundingClientRect().width > 0)
        .map((img) => {
          const r = img.getBoundingClientRect();
          return { src: img.currentSrc.split("/").pop(), complete: img.complete && img.naturalWidth > 0, ratio: r.width / r.height, natural: img.naturalWidth / img.naturalHeight, fit: getComputedStyle(img).objectFit };
        });
      const year = [...document.querySelectorAll("[data-odo]")]
        .map((s) => {
          const m = /translate3d\(0(?:px)?, (-?[\d.]+)%/.exec(s.style.transform);
          return m ? Math.round(-parseFloat(m[1]) / 10) : 0;
        })
        .join("");
      return {
        visibleBeats,
        minOpacity,
        outside,
        photos,
        year,
        counters: [...document.querySelectorAll("[data-count]")].map((c) => c.textContent),
        live: document.querySelector("[data-live]")?.textContent || "",
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    },
    id,
    mobile,
  );

const server = await ensureServer();
const browser = await launch();
try {
  for (const [w, h] of [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [360, 740],
  ]) {
    const tag = `@${w}x${h}`;
    const mobile = w < 1024;
    const { page, stats } = await openPage(browser, { width: w, height: h });
    await page.goto(`${BASE}/about`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#journey[data-mode='ride'] h1", { timeout: 30000 });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#journey canvas")).opacity === "1", { timeout: 30000 });
    await sleep(800);
    const intro = await page.evaluate(() => ({
      h1: [...document.querySelectorAll("h1")].map((x) => x.textContent.replace(/\s+/g, " ").trim()),
      canvas: (() => {
        const c = document.querySelector("#journey canvas");
        return { w: c.width, h: c.height };
      })(),
      video: !!document.querySelector("video"),
    }));
    check(`${tag}: exactly one <h1>, the journey headline`, intro.h1.length === 1 && /Our Journey/i.test(intro.h1[0]), intro.h1.join(" | "));
    check(`${tag}: WebGL canvas sized to the stage`, intro.canvas.w > w * 0.9 && intro.canvas.h > 100, JSON.stringify(intro.canvas));
    check(`${tag}: no video on the page`, !intro.video);
    if (w === 1440 || w === 390) await shot(page, `00-clouds-${w}.png`);

    const beats = await page.evaluate(() => [...document.querySelectorAll("[data-beat]")].map((b) => ({ id: b.dataset.beat, hold: Number(b.dataset.hold) })));
    check(`${tag}: ${beats.length} beats`, beats.length >= 30, String(beats.length));
    for (const b of beats) {
      await scrollToTime(page, b.id === "intro" ? 10 : b.hold + 6);
      // headless Chrome renders WebGL in software (slow frames): wait for the beat to settle instead of a fixed sleep
      await page
        .waitForFunction(
          (id) => {
            const beat = document.querySelector(`[data-beat="${id}"]`);
            if (getComputedStyle(beat).visibility !== "visible") return false;
            const items = [...beat.querySelectorAll("[data-r]")].filter((el) => el.getBoundingClientRect().width > 0);
            return items.length > 0 && items.every((el) => Number(getComputedStyle(el).opacity) > 0.97);
          },
          { timeout: 8000, polling: 100 },
          b.id,
        )
        .catch(() => {});
      await sleep(350);
      const st = await beatState(page, b.id, mobile);
      const photosOk = st.photos.every((p) => p.complete && Math.abs(p.ratio - p.natural) / p.natural < 0.02 && p.fit !== "cover");
      check(
        `${tag} ${b.id}: visible, fully revealed, inside the stage, photos whole`,
        st.visibleBeats.includes(b.id) && st.minOpacity > 0.97 && st.outside.length === 0 && photosOk && st.overflow <= 1,
        `${st.visibleBeats.join(",")} op=${st.minOpacity.toFixed(2)} ${st.outside.join(" ")} ${st.photos.map((p) => `${p.src}:${p.complete ? "ok" : "loading"}:${p.ratio.toFixed(2)}/${p.natural.toFixed(2)}`).join(" ")}`,
      );
      if (b.id === "m-1994") check(`${tag} odometer rolled to 1994`, st.year === "1994", st.year);
      if (b.id === "stats") check(`${tag} counters reached their final numbers`, st.counters.join(" ") === "50+ 50,000+ 100%", st.counters.join(" "));
      if (b.id === "winner") check(`${tag} odometer at 2025`, st.year === "2025", st.year);
      if (w === 1440 || w === 390) {
        const n = String(beats.indexOf(b) + 1).padStart(2, "0");
        if (b.id !== "intro") await shot(page, `${n}-${b.id}-${w}.png`);
      }
    }

    // reverse: back to the start of the ride
    const origin = beats.find((b) => b.id === "origin");
    await scrollToTime(page, origin.hold + 6);
    await sleep(1300);
    const back = await beatState(page, "origin", mobile);
    check(`${tag} reverse: odometer back to 1975, origin visible`, back.year === "1975" && back.visibleBeats.includes("origin"), `${back.year} ${back.visibleBeats}`);

    // unpin: the footer follows the stage directly
    const total = await page.evaluate(() => Number(document.querySelector("#journey").dataset.total));
    await scrollToTime(page, total + 30);
    await sleep(600);
    const after = await page.evaluate(() => {
      const stage = document.querySelector("#journey [data-beat]").parentElement.getBoundingClientRect();
      // the site footer (PageShell: <main> then <Footer>), not a <footer> inside a quote
      const footer = document.querySelector("main").nextElementSibling.getBoundingClientRect();
      return { gap: Math.round(footer.top - stage.bottom), footerTop: Math.round(footer.top), vh: innerHeight };
    });
    check(`${tag} unpin: footer follows the stage with no gap`, Math.abs(after.gap) <= 2 && after.footerTop < after.vh, JSON.stringify(after));
    check(`${tag}: no page/console errors, no writes`, stats.pageErrors.length === 0 && stats.consoleErrors.length === 0 && stats.writes === 0, [...stats.pageErrors, ...stats.consoleErrors].join(" | "));
    await page.close();
  }

  // header deep links
  for (const [hash, beat] of [
    ["journey", "intro"],
    ["timeline", "timeline-intro"],
    ["stats", "stats"],
    ["owner", "leaders-intro"],
    ["achievements", "achievements-intro"],
    ["customers", "customers-intro"],
    ["team", "team-intro"],
  ]) {
    const { page } = await openPage(browser, { width: 1440, height: 900 });
    await page.goto(`${BASE}/about#${hash}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#journey[data-mode='ride']", { timeout: 30000 });
    await page.waitForFunction(() => getComputedStyle(document.querySelector("#journey canvas")).opacity === "1", { timeout: 30000 });
    await sleep(4500);
    const st = await beatState(page, beat, false);
    check(`/about#${hash} lands on "${beat}"`, st.visibleBeats.includes(beat), st.visibleBeats.join(","));
    await page.close();
  }

  // reduced motion: plain page
  for (const w of [1440, 390]) {
    const { page, stats } = await openPage(browser, { width: w, height: 900 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.goto(`${BASE}/about`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#journey[data-mode='static'] h1", { timeout: 30000 });
    await sleep(1200);
    const r = await page.evaluate(() => ({
      canvas: !!document.querySelector("#journey canvas"),
      text: document.querySelector("#journey").innerText,
      counters: [...document.querySelectorAll("[data-count]")].map((c) => c.textContent),
      overflow: document.documentElement.scrollWidth - innerWidth,
      anchors: ["timeline", "stats", "owner", "achievements", "customers", "team"].filter((id) => !document.getElementById(id)),
    }));
    const missing = COPY.filter((c) => !r.text.toLowerCase().includes(c.toLowerCase()));
    check(`reduced @${w}: static page, no canvas`, !r.canvas);
    check(`reduced @${w}: every About section's copy present`, missing.length === 0, missing.join(", "));
    check(`reduced @${w}: final numbers shown`, r.counters.join(" ") === "50+ 50,000+ 100%", r.counters.join(" "));
    check(`reduced @${w}: all deep-link anchors exist`, r.anchors.length === 0, r.anchors.join(","));
    check(`reduced @${w}: no overflow, no errors`, r.overflow <= 1 && stats.pageErrors.length === 0 && stats.consoleErrors.length === 0, [...stats.pageErrors, ...stats.consoleErrors].join(" | "));
    await page.screenshot({ path: fileURLToPath(new URL(`reduced-motion-${w}.jpg`, SHOTS)), fullPage: true, type: "jpeg", quality: 60 });
    await page.close();
  }

  // ride mode also carries every section's copy in the DOM
  {
    const { page } = await openPage(browser, { width: 1440, height: 900 });
    await page.goto(`${BASE}/about`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#journey[data-mode='ride'] h1", { timeout: 30000 });
    const text = await page.evaluate(() => document.querySelector("#journey").textContent);
    const missing = COPY.filter((c) => !text.toLowerCase().includes(c.toLowerCase()));
    check(`ride: every About section's copy is in the sequence`, missing.length === 0, missing.join(", "));
    await page.close();
  }
} finally {
  await browser.close();
  await server.stop?.();
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
