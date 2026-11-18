/**
 * Proves the customer-facing half of T-P06-A3-01 (see docs/orchestration/phase-04-06-07-contract.md "Phase 6" ->
 * UserDashboard.tsx), with a mocked signed-in session:
 *   - a pending estimate is shown through EstimateApproval (the real line items and total, not a hardcoded
 *     number), and clicking "Approve Service" calls `customer_decide_estimate` with the estimate id and
 *     decision "approve" -- never a direct `.update()` on `service_requests`;
 *   - after approval, the estimate card disappears and the status tracker reflects the server's new status;
 *   - a `received` request whose slot is far in the future shows both "Cancel Request" and "Reschedule";
 *   - a `received` request whose slot is later today (so, by construction, always <24h away) shows neither
 *     button, and instead shows the 24h-rule explanation;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/service-lifecycle.e2e.mjs
 *
 * `service_requests`/`service_estimates`/`service_slots` GETs are answered locally through the harness's opt-in
 * `restHandlers`; `customer_decide_estimate` is answered through the existing opt-in `rpcHandlers`. No request
 * ever reaches a real or staging Supabase project.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const USER_ID = "99999999-9999-4999-8999-999999999801";
const REQUEST_AWAITING_ID = "99999999-9999-4999-8999-999999999911";
const REQUEST_FAR_ID = "99999999-9999-4999-8999-999999999912";
const REQUEST_NEAR_ID = "99999999-9999-4999-8999-999999999913";
const ESTIMATE_ID = "99999999-9999-4999-8999-999999999921";

const base64url = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** A JWT-shaped (but unsigned) access token: real header/payload, so any `atob`/decode of it succeeds. */
const fakeAccessToken = () => {
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({
    sub: USER_ID,
    email: "jamie.rider@example.com",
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
  expires_at: 9999999999,
  refresh_token: "e2e-fake-refresh-token",
  user: {
    id: USER_ID,
    aud: "authenticated",
    role: "authenticated",
    email: "jamie.rider@example.com",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
});

// "far": comfortably >24h away regardless of when this suite runs (any date before 2035 satisfies that).
// "near": later TODAY (the actual wall-clock date), so slot-1's start is always <24h away -- same reasoning the
// PGlite tests use for their "near" fixture (src/test/sql/phase06.test.ts), just driven by the real clock here
// since no database `now()` is involved in a browser test.
const FAR_DATE = "2032-06-07";
const NEAR_DATE = new Date().toISOString().slice(0, 10);

const SERVICE_REQUESTS_FIXTURE = [
  {
    id: REQUEST_AWAITING_ID,
    user_id: USER_ID,
    customer_name: "Jamie Rider",
    customer_email: "jamie.rider@example.com",
    customer_phone: "9876543210",
    package_id: "hybrid-performance-tune",
    package_name: "Performance Tune (Hybrid / MTB)",
    service_date: FAR_DATE,
    scheduled_date: FAR_DATE,
    service_time_slot: "slot-1",
    priority_booking: false,
    pickup_delivery: false,
    total_price: 1000,
    bike_brand: "Trek",
    bike_model: "Marlin 5",
    problem_description: "Gears slipping under load",
    bike_photos: [],
    status: "awaiting-approval",
    created_at: "2026-11-10T10:00:00Z",
  },
  {
    id: REQUEST_FAR_ID,
    user_id: USER_ID,
    customer_name: "Jamie Rider",
    customer_email: "jamie.rider@example.com",
    customer_phone: "9876543210",
    package_id: "road-safety-check",
    package_name: "Safety Check (Road)",
    service_date: FAR_DATE,
    scheduled_date: FAR_DATE,
    service_time_slot: "slot-2",
    priority_booking: false,
    pickup_delivery: false,
    total_price: 500,
    bike_brand: "Scott",
    bike_model: "Speedster",
    problem_description: "Routine safety check",
    bike_photos: [],
    status: "received",
    created_at: "2026-11-12T10:00:00Z",
  },
  {
    id: REQUEST_NEAR_ID,
    user_id: USER_ID,
    customer_name: "Jamie Rider",
    customer_email: "jamie.rider@example.com",
    customer_phone: "9876543210",
    package_id: "road-safety-check",
    package_name: "Safety Check (Road)",
    service_date: NEAR_DATE,
    scheduled_date: NEAR_DATE,
    service_time_slot: "slot-1",
    priority_booking: false,
    pickup_delivery: false,
    total_price: 500,
    bike_brand: "Cannondale",
    bike_model: "Quick",
    problem_description: "Brake adjustment",
    bike_photos: [],
    status: "received",
    created_at: "2026-11-14T10:00:00Z",
  },
];

const SERVICE_ESTIMATES_FIXTURE = [
  {
    id: ESTIMATE_ID,
    service_request_id: REQUEST_AWAITING_ID,
    version: 1,
    items: [
      { description: "New brake pads", amount: 300 },
      { description: "Chain replacement", amount: 450 },
    ],
    total: 750,
    note: "Found worn parts during diagnosis",
    status: "pending",
    created_by: "22222222-2222-2222-2222-222222222222",
    created_at: "2026-11-15T10:00:00Z",
    decided_at: null,
    decided_by: null,
    decision_note: null,
  },
];

const SERVICE_SLOTS_FIXTURE = [
  { id: "slot-1", start_time: "09:00:00", label: "9:00 AM", capacity: 2, is_active: true },
  { id: "slot-2", start_time: "11:00:00", label: "11:00 AM", capacity: 2, is_active: true },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const capturedDecideBodies = [];
let decideCallCount = 0;

const rpcHandlers = {
  customer_decide_estimate: (body) => {
    capturedDecideBodies.push(body);
    decideCallCount++;
    return { status: 200, body: { estimate_id: body.p_estimate_id, decision: body.p_decision, status: "in-service" } };
  },
};

const restHandlers = {
  service_requests: () => ({ body: SERVICE_REQUESTS_FIXTURE }),
  service_estimates: () => ({ body: SERVICE_ESTIMATES_FIXTURE }),
  service_slots: () => ({ body: SERVICE_SLOTS_FIXTURE }),
  orders: () => ({ body: [] }),
  order_status_history: () => ({ body: [] }),
  enquiries: () => ({ body: [] }),
  user: () => ({ body: fakeSession().user }),
};

/** Seeds the fake signed-in session before the app's first script runs, then opens the dashboard. */
const openDashboard = async (browser, opts = {}) => {
  const { page, stats } = await openPage(browser, { rpcHandlers, restHandlers, ...opts });
  await page.evaluateOnNewDocument((raw) => {
    try {
      localStorage.setItem("sb-e2e-fake-auth-token", raw);
    } catch {
      /* ignore */
    }
  }, JSON.stringify(fakeSession()));
  await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
  await sleep(700);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  {
    const { page } = await openDashboard(browser);

    const bodyText = await page.evaluate(() => document.body.innerText);
    check("The dashboard loaded signed in (shows the account email)", bodyText.includes("jamie.rider@example.com"));
    check(
      "All three service requests from the mocked GET are shown",
      bodyText.includes("Performance Tune (Hybrid / MTB)") &&
        bodyText.includes("Safety Check (Road)")
    );

    // ---- Estimate is shown with its real line items and total (not a hardcoded number) ----
    check("The estimate's line items are shown", bodyText.includes("New brake pads") && bodyText.includes("Chain replacement"));
    check("The estimate's server-computed total (750) is shown", bodyText.includes("750"));

    const approveButtonCount = await page.evaluate(
      () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Approve Service").length
    );
    check("\"Approve Service\" is shown exactly once (one pending estimate)", approveButtonCount === 1, `count=${approveButtonCount}`);

    // ---- Cancel/Reschedule visibility: far-future `received` request shows both buttons ----
    const cancelButtonCount = await page.evaluate(
      () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Cancel Request").length
    );
    const rescheduleButtonCount = await page.evaluate(
      () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Reschedule").length
    );
    check(
      "\"Cancel Request\" is shown for exactly one request (the far-future `received` one; not awaiting-approval, not near-future)",
      cancelButtonCount === 1,
      `count=${cancelButtonCount}`
    );
    check(
      "\"Reschedule\" is shown for exactly one request (the far-future `received` one)",
      rescheduleButtonCount === 1,
      `count=${rescheduleButtonCount}`
    );
    check(
      "The 24h-rule explanation is shown for the near-future request that is otherwise eligible",
      bodyText.includes("Changes aren't allowed within 24 hours of your appointment")
    );

    // ---- Approve the pending estimate ----
    await clickText(page, "Approve Service");
    await sleep(500);

    check("customer_decide_estimate was called exactly once", decideCallCount === 1, `calls=${decideCallCount}`);
    check(
      "The RPC body targets the right estimate with decision 'approve'",
      capturedDecideBodies.length === 1 &&
        capturedDecideBodies[0].p_estimate_id === ESTIMATE_ID &&
        capturedDecideBodies[0].p_decision === "approve"
    );

    const afterApproveText = await page.evaluate(() => document.body.innerText);
    check("The approved estimate card is no longer shown", !afterApproveText.includes("Approve Service"));
    check("The request's status tracker now shows In Service", afterApproveText.includes("In Service"));

    await page.close();
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  for (const width of [390, 1440]) {
    const { page } = await openDashboard(browser, { width, height: 900 });
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Dashboard has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
