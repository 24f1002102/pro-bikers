/**
 * Phase 9 security fixes, Slice F (T-P09-A1-01):
 *   - P9-04: /auth?redirect=//evil.example never navigates off the site after a (mocked) successful login;
 *     the sanitized fallback ("/dashboard") is used instead.
 *   - P9-09 (UI): submitting a review shows the "awaiting moderation" message, not an immediate-publish one.
 *   - P9-12: signing up with an email that's already registered never says "already exists" — same neutral
 *     message as a brand-new sign-up.
 *   - Layouts (Auth page, a DB product page with the review form open) have no horizontal overflow at 390px
 *     and 1440px.
 *
 *   VITE_SUPABASE_URL=https://e2e-fake.supabase.co VITE_SUPABASE_ANON_KEY=e2e-dummy-key \
 *   TEST_BASE_URL=http://localhost:8271 node tests/e2e/security-fixes.e2e.mjs
 *
 * Runs against the fake Supabase from ./lib/harness.mjs (the live database is never contacted; writes are
 * refused unless explicitly opted into via rpcHandlers/writeHandlers/authHandlers for a specific test, and
 * nothing is actually stored even then).
 */
import { FIXTURE, launch, openPage, ensureServer, sleep, BASE } from "./lib/harness.mjs";

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/**
 * Clicks the <button> *inside a <form>* whose own trimmed text equals `text`. Scoped to a form because the
 * shadcn Button renders a plain `<button>` with no explicit `type` attribute (so a `button[type="submit"]`
 * CSS selector would miss it), and because the "Sign Up" tab trigger has the exact same text as the sign-up
 * form's submit button — only the one inside the <form> is the one that actually submits.
 */
async function clickButtonByText(page, text) {
  const ok = await page.evaluate((t) => {
    const btn = [...document.querySelectorAll("form button")].find((b) => b.textContent.trim() === t);
    if (!btn) return false;
    btn.click();
    return true;
  }, text);
  if (!ok) throw new Error(`Could not find a form button with text "${text}"`);
}

/** A fake, successful GoTrue password-grant response (the shape `signInWithPassword` expects back). */
const fakeLoginSession = (email) => ({
  access_token: "fake-access-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: "fake-refresh-token",
  user: {
    id: "11111111-1111-1111-1111-111111111111",
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: new Date().toISOString(),
    phone: "",
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
});

const PRODUCT = FIXTURE.find((p) => p.is_active && p.type === "accessory");
if (!PRODUCT) throw new Error("Fixture has no active accessory product for the review test");

const server = await ensureServer();
const browser = await launch();
try {
  /* ---------------- P9-04: open redirect after a mocked login ---------------- */
  await server.ensureAlive();
  {
    const { page, stats } = await openPage(browser, {
      width: 1440,
      height: 900,
      authHandlers: { token: () => ({ status: 200, body: fakeLoginSession("rider@example.com") }) },
    });
    try {
      await page.goto(`${BASE}/auth?redirect=//evil.example/phish`, { waitUntil: "load" });
      await sleep(400);
      await page.type('input[type="email"]', "rider@example.com");
      await page.type('input[type="password"]', "secret123");
      await clickButtonByText(page, "Sign In");
      await sleep(800);
      const url = new URL(page.url());
      check(
        "P9-04: login with a //evil.example redirect stays on the same origin",
        url.origin === new URL(BASE).origin,
        page.url()
      );
      check(
        "P9-04: the sanitized fallback (/dashboard) is used, not the attacker path",
        url.pathname === "/dashboard",
        url.pathname
      );
    } finally {
      await page.close();
    }
    // Sanity: the harness itself never made a request to evil.example (puppeteer would have had to abort it).
    check("P9-04: no page error while sanitizing the redirect", stats.pageErrors.length === 0, stats.pageErrors.join(" | "));
  }

  /* ---------------- P9-04: a safe same-origin redirect still works ---------------- */
  await server.ensureAlive();
  {
    const { page } = await openPage(browser, {
      width: 1440,
      height: 900,
      authHandlers: { token: () => ({ status: 200, body: fakeLoginSession("rider@example.com") }) },
    });
    try {
      await page.goto(`${BASE}/auth?redirect=/orders`, { waitUntil: "load" });
      await sleep(400);
      await page.type('input[type="email"]', "rider@example.com");
      await page.type('input[type="password"]', "secret123");
      await clickButtonByText(page, "Sign In");
      await sleep(800);
      const url = new URL(page.url());
      check("P9-04: a safe ?redirect= value (/orders) is still honoured", url.pathname === "/orders", url.pathname);
    } finally {
      await page.close();
    }
  }

  /* ---------------- P9-09 (UI): review submission shows the moderation notice ---------------- */
  await server.ensureAlive();
  {
    const { page } = await openPage(browser, {
      width: 1440,
      height: 900,
      writeHandlers: { product_reviews: () => ({ status: 201, body: [] }) },
    });
    try {
      await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "load" });
      await sleep(800);

      const wroteClicked = await page.evaluate(() => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Write a Review");
        if (!btn) return false;
        btn.click();
        return true;
      });
      check("P9-09: the review form can be opened (no existing reviews in the fixture)", wroteClicked);
      await sleep(400);

      await page.type('input[placeholder="John Doe"]', "Test Rider");
      await page.type('input[placeholder="john@example.com"]', "rider@example.com");
      const starClicked = await page.evaluate(() => {
        const stars = [...document.querySelectorAll("button.hover\\:scale-110")];
        if (stars.length < 4) return false;
        stars[3].click();
        return true;
      });
      check("P9-09: a star rating can be selected", starClicked);
      await page.type("textarea", "Great product, exactly as described.");

      const submitted = await page.evaluate(() => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Submit Review");
        if (!btn) return false;
        btn.click();
        return true;
      });
      check("P9-09: the review form can be submitted", submitted);
      await sleep(600);

      const bodyText = await page.evaluate(() => document.body.innerText);
      check(
        "P9-09: the 'awaiting moderation' message appears after submitting",
        bodyText.includes("Thanks! Your review will appear after moderation."),
        bodyText.slice(0, 0)
      );
      check(
        "P9-09: the old immediate-publish wording is gone",
        !bodyText.includes("Review submitted! Thank you."),
      );
    } finally {
      await page.close();
    }
  }

  /* ---------------- P9-12: sign-up never says the account already exists ---------------- */
  await server.ensureAlive();
  {
    const { page } = await openPage(browser, {
      width: 1440,
      height: 900,
      authHandlers: { signup: () => ({ status: 400, body: { msg: "User already registered" } }) },
    });
    try {
      await page.goto(`${BASE}/auth?tab=signup`, { waitUntil: "load" });
      await sleep(400);
      await page.type('input[placeholder="Your full name"]', "Existing Rider");
      await page.type('input[placeholder="you@example.com"]', "existing@example.com");
      await page.type('input[placeholder="Min. 6 characters"]', "secret123");
      await clickButtonByText(page, "Sign Up");
      await sleep(600);

      const bodyText = await page.evaluate(() => document.body.innerText.toLowerCase());
      check(
        "P9-12: a duplicate-email sign-up never shows 'already exists'",
        !bodyText.includes("already exists"),
        bodyText.slice(0, 0)
      );
      check(
        "P9-12: a duplicate-email sign-up shows the neutral confirmation message",
        bodyText.includes("if this email can be used") && bodyText.includes("confirmation email shortly")
      );
    } finally {
      await page.close();
    }
  }

  /* ---------------- Layouts: Auth page and the product/review page, 390px and 1440px ---------------- */
  for (const vp of [
    { label: "390", width: 390, height: 844 },
    { label: "1440", width: 1440, height: 900 },
  ]) {
    await server.ensureAlive();
    {
      const { page, stats } = await openPage(browser, { width: vp.width, height: vp.height });
      try {
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await page.goto(`${BASE}/auth?tab=signup`, { waitUntil: "load" });
        await sleep(500);
        check(`[${vp.label}] /auth (sign-up tab) has no horizontal overflow`, await noOverflow(page));
        // Not asserting stats.writes === 0 here: once an earlier section in this run has signed in (same
        // browser, same-origin localStorage persists across pages/tabs), AuthContext's claim_guest_orders/
        // profile-upsert calls on mount are refused by the harness like any other write — expected, and
        // unrelated to this page's layout.
        check(`[${vp.label}] /auth: no page errors`, stats.pageErrors.length === 0, stats.pageErrors.join(" | "));
      } finally {
        await page.close();
      }
    }

    await server.ensureAlive();
    {
      const { page, stats } = await openPage(browser, { width: vp.width, height: vp.height });
      try {
        await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await page.goto(`${BASE}/db-product/${PRODUCT.id}`, { waitUntil: "load" });
        await sleep(800);
        const opened = await page.evaluate(() => {
          const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Write a Review");
          if (!btn) return false;
          btn.click();
          return true;
        });
        await sleep(400);
        check(`[${vp.label}] product page with the review form open has no horizontal overflow`, await noOverflow(page), `form opened: ${opened}`);
        check(`[${vp.label}] product page: no page errors`, stats.pageErrors.length === 0, stats.pageErrors.join(" | "));
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
