/**
 * Shared helpers for the browser tests: dev-server start-up, a fake Supabase (served from the frozen fixture, so
 * the tests are repeatable and never touch the live database), and small page helpers.
 *
 * Safety: every request to Supabase is answered locally. Nothing is forwarded, and any write (POST/PATCH/PUT/DELETE)
 * is refused and counted, so a test run can never create, change or delete data.
 */
import fs from "fs";
import { spawn } from "child_process";
import puppeteer from "puppeteer";
import { makeProfileDir, removeProfileDir } from "./profile.mjs";

export const BASE = process.env.TEST_BASE_URL || "http://localhost:8080";
export const FIXTURE = JSON.parse(fs.readFileSync(new URL("../../fixtures/catalogue.fixture.json", import.meta.url), "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

async function reachable(url) {
  try { const r = await fetch(url); return r.ok; } catch { return false; }
}

const SERVER_LOG = new URL("./.server.log", import.meta.url);

/**
 * Uses the dev server if it is already running, otherwise starts one (output goes to tests/e2e/lib/.server.log) and
 * stops it afterwards. `ensureAlive()` is called before every test and restarts a server that has gone away.
 */
export async function ensureServer() {
  let child = null;
  const start = async () => {
    const port = new URL(BASE).port || "8080";
    const log = fs.openSync(SERVER_LOG, "a");
    child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "--port", port, "--strictPort"], { stdio: ["ignore", log, log], shell: process.platform === "win32" });
    for (let i = 0; i < 120; i++) { if (await reachable(BASE)) return; await sleep(500); }
    throw new Error(`Dev server did not start on ${BASE} (see ${SERVER_LOG.pathname})`);
  };
  if (!(await reachable(BASE))) await start();
  const stop = async () => { if (child) { try { spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { child.kill(); } } };
  return {
    started: !!child,
    stop,
    restarts: 0,
    async ensureAlive() { if (await reachable(BASE)) return; this.restarts++; await stop(); await start(); },
  };
}

/** Minimal PostgREST emulation for the query shapes the site uses (eq / neq filters, order, limit). */
function queryProducts(urlStr, accept) {
  const u = new URL(urlStr);
  let rows = [...FIXTURE];
  for (const [key, val] of u.searchParams) {
    if (["select", "order", "limit", "offset"].includes(key)) continue;
    const m = val.match(/^(eq|neq)\.(.*)$/);
    if (!m) continue;
    rows = rows.filter((r) => (m[1] === "eq" ? String(r[key]) === m[2] : String(r[key]) !== m[2]));
  }
  const order = u.searchParams.get("order");
  if (order) {
    const [col, dir] = order.split(".");
    rows.sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (dir === "desc" ? -1 : 1));
  }
  const limit = Number(u.searchParams.get("limit"));
  if (limit) rows = rows.slice(0, limit);
  const single = (accept || "").includes("vnd.pgrst.object");
  return { status: 200, body: single ? (rows[0] ?? null) : rows };
}

/**
 * Opens a page wired to the fake Supabase. `stats.writes` counts refused write attempts.
 *
 * `rpcHandlers` is an **opt-in** addition (default `{}`): a map of RPC function name -> `(body, req) => ({status,
 * body})` used to answer `POST /rest/v1/rpc/<name>`. When a name has no handler, or the option is omitted
 * entirely, the request falls through to the pre-existing "writes are disabled" 403 — default behaviour for
 * every other test is byte-for-byte unchanged.
 *
 * `restHandlers` is a second **opt-in** addition (default `{}`, Phase 3 / T-P03-A3-01): a map of REST/Auth
 * resource name -> `(url, req) => ({status, body})` used to answer `GET /rest/v1/<name>` or `GET /auth/v1/<name>`
 * (e.g. `{ orders: () => ({ body: [...] }), order_status_history: () => ({ body: [...] }), user: () => ({ body:
 * {...} }) }`). It is checked before the existing `db_products` branch. When a name has no handler, or the
 * option is omitted entirely, the request falls through to the existing behaviour (the `db_products` emulation,
 * or the generic `[]` body) — default behaviour for every other test is unchanged.
 *
 * `writeHandlers` is a third **opt-in** addition (default `{}`, feature/email-notifications): a map of table name
 * -> `(body, req) => ({status, body})` used to answer a POST/PATCH/PUT/DELETE to `/rest/v1/<table>` (never
 * `/rest/v1/rpc/...`, which `rpcHandlers` owns). Nothing is stored: the handler only shapes the fake response so a
 * test can exercise the app's success path and inspect what the app tried to write. A write to a table with no
 * handler is still refused and counted in `stats.writes`, exactly as before.
 *
 * `authHandlers` is a fourth **opt-in** addition (default `{}`, Phase 9 / T-P09-A1-01): a map of GoTrue
 * endpoint name -> `(body, req) => ({status, body})` used to answer a POST to `/auth/v1/<name>` (e.g.
 * `{ token: () => ({ body: { access_token, token_type, expires_in, refresh_token, user } }) }` for
 * `signInWithPassword`/`signUp`). This lets a test simulate a successful login/sign-up without ever reaching
 * real Supabase. When a name has no handler, or the option is omitted entirely, the request falls through to
 * the existing "writes are disabled" 403 -- default behaviour for every other test is unchanged.
 *
 * `functionHandlers` is a fifth **opt-in** addition (default `{}`, Phase 10 / Razorpay): a map of Edge Function
 * name -> `(body, req) => ({status, body})` used to answer a POST to `/functions/v1/<name>` (what
 * `supabase.functions.invoke` sends). When a name has no handler, the request falls through to the existing
 * "writes are disabled" 403, exactly as before.
 */
export async function openPage(browser, { width = 1440, height = 900, rpcHandlers = {}, restHandlers = {}, writeHandlers = {}, authHandlers = {}, functionHandlers = {} } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  const stats = { writes: 0, dbReads: 0, pageErrors: [], consoleErrors: [] };
  page.on("pageerror", (e) => stats.pageErrors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) stats.consoleErrors.push(m.text().slice(0, 200)); });
  await page.setRequestInterception(true);
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "access-control-expose-headers": "*" };
  page.on("request", (req) => {
    const url = req.url();
    const local = url.startsWith(BASE) || url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("ws://localhost") || url.startsWith("http://localhost");
    if (local) return req.continue();
    if (/\.supabase\.co\//.test(url)) {
      if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: CORS });
      const rpcMatch = req.method() === "POST" && url.match(/\/rest\/v1\/rpc\/([^/?]+)/);
      if (rpcMatch && rpcHandlers[rpcMatch[1]]) {
        let body = {};
        try { body = JSON.parse(req.postData() || "{}"); } catch { /* ignore malformed body */ }
        const r = rpcHandlers[rpcMatch[1]](body, req);
        return req.respond({ status: r.status ?? 200, headers: CORS, contentType: "application/json", body: JSON.stringify(r.body) });
      }
      const writeMatch = ["POST", "PATCH", "PUT", "DELETE"].includes(req.method()) && url.match(/\/rest\/v1\/([^/?]+)/);
      if (writeMatch && writeMatch[1] !== "rpc" && writeHandlers[writeMatch[1]]) {
        let body = null;
        try { body = JSON.parse(req.postData() || "null"); } catch { /* ignore malformed body */ }
        const r = writeHandlers[writeMatch[1]](body, req);
        return req.respond({ status: r.status ?? 201, headers: CORS, contentType: "application/json", body: r.body === undefined ? "" : JSON.stringify(r.body) });
      }
      const authMatch = req.method() === "POST" && url.match(/\/auth\/v1\/([^/?]+)/);
      if (authMatch && authHandlers[authMatch[1]]) {
        let body = {};
        try { body = JSON.parse(req.postData() || "{}"); } catch { /* ignore malformed body */ }
        const r = authHandlers[authMatch[1]](body, req);
        return req.respond({ status: r.status ?? 200, headers: CORS, contentType: "application/json", body: JSON.stringify(r.body) });
      }
      const fnMatch = req.method() === "POST" && url.match(/\/functions\/v1\/([^/?]+)/);
      if (fnMatch && functionHandlers[fnMatch[1]]) {
        let body = {};
        try { body = JSON.parse(req.postData() || "{}"); } catch { /* ignore malformed body */ }
        const r = functionHandlers[fnMatch[1]](body, req);
        return req.respond({ status: r.status ?? 200, headers: CORS, contentType: "application/json", body: JSON.stringify(r.body) });
      }
      if (req.method() !== "GET") { stats.writes++; return req.respond({ status: 403, headers: CORS, contentType: "application/json", body: JSON.stringify({ message: "writes are disabled in tests" }) }); }
      const restMatch = url.match(/\/(?:rest|auth)\/v1\/([^/?]+)/);
      if (restMatch && restHandlers[restMatch[1]]) {
        const r = restHandlers[restMatch[1]](url, req);
        return req.respond({ status: r.status ?? 200, headers: CORS, contentType: "application/json", body: JSON.stringify(r.body) });
      }
      if (/\/rest\/v1\/db_products/.test(url)) {
        stats.dbReads++;
        const r = queryProducts(url, req.headers()["accept"]);
        return req.respond({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(r.body) });
      }
      return req.respond({ status: 200, headers: CORS, contentType: "application/json", body: "[]" }); // sales, reviews, queries, auth …
    }
    return req.abort(); // external images, fonts, analytics: not needed and would make runs depend on the network
  });
  return { page, stats };
}

let unexpectedExitHooked = false;
/** Guarantees a non-zero exit code once Chrome has died on its own, whatever the suite's own counters say. */
function failRunOnExit() {
  if (unexpectedExitHooked) return;
  unexpectedExitHooked = true;
  process.on("exit", () => { if (!process.exitCode) process.exitCode = 1; });
}

/**
 * Launches headless Chrome with a harness-owned profile directory (see `./profile.mjs` for why). The returned object
 * is the normal Puppeteer `Browser`; only `close()` is wrapped, so it also removes the profile and tolerates
 * Windows' EBUSY/EPERM while doing so.
 *
 * If the DevTools connection drops WITHOUT `close()` having been called (Chrome crashed, or the connection was lost while
 * Chrome kept running), this prints a `BROWSER-CRASH` line and forces
 * the process to exit non-zero. The checks that were still running fail with "Connection closed" and keep counting as
 * failures. Nothing is relaunched or retried, so a crash is never hidden.
 */
export async function launch() {
  const userDataDir = makeProfileDir();
  let browser;
  try {
    // Opt-in diagnostics, both off by default:
    //   E2E_CHROME_STDERR=1  pipes Chrome's own stderr into the test output;
    //   E2E_CHROME_PIPE=1    talks to Chrome over stdio pipes instead of a localhost WebSocket (candidate mitigation for
    //                        the DevTools connection dropping while Chrome is still alive, seen on a loaded Windows machine).
    browser = await puppeteer.launch({
      headless: true,
      userDataDir,
      dumpio: process.env.E2E_CHROME_STDERR === "1",
      pipe: process.env.E2E_CHROME_PIPE === "1",
    });
  } catch (e) {
    await removeProfileDir(userDataDir).catch(() => {});
    throw e;
  }
  let closing = false;
  const proc = browser.process();
  browser.on("disconnected", () => {
    if (closing) return;
    failRunOnExit();
    // The gap between this line and the "process exited" line tells the cases apart: Chrome dying exits within about a
    // second, while a lost connection to a still-running Chrome only ends when Puppeteer stops it (on Windows with
    // `taskkill /F`, which reports exit code 1, so the exit code alone says nothing).
    const lostAt = Date.now();
    console.error(`BROWSER-CRASH  ${new Date(lostAt).toISOString()} DevTools connection to Chrome (pid ${proc?.pid}) lost unexpectedly; the remaining checks will error and this suite exits non-zero`);
    proc?.once("exit", (code, signal) => {
      const secs = ((Date.now() - lostAt) / 1000).toFixed(1);
      console.error(`BROWSER-CRASH  ${new Date().toISOString()} Chrome process exited ${secs}s after the connection was lost (code=${code}, signal=${signal})${Number(secs) > 5 ? "; Chrome outlived the connection, so this was a lost DevTools connection, not a Chrome crash" : ""}`);
      removeProfileDir(userDataDir, { warn: () => {} }).catch(() => {}); // best effort; a later close() also tries
    });
  });
  const close = browser.close.bind(browser);
  browser.close = async () => {
    closing = true;
    try { await close(); } finally { await removeProfileDir(userDataDir); }
  };
  return browser;
}

/* ------------------------------------------------------------------ page helpers */

/**
 * Tracks (on the page object itself, once per page) how many requests to the fake db_products endpoint are
 * currently in flight. `settle` uses this to know whether the catalogue fetch behind the current view has
 * actually finished, rather than guessing from a fixed delay. This only *observes* request/requestfinished/
 * requestfailed events; it never calls continue/respond/abort, so it does not touch `openPage`'s own
 * interception handler (which still owns responding to the request).
 */
function trackDbProducts(page) {
  if (page.__dbProductsTracked) return;
  page.__dbProductsTracked = true;
  page.__dbProductsInFlight = 0;
  const isTarget = (url) => /\/rest\/v1\/db_products/.test(url);
  const done = (req) => { if (isTarget(req.url())) page.__dbProductsInFlight = Math.max(0, page.__dbProductsInFlight - 1); };
  page.on("request", (req) => { if (isTarget(req.url())) page.__dbProductsInFlight++; });
  page.on("requestfinished", done);
  page.on("requestfailed", done);
}

/**
 * Waits for the product grid (or the empty state) to settle after navigation or a filter change.
 *
 * The pages show a fixed-time loading skeleton that is not tied to when the underlying product fetch actually
 * resolves, so the grid can briefly read as the empty state ("No Matches Found") before real data arrives (the
 * skeleton disappears on its own timer regardless of whether the fetch is done). Waiting for the skeleton to
 * disappear is therefore not enough: this also waits for any catalogue fetch that is still in flight to finish,
 * then gives the page a brief moment to re-render with it.
 */
export async function settle(page) {
  trackDbProducts(page);
  await sleep(250);
  await page.waitForFunction(() => !document.querySelector(".animate-pulse") && (document.querySelector(".product-card, .bike-product-card") || /No Matches Found|No products/i.test(document.body.innerText)), { timeout: 20000 }).catch(() => {});
  await sleep(350);
  for (let i = 0; i < 40 && page.__dbProductsInFlight > 0; i++) await sleep(150);
  await sleep(200);
}

/** Cards currently on screen: [{ title, price }] */
export async function readCards(page) {
  return page.evaluate(() => [...document.querySelectorAll(".product-card, .bike-product-card")].map((c) => ({
    title: (c.querySelector(".product-card-title, .bike-card-title")?.textContent || "").trim(),
    // a product on sale shows an old and a current price; the current one is what a customer pays
    price: Number(((c.querySelector(".current-price")?.textContent || c.querySelector(".product-card-price, .bike-card-price")?.textContent || "").replace(/[^\d]/g, "")) || NaN),
  })));
}

/** Every result across all pages (clicks the pagination "next" control). */
export async function readAllResults(page) {
  const all = [];
  for (let guard = 0; guard < 40; guard++) {
    all.push(...(await readCards(page)));
    const moved = await page.evaluate(() => {
      const nav = [...document.querySelectorAll("div")].find((d) => d.className.includes("justify-center") && d.className.includes("mt-12") && d.querySelector("button"));
      if (!nav) return false;
      const btns = [...nav.querySelectorAll("button")];
      const next = btns[btns.length - 1];
      if (!next || next.disabled) return false;
      next.click();
      return true;
    });
    if (!moved) break;
    await sleep(500);
  }
  return all;
}

/** The "N products found" / "Showing N items" total the page itself reports (null if not shown). */
export async function reportedCount(page) {
  return page.evaluate(() => {
    const t = document.body.textContent || "";
    const m = t.match(/\((\d+) products? found\)/) || t.match(/Showing\s*(\d+)\s*items/);
    return m ? Number(m[1]) : null;
  });
}

/** Clicks the visible element (inside `scope`) whose own text equals `text`. */
export async function clickText(page, text, scope = "body") {
  // Under load the scope (e.g. the Shop sidebar <aside>) can mount after the product grid has settled. Wait for it,
  // so a slow render is not reported as "Cannot read properties of null". A scope that never appears still fails below.
  await page.waitForSelector(scope, { timeout: 15000 }).catch(() => {});
  const ok = await page.evaluate((text, scope) => {
    const root = document.querySelector(scope);
    if (!root) return "no-scope";
    const same = (e) => e.textContent.replace(/\s+/g, " ").trim() === text;
    // the deepest visible element carrying exactly this text (a button with an icon still counts)
    const el = [...root.querySelectorAll("span, button, a, label, div, p")].find((e) => same(e) && e.offsetParent !== null && ![...e.children].some(same));
    if (!el) return false;
    el.click();
    return true;
  }, text, scope);
  if (ok === "no-scope") throw new Error(`"${scope}" never appeared on the page (looking for "${text}")`);
  if (!ok) throw new Error(`Could not find "${text}" in ${scope}`);
  await settle(page);
}

export const titles = (cards) => cards.map((c) => c.title);
export const norm = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();
