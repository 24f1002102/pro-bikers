/**
 * Proves the customer-facing half of T-P08-A3-01 (see docs/orchestration/phase-08-contract.md "Slice B"):
 *   - the public Community page never shows the old hardcoded DEFAULT_EVENTS (removed from
 *     useCommunityEvents.ts) -- `community_events` is the only source of truth;
 *   - when the database has no events, a proper empty state is shown (no empty shells, no stale/local events);
 *   - on an event's detail page, the "Register" tab's register button calls
 *     `rpc('register_for_event', {p_event_id})` for a signed-in user and then shows "You're registered";
 *   - the same button redirects a logged-out visitor to `/auth` (with a `redirect` query param) instead of
 *     calling the RPC;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/community.e2e.mjs
 *
 * The signed-in session is seeded the same way as tests/e2e/order-lifecycle.e2e.mjs: a supabase-js v2 session
 * written to the fake project's default storage key (`sb-e2e-fake-auth-token`) via
 * `page.evaluateOnNewDocument`, before the app boots. `community_events` and `event_registrations` GETs are
 * answered locally through the harness's opt-in `restHandlers`; `register_for_event` / `cancel_event_registration`
 * are answered through the existing opt-in `rpcHandlers`. No request ever reaches a real or staging Supabase
 * project.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const USER_ID = "99999999-9999-4999-8999-999999999902";
const EVENT_ID = "88888888-8888-4888-8888-888888888801";

const base64url = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A JWT-shaped (but unsigned) access token: real header/payload, so any `atob`/decode of it succeeds. */
const fakeAccessToken = () => {
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({
    sub: USER_ID,
    email: "alex.rider@example.com",
    aud: "authenticated",
    role: "authenticated",
    exp: 9999999999, // far future
  });
  return `${header}.${payload}.e2e-fake-signature`;
};

const fakeSession = () => ({
  access_token: fakeAccessToken(),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 9999999999, // far future, so supabase-js never tries to refresh
  refresh_token: "e2e-fake-refresh-token",
  user: {
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: "alex.rider@example.com",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
});

const EVENTS_FIXTURE = [
  {
    id: EVENT_ID,
    name: "Community Test Ride",
    description: "A test community ride for e2e coverage.\n\nMore details in the tabs below.",
    banner_image: "https://images.example.com/banner.jpg",
    faqs: "What should I bring? Just show up with your bike.",
    register_details: "Register online or at the store before the event date.",
    rules: "Helmets mandatory. Follow ride leader instructions.",
    event_count: "1 Event",
    date_range: "Dec 2026",
    location: "Chennai",
    reward: "Finisher Badge",
    created_at: "2026-11-01T00:00:00.000Z",
  },
];

const HARDCODED_DEFAULT_EVENT_NAMES = ["The Enduro Series", "50 Days Commute Challenge", "Weekend Coastal Ride"];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const capturedRegisterBodies = [];
let registerCallCount = 0;
const capturedCancelBodies = [];
let cancelCallCount = 0;

const rpcHandlers = {
  register_for_event: (body) => {
    capturedRegisterBodies.push(body);
    registerCallCount++;
    return { status: 200, body: { event_id: body.p_event_id, status: "registered" } };
  },
  cancel_event_registration: (body) => {
    capturedCancelBodies.push(body);
    cancelCallCount++;
    return { status: 200, body: { event_id: body.p_event_id, status: "cancelled" } };
  },
};

/** Keyed by the events this run should answer `community_events` with; `event_registrations` always starts
 * with no existing row, so a signed-in test always begins from the "not registered" state. */
const makeHandlers = (events) => ({
  rpcHandlers,
  restHandlers: {
    community_events: () => ({ body: events }),
    event_registrations: () => ({ body: [] }),
    user: () => ({ body: fakeSession().user }),
  },
});

/** Seeds the fake signed-in session (when `loggedIn`) before the app's first script runs, then opens Community. */
const openCommunity = async (browser, { events = EVENTS_FIXTURE, loggedIn = false, ...opts } = {}) => {
  const { page, stats } = await openPage(browser, { ...makeHandlers(events), ...opts });
  // Always clear localStorage first: pages share the browser's default context, so a session seeded by an
  // earlier test (e.g. the signed-in Register test) would otherwise leak into a later logged-out page.
  await page.evaluateOnNewDocument((raw) => {
    try {
      localStorage.clear();
      if (raw) localStorage.setItem("sb-e2e-fake-auth-token", raw);
    } catch {
      /* ignore */
    }
  }, loggedIn ? JSON.stringify(fakeSession()) : null);
  await page.goto(`${BASE}/community`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
  await page
    .waitForFunction(() => !/Loading community events\.\.\./.test(document.body.innerText), { timeout: 20000 })
    .catch(() => {});
  await sleep(600);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  // ---- No hardcoded default events, and a proper empty state when the DB has none ----
  {
    const { page } = await openCommunity(browser, { events: [] });
    const bodyText = await page.evaluate(() => document.body.innerText);

    for (const name of HARDCODED_DEFAULT_EVENT_NAMES) {
      check(`The hardcoded default event "${name}" never appears`, !bodyText.includes(name));
    }
    check(
      "An empty state is shown when there are no events",
      bodyText.includes("No upcoming events at this moment.")
    );
    await page.close();
  }

  // ---- Register calls the RPC for a signed-in user ----
  {
    const { page } = await openCommunity(browser, { loggedIn: true });

    await clickText(page, "Community Test Ride");
    await sleep(400);
    await clickText(page, "Register");
    await sleep(300);
    await clickText(page, "Register for this Event");
    await sleep(600);

    check("register_for_event was called exactly once", registerCallCount === 1, `calls=${registerCallCount}`);
    check(
      "The RPC body targets the right event",
      capturedRegisterBodies.length === 1 && capturedRegisterBodies[0].p_event_id === EVENT_ID
    );

    const afterRegisterText = await page.evaluate(() => document.body.innerText);
    check("Shows \"You're registered\" after a successful registration", afterRegisterText.includes("You're registered"));

    // ---- Cancelling calls cancel_event_registration ----
    await clickText(page, "Cancel Registration");
    await sleep(600);
    check("cancel_event_registration was called exactly once", cancelCallCount === 1, `calls=${cancelCallCount}`);
    check(
      "The cancel RPC body targets the same event",
      capturedCancelBodies.length === 1 && capturedCancelBodies[0].p_event_id === EVENT_ID
    );

    await page.close();
  }

  // ---- A logged-out user is redirected to /auth instead of calling the RPC ----
  {
    const { page } = await openCommunity(browser, { loggedIn: false });

    await clickText(page, "Community Test Ride");
    await sleep(400);
    await clickText(page, "Register");
    await sleep(300);
    await clickText(page, "Register for this Event");
    await sleep(400);

    const url = page.url();
    check(
      "A logged-out visitor is redirected to /auth with a redirect param",
      url.includes("/auth") && url.includes("redirect"),
      url
    );
    check("register_for_event was never called for a logged-out visitor", registerCallCount === 1, `calls=${registerCallCount}`);

    await page.close();
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  for (const width of [390, 1440]) {
    const { page } = await openCommunity(browser, { width, height: 900 });
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Community page has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
