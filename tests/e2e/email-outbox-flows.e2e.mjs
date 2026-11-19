/**
 * Browser test for the EmailJS -> notification-outbox migration (feature/email-notifications).
 *
 * Proves, for each flow that used to send email from the browser with EmailJS:
 *   - Contact page:          the enquiry is saved to `enquiries` and the success message shows;
 *   - Cart enquiry:          same, from the cart drawer (signed-in customer);
 *   - Admin -> Queries:      the reply is saved to `product_queries`; success only when a row was updated, and a
 *                            refused/0-row update shows an error (no false "sent" message);
 *   - Admin -> Reviews:      same for `product_reviews`;
 *   - and that NONE of them makes any request to EmailJS (api.emailjs.com). The emails themselves are now
 *     queued by database triggers (supabase/sql/phase-05/004_notification_events_v2.sql), which the PGlite SQL
 *     tests (src/test/sql/phase05v2.test.ts) prove.
 *   - Contact page and the Queries panel have no horizontal overflow at 390px and 1440px.
 *
 *   node tests/e2e/email-outbox-flows.e2e.mjs
 *
 * Every Supabase request is answered locally by the harness (writes only through the opt-in `writeHandlers`, which
 * store nothing). No request ever reaches a real or staging Supabase project or any email provider.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE, FIXTURE } from "./lib/harness.mjs";

const USER_ID = "66666666-6666-4666-8666-666666666601";
const QUERY_ID = "66666666-6666-4666-8666-666666666611";
const REVIEW_ID = "66666666-6666-4666-8666-666666666621";

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const base64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fakeSession = (email) => ({
  access_token: `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url({ sub: USER_ID, email, aud: "authenticated", role: "authenticated", exp: 9999999999 })}.e2e-fake-signature`,
  token_type: "bearer",
  expires_in: 3600,
  expires_at: 9999999999,
  refresh_token: "e2e-fake-refresh-token",
  user: { id: USER_ID, aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
});

const QUERY_BOX = "Type your reply to the customer...";
const REVIEW_BOX = "Write a reply to this review...";

const QUERY = {
  id: QUERY_ID, product_id: "p1", product_name: "Aero Helmet", customer_name: "Kiran", customer_email: "kiran@example.com",
  query_message: "Is size L in stock?", admin_reply: null, replied_at: null, status: "pending", created_at: "2026-11-18T10:00:00Z",
};
const REVIEW = {
  id: REVIEW_ID, product_id: "p1", product_name: "Aero Helmet", customer_name: "Lata", customer_email: "lata@example.com",
  rating: 4, review_text: "Comfortable and light", admin_reply: null, replied_at: null, created_at: "2026-11-18T09:00:00Z",
};

/** Opens a page that records every write the app attempts and every request to EmailJS. */
async function open(browser, { session, width = 1440, writeResult = "ok", restHandlers = {}, rpcHandlers = {} } = {}) {
  const writes = [];
  const emailjs = [];
  const answer = (table) => (body, req) => {
    writes.push({ table, method: req.method(), url: req.url(), body });
    if (writeResult === "zero-rows") return { status: 200, body: [] };
    if (req.method() === "POST") return { status: 201, body: undefined };
    return { status: 200, body: [{ id: new URL(req.url()).searchParams.get("id")?.replace(/^eq\./, "") ?? "x" }] };
  };
  const { page, stats } = await openPage(browser, {
    width,
    height: 900,
    rpcHandlers: { is_admin: () => ({ body: true }), ...rpcHandlers },
    restHandlers: { user: () => ({ body: session?.user ?? null }), ...restHandlers },
    writeHandlers: { enquiries: answer("enquiries"), product_queries: answer("product_queries"), product_reviews: answer("product_reviews") },
  });
  page.on("request", (req) => { if (/emailjs\.com/i.test(req.url())) emailjs.push(req.url()); });
  if (session) {
    await page.evaluateOnNewDocument((raw) => { try { localStorage.setItem("sb-e2e-fake-auth-token", raw); } catch { /* ignore */ } }, JSON.stringify(session));
  }
  return { page, stats, writes, emailjs };
}

// Sonner toasts do not render into the DOM under this Puppeteer harness (documented in
// tests/e2e/accounting-export.e2e.mjs), so the success/failure paths are asserted through the visible state
// each path produces instead: a cleared form, an emptied cart, a closed or cleared reply box.
const waitFor = (page, fn, arg, timeout = 8000) =>
  page.waitForFunction(fn, { timeout }, arg).then(() => true).catch(() => false);
const textareaValue = (page, placeholder) =>
  page.evaluate((p) => document.querySelector(`textarea[placeholder="${p}"]`)?.value ?? null, placeholder);
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);

const server = await ensureServer();
const browser = await launch();

try {
  // ------------------------------------------------------------------ Contact page
  {
    const { page, writes, emailjs } = await open(browser);
    await page.goto(`${BASE}/contact`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[name="name"]', { timeout: 20000 });
    await page.type('input[name="name"]', "Ravi Kumar");
    await page.type('input[name="email"]', "ravi@example.com");
    await page.type('input[name="subject"]', "Bike fitting");
    await page.type('textarea[name="message"]', "Can I book a fitting on Saturday?");
    await clickText(page, "Send Message");
    const cleared = await waitFor(page, () =>
      ["input[name='name']", "input[name='email']", "textarea[name='message']"].every((s) => document.querySelector(s)?.value === "")
    );

    const enquiry = writes.find((w) => w.table === "enquiries");
    const row = Array.isArray(enquiry?.body) ? enquiry.body[0] : enquiry?.body;
    check("Contact: the enquiry is saved to `enquiries` (one insert)", writes.filter((w) => w.table === "enquiries").length === 1 && enquiry?.method === "POST");
    check(
      "Contact: the saved row carries name, email, subject and message",
      row?.name === "Ravi Kumar" && row?.email === "ravi@example.com" && row?.subject === "Bike fitting" && row?.message === "Can I book a fitting on Saturday?"
    );
    check("Contact: the success path ran (the form was cleared)", cleared);
    check("Contact: no request to EmailJS", emailjs.length === 0, emailjs.join(", "));
    await page.close();
  }

  // ------------------------------------------------------------------ Cart enquiry (signed-in customer)
  {
    const PRODUCT = FIXTURE.find((p) => p.variant_stock && Object.keys(p.variant_stock).length >= 1 && p.is_active);
    const [size, color] = Object.keys(PRODUCT.variant_stock)[0].split(" / ");
    const cart = JSON.stringify({
      v: 2,
      items: [{
        lineId: `${PRODUCT.id}::${size} / ${color}`, productId: PRODUCT.id, variantKey: `${size} / ${color}`,
        name: PRODUCT.name, brand: PRODUCT.brand, image: "", size, color: color ?? "", price: PRODUCT.price, quantity: 1,
      }],
    });
    const session = fakeSession("rider@example.com");
    const { page, writes, emailjs } = await open(browser, { session });
    await page.evaluateOnNewDocument((raw) => localStorage.setItem("pb_cart_v2", raw), cart);
    await page.goto(`${BASE}/contact`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("svg.lucide-shopping-cart", { timeout: 20000 });
    await sleep(800);
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.querySelector("svg.lucide-shopping-cart"))?.click());
    await page
      .waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Enquire About Cart" && !b.disabled), { timeout: 10000 })
      .catch(() => {});
    // A direct click: clickText() also waits for a product grid, which this page never shows.
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Enquire About Cart")?.click());
    const emptied = await waitFor(page, () => {
      try {
        const raw = localStorage.getItem("pb_cart_v2");
        return !raw || (JSON.parse(raw).items ?? []).length === 0;
      } catch {
        return false;
      }
    });

    const enquiry = writes.find((w) => w.table === "enquiries");
    const row = Array.isArray(enquiry?.body) ? enquiry.body[0] : enquiry?.body;
    check("Cart: the cart enquiry is saved to `enquiries`", !!row && row.email === "rider@example.com" && /^Cart Enquiry - 1 Items$/.test(row.subject));
    check("Cart: the message lists the cart line", !!row && row.message.includes(PRODUCT.name));
    check("Cart: the success path ran (the cart was emptied)", emptied, emptied ? "" : `pb_cart_v2=${await page.evaluate(() => localStorage.getItem("pb_cart_v2"))}`);
    check("Cart: no request to EmailJS", emailjs.length === 0, emailjs.join(", "));
    await page.close();
  }

  // ------------------------------------------------------------------ Admin -> Queries / Reviews
  const adminSession = fakeSession("admin@example.com");
  const openAdminSection = async (section, opts = {}) => {
    const ctx = await open(browser, {
      session: adminSession,
      restHandlers: { product_queries: () => ({ body: [QUERY] }), product_reviews: () => ({ body: [REVIEW] }) },
      ...opts,
    });
    await ctx.page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
    await ctx.page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
    await sleep(500);
    await clickText(ctx.page, section);
    await sleep(500);
    return ctx;
  };

  const replyToQuery = async (page) => {
    await page.waitForFunction(() => document.body.innerText.includes("Is size L in stock?"), { timeout: 10000 }).catch(() => {});
    await page.evaluate(() => {
      const card = [...document.querySelectorAll("div")].find((d) => d.textContent.includes("kiran@example.com") && d.querySelector("button"));
      [...(card?.querySelectorAll("button") ?? [])].pop()?.click(); // the expand chevron
    });
    await page.waitForSelector('textarea[placeholder="Type your reply to the customer..."]', { timeout: 8000 });
    await page.type('textarea[placeholder="Type your reply to the customer..."]', "Yes, size L is in stock.");
    await clickText(page, "Send Reply");
  };

  {
    const { page, writes, emailjs } = await openAdminSection("Queries");
    await replyToQuery(page);
    // Success collapses the card (the reply box disappears) and marks the query replied.
    const shown = await waitFor(page, (p) => !document.querySelector(`textarea[placeholder="${p}"]`), QUERY_BOX);
    const patch = writes.find((w) => w.table === "product_queries");
    check("Queries: the reply is saved with one PATCH to product_queries", writes.filter((w) => w.table === "product_queries").length === 1 && patch?.method === "PATCH");
    check("Queries: the PATCH targets the right row and sets admin_reply + status", !!patch && patch.url.includes(`id=eq.${QUERY_ID}`) && patch.body?.admin_reply === "Yes, size L is in stock." && patch.body?.status === "replied");
    check("Queries: the success path ran (the reply box closed)", shown);
    check("Queries: no request to EmailJS", emailjs.length === 0, emailjs.join(", "));
    await page.close();
  }

  {
    const { page } = await openAdminSection("Queries", { writeResult: "zero-rows" });
    await replyToQuery(page);
    await sleep(1500);
    check(
      "Queries: a 0-row (RLS-refused) update takes the failure path (the reply box stays open with the text kept)",
      (await textareaValue(page, QUERY_BOX)) === "Yes, size L is in stock."
    );
    await page.close();
  }

  const replyToReview = async (page) => {
    await page.waitForSelector('textarea[placeholder="Write a reply to this review..."]', { timeout: 10000 });
    await page.type('textarea[placeholder="Write a reply to this review..."]', "Thank you, Lata!");
    await clickText(page, "Send Reply");
  };

  {
    const { page, writes, emailjs } = await openAdminSection("Reviews");
    await replyToReview(page);
    // Success clears the reply box (and re-fetches the list).
    const shown = await waitFor(page, (p) => document.querySelector(`textarea[placeholder="${p}"]`)?.value === "", REVIEW_BOX);
    const patch = writes.find((w) => w.table === "product_reviews");
    check("Reviews: the reply is saved with one PATCH to product_reviews", writes.filter((w) => w.table === "product_reviews").length === 1 && patch?.method === "PATCH");
    check("Reviews: the PATCH targets the right row and sets admin_reply", !!patch && patch.url.includes(`id=eq.${REVIEW_ID}`) && patch.body?.admin_reply === "Thank you, Lata!");
    check("Reviews: the success path ran (the reply box was cleared)", shown);
    check("Reviews: no request to EmailJS", emailjs.length === 0, emailjs.join(", "));
    await page.close();
  }

  {
    const { page } = await openAdminSection("Reviews", { writeResult: "zero-rows" });
    await replyToReview(page);
    await sleep(1500);
    check(
      "Reviews: a 0-row update takes the failure path (the reply text is kept)",
      (await textareaValue(page, REVIEW_BOX)) === "Thank you, Lata!"
    );
    await page.close();
  }

  // ------------------------------------------------------------------ Viewports
  for (const width of [390, 1440]) {
    {
      const { page } = await open(browser, { width });
      await page.goto(`${BASE}/contact`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('input[name="name"]', { timeout: 20000 });
      await sleep(400);
      check(`Contact page has no horizontal overflow at ${width}px`, await noOverflow(page));
      await page.close();
    }
    {
      const ctx = await open(browser, {
        width,
        session: adminSession,
        restHandlers: { product_queries: () => ({ body: [QUERY] }) },
      });
      await ctx.page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
      await ctx.page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
      await sleep(500);
      await clickText(ctx.page, "Queries");
      await sleep(400);
      check(`Admin Queries panel has no horizontal overflow at ${width}px`, await noOverflow(ctx.page));
      await ctx.page.close();
    }
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
