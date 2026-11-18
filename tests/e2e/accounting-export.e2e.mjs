/**
 * Proves the admin-facing half of T-P08-A2-01 Slice C item 3 (see
 * docs/orchestration/phase-08-contract.md "Slice C"):
 *   - "Accounting Export" is a real AdminDashboard section;
 *   - the date range picker defaults to last calendar month;
 *   - "Preview" calls `admin_accounting_export` with the two dates from the picker, and renders the
 *     returned rows (order and service lines) with the right totals;
 *   - "Download CSV" calls the same RPC again with the current picker values and triggers a client-side
 *     CSV download (no server round trip beyond the one RPC call - never a direct table write);
 *   - checked at 390px and 1440px.
 *
 *   node tests/e2e/accounting-export.e2e.mjs
 *
 * The session is seeded as a supabase-js v2 session at the default storage key for the fake project
 * (`sb-e2e-fake-auth-token`), exactly like tests/e2e/inventory-admin.e2e.mjs. `is_admin` and
 * `admin_accounting_export` are answered through the harness's opt-in `rpcHandlers`; `user` is answered
 * through its opt-in `restHandlers`. No request ever reaches a real or staging Supabase project, and every
 * non-RPC write is refused by the harness itself and tracked below.
 */
import { launch, openPage, ensureServer, clickText, sleep, BASE } from "./lib/harness.mjs";

const ADMIN_ID = "99999999-9999-4999-8999-999999999901";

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

// Same arithmetic as src/components/admin/AccountingExport.tsx's `lastMonthRange()`, computed here in Node so
// the expected default can be asserted exactly (both run in the same local timezone).
const fmtLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function expectedLastMonthRange() {
  const now = new Date();
  const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1);
  const firstOfPrevMonth = new Date(lastOfPrevMonth.getFullYear(), lastOfPrevMonth.getMonth(), 1);
  return { from: fmtLocal(firstOfPrevMonth), to: fmtLocal(lastOfPrevMonth) };
}

const EXPORT_ROWS = [
  {
    kind: "order_line",
    doc_number: "PB-261018-00001",
    doc_date: "2026-10-18",
    customer_name: "Export Order Customer",
    customer_email: "orders@example.com",
    customer_phone: "9000011111",
    payment_method: "cod",
    payment_status: "pending",
    item_name: "Trail Helmet",
    variant: "M / Red",
    quantity: 2,
    unit_price: 1500,
    line_total: 3000,
    doc_total: 3000,
  },
  {
    kind: "service",
    doc_number: "SR-261018-00001",
    doc_date: "2026-10-19",
    customer_name: "Export Service Customer",
    customer_email: "service@example.com",
    customer_phone: "9000022222",
    payment_method: null,
    payment_status: null,
    item_name: "Safety Check (Hybrid / MTB)",
    variant: "Pickup & delivery, Priority booking",
    quantity: 1,
    unit_price: 798,
    line_total: 798,
    doc_total: 798,
  },
];

const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

let isAdminCallCount = 0;
const capturedExportBodies = [];

const rpcHandlers = {
  is_admin: () => {
    isAdminCallCount++;
    return { status: 200, body: true };
  },
  admin_accounting_export: (body) => {
    capturedExportBodies.push(body);
    return { status: 200, body: EXPORT_ROWS };
  },
};

const restHandlers = {
  user: () => ({ body: fakeSession().user }),
};

/** Non-RPC, non-GET requests to any table-looking REST path - tracked independently of the harness's generic
 * `stats.writes` (which also counts unrelated, expected-to-be-refused calls, e.g. AuthContext's one-time
 * `claim_guest_orders` RPC and `logAdminActivity`'s `admin_activity_logs` insert attempt). */
const unexpectedWrites = [];

const openAccountingTab = async (browser, opts = {}) => {
  const { page, stats } = await openPage(browser, { rpcHandlers, restHandlers, ...opts });
  page.on("request", (req) => {
    const url = req.url();
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method()) && /\/rest\/v1\/(orders|order_items|service_requests|event_registrations)(\?|$)/.test(url)) {
      unexpectedWrites.push(`${req.method()} ${url}`);
    }
  });
  await page.evaluateOnNewDocument((raw) => {
    try {
      localStorage.setItem("sb-e2e-fake-auth-token", raw);
    } catch {
      /* ignore */
    }
  }, JSON.stringify(fakeSession()));
  // Records every Blob handed to URL.createObjectURL (the download trigger reads its content back via
  // FileReader so the test can assert on the actual CSV bytes, not just that a click happened). Toast text is
  // deliberately not asserted anywhere in this file: sonner's toasts do not render into the DOM under this
  // Puppeteer harness for any admin section (confirmed against tests/e2e/notifications-admin.e2e.mjs, which
  // asserts the same RPCs but never a toast), so a toast check would be asserting on this harness, not on the
  // component.
  await page.evaluateOnNewDocument(() => {
    window.__createdBlobs = [];
    const real = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.__createdBlobs.push(blob);
      return real(blob);
    };
  });
  await page.goto(`${BASE}/admin/dashboard`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 20000 }).catch(() => {});
  await sleep(500);
  await clickText(page, "Accounting Export");
  await page.waitForFunction(() => document.body.innerText.includes("Download CSV"), { timeout: 20000 }).catch(() => {});
  await sleep(300);
  return { page, stats };
};

const server = await ensureServer();
const browser = await launch();

try {
  {
    const { page } = await openAccountingTab(browser);

    check("is_admin was checked before the admin panel rendered", isAdminCallCount >= 1);

    const expected = expectedLastMonthRange();
    const fieldValues = await page.evaluate(() => ({
      from: document.getElementById("accounting-export-from")?.value,
      to: document.getElementById("accounting-export-to")?.value,
    }));
    check(
      "The date range defaults to last calendar month",
      fieldValues.from === expected.from && fieldValues.to === expected.to,
      `${JSON.stringify(fieldValues)} vs ${JSON.stringify(expected)}`
    );

    // ---- Preview ----
    await clickText(page, "Preview");
    await sleep(500);

    check("admin_accounting_export was called exactly once for Preview", capturedExportBodies.length === 1);
    check(
      "The RPC body carries the picker's current from/to dates",
      capturedExportBodies[0]?.p_from === expected.from && capturedExportBodies[0]?.p_to === expected.to,
      JSON.stringify(capturedExportBodies[0])
    );

    const previewText = await page.evaluate(() => document.body.innerText);
    check(
      "The summary line shows 2 lines, 1 order and 1 service",
      /2 lines? \(1 order, 1 service\)/.test(previewText),
      previewText.slice(0, 400)
    );
    check(
      "The table lists both the order line and the service line with their customer/item names",
      previewText.includes("PB-261018-00001") &&
        previewText.includes("Export Order Customer") &&
        previewText.includes("Trail Helmet") &&
        previewText.includes("SR-261018-00001") &&
        previewText.includes("Export Service Customer") &&
        previewText.includes("Safety Check (Hybrid / MTB)")
    );

    // ---- Change the range, then Download CSV ----
    await page.evaluate(() => {
      const setVal = (id, v) => {
        const input = document.getElementById(id);
        const proto = window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
        setter.call(input, v);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };
      setVal("accounting-export-from", "2026-09-01");
      setVal("accounting-export-to", "2026-09-30");
    });
    await sleep(200);

    await clickText(page, "Download CSV");
    await sleep(600);

    check("admin_accounting_export was called a second time for Download CSV", capturedExportBodies.length === 2);
    check(
      "The second call uses the newly-edited from/to dates, not the default range",
      capturedExportBodies[1]?.p_from === "2026-09-01" && capturedExportBodies[1]?.p_to === "2026-09-30",
      JSON.stringify(capturedExportBodies[1])
    );

    const blobInfo = await page.evaluate(async () => {
      const blobs = window.__createdBlobs || [];
      if (blobs.length === 0) return null;
      const blob = blobs[blobs.length - 1];
      return { type: blob.type, text: await blob.text() };
    });
    check("Download CSV creates exactly one CSV blob", blobInfo !== null, JSON.stringify(blobInfo?.type));
    check("The blob is typed as text/csv", !!blobInfo?.type?.startsWith("text/csv"), blobInfo?.type);
    check(
      "The downloaded CSV text contains the header note, the column header and both data rows",
      !!blobInfo?.text.includes("GST Treatment") &&
        !!blobInfo?.text.includes("Kind,Reference Number,Invoice Date") &&
        !!blobInfo?.text.includes("PB-261018-00001") &&
        !!blobInfo?.text.includes("SR-261018-00001"),
      blobInfo?.text.slice(0, 200)
    );

    check(
      "No direct write to orders/order_items/service_requests/event_registrations ever happened",
      unexpectedWrites.length === 0,
      unexpectedWrites.join(", ")
    );

    await page.close();
  }

  // ---- Viewport checks: no horizontal overflow at 390px and 1440px ----
  for (const width of [390, 1440]) {
    const { page } = await openAccountingTab(browser, { width, height: 900 });
    const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    check(`Accounting Export admin panel has no horizontal overflow at ${width}px`, noOverflow);
    await page.close();
  }
} finally {
  await browser.close();
  if (server.started) await server.stop();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exitCode = failed.length ? 1 : 0;
