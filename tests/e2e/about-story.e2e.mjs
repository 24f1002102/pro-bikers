/**
 * About page scroll story (src/components/about/story), against the fake Supabase harness.
 *
 * At 1440x900 and 390x844:
 *   - one <h1>, no page/console errors, no horizontal overflow;
 *   - scrolling to each scene shows that scene (aria-live chapter), with the odometer, rail and counters in step;
 *   - scrolling back up reverses them (odometer back to 1975, counters back to 0);
 *   - the story unpins straight into the next About section (no blank gap);
 *   - /about#stats lands on the "Today" scene.
 * Reduced motion: no pinning, every scene's copy visible, final numbers shown.
 *
 * Screenshots: docs/testing/about-story/.
 */
import fs from "fs";
import { fileURLToPath } from "url";
import { launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = new URL("../../docs/testing/about-story/", import.meta.url);
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (page, name) => page.screenshot({ path: fileURLToPath(new URL(name, SHOTS)) });

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

// Scene starts on the master timeline (vh of scroll) — mirrors aboutStory.config.ts defaults.
const SCENES = [
  { id: "establish", at: 40, chapter: "Our Journey" },
  { id: "tracking", at: 225, chapter: "1975" },
  { id: "race-1994", at: 395, chapter: "1994 to 2012" },
  { id: "race-2000", at: 480, chapter: "1994 to 2012" },
  { id: "race-2012", at: 575, chapter: "1994 to 2012" },
  { id: "workshop", at: 670, chapter: "Craft and trust" },
  { id: "explore", at: 830, chapter: "Today" },
  { id: "beacon", at: 960, chapter: "National Winner 2025" },
  { id: "endcard", at: 1060, chapter: "National Winner 2025" },
];
const TOTAL = 1070;

const state = (page) =>
  page.evaluate(() => {
    const strips = [...document.querySelectorAll("[data-odo-strip]")];
    const digits = strips.map((s) => {
      const m = /translate3d\(0(?:px)?, (-?[\d.]+)em/.exec(s.style.transform);
      return m ? Math.round(-parseFloat(m[1])) % 10 : NaN;
    });
    const live = document.querySelector("#journey [aria-live]")?.textContent || "";
    const lit = document.querySelectorAll("[data-rail-year].is-lit").length;
    const counters = [...document.querySelectorAll("[data-counter]")].map((c) => c.textContent);
    const visible = [...document.querySelectorAll("[data-scene]")]
      .filter((s) => getComputedStyle(s).visibility === "visible")
      .map((s) => s.dataset.scene);
    return { year: digits.join(""), live, lit, counters, visible, overflow: document.documentElement.scrollWidth - innerWidth };
  });

const scrollToVh = async (page, vh) => {
  await page.evaluate((vh) => window.scrollTo({ top: (vh * innerHeight) / 100, behavior: "instant" }), vh);
  await sleep(1300); // scrub smoothing is 0.6s
};

const server = await ensureServer();
const browser = await launch();
try {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const { page, stats } = await openPage(browser, { width: w, height: h });
    await page.goto(`${BASE}/about`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-scene='establish'] h1", { timeout: 20000 });
    await sleep(1800);
    const tag = `@${w}`;
    const h1s = await page.evaluate(() => [...document.querySelectorAll("h1")].map((x) => x.textContent.replace(/\s+/g, " ").trim()));
    check(`${tag}: exactly one <h1>, the story headline`, h1s.length === 1 && /Our Journey/.test(h1s[0]), h1s.join(" | "));
    check(`${tag}: pinned mode`, await page.evaluate(() => !!document.querySelector(".pin-spacer [data-scene]")));

    for (const s of SCENES) {
      await scrollToVh(page, s.at);
      const st = await state(page);
      check(`${tag} ${s.id}: chapter announced`, st.live.includes(s.chapter), st.live);
      check(`${tag} ${s.id}: no horizontal overflow`, st.overflow <= 1, `${st.overflow}px`);
      if (s.id === "tracking") check(`${tag} tracking: odometer 1975, one rail year lit`, st.year === "1975" && st.lit === 1, `${st.year} lit=${st.lit}`);
      if (s.id === "race-1994") check(`${tag} race: odometer rolled to 1994`, st.year === "1994", st.year);
      if (s.id === "race-2000") check(`${tag} race: odometer rolled to 2000`, st.year === "2000", st.year);
      if (s.id === "race-2012") check(`${tag} race: odometer 2012, four rail years lit`, st.year === "2012" && st.lit === 4, `${st.year} lit=${st.lit}`);
      if (s.id === "explore") check(`${tag} explore: counters reached 50,000+ / 50+`, st.counters[0] === "50,000+" && st.counters[1] === "50+", st.counters.join(" "));
      if (s.id === "beacon") check(`${tag} beacon: odometer 2025, all rail years lit`, st.year === "2025" && st.lit === 5, `${st.year} lit=${st.lit}`);
      await shot(page, `${s.id}-${w}.png`);
    }

    // Mid-count: counters are scroll-tied (between 0 and the target).
    await scrollToVh(page, 755);
    const mid = await state(page);
    const midN = Number((mid.counters[0] || "").replace(/[^\d]/g, ""));
    check(`${tag} explore: counter is mid-way at mid-scene`, midN > 0 && midN < 50000, mid.counters[0]);

    // Reverse: back to 1975 and counters back to 0.
    await scrollToVh(page, 225);
    const back = await state(page);
    check(`${tag} reverse: odometer back to 1975 and counters back to 0`, back.year === "1975" && back.counters.every((c) => c.startsWith("0")), `${back.year} ${back.counters.join(" ")}`);
    check(`${tag} reverse: only the tracking scene layer painted`, back.visible.includes("tracking") && !back.visible.includes("beacon"), back.visible.join(","));

    // Clean unpin: just past the end, the next section starts right below the stage (no blank space).
    await scrollToVh(page, TOTAL + 5);
    const after = await page.evaluate(() => {
      const next = [...document.querySelectorAll("section")].find((s) => /In Action/.test(s.textContent || ""));
      const stage = document.querySelector("#journey .pin-spacer > div");
      const r = next.getBoundingClientRect();
      const sr = stage.getBoundingClientRect();
      return { nextTop: Math.round(r.top), stageBottom: Math.round(sr.bottom), vh: innerHeight };
    });
    check(`${tag} unpin: next section follows the stage with no gap`, Math.abs(after.nextTop - after.stageBottom) <= 2 && after.nextTop < after.vh, JSON.stringify(after));
    await page.evaluate(() => window.scrollBy({ top: innerHeight * 0.6, behavior: "instant" }));
    await sleep(500);
    await shot(page, `after-story-${w}.png`);

    check(`${tag}: no page/console errors, no writes`, stats.pageErrors.length === 0 && stats.consoleErrors.length === 0 && stats.writes === 0, [...stats.pageErrors, ...stats.consoleErrors].join(" | "));
    await page.close();

    // #stats deep link (header "Our Impact")
    const { page: p2 } = await openPage(browser, { width: w, height: h });
    await p2.goto(`${BASE}/about#stats`, { waitUntil: "domcontentloaded" });
    await p2.waitForSelector("[data-scene='establish'] h1", { timeout: 20000 });
    await sleep(3000);
    const deep = await state(p2);
    check(`${tag} /about#stats lands on the "Today" scene`, deep.live.includes("Today"), deep.live);
    await p2.close();
  }

  // Reduced motion: static vertical page.
  for (const w of [1440, 390]) {
    const { page, stats } = await openPage(browser, { width: w, height: 900 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.goto(`${BASE}/about`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-scene='establish'] h1", { timeout: 20000 });
    await sleep(1500);
    const r = await page.evaluate(() => ({
      pinned: !!document.querySelector(".pin-spacer"),
      mode: document.querySelector("#journey")?.getAttribute("data-mode"),
      counters: [...document.querySelectorAll("[data-counter]")].map((c) => c.textContent),
      text: document.querySelector("#journey").innerText,
      overflow: document.documentElement.scrollWidth - innerWidth,
      odometer: !!document.querySelector("[data-odometer]"),
    }));
    const copy = ["Our Journey", "Balaji Cycles", "1994", "Vissu", "Pro-Bikers", "Craft & trust", "Authorized Dealer", "Happy Cyclists", "L. B. Suresh Kumar", "Diamond Category Performer", "Visit the store"];
    const missing = copy.filter((c) => !r.text.toLowerCase().includes(c.toLowerCase()));
    check(`reduced @${w}: static mode, nothing pinned, no odometer`, r.mode === "static" && !r.pinned && !r.odometer);
    check(`reduced @${w}: all story copy present`, missing.length === 0, missing.join(", "));
    check(`reduced @${w}: final numbers shown`, r.counters[0] === "50,000+" && r.counters[1] === "50+", r.counters.join(" "));
    check(`reduced @${w}: no overflow, no errors`, r.overflow <= 1 && stats.pageErrors.length === 0 && stats.consoleErrors.length === 0, [...stats.pageErrors, ...stats.consoleErrors].join(" | "));
    await page.screenshot({ path: fileURLToPath(new URL(`reduced-motion-${w}.png`, SHOTS)), fullPage: true });
    await page.close();
  }
} finally {
  await browser.close();
  await server.stop?.();
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
