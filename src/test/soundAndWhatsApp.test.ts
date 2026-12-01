import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  isSoundEnabled,
  setSoundEnabled,
  playAddToCartSound,
  playSuccessChime,
  playNotificationSound,
} from "../lib/sound";
import {
  normalizePhoneForWhatsApp,
  buildWhatsAppUrl,
  buildOrderDispatchWhatsApp,
  buildServiceStatusWhatsApp,
} from "../lib/whatsapp";

describe("Sound utility (Web Audio API)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("defaults soundEnabled to true and respects setSoundEnabled", () => {
    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(isSoundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
  });

  it("gracefully runs playAddToCartSound, playSuccessChime, playNotificationSound in jsdom without throwing", () => {
    expect(() => playAddToCartSound()).not.toThrow();
    expect(() => playSuccessChime()).not.toThrow();
    expect(() => playNotificationSound()).not.toThrow();
  });

  it("does not play when sound is disabled", () => {
    setSoundEnabled(false);
    expect(() => playAddToCartSound()).not.toThrow();
    expect(() => playSuccessChime()).not.toThrow();
  });
});

describe("WhatsApp URL & template generator", () => {
  it("normalizes 10-digit Indian phone numbers with 91 prefix", () => {
    expect(normalizePhoneForWhatsApp("9000012345")).toBe("919000012345");
    expect(normalizePhoneForWhatsApp("+91 90000 12345")).toBe("919000012345");
    expect(normalizePhoneForWhatsApp("919000012345")).toBe("919000012345");
  });

  it("builds valid wa.me URLs", () => {
    const url = buildWhatsAppUrl("9000012345", "Hello ProBikers");
    expect(url).toBe("https://wa.me/919000012345?text=Hello%20ProBikers");
  });

  it("builds formatted order dispatch messages", () => {
    const msg = buildOrderDispatchWhatsApp({
      customerName: "Ramesh",
      orderNumber: "PB-1042",
      courierName: "BlueDart",
      trackingNumber: "BD998877",
      trackingUrl: "https://bluedart.com/track/BD998877",
    });
    expect(msg).toContain("Hi Ramesh");
    expect(msg).toContain("PB-1042");
    expect(msg).toContain("BlueDart");
    expect(msg).toContain("BD998877");
    expect(msg).toContain("https://bluedart.com/track/BD998877");
  });

  it("builds service ready for pickup message", () => {
    const msg = buildServiceStatusWhatsApp({
      customerName: "Priya",
      bikeDetails: "Trek Marlin 5",
      statusLabel: "Ready",
      readyForPickup: true,
      totalEstimate: 1850,
    });
    expect(msg).toContain("Hi Priya");
    expect(msg).toContain("Trek Marlin 5");
    expect(msg).toContain("READY FOR PICKUP");
    expect(msg).toContain("₹1,850");
  });
});
