/**
 * Proves the Razorpay online-payment flow (Phase 10) end to end in a real browser, against the fake Supabase:
 *   - "Pay Online" sends create_order with p_payment_method 'razorpay' and never a price;
 *   - razorpay-create-order receives ONLY the order id (the amount comes from the server), and checkout.js is
 *     opened with the server's amount and Razorpay order id;
 *   - the success handler's ids + signature go to razorpay-verify-payment and the "Payment received" screen shows;
 *   - closing the payment window shows "Payment not completed" with a working "Pay now" retry;
 *   - My Orders shows "Pay now" for an unpaid online order and flips it to "Paid online";
 *   - no horizontal overflow at 390px and 1440px (screenshots in tests/e2e/lib/tmp/);
 *   - Phase 10/004: "Pay Online" is offered only when online_payments_status() says so (off -> Cash on Delivery
 *     only, nothing online is ever called), and test mode shows the "no real money" note.
 *   - Sprint 2026-11-26 (S1): checkout.js gets `timeout` (R-M1b, 900 s or the server's value); a timeout dismissal shows
 *     "The payment window timed out" (390/1440); My Orders hides "Pay now" while online payments are off (R-L6,
 *     390/1440); an order about to expire (order_expiring, R-M1a) shows a clear message and never opens checkout.
 *   - ORCH review U1-U4: a failing online_payments_status shows "temporarily unavailable" (U1); two clicks on
 *     "Pay now" in one task make one create-order call (U2); a lost create_order response + refresh + resubmit sends
 *     the SAME idempotency key, a changed cart a new one (U3, 390/1440); the timeout result is a live region and its
 *     heading has focus (U4, 390/1440).
 *
 *   TEST_BASE_URL=http://localhost:8137 node tests/e2e/razorpay-checkout.e2e.mjs
 *
 * checkout.js itself is never loaded: a fake `window.Razorpay` is installed before the app boots (src/lib/razorpay.ts
 * uses an existing window.Razorpay instead of injecting the script). Edge Functions are answered by the harness's
 * opt-in `functionHandlers`; nothing reaches Razorpay or any real Supabase project.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { FIXTURE, launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const USER_ID = "00000000-0000-4000-8000-0000000000c7";
const SESSION = JSON.stringify({
  access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER_ID, email: "rzp@example.com", aud: "authenticated", role: "authenticated", exp: 9999999999 })}.sig`,
  token_type: "bearer", expires_in: 3600, expires_at: 9999999999, refresh_token: "e2e-fake-refresh-token",
  user: { id: USER_ID, aud: "authenticated", role: "authenticated", email: "rzp@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
});
const signIn = (page) => page.evaluateOnNewDocument((raw) => { try { localStorage.setItem("sb-e2e-fake-auth-token", raw); } catch { /* ignore */ } }, SESSION);

/** Fake checkout.js. `localStorage.rzp_behaviour` decides what the "customer" does: 'pay' or 'dismiss'. */
const installFakeRazorpay = (page) =>
  page.evaluateOnNewDocument(() => {
    window.__rzpOpened = [];
    window.Razorpay = function (options) {
      return {
        on() {},
        open() {
          window.__rzpOpened.push({ key: options.key, order_id: options.order_id, amount: options.amount, currency: options.currency, timeout: options.timeout });
          const behaviour = localStorage.getItem("rzp_behaviour") || "pay";
          setTimeout(() => {
            if (behaviour === "dismiss") options.modal.ondismiss();
            else if (behaviour === "timeout") {
              // checkout.js closes itself after `timeout` seconds and calls ondismiss; jump the clock past it.
              const realNow = Date.now.bind(Date);
              const skew = (options.timeout || 0) * 1000 + 1000;
              Date.now = () => realNow() + skew;
              options.modal.ondismiss();
            }
            else options.handler({ razorpay_order_id: options.order_id, razorpay_payment_id: "pay_E2E1", razorpay_signature: "e2e-signature" });
          }, 50);
        },
      };
    };
  });

const PRODUCT = FIXTURE.find((p) => p.is_active && p.price > 0 && (!p.variant_stock || Object.keys(p.variant_stock).length === 0) && p.stock_quantity > 0)
  ?? FIXTURE.find((p) => p.is_active && p.price > 0 && p.variant_stock && Object.keys(p.variant_stock).length > 0);
if (!PRODUCT) throw new Error("Fixture has no suitable product for this test");
const variantKey = PRODUCT.variant_stock && Object.keys(PRODUCT.variant_stock).length ? Object.keys(PRODUCT.variant_stock)[0] : "";
const [vSize = "", vColor = ""] = variantKey ? variantKey.split(" / ") : [];
const CART = JSON.stringify({
  v: 2,
  items: [{
    lineId: `${PRODUCT.id}::${variantKey}`, productId: PRODUCT.id, variantKey,
    name: PRODUCT.name, brand: PRODUCT.brand, image: "", size: vSize, color: vColor, price: PRODUCT.price, quantity: 1,
  }],
});
const ORDER_ID = "00000000-0000-4000-8000-0000000000d1";
const ORDER_NUMBER = "PB-261121-00777";
const AMOUNT_PAISE = Math.round(PRODUCT.price * 100);

const TMP = new URL("./lib/tmp/", import.meta.url);
fs.mkdirSync(TMP, { recursive: true });

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

function makeHandlers(onlineStatus = { available: true, mode: "test" }, createOrderReply = null, opts = {}) {
  const calls = { createOrder: [], rzpCreate: [], verify: [] };
  return {
    calls,
    rpcHandlers: {
      online_payments_status: () => (opts.statusError ? { status: 500, body: { message: "boom" } } : { body: onlineStatus }),
      create_order: (body) => {
        calls.createOrder.push(body);
        if (opts.createOrder) return opts.createOrder(body, calls.createOrder.length);
        return { body: { order_id: ORDER_ID, order_number: ORDER_NUMBER, total_amount: PRODUCT.price, created: true } };
      },
    },
    functionHandlers: {
      "razorpay-create-order": (body) => {
        calls.rzpCreate.push(body);
        if (createOrderReply) return createOrderReply;
        return {
          body: {
            key_id: "rzp_test_e2e", razorpay_order_id: "order_E2E1", amount: AMOUNT_PAISE, currency: "INR", order_number: ORDER_NUMBER,
            checkout_timeout_seconds: 900,
            prefill: { name: "Jamie Rider", email: "rzp@example.com", contact: "9876543210" },
          },
        };
      },
      "razorpay-verify-payment": (body) => {
        calls.verify.push(body);
        return { body: { status: "paid", order_number: ORDER_NUMBER, duplicate: false } };
      },
    },
  };
}

const fillForm = (page) =>
  page.evaluate(() => {
    const set = (el, v) => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    set(document.querySelector('input[placeholder="Your full name"]'), "Jamie Rider");
    set(document.querySelector('input[placeholder="10-digit mobile number"]'), "9876543210");
    set(document.querySelector('input[placeholder="your@email.com"]'), "rzp@example.com");
    const addr = document.querySelector('textarea[placeholder="Full delivery address..."]');
    if (addr) set(addr, "221B Baker Street, Chennai, Tamil Nadu 600001");
  });

const bodyText = (page) => page.evaluate(() => document.body.innerText);
const waitForText = (page, re, timeout = 8000) =>
  page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), { timeout }, re.source).then(() => true, () => false);

async function openCheckout(page) {
  await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
  await sleep(1000);
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"))?.click());
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Place Order/.test(b.textContent) && b.offsetParent !== null), { timeout: 10000 }).catch(() => {});
  await sleep(200);
  await clickText(page, "Place Order");
  await page.waitForSelector('input[placeholder="Your full name"]', { timeout: 10000 });
  await fillForm(page);
  await clickText(page, "Pay Online");
  await sleep(150);
}

const submit = async (page) => {
  await page.waitForFunction(() => { const b = document.querySelector('form button[type="submit"]'); return !!b && !b.disabled; }, { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('form button[type="submit"]')?.click());
};

const server = await ensureServer();
const browser = await launch();
try {
  // ---- Happy path: Pay Online -> Razorpay -> verify -> Payment received ----
  {
    const h = makeHandlers();
    const { page, stats } = await openPage(browser, { rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
    const refused = [];
    page.on("request", (req) => {
      const u = req.url();
      if (/\.supabase\.co\//.test(u) && !["GET", "OPTIONS"].includes(req.method()) && !/\/rest\/v1\/rpc\/(create_order|online_payments_status)|\/functions\/v1\/razorpay-/.test(u)) {
        refused.push(`${req.method()} ${u.replace(/^https:\/\/[^/]+/, "")}`);
      }
    });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.evaluateOnNewDocument((raw) => { localStorage.setItem("pb_cart_v2", raw); localStorage.setItem("rzp_behaviour", "pay"); }, CART);
    await openCheckout(page);

    const submitLabel = await page.evaluate(() => document.querySelector('form button[type="submit"]')?.textContent ?? "");
    check("Choosing Pay Online changes the button to 'Place Order & Pay'", /Place Order & Pay/.test(submitLabel), submitLabel);
    check("The manual UPI option is gone", !(await bodyText(page)).includes("probikers@upi"));
    check("Test mode shows the 'no real money' note", /Test mode:.*no real money is charged/.test(await bodyText(page)));

    await submit(page);
    const paidShown = await waitForText(page, /Payment received/);
    check("Successful payment shows 'Payment received' with the order number", paidShown && (await bodyText(page)).includes(ORDER_NUMBER));

    check("create_order was sent p_payment_method 'razorpay'", h.calls.createOrder[0]?.p_payment_method === "razorpay", JSON.stringify(h.calls.createOrder[0]?.p_payment_method));
    check("create_order never carries a price", !/"price"/.test(JSON.stringify(h.calls.createOrder[0]?.p_items ?? [])));
    check(
      "razorpay-create-order receives only the order id (no amount from the browser)",
      JSON.stringify(h.calls.rzpCreate[0]) === JSON.stringify({ order_id: ORDER_ID }),
      JSON.stringify(h.calls.rzpCreate[0])
    );
    const opened = await page.evaluate(() => window.__rzpOpened);
    check(
      "checkout.js is opened with the server's amount, Razorpay order id and public key",
      opened.length === 1 && opened[0].amount === AMOUNT_PAISE && opened[0].order_id === "order_E2E1" && opened[0].key === "rzp_test_e2e",
      JSON.stringify(opened)
    );
    check("R-M1(b): checkout.js is opened with timeout = 900 s", opened[0]?.timeout === 900, String(opened[0]?.timeout));
    check(
      "razorpay-verify-payment receives the payment id, order id and signature",
      h.calls.verify[0]?.razorpay_payment_id === "pay_E2E1" && h.calls.verify[0]?.razorpay_order_id === "order_E2E1" && h.calls.verify[0]?.razorpay_signature === "e2e-signature"
    );
    check("No page errors", stats.pageErrors.length === 0, stats.pageErrors.join("|").slice(0, 150));
    console.log(`      (other writes the app attempted, refused by the harness: ${refused.join(", ") || "none"})`);
    await page.close();
  }

  // ---- Dismiss -> "Payment not completed" -> Pay now retry succeeds; screenshots at 390 and 1440 ----
  for (const width of [390, 1440]) {
    const h = makeHandlers();
    const { page } = await openPage(browser, { width, height: 900, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.evaluateOnNewDocument((raw) => { localStorage.setItem("pb_cart_v2", raw); localStorage.setItem("rzp_behaviour", "dismiss"); }, CART);
    await openCheckout(page);

    const noOverflowForm = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Checkout with Pay Online selected has no horizontal overflow at ${width}px`, noOverflowForm);
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Pay Online"))?.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: fileURLToPath(new URL(`razorpay-payment-method-${width}.png`, TMP)) });

    await submit(page);
    const notCompleted = await waitForText(page, /Payment not completed/);
    check(`[${width}px] Closing the payment window shows 'Payment not completed'`, notCompleted);
    check(`[${width}px] The order number is still shown`, (await bodyText(page)).includes(ORDER_NUMBER));
    check(`[${width}px] 'Payment not completed' has no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));
    await page.screenshot({ path: fileURLToPath(new URL(`razorpay-not-completed-${width}.png`, TMP)) });

    await page.evaluate(() => localStorage.setItem("rzp_behaviour", "pay"));
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Pay ₹[\d,.]+ now$/.test(b.textContent.trim()))?.click());
    const paidAfterRetry = await waitForText(page, /Payment received/);
    check(`[${width}px] 'Pay now' retries against the same order and succeeds`, paidAfterRetry && h.calls.rzpCreate.length === 2 && h.calls.rzpCreate.every((c) => c.order_id === ORDER_ID));
    check(`[${width}px] create_order ran only once (the retry did not create a second order)`, h.calls.createOrder.length === 1, `calls=${h.calls.createOrder.length}`);
    await page.close();
  }

  // ---- My Orders: Pay now for an unpaid online order ----
  {
    const h = makeHandlers();
    const unpaid = {
      id: ORDER_ID, user_id: USER_ID, order_number: ORDER_NUMBER, customer_name: "Jamie Rider", customer_email: "rzp@example.com",
      customer_phone: "9876543210", delivery_address: "221B Baker Street", delivery_preference: "delivery",
      items: [{ id: PRODUCT.id, name: PRODUCT.name, brand: PRODUCT.brand, image: "", price: PRODUCT.price, quantity: 1 }],
      total_amount: PRODUCT.price, payment_method: "razorpay", payment_status: "pending", order_status: "placed",
      created_at: "2026-11-21T10:00:00Z", updated_at: "2026-11-21T10:00:00Z",
    };
    const { page } = await openPage(browser, {
      width: 390,
      rpcHandlers: h.rpcHandlers,
      functionHandlers: h.functionHandlers,
      restHandlers: { orders: () => ({ body: [unpaid] }) },
    });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.evaluateOnNewDocument(() => localStorage.setItem("rzp_behaviour", "pay"));
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    const hasPayNow = await page
      .waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Pay now"), { timeout: 15000 })
      .then(() => true, () => false);
    check("My Orders shows 'Pay now' for an unpaid online order", hasPayNow);
    const clipped = await page.evaluate(() => {
      const pay = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Pay now");
      const card = pay?.closest(".rounded-xl");
      if (!card) return ["card not found"];
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll("button")]
        .filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1); })
        .map((b) => b.textContent.trim());
    });
    check("[390px] 'Pay now' and 'Cancel Order' both fit inside the order card", clipped.length === 0, clipped.join(", "));
    // U2: two clicks landing in the SAME task (stress; a human double-click is two tasks) -> one create-order call.
    await page.evaluate(() => localStorage.setItem("rzp_behaviour", "dismiss"));
    await page.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Pay now"); b?.click(); b?.click(); });
    await sleep(1200);
    check("U2: two 'Pay now' clicks in one task make exactly one razorpay-create-order call", h.calls.rzpCreate.length === 1, `calls=${h.calls.rzpCreate.length}`);
    h.calls.rzpCreate.length = 0;
    await page.evaluate(() => localStorage.setItem("rzp_behaviour", "pay"));
    await page.screenshot({ path: fileURLToPath(new URL("razorpay-my-orders-390.png", TMP)) });
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Pay now")?.click());
    const toastShown = await waitForText(page, /Payment received/);
    const buttonGone = await page
      .waitForFunction(() => ![...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Pay now"), { timeout: 5000 })
      .then(() => true, () => false);
    check("Paying from My Orders confirms and removes the 'Pay now' button", toastShown && buttonGone);
    check("My Orders called razorpay-create-order with only the order id", JSON.stringify(h.calls.rzpCreate[0]) === JSON.stringify({ order_id: ORDER_ID }));
    await page.close();
  }
  // ---- Phase 10/004: online payments switched off -> Cash on Delivery only ----
  {
    const h = makeHandlers({ available: false, mode: "off" });
    const { page, stats } = await openPage(browser, { rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.evaluateOnNewDocument((raw) => { localStorage.setItem("pb_cart_v2", raw); }, CART);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
    await sleep(1000);
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"))?.click());
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Place Order/.test(b.textContent) && b.offsetParent !== null), { timeout: 10000 }).catch(() => {});
    await sleep(200);
    await clickText(page, "Place Order");
    await page.waitForSelector('input[placeholder="Your full name"]', { timeout: 10000 });
    await sleep(500);
    const text = await bodyText(page);
    check("Online payments OFF: 'Pay Online' is not offered", !text.includes("Pay Online") && text.includes("Cash on Delivery"));
    const submitLabel = await page.evaluate(() => document.querySelector('form button[type="submit"]')?.textContent ?? "");
    check("Online payments OFF: the button places a COD order", /Place Order/.test(submitLabel) && !/Pay/.test(submitLabel.replace("Place Order", "")), submitLabel);
    check("Online payments OFF: no payment function was called", h.calls.rzpCreate.length === 0 && h.calls.verify.length === 0);
    check("Online payments OFF: no page errors", stats.pageErrors.length === 0, stats.pageErrors.join("|").slice(0, 150));
    await page.close();
  }

  // ---- R-M1(b): the checkout window times out -> "Payment not completed" says why; 390 and 1440 ----
  for (const width of [390, 1440]) {
    const h = makeHandlers();
    const { page, stats } = await openPage(browser, { width, height: 900, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.evaluateOnNewDocument((raw) => { localStorage.setItem("pb_cart_v2", raw); localStorage.setItem("rzp_behaviour", "timeout"); }, CART);
    await openCheckout(page);
    await submit(page);
    const shown = await waitForText(page, /The payment window timed out/);
    check(`[${width}px] A checkout timeout shows 'The payment window timed out' with a retry`, shown && /Payment not completed/.test(await bodyText(page)));
    check(`[${width}px] The timeout screen has no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2));
    check(`[${width}px] Timeout: no page errors`, stats.pageErrors.length === 0, stats.pageErrors.join("|").slice(0, 150));
    await sleep(300);
    const a11y = await page.evaluate(() => {
      const p = [...document.querySelectorAll("p")].find((x) => x.textContent.includes("The payment window timed out"));
      const live = p?.closest('[role="status"][aria-live="polite"]');
      const active = document.activeElement;
      return { live: !!live, focus: active?.tagName === "H3" && /Payment not completed/.test(active.textContent || "") };
    });
    check(`[${width}px] U4: the timeout result is a live region (role=status, aria-live=polite)`, a11y.live);
    check(`[${width}px] U4: focus moves to the 'Payment not completed' heading`, a11y.focus);
    await page.screenshot({ path: fileURLToPath(new URL(`razorpay-timed-out-${width}.png`, TMP)) });
    await page.close();
  }

  // ---- R-L6: My Orders hides "Pay now" while online payments are off; 390 and 1440 ----
  const unpaidOrder = {
    id: ORDER_ID, user_id: USER_ID, order_number: ORDER_NUMBER, customer_name: "Jamie Rider", customer_email: "rzp@example.com",
    customer_phone: "9876543210", delivery_address: "221B Baker Street", delivery_preference: "delivery",
    items: [{ id: PRODUCT.id, name: PRODUCT.name, brand: PRODUCT.brand, image: "", price: PRODUCT.price, quantity: 1 }],
    total_amount: PRODUCT.price, payment_method: "razorpay", payment_status: "pending", order_status: "placed",
    created_at: "2026-11-21T10:00:00Z", updated_at: "2026-11-21T10:00:00Z",
  };
  for (const width of [390, 1440]) {
    const h = makeHandlers({ available: false, mode: "off" });
    const { page, stats } = await openPage(browser, { width, height: 900, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers, restHandlers: { orders: () => ({ body: [unpaidOrder] }) } });
    await signIn(page);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    const cardShown = await waitForText(page, new RegExp(ORDER_NUMBER), 15000);
    await sleep(800); // online_payments_status() has answered by now
    const buttons = await page.evaluate(() => [...document.querySelectorAll("button")].map((b) => b.textContent.trim()));
    check(`[${width}px] Online payments OFF: My Orders shows the order but no 'Pay now'`, cardShown && !buttons.includes("Pay now") && buttons.includes("Cancel Order"));
    check(`[${width}px] Online payments OFF: no payment function called, no page errors`, h.calls.rzpCreate.length === 0 && stats.pageErrors.length === 0);
    await page.screenshot({ path: fileURLToPath(new URL(`razorpay-my-orders-off-${width}.png`, TMP)) });
    await page.close();
  }

  // ---- R-M1(a): an order about to expire cannot be paid; the customer is told why, checkout never opens ----
  {
    const h = makeHandlers(undefined, { status: 409, body: { error: "order_expiring" } });
    const { page } = await openPage(browser, { width: 1440, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers, restHandlers: { orders: () => ({ body: [unpaidOrder] }) } });
    await signIn(page);
    await installFakeRazorpay(page);
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Pay now"), { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Pay now")?.click());
    const told = await waitForText(page, /about to expire/);
    check("order_expiring: My Orders explains the order is about to expire", told);
    check("order_expiring: checkout.js was never opened", (await page.evaluate(() => window.__rzpOpened.length)) === 0);
    await page.close();
  }

  // ---- U1: online_payments_status fails -> COD only, with a 'temporarily unavailable' note ----
  {
    const h = makeHandlers(undefined, null, { statusError: true });
    const { page, stats } = await openPage(browser, { width: 390, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
    await signIn(page);
    await page.evaluateOnNewDocument((raw) => localStorage.setItem("pb_cart_v2", raw), CART);
    await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".add-to-cart-button", { timeout: 20000 }).catch(() => {});
    await sleep(1000);
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"))?.click());
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Place Order/.test(b.textContent) && b.offsetParent !== null), { timeout: 10000 }).catch(() => {});
    await sleep(200);
    await clickText(page, "Place Order");
    await page.waitForSelector('input[placeholder="Your full name"]', { timeout: 10000 });
    const shown = await waitForText(page, /Online payment is temporarily unavailable\. You can still order with Cash on Delivery\./);
    const text = await bodyText(page);
    check("[390px] U1: a failing status check shows the 'temporarily unavailable' note, COD only", shown && !text.includes("Pay Online"));
    check("[390px] U1: no page errors", stats.pageErrors.length === 0, stats.pageErrors.join("|").slice(0, 150));
    await page.screenshot({ path: fileURLToPath(new URL("razorpay-status-unavailable-390.png", TMP)) });
    await page.close();
  }

  // ---- U3: create_order response lost -> refresh -> resubmit sends the SAME key; a changed cart a NEW one ----
  const CART2 = JSON.stringify({ ...JSON.parse(CART), items: JSON.parse(CART).items.map((i) => ({ ...i, quantity: 2 })) });
  for (const width of [390, 1440]) {
    for (const changeCart of [false, true]) {
     try {
      const h = makeHandlers(undefined, null, {
        createOrder: (_b, n) =>
          n === 1 ? { status: 503, body: { message: "upstream timeout" } } : { body: { order_id: ORDER_ID, order_number: ORDER_NUMBER, total_amount: PRODUCT.price, created: false } },
      });
      const { page } = await openPage(browser, { width, height: 900, rpcHandlers: h.rpcHandlers, functionHandlers: h.functionHandlers });
      await signIn(page);
      await installFakeRazorpay(page);
      // The cart stays in localStorage across the refresh (as for a real customer); the second visit may change it.
      await page.evaluateOnNewDocument((a, b) => {
        const visit = Number(sessionStorage.getItem("e2e_visit") || "0") + 1;
        sessionStorage.setItem("e2e_visit", String(visit));
        localStorage.setItem("pb_cart_v2", visit === 1 ? a : b);
        localStorage.setItem("rzp_behaviour", "dismiss");
      }, CART, changeCart ? CART2 : CART);
      await openCheckout(page);
      await submit(page);
      await page.waitForFunction(() => true);
      await sleep(1500);
      await openCheckout(page); // full navigation = the customer refreshed
      await submit(page);
      await sleep(1500);
      const [k1, k2] = [h.calls.createOrder[0]?.p_idempotency_key, h.calls.createOrder[1]?.p_idempotency_key];
      if (changeCart) {
        check(`[${width}px] U3 control: a changed cart after the refresh sends a NEW key`, !!k1 && !!k2 && k1 !== k2, `${k1} / ${k2}`);
      } else {
        check(`[${width}px] U3: response lost -> refresh -> resubmit sends the SAME idempotency key`, !!k1 && k1 === k2, `${k1} / ${k2}`);
        const stored = await page.evaluate(() => sessionStorage.getItem("pb_checkout_attempt_v1"));
        check(`[${width}px] U3: the attempt is forgotten after the order is confirmed`, stored === null, String(stored).slice(0, 60));
      }
      await page.close();
     } catch (e) {
      check(`[${width}px] U3 ${changeCart ? "control " : ""}scenario completed`, false, String(e?.message ?? e).slice(0, 200));
      for (const p of await browser.pages()) if (p.url() !== "about:blank") await p.close().catch(() => {});
     }
    }
  }
} finally {
  // Windows: Chrome can still hold its temp profile for a moment (EBUSY); that must not hide the results.
  await browser.close().catch((e) => console.log(`(browser close: ${e?.code ?? e?.message})`));
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
