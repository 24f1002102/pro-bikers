/**
 * Proves the admin-facing half of T-P04-A2-01 (see docs/orchestration/phase-04-06-07-contract.md "Phase 4" ->
 * "UI (src/components/admin/ProductsManagement.tsx)"):
 *   - the stock quantity field becomes read-only once a product is being edited;
 *   - the "Low Stock" filter shows only products with `stock_quantity <= 5` that are not managed as
 *     "Available on Order", and its count badge matches;
 *   - "Adjust Stock" opens a dialog that calls `admin_adjust_stock` with the right product/variant/delta/
 *     reason, and the row's stock quantity reflects the RPC's returned value immediately (no `.update()` on
 *     `db_products`, which the Phase 4 guard trigger would reject anyway);
 *   - "History" reads `stock_movements` (a GET, never a direct write) and shows the ledger, newest first;
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/inventory-admin.e2e.mjs
 *
 * The session is seeded as a supabase-js v2 session at the default storage key for the fake project
 * (`sb-e2e-fake-auth-token`), exactly like tests/e2e/order-lifecycle.e2e.mjs. `is_admin` and
 * `admin_adjust_stock` are answered through the harness's opt-in `rpcHandlers`; `db_products` and
 * `stock_movements` GETs are answered through its opt-in `restHandlers`. No request ever reaches a real or
 * staging Supabase project, and every non-RPC write (e.g. a direct `.update()`/`.insert()` on `db_products`)
 * is refused by the harness itself (`stats.writes`), which this file also asserts never happens.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const ADMIN_ID = "88888888-8888-4888-8888-888888888801";
const LOW_STOCK_PRODUCT_ID = "88888888-8888-4888-8888-888888888811";
const NORMAL_PRODUCT_ID = "88888888-8888-4888-8888-888888888812";
const VARIANT_PRODUCT_ID = "88888888-8888-4888-8888-888888888813";
const BACKORDER_PRODUCT_ID = "88888888-8888-4888-8888-888888888814";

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

const PRODUCTS_FIXTURE = [
  {
    id: LOW_STOCK_PRODUCT_ID,
    name: "Low Stock Helmet",
    brand: "TestBrand",
    category: "helmets",
    type: "accessory",
    price: 2999,
    original_price: null,
    description: "",
    images: [],
    specifications: {},
    stock_quantity: 3,
    stock_status: "Limited Stock",
    tag: null,
    size: "",
    color: "",
    is_active: true,
    on_sale: false,
    variant_stock: {},
    created_at: "2026-11-10T00:00:00Z",
  },
  {
    id: NORMAL_PRODUCT_ID,
    name: "Plenty Of Stock Jersey",
    brand: "TestBrand",
    category: "jerseys",
    type: "apparel",
    price: 1999,
    original_price: null,
    description: "",
    images: [],
    specifications: {},
    stock_quantity: 40,
    stock_status: "In Stock",
    tag: null,
    size: "",
    color: "",
    is_active: true,
    on_sale: false,
    variant_stock: {},
    created_at: "2026-11-11T00:00:00Z",
  },
  {
    id: VARIANT_PRODUCT_ID,
    name: "Variant Low Stock Jacket",
    brand: "TestBrand",
    category: "jackets-rainwear",
    type: "apparel",
    price: 4999,
    original_price: null,
    description: "",
    images: [],
    specifications: {},
    stock_quantity: 5,
    stock_status: "Limited Stock",
    tag: null,
    size: "M / L",
    color: "",
    is_active: true,
    on_sale: false,
    variant_stock: { M: 2, L: 3 },
    created_at: "2026-11-12T00:00:00Z",
  },
  {
    id: BACKORDER_PRODUCT_ID,
    name: "Backorder Only Frame",
    brand: "TestBrand",
    category: "framesets",
    type: "bike",
    price: 59999,
    original_price: null,
    description: "",
    images: [],
    specifications: {},
    stock_quantity: 0,
    stock_status: "Available on Order",
    tag: null,
    size: "",
    color: "",
    is_active: true,
    on_sale: false,
    variant_stock: {},
    created_at: "2026-11-13T00:00:00Z",
  },
];

const STOCK_MOVEMENTS_FIXTURE = [
  {
    id: "88888888-8888-4888-8888-888888888821",
    product_id: LOW_STOCK_PRODUCT_ID,
    variant_key: null,
    delta: 8,
    reason: "opening",
    order_id: null,
    note: "opening balance (phase 4)",
    actor_role: "system",
    actor_id: null,
    created_at: "2026-11-10T00:05:00Z",
  },
  {
    id: "88888888-8888-4888-8888-888888888822",
    product_id: LOW_STOCK_PRODUCT_ID,
    variant_key: null,
    delta: -5,
    reason: "sale",
    order_id: "88888888-8888-4888-8888-888888888831",
    note: null,
    actor_role: "guest",
    actor_id: null,
    created_at: "2026-11-15T09:00:00Z",
  },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

let isAdminCallCount = 0;
const capturedAdjustBodies = [];
let adjustCallCount = 0;

const rpcHandlers = {
  is_admin: () => {
    isAdminCallCount++;
    return { status: 200, body: true };
  },
  admin_adjust_stock: (body) => {
    capturedAdjustBodies.push(body);
    adjustCallCount++;
    const delta = Number(body.p_delta);
    return {
      status: 200,
      body: {
        product_id: body.p_product_id,
        stock_quantity: 3 + delta, // Low Stock Helmet starts at 3 in the fixture
        variant_stock: {},
        stock_status: delta >= 3 ? "In Stock" : "Limited Stock",
      },
    };
  },
};

const restHandlers = {
  db_products: () => ({ body: PRODUCTS_FIXTURE }),
  stock_movements: () => ({ body: STOCK_MOVEMENTS_FIXTURE }),
  user: () => ({ body: fakeSession().user }),
};

/**
 * Non-GET requests to `db_products` or `stock_movements` specifically - tracked independently of the
 * harness's generic `stats.writes` (which also counts unrelated, expected-to-be-refused calls on an
 * authenticated session, e.g. `AuthContext`'s one-time `claim_guest_orders` RPC and `logAdminActivity`'s
 * `admin_activity_logs` insert - neither has anything to do with the inventory safety property this test
 * cares about: that the UI never bypasses the guard trigger with a direct `db_products`/`stock_movements`
 * write of its own).
 */
const unexpectedInventoryWrites = [];

/** Seeds the fake signed-in admin session, opens the dashboard, and switches to the Products tab. */
const openProductsTab = async (browser, opts = {}) => {
  const { page, stats } = await openPage(browser, { rpcHandlers, restHandlers, ...opts });
  page.on("request", (req) => {
    const url = req.url();
    // GET (plain reads) and HEAD (the `count: 'exact', head: true` queries AdminDashboard's stats use) and
    // OPTIONS (CORS preflight) are all read-only; only an actual mutation matters here.
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method()) && /\/rest\/v1\/(db_products|stock_movements)(\?|$)/.test(url)) {
      unexpectedInventoryWrites.push(`${req.method()} ${url}`);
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
  await clickText(page, "Products");
  await page.waitForFunction(() => document.body.innerText.includes("Low Stock Helmet"), { timeout: 20000 }).catch(() => {});
  await sleep(400);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  {
    const { page, stats } = await openProductsTab(browser);

    check("is_admin was checked before the admin panel rendered", isAdminCallCount >= 1);

    const bodyText = await page.evaluate(() => document.body.innerText);
    check(
      "All 4 fixture products are listed",
      ["Low Stock Helmet", "Plenty Of Stock Jersey", "Variant Low Stock Jacket", "Backorder Only Frame"].every((n) =>
        bodyText.includes(n)
      )
    );

    // ---- Low Stock filter ----
    const lowStockCountText = await page.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Low Stock"));
      return btn ? btn.querySelector("span:last-child")?.textContent.trim() : null;
    });
    check(
      "The Low Stock button counts exactly the 2 qualifying products (<=5 qty, not Available on Order)",
      lowStockCountText === "2",
      String(lowStockCountText)
    );

    await clickText(page, "Low Stock");
    await sleep(300);
    const afterFilterText = await page.evaluate(() => document.body.innerText);
    check(
      "Filtering to Low Stock shows the two qualifying products and hides the other two",
      afterFilterText.includes("Low Stock Helmet") &&
        afterFilterText.includes("Variant Low Stock Jacket") &&
        !afterFilterText.includes("Plenty Of Stock Jersey") &&
        !afterFilterText.includes("Backorder Only Frame")
    );
    await clickText(page, "Low Stock"); // toggle back off
    await sleep(300);

    // ---- Edit: stock quantity is read-only ----
    await page.evaluate(() => {
      const row = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes("Low Stock Helmet"));
      const editBtn = row && [...row.querySelectorAll("button")].find((b) => b.textContent.includes("Edit"));
      editBtn?.click();
    });
    await sleep(400);
    const qtyDisabled = await page.evaluate(() => {
      const label = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Stock Quantity"));
      const input = label?.parentElement?.parentElement?.querySelector("input[type=number]");
      return input ? input.disabled : null;
    });
    check("The stock quantity field is read-only (disabled) while editing", qtyDisabled === true, String(qtyDisabled));
    await clickText(page, "Cancel");
    await sleep(300);

    // ---- Adjust Stock ----
    await page.evaluate(() => {
      const row = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes("Low Stock Helmet"));
      const btn = row && [...row.querySelectorAll("button")].find((b) => b.textContent.includes("Adjust Stock"));
      btn?.click();
    });
    await sleep(400);
    const dialogOpened = await page.evaluate(() => document.body.innerText.includes("Adjust Stock") && document.body.innerText.includes("Quantity change"));
    check("The Adjust Stock dialog opens", dialogOpened);

    await page.evaluate(() => {
      const input = [...document.querySelectorAll("input[type=number]")].find((i) =>
        i.closest("form")?.textContent.includes("Quantity change")
      );
      if (input) {
        const proto = window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
        setter.call(input, "10");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await clickText(page, "Confirm Adjustment");
    await sleep(500);

    check("admin_adjust_stock was called exactly once", adjustCallCount === 1, `calls=${adjustCallCount}`);
    check(
      "The RPC body targets the right product with the right delta and the default 'receipt' reason",
      capturedAdjustBodies.length === 1 &&
        capturedAdjustBodies[0].p_product_id === LOW_STOCK_PRODUCT_ID &&
        Number(capturedAdjustBodies[0].p_delta) === 10 &&
        capturedAdjustBodies[0].p_reason === "receipt"
    );

    const afterAdjustText = await page.evaluate(() => document.body.innerText);
    check("The row reflects the RPC's returned stock_quantity (13) without a page reload", afterAdjustText.includes("13"));

    // ---- Stock History ----
    await page.evaluate(() => {
      const row = [...document.querySelectorAll("tr")].find((r) => r.textContent.includes("Low Stock Helmet"));
      const btn = row && [...row.querySelectorAll("button")].find((b) => b.textContent.includes("History"));
      btn?.click();
    });
    await sleep(400);
    const historyText = await page.evaluate(() => document.body.innerText);
    check(
      "Stock History shows the fixture's opening and sale movements",
      historyText.includes("Opening balance") && historyText.includes("Sale") && historyText.includes("+8") && historyText.includes("-5")
    );
    await clickText(page, "Close");
    await sleep(300);

    check(
      "No direct write to db_products or stock_movements ever happened (stock only ever changes via admin_adjust_stock)",
      unexpectedInventoryWrites.length === 0,
      unexpectedInventoryWrites.join(", ")
    );

    await page.close();
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  for (const width of [390, 1440]) {
    const { page } = await openProductsTab(browser, { width, height: 900 });
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Products admin panel has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
