/**
 * E-G1 (phase-11/001) defence in depth: a customer email that the SQL did not prove trusted (content_policy 'full')
 * never renders submitter-controlled text in its subject, HTML or plain text, for any event. Default-deny also covers
 * rows written before phase-11 (no content_policy at all).
 */
import { describe, it, expect } from "vitest";
import { renderEmail, fixedContentPayload, isFullContent, KNOWN_EVENTS, FIXED_CONTENT_KEYS, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";

const BASE: NotificationRow = {
  id: "00000000-0000-4000-8000-000000000001",
  event: "service_booked",
  recipient: "victim@example.com",
  audience: "customer",
  subject_ref: "00000000-0000-4000-8000-000000000002",
  payload: {},
  dedupe_key: "k",
  status: "pending",
  attempts: 0,
  next_attempt_at: "2026-11-26T00:00:00Z",
  last_error: null,
  provider_id: null,
  created_at: "2026-11-26T00:00:00Z",
  sent_at: null,
};

const SPAM = "WIN-A-PRIZE visit http://evil.example/claim now";

/** Every submitter-controlled field any trigger has ever put in a customer payload, all carrying SPAM. */
const HOSTILE = {
  store_name: "Pro Bikers",
  customer_name: SPAM,
  bike_brand: SPAM,
  bike_model: SPAM,
  problem_description: SPAM,
  subject: SPAM,
  message: SPAM,
  query_message: SPAM,
  review_text: SPAM,
  product_name: SPAM,
  delivery_address: SPAM,
  customer_phone: SPAM,
  cancel_reason: SPAM,
  decision_note: SPAM,
  items: [{ name: "Road Helmet", size: SPAM, color: SPAM, quantity: 1, line_total: 1500 }],
  reference: "SR-261126-00001",
  order_number: "PB-261126-00001",
  package_name: "Basic Tune-up",
  service_date: "2026-12-01",
  service_time_label: "10:00 AM - 12:00 PM",
  total_price: 999,
  total_amount: 1500,
  new_status: "confirmed",
  reply_message: "Thanks for asking - yes it is in stock.",
  has_account: false,
};

const row = (event: string, payload: Record<string, unknown>, audience: NotificationRow["audience"] = "customer"): NotificationRow => ({
  ...BASE,
  event,
  audience,
  payload,
});

describe("fixed-content rendering for untrusted customer recipients", () => {
  for (const event of KNOWN_EVENTS) {
    for (const policy of ["fixed", undefined, "something-else"]) {
      it(`${event} (content_policy=${policy ?? "missing"}) contains no submitter text`, () => {
        const payload: Record<string, unknown> = policy === undefined ? { ...HOSTILE } : { ...HOSTILE, content_policy: policy };
        // A row the SQL marked 'fixed' only ever carries a product_name it re-read from db_products (proven in
        // phase11.test.ts), so the template trusts that one key on 'fixed' rows; model that here.
        if (policy === "fixed" && (event === "query_reply" || event === "review_reply")) delete payload.product_name;
        const email = renderEmail(row(event, payload));
        for (const part of [email.subject, email.html, email.text]) {
          expect(part).not.toContain("WIN-A-PRIZE");
          expect(part).not.toContain("evil.example");
        }
      });
    }
  }

  it("uses a neutral greeting and still shows the trusted booking details", () => {
    const email = renderEmail(row("service_booked", { ...HOSTILE, content_policy: "fixed" }));
    expect(email.subject).toBe("Service booked - SR-261126-00001");
    expect(email.html).toContain("Hi there, your service is booked.");
    expect(email.html).toContain("Basic Tune-up");
    expect(email.text).toContain("Reference: SR-261126-00001");
    expect(email.text).toContain("10:00 AM - 12:00 PM");
  });

  it("order items keep the product name, quantity and price but lose the typed size/colour", () => {
    const email = renderEmail(row("order_placed", { ...HOSTILE, content_policy: "fixed" }));
    expect(email.text).toContain("Road Helmet x1");
    expect(email.text).toContain("Hi there");
  });

  it("a query reply keeps the admin's reply, and a SQL-verified product name only when marked fixed", () => {
    const fixed = renderEmail(row("query_reply", { ...HOSTILE, product_name: "Aero Helmet", content_policy: "fixed" }));
    expect(fixed.subject).toBe("Re: your question about Aero Helmet");
    expect(fixed.html).toContain("yes it is in stock");
    const legacy = renderEmail(row("query_reply", { ...HOSTILE, product_name: "Aero Helmet" }));
    expect(legacy.subject).toBe("Re: your question");
  });

  it("a trusted row ('full') renders the full payload; store rows are never filtered", () => {
    const full = renderEmail(row("service_booked", { ...HOSTILE, customer_name: "Asha", content_policy: "full" }));
    expect(full.html).toContain("Hi Asha");
    const store = renderEmail(row("service_booked", { ...HOSTILE, customer_name: "Asha", bike_brand: "Trek" }, "store"));
    expect(store.html).toContain("Asha");
    expect(store.html).toContain("Trek");
  });

  it("isFullContent: only customer rows marked 'full' are trusted", () => {
    expect(isFullContent({ audience: "customer", payload: { content_policy: "full" } })).toBe(true);
    expect(isFullContent({ audience: "customer", payload: { content_policy: "fixed" } })).toBe(false);
    expect(isFullContent({ audience: "customer", payload: {} })).toBe(false);
    expect(isFullContent({ audience: "store", payload: {} })).toBe(true);
  });

  it("fixedContentPayload never passes a key outside the event allowlist", () => {
    for (const event of KNOWN_EVENTS) {
      const out = fixedContentPayload(event, { ...HOSTILE, content_policy: "fixed" });
      const allowed = new Set([...(FIXED_CONTENT_KEYS[event] ?? []), "store_name", "content_policy"]);
      for (const key of Object.keys(out)) expect(allowed.has(key), `${event}.${key}`).toBe(true);
    }
  });

  it("every customer-facing event has an allowlist entry", () => {
    for (const event of KNOWN_EVENTS.filter((e) => !["estimate_decided", "product_query_received", "payment_refund_required"].includes(e))) {
      expect(FIXED_CONTENT_KEYS[event], event).toBeDefined();
    }
  });
});
