/**
 * Admin Orders card layout: with the maximum number of actions (a `packed` order with dispatch details missing and
 * pending payment) the customer details must stay readable and must not be overlapped by the price, badges or
 * action buttons, at phone, tablet, laptop and desktop widths. An order without a customer name shows "Guest Customer".
 *
 *   node tests/e2e/admin-orders-layout.e2e.mjs   (env vars: see tests/e2e/README.md)
 */
import fs from "node:fs";
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const SHOTS = "docs/testing/admin-orders-layout";
fs.mkdirSync(SHOTS, { recursive: true });

const sub = "00000000-0000-4000-8000-0000000000a1";
const email = "layout-admin@example.com";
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

const LONG_NAME = "Venkataraghavan Subramaniam-Krishnamoorthy";
const ORDERS = [
  {
    id: "00000000-0000-4000-8000-0000000000c1", user_id: null, order_number: "PB-261119-00042",
    customer_name: LONG_NAME, customer_email: "venkataraghavan.subramaniam.krishnamoorthy@example-long-domain.co.in",
    customer_phone: "9876500000", delivery_address: "42 Admin Street, Chennai", delivery_preference: "delivery",
    delivery_method: null, items: [], total_amount: 128999, payment_method: "cod", payment_status: "pending",
    order_status: "packed", created_at: "2026-11-19T10:00:00Z",
  },
  {
    id: "00000000-0000-4000-8000-0000000000c2", user_id: null, order_number: "PB-261119-00043",
    customer_name: null, customer_email: null, customer_phone: "9876500001", delivery_address: "1 Road, Chennai",
    delivery_preference: "delivery", delivery_method: null, items: [], total_amount: 999, payment_method: "upi",
    payment_status: "pending", order_status: "placed", created_at: "2026-11-19T09:00:00Z",
  },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push(pass);
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : `  (${detail})`}`);
};

const server = await ensureServer();
const browser = await launch();
try {
  for (const width of [390, 768, 1024, 1440]) {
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
    await sleep(600);

    const facts = await page.evaluate((longName) => {
      const rect = (el) => el.getBoundingClientRect();
      const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const nameEl = [...document.querySelectorAll("p")].find((p) => p.textContent.trim() === longName);
      if (!nameEl) return { found: false };
      // The customer block is the name's nearest container that also holds the order number.
      let block = nameEl.parentElement;
      while (block && !block.textContent.includes("PB-261119-00042")) block = block.parentElement;
      const card = nameEl.closest(".rounded-xl");
      const blockRect = rect(block);
      const others = [...card.querySelectorAll("button, span")].filter((el) => !block.contains(el) && rect(el).width > 0);
      const hits = others.filter((el) => overlaps(blockRect, rect(el))).map((el) => el.textContent.trim().slice(0, 30));
      const buttons = [...card.querySelectorAll("button")].map((b) => b.textContent.trim()).filter(Boolean);
      return {
        found: true,
        blockWidth: Math.round(blockRect.width),
        nameWidth: Math.round(rect(nameEl).width),
        hits,
        buttons,
        cardOverflow: card.scrollWidth > card.clientWidth + 1,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        guest: document.body.innerText.includes("Guest Customer"),
      };
    }, LONG_NAME);

    check(`@${width}px the order card renders`, facts.found);
    if (!facts.found) { await page.close(); continue; }
    check(`@${width}px the packed order shows its actions`, facts.buttons.length >= 5, facts.buttons.join(" | "));
    check(`@${width}px customer details keep a readable width`, facts.blockWidth >= 150 && facts.nameWidth >= 100, `block ${facts.blockWidth}px, name ${facts.nameWidth}px`);
    check(`@${width}px nothing overlaps the customer details`, facts.hits.length === 0, facts.hits.join(" | "));
    check(`@${width}px no horizontal overflow`, !facts.cardOverflow && !facts.pageOverflow);
    check(`@${width}px an order without a name shows "Guest Customer"`, facts.guest);
    await page.screenshot({ path: `${SHOTS}/orders-${width}.png`, fullPage: true });
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
