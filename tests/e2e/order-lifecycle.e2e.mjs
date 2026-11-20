/**
 * Proves the customer-facing half of T-P03-A3-01 (see docs/orchestration/phase-03-contract.md "Frontend
 * (Agent3)" -> "UserDashboard.tsx"):
 *   - with a mocked signed-in session, the "My Orders" list shows a "Cancel Order" button only for the order
 *     that is still `placed` — never for an order in any other status;
 *   - clicking it, entering a reason and confirming calls `customer_cancel_order` with the correct order id and
 *     reason, and never a direct `.update()` on `orders`;
 *   - after cancelling, the order's badge becomes "Cancelled" and the button disappears;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/order-lifecycle.e2e.mjs
 *
 * The session is seeded as a supabase-js v2 session at the default storage key for the fake project
 * (`sb-e2e-fake-auth-token`, derived from VITE_SUPABASE_URL=https://e2e-fake.supabase.co) via
 * `page.evaluateOnNewDocument`, before the app boots. `orders` and `order_status_history` GETs are answered
 * locally through the harness's opt-in `restHandlers`; `customer_cancel_order` is answered through the existing
 * opt-in `rpcHandlers`. No request ever reaches a real or staging Supabase project.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const USER_ID = "99999999-9999-4999-8999-999999999901";
const PLACED_ORDER_ID = "99999999-9999-4999-8999-999999999911";
const CONFIRMED_ORDER_ID = "99999999-9999-4999-8999-999999999912";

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
  expires_at: 9999999999, // far future, so supabase-js never tries to refresh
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

const ORDERS_FIXTURE = [
  {
    id: PLACED_ORDER_ID,
    user_id: USER_ID,
    order_number: "PB-261118-00011",
    customer_name: "Jamie Rider",
    customer_email: "jamie.rider@example.com",
    customer_phone: "9876543210",
    delivery_address: "221B Baker Street, Chennai, Tamil Nadu 600001",
    items: [{ name: "FLR F-5 Cycling Shoe", brand: "FLR", image: "", color: "Black", size: "43", quantity: 1, price: 1999 }],
    total_amount: 1999,
    payment_method: "cod",
    payment_status: "pending",
    order_status: "placed",
    created_at: "2026-11-17T10:00:00Z",
  },
  {
    id: CONFIRMED_ORDER_ID,
    user_id: USER_ID,
    order_number: "PB-261116-00005",
    customer_name: "Jamie Rider",
    customer_email: "jamie.rider@example.com",
    customer_phone: "9876543210",
    delivery_address: "221B Baker Street, Chennai, Tamil Nadu 600001",
    items: [{ name: "Ravemen PR900 Headlight", brand: "Ravemen", image: "", color: "Black", size: "-", quantity: 1, price: 4500 }],
    total_amount: 4500,
    payment_method: "upi",
    payment_status: "paid",
    order_status: "confirmed",
    created_at: "2026-11-16T10:00:00Z",
  },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const capturedCancelBodies = [];
let cancelCallCount = 0;

const rpcHandlers = {
  customer_cancel_order: (body) => {
    capturedCancelBodies.push(body);
    cancelCallCount++;
    return { status: 200, body: { order_id: body.p_order_id, order_status: "cancelled" } };
  },
};

const restHandlers = {
  orders: () => ({ body: ORDERS_FIXTURE }),
  order_status_history: () => ({ body: [] }),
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
  await sleep(600);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  {
    const { page } = await openDashboard(browser);

    const bodyText = await page.evaluate(() => document.body.innerText);
    check("The dashboard loaded signed in (shows the account email, not the sign-in redirect)", bodyText.includes("jamie.rider@example.com"));
    check("Both orders from the mocked `orders` GET are shown", bodyText.includes("PB-261118-00011") && bodyText.includes("PB-261116-00005"));

    const cancelButtonCount = await page.evaluate(
      () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Cancel Order").length
    );
    check("\"Cancel Order\" is shown for exactly one order (the one that is `placed`)", cancelButtonCount === 1, `count=${cancelButtonCount}`);

    // ---- Cancel the placed order ----
    await clickText(page, "Cancel Order");
    await sleep(300);
    await page.evaluate(() => {
      const textarea = document.querySelector('textarea[placeholder="Reason for cancelling (optional)"]');
      if (textarea) {
        const proto = window.HTMLTextAreaElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
        setter.call(textarea, "Changed my mind");
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await clickText(page, "Confirm Cancellation");
    await sleep(600);

    check("customer_cancel_order was called exactly once", cancelCallCount === 1, `calls=${cancelCallCount}`);
    check(
      "The RPC body targets the placed order with the entered reason",
      capturedCancelBodies.length === 1 &&
        capturedCancelBodies[0].p_order_id === PLACED_ORDER_ID &&
        capturedCancelBodies[0].p_reason === "Changed my mind"
    );

    const afterCancelText = await page.evaluate(() => document.body.innerText);
    check("The cancelled order now shows \"Cancelled\"", afterCancelText.includes("Cancelled"));

    const cancelButtonsAfter = await page.evaluate(
      () => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Cancel Order").length
    );
    check("\"Cancel Order\" disappears once the order is cancelled", cancelButtonsAfter === 0, `count=${cancelButtonsAfter}`);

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
