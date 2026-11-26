/**
 * Admin Orders view for online (Razorpay) orders - Phase 10/002 safeguards, in a real browser against the fake
 * Supabase (nothing reaches a real project or Razorpay):
 *   - an unpaid online order shows "Awaiting online payment" and its "Mark Confirmed" button is disabled with the
 *     reason as its title, while "Cancel" stays available;
 *   - a paid online order can be confirmed (button enabled) and shows its Razorpay payment id;
 *   - a paid online order that was cancelled shows "Refund due";
 *   - a COD order is unaffected;
 *   - no horizontal overflow at 390px and 1440px (screenshots in docs/testing/razorpay-checkout/);
 *   - R-M2 (sprint 2026-11-26): "Refund via Razorpay" on a payment that was already refunded in the Razorpay Dashboard
 *     reports it as recorded ({status:'synced'}), the order flips to refunded and "Refund due" disappears (390/1440;
 *     screenshots in tests/e2e/lib/tmp/).
 *
 *   TEST_BASE_URL=http://localhost:8137 node tests/e2e/razorpay-admin.e2e.mjs
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = "docs/testing/razorpay-checkout";
fs.mkdirSync(SHOTS, { recursive: true });
const TMP = new URL("./lib/tmp/", import.meta.url);
fs.mkdirSync(TMP, { recursive: true });

const sub = "00000000-0000-4000-8000-0000000000a9";
const email = "rzp-admin@example.com";
const fakeJwt = (payload) =>
  ["header", "payload", "sig"].map((part, i) => (i === 1 ? Buffer.from(JSON.stringify(payload)).toString("base64url") : Buffer.from(part).toString("base64url"))).join(".");
const ADMIN_SESSION = {
  access_token: fakeJwt({ sub, email, role: "authenticated", aud: "authenticated", exp: 9999999999 }),
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 9999999999,
  refresh_token: "e2e-fake-refresh-token",
  user: { id: sub, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
};

const base = {
  user_id: null, customer_phone: "9876500000", delivery_address: "42 Admin Street, Chennai", delivery_preference: "delivery",
  delivery_method: null, items: [], total_amount: 2999, created_at: "2026-11-25T10:00:00Z",
};
const ORDERS = [
  { ...base, id: "00000000-0000-4000-8000-0000000000d1", order_number: "PB-UNPAID-1", customer_name: "Unpaid Online",
    payment_method: "razorpay", payment_status: "pending", order_status: "placed", razorpay_order_id: "order_E2eUnpaid" },
  { ...base, id: "00000000-0000-4000-8000-0000000000d2", order_number: "PB-PAID-1", customer_name: "Paid Online",
    payment_method: "razorpay", payment_status: "paid", order_status: "placed", razorpay_order_id: "order_E2ePaid", razorpay_payment_id: "pay_E2ePaid1",
    payment_mode: "test" },
  { ...base, id: "00000000-0000-4000-8000-0000000000d3", order_number: "PB-REFUND-1", customer_name: "Refund Online",
    payment_method: "razorpay", payment_status: "paid", order_status: "cancelled", razorpay_order_id: "order_E2eRefund", razorpay_payment_id: "pay_E2eRefund1" },
  { ...base, id: "00000000-0000-4000-8000-0000000000d4", order_number: "PB-COD-1", customer_name: "Cash Customer",
    payment_method: "cod", payment_status: "pending", order_status: "placed" },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push(pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${detail})`}`);
};

const server = await ensureServer();
const browser = await launch();
try {
  for (const width of [390, 1440]) {
    const { page } = await openPage(browser, {
      width,
      height: 900,
      rpcHandlers: { is_admin: () => ({ status: 200, body: true }) },
      restHandlers: { orders: () => ({ body: ORDERS }), order_status_history: () => ({ body: [] }), user: () => ({ body: ADMIN_SESSION.user }) },
    });
    await page.evaluateOnNewDocument((raw) => {
      try { localStorage.setItem("sb-e2e-fake-auth-token", raw); } catch { /* ignore */ }
    }, JSON.stringify(ADMIN_SESSION));
    await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await sleep(800);
    await clickText(page, "Orders");
    await sleep(700);

    const facts = await page.evaluate(() => {
      const cardOf = (orderNumber) =>
        [...document.querySelectorAll(".rounded-xl")].find((el) => el.querySelector("span.font-mono")?.textContent.trim() === orderNumber);
      const describe = (orderNumber) => {
        const card = cardOf(orderNumber);
        if (!card) return null;
        const button = (label) => [...card.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
        const confirm = button("Mark Confirmed");
        return {
          text: card.innerText,
          confirmDisabled: confirm ? confirm.disabled : null,
          confirmTitle: confirm?.getAttribute("title") ?? null,
          hasCancel: [...card.querySelectorAll("button")].some((b) => /cancel/i.test(b.textContent)),
          markPaymentButtons: [...card.querySelectorAll("button")].filter((b) => /^Mark Payment/.test(b.textContent.trim())).length,
          hasRefund: [...card.querySelectorAll("button")].some((b) => b.textContent.trim() === "Refund via Razorpay"),
          hasExtraRefund: [...card.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Refund extra payment")),
        };
      };
      return {
        unpaid: describe("PB-UNPAID-1"),
        paid: describe("PB-PAID-1"),
        refund: describe("PB-REFUND-1"),
        cod: describe("PB-COD-1"),
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
      };
    });

    check(`@${width}px all four orders render`, !!(facts.unpaid && facts.paid && facts.refund && facts.cod));
    if (!facts.unpaid || !facts.paid || !facts.refund || !facts.cod) { await page.close(); continue; }
    check(`@${width}px unpaid online order shows "Awaiting online payment"`, facts.unpaid.text.includes("Awaiting online payment"));
    check(`@${width}px unpaid online order: "Mark Confirmed" is disabled`, facts.unpaid.confirmDisabled === true, String(facts.unpaid.confirmDisabled));
    check(`@${width}px the disabled button explains why`, /online payment/i.test(facts.unpaid.confirmTitle ?? ""), facts.unpaid.confirmTitle ?? "no title");
    check(`@${width}px unpaid online order can still be cancelled`, facts.unpaid.hasCancel);
    check(`@${width}px paid online order: "Mark Confirmed" is enabled`, facts.paid.confirmDisabled === false, String(facts.paid.confirmDisabled));
    check(`@${width}px paid online order has no "Awaiting" badge`, !facts.paid.text.includes("Awaiting online payment"));
    check(`@${width}px cancelled paid online order shows "Refund due"`, facts.refund.text.includes("Refund due"));
    // Phase 10/004 (audit H2/M1/H1): online payments are never changed by hand; refunds go through Razorpay.
    check(`@${width}px online orders have no manual "Mark Payment" buttons`, facts.unpaid.markPaymentButtons === 0 && facts.paid.markPaymentButtons === 0 && facts.refund.markPaymentButtons === 0);
    check(`@${width}px COD order keeps its "Mark Payment" buttons`, facts.cod.markPaymentButtons > 0, String(facts.cod.markPaymentButtons));
    check(`@${width}px cancelled paid online order offers "Refund via Razorpay"`, facts.refund.hasRefund);
    check(`@${width}px COD order has no Razorpay refund button`, !facts.cod.hasRefund && !facts.cod.hasExtraRefund);
    check(`@${width}px active online orders offer only "Refund extra payment"`, !facts.paid.hasRefund && facts.paid.hasExtraRefund && !facts.unpaid.hasRefund && facts.unpaid.hasExtraRefund);
    check(`@${width}px test-mode payment is badged "Test payment"`, /Test payment/i.test(facts.paid.text) && !/Test payment/i.test(facts.refund.text));
    check(`@${width}px COD order is unaffected`, facts.cod.confirmDisabled === false && !facts.cod.text.includes("Awaiting online payment"));
    check(`@${width}px no horizontal overflow`, !facts.pageOverflow);
    await page.screenshot({ path: `${SHOTS}/razorpay-admin-orders-${width}.png`, fullPage: true });
    await page.close();
  }

  // ---- R-M2: a refund already made in the Razorpay Dashboard is synced, not refused ----
  for (const width of [390, 1440]) {
    const refundCalls = [];
    const { page, stats } = await openPage(browser, {
      width,
      height: 900,
      rpcHandlers: { is_admin: () => ({ status: 200, body: true }) },
      restHandlers: { orders: () => ({ body: ORDERS }), order_status_history: () => ({ body: [] }), user: () => ({ body: ADMIN_SESSION.user }) },
      functionHandlers: {
        "razorpay-refund": (body) => {
          refundCalls.push(body);
          return { body: { status: "synced", payment_status: "refunded", refunded_paise: 299900 } };
        },
      },
    });
    await page.evaluateOnNewDocument((raw) => {
      try { localStorage.setItem("sb-e2e-fake-auth-token", raw); } catch { /* ignore */ }
    }, JSON.stringify(ADMIN_SESSION));
    await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await sleep(800);
    await clickText(page, "Orders");
    await sleep(700);
    const cardText = () =>
      page.evaluate(() => [...document.querySelectorAll(".rounded-xl")].find((el) => el.querySelector("span.font-mono")?.textContent.trim() === "PB-REFUND-1")?.innerText ?? "");
    await page.evaluate(() => {
      const card = [...document.querySelectorAll(".rounded-xl")].find((el) => el.querySelector("span.font-mono")?.textContent.trim() === "PB-REFUND-1");
      [...(card?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Refund via Razorpay")?.click();
    });
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Issue Refund" && !b.disabled), { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Issue Refund")?.click());
    const toastShown = await page
      .waitForFunction(() => /Already refunded in Razorpay/.test(document.body.innerText), { timeout: 8000 })
      .then(() => true, () => false);
    check(`@${width}px R-M2: a Dashboard refund is reported as recorded (not 'already refunded' error)`, toastShown);
    check(`@${width}px R-M2: the browser sends only the order id`, JSON.stringify(refundCalls[0]) === JSON.stringify({ order_id: "00000000-0000-4000-8000-0000000000d3" }), JSON.stringify(refundCalls[0]));
    await sleep(300);
    const after = await cardText();
    check(`@${width}px R-M2: the order no longer shows "Refund due" or "Refund via Razorpay"`, !after.includes("Refund due") && !after.includes("Refund via Razorpay"), after.slice(0, 120));
    check(`@${width}px R-M2: no page errors, no horizontal overflow`, stats.pageErrors.length === 0 && (await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2)), stats.pageErrors.join("|").slice(0, 150));
    await page.screenshot({ path: fileURLToPath(new URL(`razorpay-admin-refund-synced-${width}.png`, TMP)) });
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
