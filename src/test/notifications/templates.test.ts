// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/templates.ts by relative import - a pure, Deno-free module,
 * imported directly (no Deno runtime, no network). See docs/orchestration/phase-05-contract.md "Edge
 * Function" and "v2".
 */
import { describe, it, expect } from "vitest";
import {
  renderEmail,
  formatCurrency,
  formatDateIN,
  formatDateTimeIN,
  siteLink,
  KNOWN_EVENTS,
  PermanentRenderError,
  type NotificationRow,
} from "../../../supabase/functions/send-notifications/templates";

const BASE: Omit<NotificationRow, "event" | "payload" | "audience"> = {
  id: "11111111-1111-1111-1111-111111111111",
  recipient: "customer@example.com",
  subject_ref: "22222222-2222-2222-2222-222222222222",
  dedupe_key: "test:1",
  status: "sending",
  attempts: 1,
  next_attempt_at: "2026-11-18T00:00:00Z",
  last_error: null,
  provider_id: null,
  created_at: "2026-11-18T00:00:00Z",
  sent_at: null,
};

/** Customer rows here model a TRUSTED recipient (the SQL stamps content_policy 'full' only for the confirmed email of
 * the subject's owner). Untrusted / guest rendering is covered by fixedContent.test.ts. */
function row(event: string, audience: "customer" | "store" | null, payload: Record<string, unknown>): NotificationRow {
  const p = audience === "customer" && !("content_policy" in payload) ? { content_policy: "full", ...payload } : payload;
  return { ...BASE, event, audience, payload: p };
}

const SITE = { siteUrl: "https://shop.example.com/" };

const ORDER = {
  store_name: "Pro Bikers",
  order_number: "PB-261118-00001",
  customer_name: "Asha Rao",
  items: [{ name: "Road Helmet", size: "M", color: "Red", quantity: 2, line_total: 3000 }],
  total_amount: 3000,
  payment_method: "cod",
  delivery_preference: "delivery",
  placed_at: "2026-11-18T10:15:00Z",
  has_account: true,
};

const ORDER_STORE = {
  ...ORDER,
  customer_phone: "9876500000",
  customer_email: "asha@example.com",
  delivery_address: "12 Test Street\nChennai 600001",
  payment_status: "pending",
};

const SERVICE = {
  store_name: "Pro Bikers",
  reference: "SR-0001",
  customer_name: "Meera",
  package_name: "Safety Check (Hybrid / MTB)",
  service_date: "2026-12-01",
  service_time_slot: "slot-2",
  service_time_label: "11:00 AM",
  total_price: 499,
  has_account: true,
};

const SERVICE_STORE = {
  ...SERVICE,
  customer_phone: "9876511111",
  customer_email: "meera@example.com",
  bike_brand: "Trek",
  bike_model: "FX 2",
  problem_description: "Brakes squeak",
  pickup_delivery: true,
  priority_booking: false,
};

describe("formatting helpers", () => {
  it("formats rupees with Indian digit grouping", () => {
    expect(formatCurrency(3000)).toBe("₹3,000.00");
    expect(formatCurrency(123456.5)).toBe("₹1,23,456.50");
    expect(formatCurrency("not a number")).toBe("₹0.00");
  });

  it("formats a plain date in Indian style, and leaves anything else unchanged", () => {
    const d = formatDateIN("2026-12-01");
    expect(d).toMatch(/Tue/);
    expect(d).toMatch(/1 Dec/);
    expect(d).toMatch(/2026/);
    expect(formatDateIN("next week")).toBe("next week");
  });

  it("formats a timestamp in IST (UTC+05:30)", () => {
    // 10:15 UTC is 3:45 pm in Asia/Kolkata.
    const t = formatDateTimeIN("2026-11-18T10:15:00Z");
    expect(t).toMatch(/18 Nov 2026/);
    expect(t).toMatch(/3:45\s?pm/i);
    expect(t).toMatch(/IST$/);
    expect(formatDateTimeIN("")).toBe("");
  });

  it("only builds links from a valid https site URL", () => {
    expect(siteLink({ siteUrl: "https://shop.example.com/" }, "/dashboard")).toBe("https://shop.example.com/dashboard");
    expect(siteLink({ siteUrl: "http://shop.example.com" }, "/dashboard")).toBeNull();
    expect(siteLink({ siteUrl: "javascript:alert(1)" }, "/dashboard")).toBeNull();
    expect(siteLink({}, "/dashboard")).toBeNull();
  });
});

describe("renderEmail: orders", () => {
  it("order_placed (customer): 'received', not 'confirmed'; items, rupee total, IST time, payment and dashboard link", () => {
    const email = renderEmail(row("order_placed", "customer", ORDER), SITE);
    expect(email.subject).toBe("We've received your order PB-261118-00001");
    expect(email.subject).not.toMatch(/confirmed/i);
    expect(email.html).toContain("Asha Rao");
    expect(email.html).toContain("Road Helmet (M / Red)");
    expect(email.html).toContain("x2");
    expect(email.html).toContain("₹3,000.00");
    expect(email.html).toContain("Cash on delivery");
    expect(email.html).toMatch(/18 Nov 2026, 3:45\s?pm IST/);
    expect(email.html).toContain('href="https://shop.example.com/dashboard"');
    expect(email.text).toContain("Road Helmet");
    expect(email.text).toContain("Just reply to this email");
  });

  it("order_placed (customer) for a guest has no dashboard link", () => {
    const email = renderEmail(row("order_placed", "customer", { ...ORDER, has_account: false }), SITE);
    expect(email.html).not.toContain("/dashboard");
  });

  it("order_placed (store) carries everything needed to fulfil the order, and no customer support footer", () => {
    const email = renderEmail(row("order_placed", "store", ORDER_STORE), SITE);
    expect(email.subject).toBe("New order PB-261118-00001 - ₹3,000.00");
    for (const s of ["9876500000", "asha@example.com", "12 Test Street<br/>Chennai 600001", "Cash on delivery", "Delivery", "Road Helmet"]) {
      expect(email.html).toContain(s);
    }
    expect(email.html).not.toContain("Just reply to this email");
  });

  it("order_status (customer) shows the label, tracking details and an https tracking link", () => {
    const email = renderEmail(
      row("order_status", "customer", {
        ...ORDER,
        new_status: "shipped",
        courier_name: "BlueDart",
        tracking_number: "AWB123456",
        tracking_url: "https://track.example/AWB123456",
      })
    );
    expect(email.subject).toBe("Order PB-261118-00001 update: Shipped");
    expect(email.html).toContain("BlueDart");
    expect(email.html).toContain("AWB123456");
    expect(email.html).toContain('href="https://track.example/AWB123456"');
    expect(email.text).toContain("Shipped");
  });

  it("order_status (customer) has no tracking block without tracking info, and never links a non-https URL", () => {
    const cancelled = renderEmail(row("order_status", "customer", { ...ORDER, new_status: "cancelled" }));
    expect(cancelled.html).not.toContain("Courier:");
    expect(cancelled.html).not.toContain("Track your order");
    const evil = renderEmail(row("order_status", "customer", { ...ORDER, new_status: "shipped", tracking_url: "javascript:alert(1)" }));
    expect(evil.html).not.toContain("javascript:alert(1)");
  });

  it("order_status (store) tells the store a customer cancelled, with the reason and contact details", () => {
    const email = renderEmail(row("order_status", "store", { ...ORDER_STORE, new_status: "cancelled", cancel_reason: "Ordered twice" }));
    expect(email.subject).toBe("Order PB-261118-00001 cancelled by the customer");
    expect(email.html).toContain("Ordered twice");
    expect(email.html).toContain("9876500000");
    expect(email.html).toContain("stock has been released");
  });
});

describe("renderEmail: services", () => {
  it("service_booked (customer): formatted date and the slot label, not the slot id", () => {
    const email = renderEmail(row("service_booked", "customer", SERVICE), SITE);
    expect(email.subject).toBe("Service booked - SR-0001");
    expect(email.html).toContain("Meera");
    expect(email.html).toContain("Safety Check");
    expect(email.html).toMatch(/Tue, 1 Dec,? 2026, 11:00 AM/);
    expect(email.html).not.toContain("slot-2");
  });

  it("service_booked (store) includes phone, bike, problem and pickup", () => {
    const email = renderEmail(row("service_booked", "store", SERVICE_STORE));
    expect(email.subject).toMatch(/^New service booking SR-0001 - Tue, 1 Dec/);
    for (const s of ["9876511111", "meera@example.com", "Trek FX 2", "Brakes squeak", "Pickup &amp; drop"]) {
      expect(email.html).toContain(s);
    }
  });

  it("falls back to the slot id when no label is in the payload (v1 rows)", () => {
    const { service_time_label: _omit, ...v1 } = SERVICE;
    const email = renderEmail(row("service_rescheduled", "customer", v1));
    expect(email.html).toContain("slot-2");
  });

  it("service_status (customer) uses the mapped label", () => {
    const email = renderEmail(row("service_status", "customer", { ...SERVICE, new_status: "ready" }));
    expect(email.subject).toBe("Your service SR-0001 is now Ready for collection");
  });

  it("service_status (store) reports a customer cancellation", () => {
    const email = renderEmail(row("service_status", "store", { ...SERVICE_STORE, new_status: "cancelled", cancel_reason: "Travelling" }));
    expect(email.subject).toBe("Service SR-0001 cancelled by the customer");
    expect(email.html).toContain("Travelling");
  });

  it("estimate_ready (account holder) links to the dashboard to approve", () => {
    const email = renderEmail(
      row("estimate_ready", "customer", {
        ...SERVICE,
        items: [{ description: "Brake pads", amount: 500 }, { description: "Labour", amount: 300 }],
        total: 800,
        note: "Pads are worn",
      }),
      SITE
    );
    expect(email.html).toContain("Brake pads");
    expect(email.html).toContain("₹800.00");
    expect(email.html).toContain("Pads are worn");
    expect(email.html).toContain('href="https://shop.example.com/dashboard"');
    expect(email.html).toContain("Review your estimate");
    expect(email.text).toContain("https://shop.example.com/dashboard");
  });

  it("estimate_ready (guest) explains how to approve without an account", () => {
    const email = renderEmail(row("estimate_ready", "customer", { ...SERVICE, has_account: false, items: [], total: 100 }), SITE);
    expect(email.html).toContain("create an account with this email address");
    expect(email.html).toContain("reply to this email");
  });

  it("estimate_ready without a site URL still tells the customer what to do", () => {
    const email = renderEmail(row("estimate_ready", "customer", { ...SERVICE, items: [], total: 100 }));
    expect(email.html).toContain("sign in to your account");
    expect(email.html).not.toContain("href=");
  });

  it("estimate_decided (store) for an approval and a rejection", () => {
    const approved = renderEmail(
      row("estimate_decided", "store", { ...SERVICE_STORE, decision: "approved", estimate_total: 800, estimate_items: [{ description: "Brake pads", amount: 800 }] })
    );
    expect(approved.subject).toBe("Estimate approved for service SR-0001");
    expect(approved.html).toContain("In service");
    expect(approved.html).toContain("₹800.00");
    const rejected = renderEmail(row("estimate_decided", "store", { ...SERVICE_STORE, decision: "rejected", estimate_total: 800, decision_note: "Too expensive" }));
    expect(rejected.subject).toBe("Estimate rejected for service SR-0001");
    expect(rejected.html).toContain("Too expensive");
  });

  it("service_rescheduled (customer and store)", () => {
    const customer = renderEmail(row("service_rescheduled", "customer", SERVICE));
    expect(customer.subject).toBe("Your service SR-0001 has been rescheduled");
    expect(customer.html).toMatch(/1 Dec,? 2026, 11:00 AM/);
    expect(customer.text).toContain("rescheduled");
    const store = renderEmail(row("service_rescheduled", "store", { ...SERVICE_STORE, previous_schedule: "2026-11-28 slot-1" }));
    expect(store.subject).toMatch(/^Service SR-0001 rescheduled by the customer/);
    expect(store.html).toContain("2026-11-28 slot-1");
  });
});

describe("renderEmail: enquiries, product queries, review replies", () => {
  const ENQUIRY = {
    store_name: "Pro Bikers",
    customer_name: "Ravi",
    subject: "Fitting appointment",
    message: "Line one\nLine two",
    received_at: "2026-11-18T04:30:00Z",
  };

  it("enquiry_received (customer) acknowledges and quotes the message", () => {
    const email = renderEmail(row("enquiry_received", "customer", ENQUIRY));
    expect(email.subject).toBe("We've received your message");
    expect(email.html).toContain("Line one<br/>Line two");
    expect(email.html).toContain("Fitting appointment");
  });

  it("enquiry_received (store) includes the sender's email and IST time", () => {
    const email = renderEmail(row("enquiry_received", "store", { ...ENQUIRY, customer_email: "ravi@example.com" }));
    expect(email.subject).toBe("New enquiry from Ravi: Fitting appointment");
    expect(email.html).toContain("ravi@example.com");
    expect(email.html).toMatch(/18 Nov 2026, 10:00\s?am IST/);
  });

  it("product_query_received (store)", () => {
    const email = renderEmail(
      row("product_query_received", "store", { store_name: "Pro Bikers", product_name: "Aero Helmet", customer_name: "Kiran", customer_email: "kiran@example.com", query_message: "Is size L in stock?" })
    );
    expect(email.subject).toBe("New product question: Aero Helmet");
    expect(email.html).toContain("Is size L in stock?");
    expect(email.html).toContain("kiran@example.com");
  });

  it("query_reply and review_reply (customer)", () => {
    const q = renderEmail(
      row("query_reply", "customer", { store_name: "Pro Bikers", product_name: "Aero Helmet", customer_name: "Kiran", query_message: "Is size L in stock?", reply_message: "Yes, 3 left." })
    );
    expect(q.subject).toBe("Re: your question about Aero Helmet");
    expect(q.html).toContain("Yes, 3 left.");
    expect(q.html).toContain("Is size L in stock?");
    const r = renderEmail(
      row("review_reply", "customer", { store_name: "Pro Bikers", product_name: "Aero Helmet", customer_name: "Kiran", rating: 4, review_text: "Comfy", reply_message: "Thank you!" })
    );
    expect(r.subject).toBe("We replied to your review of Aero Helmet");
    expect(r.html).toContain("Thank you!");
  });
});

describe("renderEmail: welcome", () => {
  const payload = { store_name: "Pro Bikers", customer_name: "Asha" };

  it("greets the customer and links only to public pages when a site URL is set", () => {
    const r = renderEmail(row("welcome", "customer", payload), SITE);
    expect(r.subject).toBe("Welcome to Pro Bikers");
    expect(r.html).toContain("Hi Asha");
    expect(r.html).toContain('href="https://shop.example.com/shop"');
    expect(r.text).toContain("Start shopping: https://shop.example.com/shop");
    expect(r.html).toContain("reply to this email");
  });

  it("omits links without a valid https site URL and falls back to 'there' without a name", () => {
    const r = renderEmail(row("welcome", "customer", { store_name: "Pro Bikers", customer_name: "" }), { siteUrl: "http://insecure.example" });
    expect(r.html).toContain("Hi there");
    expect(r.html).not.toContain("href=");
  });

  it("escapes a hostile name", () => {
    const r = renderEmail(row("welcome", "customer", { store_name: "Pro Bikers", customer_name: "<script>x</script>" }));
    expect(r.html).not.toContain("<script>");
  });
});

describe("renderEmail: safety", () => {
  it("renders every known event without throwing", () => {
    for (const event of KNOWN_EVENTS) {
      for (const audience of ["customer", "store"] as const) {
        expect(() => renderEmail(row(event, audience, {}))).not.toThrow();
      }
    }
  });

  it("throws a PermanentRenderError for an unknown event", () => {
    expect(() => renderEmail(row("something_unexpected", "customer", {}))).toThrow(PermanentRenderError);
    expect(() => renderEmail(row("something_unexpected", "customer", {}))).toThrow(/unknown_event/);
  });

  it("HTML-escapes a <script> tag in every customer-controlled field, for every event and audience", () => {
    const evil = `<script>alert('xss')</script>`;
    const payload = {
      store_name: evil,
      order_number: "PB-1",
      customer_name: evil,
      customer_email: evil,
      customer_phone: evil,
      delivery_address: evil,
      items: [{ name: evil, size: evil, quantity: 1, line_total: 1 }],
      reference: "SR-1",
      package_name: evil,
      problem_description: evil,
      bike_brand: evil,
      subject: evil,
      message: evil,
      product_name: evil,
      query_message: evil,
      reply_message: evil,
      review_text: evil,
      cancel_reason: evil,
      decision_note: evil,
      note: evil,
      estimate_items: [{ description: evil, amount: 1 }],
      new_status: "cancelled",
      decision: "approved",
    };
    for (const event of KNOWN_EVENTS) {
      for (const audience of ["customer", "store"] as const) {
        const email = renderEmail(row(event, audience, { ...payload, items: event === "estimate_ready" ? [{ description: evil, amount: 1 }] : payload.items }));
        expect(email.html, `${event}/${audience}`).not.toContain("<script>");
      }
    }
  });

  it("never puts a line break in a subject (header injection)", () => {
    const email = renderEmail(
      row("enquiry_received", "store", { customer_name: "Eve\r\nBcc: victim@example.com", subject: "hi\nthere", message: "x" })
    );
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(email.subject).toContain("Eve Bcc: victim@example.com");
  });

  it("caps very long subjects", () => {
    const email = renderEmail(row("product_query_received", "store", { product_name: "x".repeat(500) }));
    expect(email.subject.length).toBeLessThanOrEqual(150);
  });
});
