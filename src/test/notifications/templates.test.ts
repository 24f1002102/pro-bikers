// @vitest-environment node
/**
 * Tests supabase/functions/send-notifications/templates.ts by relative import - a pure, Deno-free module,
 * imported directly (no Deno runtime, no network). See docs/orchestration/phase-05-contract.md "Edge
 * Function".
 */
import { describe, it, expect } from "vitest";
import { renderEmail, type NotificationRow } from "../../../supabase/functions/send-notifications/templates";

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

function row(event: string, audience: "customer" | "store" | null, payload: Record<string, unknown>): NotificationRow {
  return { ...BASE, event, audience, payload };
}

describe("renderEmail", () => {
  it("renders order_placed for the customer, with items and total", () => {
    const email = renderEmail(
      row("order_placed", "customer", {
        store_name: "Pro Bikers",
        order_number: "PB-261118-00001",
        customer_name: "Asha Rao",
        items: [{ name: "Road Helmet", size: "M", color: "Red", quantity: 2, line_total: 3000 }],
        total_amount: 3000,
      })
    );
    expect(email.subject).toContain("PB-261118-00001");
    expect(email.html).toContain("Asha Rao");
    expect(email.html).toContain("Road Helmet");
    expect(email.html).toContain("x2");
    expect(email.html).toContain("Rs. 3000.00");
    expect(email.text).toContain("Asha Rao");
    expect(email.text).toContain("Road Helmet");
  });

  it("renders order_placed for the store with a different subject/body", () => {
    const email = renderEmail(
      row("order_placed", "store", {
        store_name: "Pro Bikers",
        order_number: "PB-261118-00002",
        customer_name: "Asha Rao",
        items: [{ name: "Road Helmet", quantity: 1, line_total: 1500 }],
        total_amount: 1500,
      })
    );
    expect(email.subject).toContain("New order");
    expect(email.html).toContain("A new order was placed");
    expect(email.html).toContain("Asha Rao");
  });

  it("renders order_status with the status label and tracking info when present", () => {
    const email = renderEmail(
      row("order_status", "customer", {
        store_name: "Pro Bikers",
        order_number: "PB-261118-00003",
        customer_name: "Vikram",
        new_status: "shipped",
        courier_name: "BlueDart",
        tracking_number: "AWB123456",
        tracking_url: "https://track.example/AWB123456",
      })
    );
    expect(email.subject).toContain("Shipped");
    expect(email.html).toContain("BlueDart");
    expect(email.html).toContain("AWB123456");
    expect(email.html).toContain("https://track.example/AWB123456");
    expect(email.text).toContain("Shipped");
  });

  it("renders order_status without a tracking block when no tracking info is present", () => {
    const email = renderEmail(
      row("order_status", "customer", {
        store_name: "Pro Bikers",
        order_number: "PB-261118-00004",
        customer_name: "Vikram",
        new_status: "cancelled",
      })
    );
    expect(email.html).not.toContain("Courier:");
    expect(email.html).not.toContain("Track your order");
  });

  it("never links a non-https tracking_url (defence in depth, even though the DB CHECK constraint already enforces this)", () => {
    const email = renderEmail(
      row("order_status", "customer", {
        store_name: "Pro Bikers",
        order_number: "PB-1",
        customer_name: "Vikram",
        new_status: "shipped",
        tracking_url: "javascript:alert(1)",
      })
    );
    expect(email.html).not.toContain("javascript:alert(1)");
  });

  it("renders service_booked for the customer and for the store", () => {
    const payload = {
      store_name: "Pro Bikers",
      reference: "SR-0001",
      customer_name: "Meera",
      package_name: "Safety Check (Hybrid / MTB)",
      service_date: "2026-11-25",
      service_time_slot: "slot-1",
    };
    const customerEmail = renderEmail(row("service_booked", "customer", payload));
    expect(customerEmail.subject).toContain("SR-0001");
    expect(customerEmail.html).toContain("Meera");
    expect(customerEmail.html).toContain("Safety Check");

    const storeEmail = renderEmail(row("service_booked", "store", payload));
    expect(storeEmail.subject).toContain("New service booking");
    expect(storeEmail.html).toContain("A new service was booked");
  });

  it("renders service_status with the mapped status label", () => {
    const email = renderEmail(
      row("service_status", "customer", {
        store_name: "Pro Bikers",
        reference: "SR-0002",
        customer_name: "Meera",
        new_status: "ready",
      })
    );
    expect(email.subject).toContain("Ready for collection");
    expect(email.html).toContain("Ready for collection");
  });

  it("renders estimate_ready with items and total", () => {
    const email = renderEmail(
      row("estimate_ready", "customer", {
        store_name: "Pro Bikers",
        reference: "SR-0003",
        customer_name: "Meera",
        items: [{ description: "Brake pads", amount: 500 }, { description: "Labour", amount: 300 }],
        total: 800,
      })
    );
    expect(email.html).toContain("Brake pads");
    expect(email.html).toContain("Labour");
    expect(email.html).toContain("Rs. 800.00");
    expect(email.text).toContain("Brake pads");
  });

  it("renders service_rescheduled with the new date and slot", () => {
    const email = renderEmail(
      row("service_rescheduled", "customer", {
        store_name: "Pro Bikers",
        reference: "SR-0004",
        customer_name: "Meera",
        service_date: "2026-12-01",
        service_time_slot: "slot-2",
      })
    );
    expect(email.html).toContain("2026-12-01");
    expect(email.html).toContain("slot-2");
    expect(email.text).toContain("rescheduled");
  });

  it("throws for an unknown event (so process.ts can record it as a failure, never send a blank email)", () => {
    expect(() => renderEmail(row("something_unexpected", "customer", {}))).toThrow(/unknown_event/);
  });

  it("HTML-escapes a <script> tag in the customer name everywhere it appears", () => {
    const maliciousName = `<script>alert('xss')</script>`;
    const events: Array<[string, Record<string, unknown>]> = [
      ["order_placed", { store_name: "Pro Bikers", order_number: "PB-1", customer_name: maliciousName, items: [], total_amount: 100 }],
      ["order_status", { store_name: "Pro Bikers", order_number: "PB-1", customer_name: maliciousName, new_status: "confirmed" }],
      ["service_booked", { store_name: "Pro Bikers", reference: "SR-1", customer_name: maliciousName, package_name: "x", service_date: "2026-01-01", service_time_slot: "slot-1" }],
      ["service_status", { store_name: "Pro Bikers", reference: "SR-1", customer_name: maliciousName, new_status: "ready" }],
      ["estimate_ready", { store_name: "Pro Bikers", reference: "SR-1", customer_name: maliciousName, items: [], total: 0 }],
      ["service_rescheduled", { store_name: "Pro Bikers", reference: "SR-1", customer_name: maliciousName, service_date: "2026-01-01", service_time_slot: "slot-1" }],
    ];
    for (const [event, payload] of events) {
      const email = renderEmail(row(event, "customer", payload));
      expect(email.html).not.toContain("<script>");
      expect(email.html).toContain("&lt;script&gt;");
      // The plain-text body is never HTML, so it is allowed to carry the raw name unescaped.
      expect(email.text).toContain(maliciousName);
    }
  });

  it("HTML-escapes an item name/description that contains a <script> tag", () => {
    const maliciousItem = `<script>steal()</script>`;
    const orderEmail = renderEmail(
      row("order_placed", "customer", {
        store_name: "Pro Bikers",
        order_number: "PB-1",
        customer_name: "Safe Name",
        items: [{ name: maliciousItem, quantity: 1, line_total: 100 }],
        total_amount: 100,
      })
    );
    expect(orderEmail.html).not.toContain("<script>steal()</script>");
    expect(orderEmail.html).toContain("&lt;script&gt;");

    const estimateEmail = renderEmail(
      row("estimate_ready", "customer", {
        store_name: "Pro Bikers",
        reference: "SR-1",
        customer_name: "Safe Name",
        items: [{ description: maliciousItem, amount: 100 }],
        total: 100,
      })
    );
    expect(estimateEmail.html).not.toContain("<script>steal()</script>");
    expect(estimateEmail.html).toContain("&lt;script&gt;");
  });
});
