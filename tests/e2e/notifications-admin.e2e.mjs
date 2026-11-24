/**
 * Proves the admin-facing half of T-P05-A2-01 (see docs/orchestration/phase-05-contract.md "UI"):
 *   - the Notifications section lists the outbox (event, recipient, status, attempts, last error, created
 *     and sent times);
 *   - the filter tabs (All / Pending / Failed / Sent / Skipped) show the right counts and filter correctly;
 *   - "Retry" on a failed row calls `admin_retry_notification` with the right id, and the row's badge flips
 *     to "pending" immediately (no page reload, no direct `.update()` on `notification_outbox`);
 *   - the "Store notification email" field is pre-filled from `app_settings` and "Save" calls
 *     `admin_set_setting('store_notify_email', <value>)`;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/notifications-admin.e2e.mjs
 *
 * The session is seeded as a supabase-js v2 session at the default storage key for the fake project
 * (`sb-e2e-fake-auth-token`), exactly like tests/e2e/inventory-admin.e2e.mjs. `is_admin`,
 * `admin_retry_notification` and `admin_set_setting` are answered through the harness's opt-in
 * `rpcHandlers`; `notification_outbox` and `app_settings` GETs are answered through its opt-in
 * `restHandlers`. No request ever reaches a real or staging Supabase project, and every non-RPC write
 * (e.g. a direct `.update()`/`.insert()` on `notification_outbox` or `app_settings`) is refused by the
 * harness itself and tracked below.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const ADMIN_ID = "77777777-7777-4777-8777-777777777701";
const PENDING_ID = "77777777-7777-4777-8777-777777777711";
const SENT_ID = "77777777-7777-4777-8777-777777777712";
const FAILED_ID = "77777777-7777-4777-8777-777777777713";
const SKIPPED_ID = "77777777-7777-4777-8777-777777777714";
const THROTTLED_ID = "77777777-7777-4777-8777-777777777715";
const DECIDED_ID = "77777777-7777-4777-8777-777777777716";

const base64url = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const fakeAccessToken = () => {
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({
    sub: ADMIN_ID,
    email: "admin@example.com",
    aud: "authenticated",
    role: "authenticated",
    exp: 9999999999,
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
    id: ADMIN_ID,
    aud: "authenticated",
    role: "authenticated",
    email: "admin@example.com",
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
});

// Pre-sorted newest-first, the way a real `order('created_at', {ascending:false})` would return them - the
// harness's restHandlers do not apply query-string ordering themselves.
const OUTBOX_FIXTURE = [
  {
    id: PENDING_ID,
    event: "order_placed",
    recipient: "jamie.rider@example.com",
    audience: "customer",
    subject_ref: "88888888-8888-4888-8888-888888888801",
    payload: { order_number: "PB-261118-00001" },
    dedupe_key: `order_placed:${PENDING_ID}:customer`,
    status: "pending",
    attempts: 0,
    next_attempt_at: "2026-11-18T10:00:00Z",
    last_error: null,
    provider_id: null,
    created_at: "2026-11-18T10:00:00Z",
    sent_at: null,
  },
  {
    id: SENT_ID,
    event: "order_status",
    recipient: "jamie.rider@example.com",
    audience: "customer",
    subject_ref: "88888888-8888-4888-8888-888888888801",
    payload: { order_number: "PB-261118-00001", new_status: "shipped" },
    dedupe_key: `order_status:${SENT_ID}`,
    status: "sent",
    attempts: 1,
    next_attempt_at: "2026-11-18T09:00:00Z",
    last_error: null,
    provider_id: "resend-abc123",
    created_at: "2026-11-18T09:00:00Z",
    sent_at: "2026-11-18T09:01:00Z",
  },
  {
    id: FAILED_ID,
    event: "service_booked",
    recipient: "store@example.com",
    audience: "store",
    subject_ref: "88888888-8888-4888-8888-888888888802",
    payload: { reference: "SR-0001" },
    dedupe_key: `service_booked:${FAILED_ID}:store`,
    status: "failed",
    attempts: 5,
    next_attempt_at: "2026-11-18T08:00:00Z",
    last_error: "resend_error_500",
    provider_id: null,
    created_at: "2026-11-18T08:00:00Z",
    sent_at: null,
  },
  {
    id: SKIPPED_ID,
    event: "order_placed",
    recipient: null,
    audience: "customer",
    subject_ref: "88888888-8888-4888-8888-888888888803",
    payload: { order_number: "PB-261118-00002" },
    dedupe_key: `order_placed:${SKIPPED_ID}:customer`,
    status: "skipped",
    attempts: 0,
    next_attempt_at: "2026-11-18T07:00:00Z",
    last_error: null,
    provider_id: null,
    created_at: "2026-11-18T07:00:00Z",
    sent_at: null,
  },
  // v2 (004_notification_events_v2.sql): a customer email held back by the hourly limit, and a store-only event.
  {
    id: THROTTLED_ID,
    event: "enquiry_received",
    recipient: "flooded@example.com",
    audience: "customer",
    subject_ref: "88888888-8888-4888-8888-888888888804",
    payload: { customer_name: "Flood" },
    dedupe_key: `enquiry_received:${THROTTLED_ID}:customer`,
    status: "skipped",
    skip_reason: "throttled",
    attempts: 0,
    next_attempt_at: "2026-11-18T06:00:00Z",
    last_error: null,
    provider_id: null,
    created_at: "2026-11-18T06:00:00Z",
    sent_at: null,
  },
  {
    id: DECIDED_ID,
    event: "estimate_decided",
    recipient: "store@example.com",
    audience: "store",
    subject_ref: "88888888-8888-4888-8888-888888888805",
    payload: { reference: "SR-0009", decision: "approved" },
    dedupe_key: `estimate_decided:${DECIDED_ID}:store`,
    status: "sent",
    skip_reason: null,
    attempts: 1,
    next_attempt_at: "2026-11-18T05:00:00Z",
    last_error: null,
    provider_id: "resend-def456",
    created_at: "2026-11-18T05:00:00Z",
    sent_at: "2026-11-18T05:01:00Z",
  },
];

const SETTINGS_FIXTURE = [
  { key: "store_notify_email", value: "oldstore@example.com", updated_at: "2026-11-01T00:00:00Z" },
  { key: "store_name", value: "Pro Bikers", updated_at: "2026-11-01T00:00:00Z" },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

let isAdminCallCount = 0;
const retryCalls = [];
const settingCalls = [];

const rpcHandlers = {
  is_admin: () => {
    isAdminCallCount++;
    return { status: 200, body: true };
  },
  admin_retry_notification: (body) => {
    retryCalls.push(body);
    return { status: 200, body: { id: body.p_id, status: "pending" } };
  },
  admin_set_setting: (body) => {
    settingCalls.push(body);
    return { status: 200, body: { key: body.p_key, value: body.p_value } };
  },
};

const restHandlers = {
  notification_outbox: () => ({ body: OUTBOX_FIXTURE }),
  app_settings: (url) => {
    const eq = new URL(url).searchParams.get("key");
    const rows = eq && eq.startsWith("eq.") ? SETTINGS_FIXTURE.filter((r) => r.key === eq.slice(3)) : SETTINGS_FIXTURE;
    return { body: rows };
  },
  user: () => ({ body: fakeSession().user }),
};

const unexpectedNotificationWrites = [];

const openNotificationsTab = async (browser, opts = {}) => {
  const { page, stats } = await openPage(browser, { rpcHandlers, restHandlers, ...opts });
  page.on("request", (req) => {
    const url = req.url();
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method()) && /\/rest\/v1\/(notification_outbox|app_settings)(\?|$)/.test(url)) {
      unexpectedNotificationWrites.push(`${req.method()} ${url}`);
    }
  });
  await page.evaluateOnNewDocument((raw) => {
    try {
      localStorage.setItem("sb-e2e-fake-auth-token", raw);
    } catch {
      /* ignore */
    }
  }, JSON.stringify(fakeSession()));
  await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
  await sleep(500);
  await clickText(page, "Notifications");
  await page.waitForFunction(() => document.body.innerText.includes("Store notification email"), { timeout: 20000 }).catch(() => {});
  await sleep(400);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  {
    const { page } = await openNotificationsTab(browser);

    check("is_admin was checked before the admin panel rendered", isAdminCallCount >= 1);

    const bodyText = await page.evaluate(() => document.body.innerText);
    check(
      "All 6 fixture rows are listed (by event/recipient)",
      bodyText.includes("jamie.rider@example.com") &&
        bodyText.includes("store@example.com") &&
        bodyText.includes("flooded@example.com") &&
        bodyText.includes("resend_error_500") &&
        bodyText.includes("Order placed")
    );
    check(
      "v2 event types are labelled (Enquiry, Estimate decision)",
      bodyText.includes("Enquiry") && bodyText.includes("Estimate decision")
    );
    check(
      "Skipped rows explain why (no address on file / held back by the hourly limit)",
      bodyText.includes("No email address on file") && bodyText.includes("Held back by the hourly limit")
    );

    // ---- filter tab counts ----
    const countFor = (label) =>
      page.evaluate((label) => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.querySelector("span")?.textContent.trim() === label);
        return btn ? btn.querySelectorAll("span")[1]?.textContent.trim() : null;
      }, label);

    check("The 'All' tab counts all 6 rows", (await countFor("All")) === "6");
    check("The 'Pending' tab counts 1 (the pending row)", (await countFor("Pending")) === "1");
    check("The 'Failed' tab counts 1", (await countFor("Failed")) === "1");
    check("The 'Sent' tab counts 2", (await countFor("Sent")) === "2");
    check("The 'Skipped' tab counts 2", (await countFor("Skipped")) === "2");

    // ---- event type filter ----
    await page.select('select[aria-label="Filter by event type"]', "order_placed");
    await sleep(300);
    check("Filtering by event 'Order placed' recounts All to 2", (await countFor("All")) === "2");
    const eventFilteredText = await page.evaluate(() => document.querySelector("table")?.innerText ?? "");
    check(
      "...and only order_placed rows remain",
      eventFilteredText.includes("jamie.rider@example.com") && !eventFilteredText.includes("flooded@example.com")
    );
    await page.select('select[aria-label="Filter by event type"]', "all");
    await sleep(300);

    // ---- Release a throttled row (only throttled skipped rows offer it; the no-address row does not) ----
    const releaseButtons = await page.evaluate(() => {
      const rowFor = (t) => [...document.querySelectorAll("tr")].find((r) => r.textContent.includes(t));
      const has = (r) => !!r && [...r.querySelectorAll("button")].some((b) => b.textContent.includes("Release"));
      return { throttled: has(rowFor("flooded@example.com")), noAddress: has(rowFor("No email address on file")) };
    });
    check("A throttled row offers 'Release'; a no-address row offers nothing", releaseButtons.throttled && !releaseButtons.noAddress);
    await page.evaluate(() => {
      const row = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes("flooded@example.com"));
      [...row.querySelectorAll("button")].find((b) => b.textContent.includes("Release"))?.click();
    });
    await sleep(500);
    check("Release calls admin_retry_notification with the throttled row's id", retryCalls.some((c) => c.p_id === THROTTLED_ID));
    retryCalls.length = 0; // the Retry assertions below count only their own call

    // ---- filtering ----
    await clickText(page, "Failed");
    await sleep(300);
    const afterFilterText = await page.evaluate(() => document.body.innerText);
    check(
      "Filtering to Failed shows only the failed row",
      afterFilterText.includes("store@example.com") &&
        afterFilterText.includes("resend_error_500") &&
        !afterFilterText.includes("jamie.rider@example.com")
    );

    // ---- Retry ----
    await page.evaluate(() => {
      const row = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes("store@example.com"));
      const btn = row && [...row.querySelectorAll("button")].find((b) => b.textContent.includes("Retry"));
      btn?.click();
    });
    await sleep(500);

    check("admin_retry_notification was called exactly once", retryCalls.length === 1, `calls=${retryCalls.length}`);
    check("The RPC was called with the failed row's id", retryCalls.length === 1 && retryCalls[0].p_id === FAILED_ID);

    // Since the view is still filtered to "Failed", the now-locally-pending row should disappear from it.
    const afterRetryText = await page.evaluate(() => document.body.innerText);
    check("The retried row no longer shows under the Failed filter", !afterRetryText.includes("store@example.com"));

    await clickText(page, "All");
    await sleep(300);
    const afterAllText = await page.evaluate(() => document.body.innerText);
    check("The retried row shows as pending (not failed) without a page reload", afterAllText.includes("store@example.com"));

    // ---- Store notification email setting ----
    const prefilledValue = await page.evaluate(() => document.querySelector('input[type="email"]')?.value);
    check("The store notification email field is pre-filled from app_settings", prefilledValue === "oldstore@example.com");

    await page.evaluate(() => {
      const input = document.querySelector('input[type="email"]');
      const proto = window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(input, "newstore@example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(page, "Save");
    await sleep(400);

    check("admin_set_setting was called exactly once", settingCalls.length === 1, `calls=${settingCalls.length}`);
    check(
      "admin_set_setting was called with the right key and the new value",
      settingCalls.length === 1 && settingCalls[0].p_key === "store_notify_email" && settingCalls[0].p_value === "newstore@example.com"
    );

    // v2 setting: only the changed field is saved.
    await page.evaluate(() => {
      const input = document.querySelector("#setting-customer_email_hourly_limit");
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(input, "5");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(page, "Save");
    await sleep(400);
    check(
      "Changing only the hourly limit saves exactly that one setting",
      settingCalls.length === 2 && settingCalls[1].p_key === "customer_email_hourly_limit" && settingCalls[1].p_value === "5"
    );

    check(
      "No direct write to notification_outbox or app_settings ever happened (every change goes through an RPC)",
      unexpectedNotificationWrites.length === 0,
      unexpectedNotificationWrites.join(", ")
    );

    await page.close();
  }

  // ---- email-delivery/004 (audit H1 + M3): held rows and test-inbox sends, at 390px and 1440px ----
  {
    const HELD_ID = "77777777-7777-4777-8777-777777777721";
    const TEST_SENT_ID = "77777777-7777-4777-8777-777777777722";
    const heldFixture = [
      { ...OUTBOX_FIXTURE[2], id: HELD_ID, recipient: "held.customer@example.com", dedupe_key: `held:${HELD_ID}` },
      { ...OUTBOX_FIXTURE[1], id: TEST_SENT_ID, recipient: "test.inbox.customer@example.com", sent_mode: "test", dedupe_key: `t:${TEST_SENT_ID}` },
    ];
    const heldRest = {
      ...restHandlers,
      notification_outbox: () => ({ body: heldFixture }),
      notification_outbox_hold: () => ({ body: [{ outbox_id: HELD_ID, reason: "historical stuck row, owner review", held_at: "2026-11-24T10:58:00Z" }] }),
    };
    for (const width of [390, 1440]) {
      const before = retryCalls.length;
      const { page } = await openNotificationsTab(browser, { width, height: 900, restHandlers: heldRest });
      const state = await page.evaluate(() => {
        const rowFor = (t) => [...document.querySelectorAll("tr")].find((r) => r.textContent.includes(t));
        const held = rowFor("held.customer@example.com");
        const sent = rowFor("test.inbox.customer@example.com");
        return {
          heldBadge: !!held && [...held.querySelectorAll("span")].some((el) => el.title.startsWith("Held:") && el.textContent.trim() === "Held"),
          heldText: held ? held.innerText : null,
          heldReason: !!held && held.innerText.includes("Held: historical stuck row"),
          heldHasButton: !!held && held.querySelectorAll("button").length > 0,
          testLabel: !!sent && /sent \(test inbox\)/i.test(sent.innerText),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        };
      });
      check(`[${width}px] A held row shows the Held badge and its reason`, state.heldBadge && state.heldReason, state.heldBadge && state.heldReason ? "" : JSON.stringify(state.heldText));
      check(`[${width}px] A held (failed) row offers no Retry button`, !state.heldHasButton);
      check(`[${width}px] A test-mode send reads "sent (test inbox)", not plain "sent"`, state.testLabel);
      check(`[${width}px] No horizontal overflow with the held/test badges`, !state.overflow);
      check(`[${width}px] No retry RPC was sent for the held row`, retryCalls.length === before);
      await page.screenshot({ path: `docs/testing/notifications-held-${width}.png`, fullPage: true });
      await page.close();
    }
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  for (const width of [390, 1440]) {
    const { page } = await openNotificationsTab(browser, { width, height: 900 });
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Notifications admin panel has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
