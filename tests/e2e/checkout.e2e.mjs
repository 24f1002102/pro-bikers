/**
 * Proves the cart + checkout flow from T-P02-A3-01:
 *   - choosing two different variants (size+colour) of the same product creates two separate cart lines
 *     (the old hash-based cart id would have merged or collided on this);
 *   - the cart survives a full page reload (localStorage persistence, version 2);
 *   - the request sent to `create_order` never includes a price (server is the only source of truth for price);
 *   - a `price_changed` response is surfaced to the customer and a retry succeeds and shows the server's
 *     `order_number`. `price_changed` is a definitive refusal (SQLSTATE P0001: no order was created), so under S1's U3
 *     design (src/lib/cart.ts checkoutAttemptKey / isDefinitiveRpcRejection) the retry starts a NEW attempt with a NEW
 *     idempotency key. A lost response keeps and reuses the key; that path is covered by razorpay-checkout (U3).
 *
 *   node tests/e2e/checkout.e2e.mjs
 *
 * Uses the harness's opt-in `rpcHandlers` option to answer `create_order` locally; the live database is never
 * contacted, and no write reaches the fake Supabase either (the RPC mock is the only POST this test allows
 * through, exactly as `openPage`'s default write-refusal documents).
 */
import { FIXTURE, launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

// Checkout requires login, so every checkout page runs as a signed-in customer (fake session, no network).
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const SESSION = JSON.stringify({
  access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "00000000-0000-4000-8000-0000000000c5", email: "jamie@example.com", aud: "authenticated", role: "authenticated", exp: 9999999999 })}.sig`,
  token_type: "bearer", expires_in: 3600, expires_at: 9999999999, refresh_token: "e2e-fake-refresh-token",
  user: { id: "00000000-0000-4000-8000-0000000000c5", aud: "authenticated", role: "authenticated", email: "jamie@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
});
const signIn = (page) => page.evaluateOnNewDocument((raw) => { try { localStorage.setItem("sb-e2e-fake-auth-token", raw); } catch { /* ignore */ } }, SESSION);

/** Waits for a product detail page to finish loading (settle() targets listing pages, not /db-product/:id). */
const waitForProductPage = async (page) => {
  await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
  await sleep(300);
};

const PRODUCT = FIXTURE.find(
  (p) => p.variant_stock && Object.keys(p.variant_stock).length >= 2 && p.is_active && p.type === "apparel"
);
if (!PRODUCT) throw new Error("Fixture has no suitable variant product for this test");

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const readCart = (page) =>
  page.evaluate(() => {
    try {
      const raw = localStorage.getItem("pb_cart_v2");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.items) ? parsed.items : [];
    } catch {
      return [];
    }
  });

const openCartDrawer = async (page) => {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"));
    btn?.click();
  });
  // Wait for the drawer's checkout button rather than a fixed delay (signed-in pages render a little later).
  await page
    .waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Place Order|Resolve Issues/.test(b.textContent) && b.offsetParent !== null), { timeout: 10000 })
    .catch(() => {});
  await sleep(200);
};

/** Waits until the submit button exists and is enabled (not mid-revalidation), then clicks it. */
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
    const address = document.querySelector('textarea[placeholder="Full delivery address..."]');
    if (name) setVal(name, "Jamie Rider");
    if (phone) setVal(phone, "9876543210");
    if (email) setVal(email, "jamie.rider@example.com");
    if (address) {
      const protoTA = window.HTMLTextAreaElement.prototype;
      const setterTA = Object.getOwnPropertyDescriptor(protoTA, "value").set;
      setterTA.call(address, "221B Baker Street, Chennai, Tamil Nadu 600001");
      address.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

const server = await ensureServer();
const browser = await launch();
const capturedCreateOrderBodies = [];
let createOrderCallCount = 0;

const rpcHandlers = {
  create_order: (body) => {
    capturedCreateOrderBodies.push(body);
    createOrderCallCount++;
    if (createOrderCallCount === 1) {
      return { status: 400, body: { message: "price_changed", code: "P0001", details: null, hint: null } };
    }
    return {
      status: 200,
      body: { order_id: "00000000-0000-4000-8000-0000000000aa", order_number: "PB-261118-00042", total_amount: 1234, created: true },
    };
  },
};

try {
  // ---- Guest: Place Order requires login; the cart is kept and the checkout form never opens ----
  {
    const [gSize, gColor] = Object.keys(PRODUCT.variant_stock)[0].split(" / ");
    const guestCart = JSON.stringify({
      v: 2,
      items: [{
        lineId: `${PRODUCT.id}::${gSize} / ${gColor}`, productId: PRODUCT.id, variantKey: `${gSize} / ${gColor}`,
        name: PRODUCT.name, brand: PRODUCT.brand, image: "", size: gSize, color: gColor ?? "", price: PRODUCT.price, quantity: 1,
      }],
    });
    const { page, stats } = await openPage(browser, { rpcHandlers });
    await page.evaluateOnNewDocument((raw) => localStorage.setItem("pb_cart_v2", raw), guestCart);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await waitForProductPage(page);
    await sleep(1000); // let the persisted cart hydrate before opening the drawer
    await openCartDrawer(page);
    await sleep(800);
    check("Opening the cart drawer logs no console errors (e.g. a dialog without an accessible title)", stats.consoleErrors.length === 0, stats.consoleErrors.join(" | ").slice(0, 200));
    await clickText(page, "Place Order");
    await sleep(800);
    const url = new URL(page.url());
    check("A guest clicking Place Order is sent to log in (/auth?redirect=checkout)", url.pathname === "/auth" && url.searchParams.get("redirect") === "checkout", page.url());
    check("The guest never sees the checkout form", !(await page.$('input[placeholder="Your full name"]')));
    check("The guest's cart is kept for after login", (await readCart(page)).length === 1);
    check("The page to return to is remembered", (await page.evaluate(() => sessionStorage.getItem("pb_checkout_return"))) === `/db-product/${PRODUCT.id}`);
    // The kept cart lives in this browser's localStorage, which the next scenarios share: clear it.
    await page.evaluate(() => localStorage.removeItem("pb_cart_v2"));
    await page.close();
  }

  // ---- Two variants -> two cart lines, and persistence across reload ----
  {
    const { page } = await openPage(browser, { rpcHandlers });
    await signIn(page);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await waitForProductPage(page);

    const [sizeA, colorA] = Object.keys(PRODUCT.variant_stock)[0].split(" / ");
    const [sizeB, colorB] = Object.keys(PRODUCT.variant_stock)[1].split(" / ");

    await clickText(page, sizeA, ".product-options").catch(() => {});
    await clickText(page, colorA, ".product-options").catch(() => {});
    await clickText(page, "Add to Cart", ".product-options");
    await sleep(300);

    await clickText(page, sizeB, ".product-options").catch(() => {});
    await clickText(page, colorB, ".product-options").catch(() => {});
    await clickText(page, "Add to Cart", ".product-options");
    await sleep(300);

    const afterTwoAdds = await readCart(page);
    const twoLines = afterTwoAdds.length === 2 && new Set(afterTwoAdds.map((i) => i.variantKey)).size === 2;
    check("Two different variants of one product create two cart lines", twoLines, `lines=${afterTwoAdds.length}`);

    await page.reload({ waitUntil: "domcontentloaded" });
    await sleep(500);
    const afterReload = await readCart(page);
    check(
      "The cart survives a page reload",
      afterReload.length === afterTwoAdds.length && afterReload.every((i) => i.productId === PRODUCT.id),
      `lines=${afterReload.length}`
    );

    // ---- Checkout: price_changed then a successful retry ----
    await openCartDrawer(page);
    await clickText(page, "Place Order");
    await sleep(400);
    await fillCheckoutForm(page);
    await sleep(150);

    // The submit button's label includes the live total ("Place Order · ₹1,234"), so it's clicked directly
    // rather than by exact text.
    await clickSubmit(page);
    await sleep(900);

    const stillCheckingOut = await page.evaluate(() => !!document.querySelector('form button[type="submit"]'));
    check("A price_changed response keeps the modal open for the customer to retry", stillCheckingOut);

    await clickSubmit(page);
    await sleep(900);

    const bodyText = await page.evaluate(() => document.body.innerText);
    check("The success state shows the server's order number", bodyText.includes("PB-261118-00042"));

    check(
      "create_order was called exactly twice (price_changed, then a successful retry)",
      createOrderCallCount === 2,
      `calls=${createOrderCallCount}`
    );

    const noPriceFields = capturedCreateOrderBodies.every((b) => {
      const json = JSON.stringify(b.p_items || []);
      return !/"price"/i.test(json) && !("p_price" in b);
    });
    check("The create_order request body never includes a price field", noPriceFields);

    // U3 (sprint 2026-11-26): a definitive refusal clears the stored attempt, so the retry carries a NEW, valid key.
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const [k1, k2] = capturedCreateOrderBodies.map((b) => b.p_idempotency_key);
    check(
      "After a definitive price_changed refusal, the retry starts a new attempt (new idempotency key, both UUIDs)",
      capturedCreateOrderBodies.length === 2 && UUID.test(k1 ?? "") && UUID.test(k2 ?? "") && k1 !== k2,
      `${k1} / ${k2}`
    );
    const attemptLeft = await page.evaluate(() => sessionStorage.getItem("pb_checkout_attempt_v1"));
    check("The stored checkout attempt is cleared after the order succeeds", attemptLeft === null, String(attemptLeft));

    await page.close();
  }

  // ---- R-02: a priceChanged issue never dead-ends the cart drawer, and it clears once the price updates ----
  {
    // Seed the cart with a stale price (different from the fixture's current price) so CartDrawer's
    // revalidate()-on-open (R-02) genuinely detects a client-side price mismatch via applyRevalidation --
    // exactly the "priceChanged" issue the drawer used to incorrectly treat as blocking.
    const stalePrice = PRODUCT.price + 500;
    const [r02Size, r02Color] = Object.keys(PRODUCT.variant_stock)[0].split(" / ");
    const seededCart = JSON.stringify({
      v: 2,
      items: [{
        lineId: `${PRODUCT.id}::${r02Size} / ${r02Color}`, productId: PRODUCT.id, variantKey: `${r02Size} / ${r02Color}`,
        name: PRODUCT.name, brand: PRODUCT.brand, image: "", size: r02Size, color: r02Color ?? "", price: stalePrice, quantity: 1,
      }],
    });

    const r02RpcHandlers = {
      create_order: () => ({
        status: 200,
        body: { order_id: "00000000-0000-4000-8000-0000000000bb", order_number: "PB-261119-00099", total_amount: PRODUCT.price, created: true },
      }),
    };

    const { page } = await openPage(browser, { rpcHandlers: r02RpcHandlers });
    await signIn(page);
    await page.evaluateOnNewDocument((raw) => localStorage.setItem("pb_cart_v2", raw), seededCart);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await waitForProductPage(page);

    // Opening the drawer re-revalidates (R-02); give the async fetch time to resolve.
    await openCartDrawer(page);
    await sleep(600);

    const afterOpen = await page.evaluate(() => ({
      bodyText: document.body.innerText,
      placeOrderDisabled: [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Place Order") || b.textContent.includes("Resolve Issues"))?.disabled,
    }));
    check(
      "R-02: a priceChanged issue is detected (price corrected on drawer open)",
      afterOpen.bodyText.includes("The price has changed."),
    );
    check(
      "R-02: 'Place Order' stays enabled for a priceChanged-only issue (not 'Resolve Issues to Continue')",
      afterOpen.placeOrderDisabled === false,
      `disabled=${afterOpen.placeOrderDisabled}`
    );

    // Open checkout, then close it again without submitting -- the drawer must still not be stuck afterwards.
    await clickText(page, "Place Order");
    await sleep(300);
    await page.evaluate(() => {
      const closeBtn = [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-x"));
      closeBtn?.click();
    });
    await sleep(300);

    await openCartDrawer(page);
    await sleep(200);
    const afterReopen = await page.evaluate(() =>
      [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Place Order") || b.textContent.includes("Resolve Issues"))?.disabled
    );
    check("R-02: 'Place Order' is still enabled after closing and reopening the drawer", afterReopen === false, `disabled=${afterReopen}`);

    // Re-open checkout and complete the purchase to prove the flow isn't actually dead.
    await clickText(page, "Place Order");
    await sleep(300);
    await fillCheckoutForm(page);
    await sleep(150);
    await clickSubmit(page);
    await sleep(900);

    const finalBodyText = await page.evaluate(() => document.body.innerText);
    check("R-02: checkout completes normally after a priceChanged-only issue", finalBodyText.includes("PB-261119-00099"));

    await page.close();
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  // The successful order above cleared the cart, so seed one line before the app boots.
  const [seedSize, seedColor] = Object.keys(PRODUCT.variant_stock)[0].split(" / ");
  const seededCart = JSON.stringify({
    v: 2,
    items: [{
      lineId: `${PRODUCT.id}::${seedSize} / ${seedColor}`, productId: PRODUCT.id, variantKey: `${seedSize} / ${seedColor}`,
      name: PRODUCT.name, brand: PRODUCT.brand, image: "", size: seedSize, color: seedColor ?? "", price: PRODUCT.price, quantity: 1,
    }],
  });
  for (const width of [390, 1440]) {
    const { page } = await openPage(browser, { width, height: 900, rpcHandlers });
    await signIn(page);
    await page.evaluateOnNewDocument((raw) => localStorage.setItem("pb_cart_v2", raw), seededCart);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await waitForProductPage(page);
    await openCartDrawer(page);
    await clickText(page, "Place Order");
    await sleep(500);
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Checkout modal has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
