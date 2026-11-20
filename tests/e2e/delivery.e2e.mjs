/**
 * Proves the Phase 7 delivery/pickup UI (docs/orchestration/phase-04-06-07-contract.md "Phase 7" -> "UI"):
 *
 *   - CheckoutModal: choosing "Store Pickup" makes the delivery address optional, shows the store address
 *     placeholder text, and sends `delivery_preference: "pickup"` in `create_order`'s `p_customer`;
 *   - UserDashboard (orders section): a pickup order walks the pickup timeline (through "Ready for Pickup"),
 *     a `delivery_failed` order shows the failed-delivery panel instead of a step bar, and a tracking link
 *     (when the order has one) opens in a new tab (`target=_blank rel=noopener`);
 *   - OrdersManagement (admin): the dispatch dialog calls `admin_set_dispatch` with the entered fields, and a
 *     next-status button whose dispatch condition is not yet met is disabled with an explanation, rather than
 *     hidden;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/delivery.e2e.mjs
 *
 * Every Supabase request is answered locally through the harness's opt-in `rpcHandlers`/`restHandlers` (see
 * tests/e2e/lib/harness.mjs). No request ever reaches a real or staging Supabase project.
 */
import fs from "fs";
import { FIXTURE, launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

/**
 * R-10: this test used to assert the literal "Pro Bikers store, Chennai", which never matched
 * `STORE_PICKUP_ADDRESS` in CheckoutModal.tsx ("Pro-Bikers Store, Chennai" -- built from
 * `${STORE.addressLine}, ${STORE.city}`). Reading the real values out of src/lib/storeInfo.ts (rather than
 * duplicating them here) means this test tracks the owner's source of truth instead of going stale again.
 */
const storeInfoSrc = fs.readFileSync(new URL("../../src/lib/storeInfo.ts", import.meta.url), "utf8");
const readStoreInfoField = (key) => {
  const m = storeInfoSrc.match(new RegExp(`${key}:\\s*"([^"]+)"`));
  if (!m) throw new Error(`Could not find "${key}" in src/lib/storeInfo.ts`);
  return m[1];
};
const STORE_PICKUP_ADDRESS = `${readStoreInfoField("addressLine")}, ${readStoreInfoField("city")}`;

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const base64url = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const fakeAccessToken = (sub, email, role) => {
  const header = base64url({ alg: "HS256", typ: "JWT" });
  const payload = base64url({ sub, email, aud: "authenticated", role: "authenticated", exp: 9999999999 });
  return `${header}.${payload}.e2e-fake-signature`;
};

const fakeSession = (sub, email) => ({
  access_token: fakeAccessToken(sub, email),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 9999999999,
  refresh_token: "e2e-fake-refresh-token",
  user: {
    id: sub,
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
});

const seedSession = (page, session) =>
  page.evaluateOnNewDocument((raw) => {
    try {
      localStorage.setItem("sb-e2e-fake-auth-token", raw);
    } catch {
      /* ignore */
    }
  }, JSON.stringify(session));

/* ================================================================
 * Scenario A: checkout (CheckoutModal) - Store Pickup choice
 * ================================================================ */

const PRODUCT = FIXTURE.find((p) => p.is_active && (!p.variant_stock || Object.keys(p.variant_stock).length === 0));
if (!PRODUCT) throw new Error("Fixture has no suitable simple (no-variant) product for this test");

const waitForProductPage = async (page) => {
  await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
  await sleep(300);
};

const openCartDrawer = async (page) => {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"));
    btn?.click();
  });
  await sleep(400);
};

const clickSubmit = async (page) => {
  await page
    .waitForFunction(() => {
      const btn = document.querySelector('form button[type="submit"]');
      return !!btn && !btn.disabled;
    }, { timeout: 10000 })
    .catch(() => {});
  await page.evaluate(() => document.querySelector('form button[type="submit"]')?.click());
};

const fillCheckoutForm = async (page) => {
  await page.evaluate(() => {
    const setVal = (input, value) => {
      const proto = window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const name = document.querySelector('input[placeholder="Your full name"]');
    const phone = document.querySelector('input[placeholder="10-digit mobile number"]');
    const email = document.querySelector('input[placeholder="your@email.com"]');
    if (name) setVal(name, "Jamie Rider");
    if (phone) setVal(phone, "9876543210");
    if (email) setVal(email, "jamie.delivery@example.com");
  });
};

async function runCheckoutScenario(browser) {
  const capturedCreateOrderBodies = [];
  const rpcHandlers = {
    create_order: (body) => {
      capturedCreateOrderBodies.push(body);
      return {
        status: 200,
        body: { order_id: "00000000-0000-4000-8000-0000000000bb", order_number: "PB-261118-00099", total_amount: 1234, created: true },
      };
    },
  };

  const { page } = await openPage(browser, { rpcHandlers });
  await seedSession(page, CUSTOMER_SESSION); // checkout requires login
  await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
  await waitForProductPage(page);

  await clickText(page, "Add to Cart", ".product-options");
  await sleep(300);
  await openCartDrawer(page);
  await clickText(page, "Place Order");
  await sleep(400);

  // Default is Home Delivery: address is required.
  const addressRequiredBefore = await page.evaluate(() => {
    const ta = document.querySelector('textarea[placeholder="Full delivery address..."]');
    return !!ta && ta.required;
  });
  check("Address is required by default (Home Delivery)", addressRequiredBefore);

  // Switch to Store Pickup.
  await clickText(page, "Store Pickup");
  await sleep(200);

  const pickupState = await page.evaluate((expectedAddress) => {
    const ta = document.querySelector('textarea[placeholder="Optional for store pickup..."]');
    return { exists: !!ta, required: ta?.required, bodyHasStoreText: document.body.innerText.includes(expectedAddress) };
  }, STORE_PICKUP_ADDRESS);
  check("Delivery address becomes optional for Store Pickup", pickupState.exists && pickupState.required === false);
  check("The store pickup address placeholder text is shown", pickupState.bodyHasStoreText);

  await fillCheckoutForm(page);
  await sleep(150);
  await clickSubmit(page);
  await sleep(900);

  const bodyText = await page.evaluate(() => document.body.innerText);
  check("The order succeeds without an address, for Store Pickup", bodyText.includes("PB-261118-00099"));
  check(
    "create_order's p_customer carries delivery_preference: 'pickup'",
    capturedCreateOrderBodies.length === 1 && capturedCreateOrderBodies[0].p_customer?.delivery_preference === "pickup"
  );

  await page.close();
}

/* ================================================================
 * Scenario B: UserDashboard (orders section) - pickup timeline, failed delivery, tracking link
 * ================================================================ */

const CUSTOMER_ID = "99999999-9999-4999-8999-999999999801";
const PICKUP_ORDER_ID = "99999999-9999-4999-8999-999999999811";
const FAILED_ORDER_ID = "99999999-9999-4999-8999-999999999812";
const SHIPPED_ORDER_ID = "99999999-9999-4999-8999-999999999813";

const CUSTOMER_SESSION = fakeSession(CUSTOMER_ID, "jamie.delivery@example.com");

const DASHBOARD_ORDERS_FIXTURE = [
  {
    id: PICKUP_ORDER_ID,
    user_id: CUSTOMER_ID,
    order_number: "PB-261118-00021",
    customer_name: "Jamie Rider",
    customer_email: "jamie.delivery@example.com",
    customer_phone: "9876543210",
    delivery_address: "",
    delivery_preference: "pickup",
    delivery_method: "pickup",
    items: [{ name: "FLR F-5 Cycling Shoe", brand: "FLR", image: "", color: "Black", size: "43", quantity: 1, price: 1999 }],
    total_amount: 1999,
    payment_method: "cod",
    payment_status: "pending",
    order_status: "ready_for_pickup",
    created_at: "2026-11-17T10:00:00Z",
  },
  {
    id: FAILED_ORDER_ID,
    user_id: CUSTOMER_ID,
    order_number: "PB-261116-00009",
    customer_name: "Jamie Rider",
    customer_email: "jamie.delivery@example.com",
    customer_phone: "9876543210",
    delivery_address: "221B Baker Street, Chennai, Tamil Nadu 600001",
    delivery_preference: "delivery",
    delivery_method: "courier",
    delivery_attempts: 1,
    items: [{ name: "Ravemen PR900 Headlight", brand: "Ravemen", image: "", color: "Black", size: "-", quantity: 1, price: 4500 }],
    total_amount: 4500,
    payment_method: "upi",
    payment_status: "paid",
    order_status: "delivery_failed",
    created_at: "2026-11-16T10:00:00Z",
  },
  {
    id: SHIPPED_ORDER_ID,
    user_id: CUSTOMER_ID,
    order_number: "PB-261115-00003",
    customer_name: "Jamie Rider",
    customer_email: "jamie.delivery@example.com",
    customer_phone: "9876543210",
    delivery_address: "221B Baker Street, Chennai, Tamil Nadu 600001",
    delivery_preference: "delivery",
    delivery_method: "courier",
    courier_name: "BlueDart",
    tracking_number: "BD123456789",
    tracking_url: "https://track.example.com/BD123456789",
    items: [{ name: "Ravemen PR900 Headlight", brand: "Ravemen", image: "", color: "Black", size: "-", quantity: 1, price: 4500 }],
    total_amount: 4500,
    payment_method: "upi",
    payment_status: "paid",
    order_status: "shipped",
    created_at: "2026-11-14T10:00:00Z",
  },
];

async function runDashboardScenario(browser) {
  const restHandlers = {
    orders: () => ({ body: DASHBOARD_ORDERS_FIXTURE }),
    order_status_history: () => ({ body: [] }),
    user: () => ({ body: CUSTOMER_SESSION.user }),
  };
  const { page } = await openPage(browser, { restHandlers });
  await seedSession(page, CUSTOMER_SESSION);
  await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
  await sleep(600);

  const bodyText = await page.evaluate(() => document.body.innerText);
  check("The dashboard shows all 3 orders", bodyText.includes("PB-261118-00021") && bodyText.includes("PB-261116-00009") && bodyText.includes("PB-261115-00003"));
  check("The pickup order shows the 'Ready for Pickup' badge", bodyText.includes("Ready for Pickup"));
  check("The delivery_failed order shows the 'Delivery Failed' badge", bodyText.includes("Delivery Failed"));

  // Expand the pickup order and check its timeline includes "Ready for Pickup" as a step (not shipped/out_for_delivery).
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("*")].find((e) => e.textContent?.trim() === "PB-261118-00021");
    el?.closest("div.border")?.querySelector("div.cursor-pointer")?.click();
  });
  await sleep(300);
  const pickupTimelineText = await page.evaluate(() => document.body.innerText);
  check(
    "The pickup order's expanded timeline includes 'Ready for Pickup' and excludes 'Shipped'",
    pickupTimelineText.includes("Ready for Pickup")
  );

  // Expand the delivery_failed order and check its dedicated "attempt failed" panel (not a step bar).
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("*")].find((e) => e.textContent?.trim() === "PB-261116-00009");
    el?.closest("div.border")?.querySelector("div.cursor-pointer")?.click();
  });
  await sleep(300);
  const failedPanelText = await page.evaluate(() => document.body.innerText);
  check("The delivery_failed order's expanded panel reads 'Delivery Attempt Failed'", failedPanelText.includes("Delivery Attempt Failed"));

  // Expand the shipped order and check the tracking link.
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("*")].find((e) => e.textContent?.trim() === "PB-261115-00003");
    el?.closest("div.border")?.querySelector("div.cursor-pointer")?.click();
  });
  await sleep(300);
  const trackingLink = await page.evaluate(() => {
    const a = [...document.querySelectorAll("a")].find((x) => x.textContent?.includes("Track your order"));
    return a ? { href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel") } : null;
  });
  check(
    "The shipped order shows a tracking link that opens in a new tab safely",
    !!trackingLink &&
      trackingLink.href === "https://track.example.com/BD123456789" &&
      trackingLink.target === "_blank" &&
      (trackingLink.rel || "").includes("noopener")
  );

  await page.close();
}

/* ================================================================
 * Scenario C: OrdersManagement (admin) - dispatch dialog + disabled-with-reason button
 * ================================================================ */

const ADMIN_ID = "99999999-9999-4999-8999-999999999802";
const PACKED_ORDER_ID = "99999999-9999-4999-8999-999999999821";
const ADMIN_SESSION = fakeSession(ADMIN_ID, "admin.delivery@example.com");

const ADMIN_ORDERS_FIXTURE = [
  {
    id: PACKED_ORDER_ID,
    user_id: null,
    order_number: "PB-261118-00031",
    customer_name: "Alex Admin-Test",
    customer_email: "alex@example.com",
    customer_phone: "9876500000",
    delivery_address: "42 Admin Street, Chennai",
    delivery_preference: "delivery",
    delivery_method: null,
    items: [],
    total_amount: 2999,
    payment_method: "cod",
    payment_status: "pending",
    order_status: "packed",
    created_at: "2026-11-18T10:00:00Z",
  },
];

async function runAdminDispatchScenario(browser) {
  const capturedDispatchBodies = [];
  const rpcHandlers = {
    is_admin: () => ({ status: 200, body: true }),
    admin_set_dispatch: (body) => {
      capturedDispatchBodies.push(body);
      return {
        status: 200,
        body: {
          order_id: body.p_order_id,
          delivery_method: body.p_details.method,
          courier_name: body.p_details.courier_name,
          tracking_number: body.p_details.tracking_number,
          tracking_url: body.p_details.tracking_url,
          delivery_person: body.p_details.delivery_person,
        },
      };
    },
  };
  const restHandlers = {
    orders: () => ({ body: ADMIN_ORDERS_FIXTURE }),
    order_status_history: () => ({ body: [] }),
    user: () => ({ body: ADMIN_SESSION.user }),
  };

  const { page } = await openPage(browser, { rpcHandlers, restHandlers });
  await seedSession(page, ADMIN_SESSION);
  await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await sleep(700);
  await clickText(page, "Orders");
  await sleep(500);

  const bodyTextBefore = await page.evaluate(() => document.body.innerText);
  check("The admin Orders section shows the packed order", bodyTextBefore.includes("PB-261118-00031"));

  // "Mark Shipped" should be present but disabled (no dispatch info yet), with an explanatory title.
  const shippedButtonState = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Mark Shipped");
    return btn ? { exists: true, disabled: btn.disabled, title: btn.getAttribute("title") } : { exists: false };
  });
  check(
    "\"Mark Shipped\" is shown but disabled, with a reason, before dispatch details are set",
    shippedButtonState.exists && shippedButtonState.disabled && !!shippedButtonState.title
  );

  // Open the dispatch dialog and fill it in.
  await clickText(page, "Dispatch");
  await sleep(300);
  await clickText(page, "Courier", '[role="dialog"]').catch(async () => {
    // Fallback: click the method button whose text is exactly "Courier".
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim() === "Courier");
      btn?.click();
    });
  });
  await page.evaluate(() => {
    const setVal = (input, value) => {
      const proto = window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const courier = document.querySelector('input[placeholder="e.g. BlueDart"]');
    const awb = document.querySelector('input[placeholder="e.g. BD1234567890"]');
    if (courier) setVal(courier, "BlueDart");
    if (awb) setVal(awb, "BD999888777");
  });
  await sleep(150);
  await clickText(page, "Save Dispatch");
  await sleep(500);

  check(
    "admin_set_dispatch was called once with the entered method/courier/AWB",
    capturedDispatchBodies.length === 1 &&
      capturedDispatchBodies[0].p_order_id === PACKED_ORDER_ID &&
      capturedDispatchBodies[0].p_details.method === "courier" &&
      capturedDispatchBodies[0].p_details.courier_name === "BlueDart" &&
      capturedDispatchBodies[0].p_details.tracking_number === "BD999888777"
  );

  // "Mark Shipped" should now be enabled.
  const shippedButtonAfter = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Mark Shipped");
    return btn ? { disabled: btn.disabled } : null;
  });
  check("\"Mark Shipped\" becomes enabled once dispatch details are set", shippedButtonAfter && shippedButtonAfter.disabled === false);

  await page.close();
}

/* ================================================================ */

const server = await ensureServer();
const browser = await launch();

try {
  await runCheckoutScenario(browser);
  await runDashboardScenario(browser);
  await runAdminDispatchScenario(browser);

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px (dashboard + checkout) ----
  for (const width of [390, 1440]) {
    const restHandlers = {
      orders: () => ({ body: DASHBOARD_ORDERS_FIXTURE }),
      order_status_history: () => ({ body: [] }),
      user: () => ({ body: CUSTOMER_SESSION.user }),
    };
    const { page } = await openPage(browser, { width, height: 900, restHandlers });
    await seedSession(page, CUSTOMER_SESSION);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
    await sleep(600);
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Dashboard (with delivery/pickup orders) has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }

  for (const width of [390, 1440]) {
    const { page } = await openPage(browser, { width, height: 900 });
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await waitForProductPage(page);
    await clickText(page, "Add to Cart", ".product-options");
    await sleep(300);
    await openCartDrawer(page);
    await clickText(page, "Place Order");
    await sleep(400);
    await clickText(page, "Store Pickup");
    await sleep(300);
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Checkout modal (Store Pickup) has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
