import { describe, it, expect } from "vitest";
import {
  SERVICE_STATUSES,
  SERVICE_STATUS_LABELS,
  normalizeServiceStatus,
  allowedAdminServiceTransitions,
  canCreateEstimate,
  canCustomerCancelService,
  canCustomerRescheduleService,
  isAtLeast24hAway,
  istDateString,
  isBookableWeekday,
  serviceStatusProgress,
  SERVICE_PROGRESS_STEP_COUNT,
  sumEstimateItems,
  isValidEstimateDraft,
} from "../lib/serviceStatus";

describe("normalizeServiceStatus", () => {
  it("passes through every canonical value unchanged", () => {
    for (const status of SERVICE_STATUSES) {
      expect(normalizeServiceStatus(status)).toBe(status);
    }
  });

  it("treats null/undefined/empty/unrecognised as received", () => {
    expect(normalizeServiceStatus(null)).toBe("received");
    expect(normalizeServiceStatus(undefined)).toBe("received");
    expect(normalizeServiceStatus("")).toBe("received");
    expect(normalizeServiceStatus("some-future-status")).toBe("received");
  });

  it("every SERVICE_STATUS_LABELS entry has a non-empty label", () => {
    for (const status of SERVICE_STATUSES) {
      expect(SERVICE_STATUS_LABELS[status]).toBeTruthy();
    }
  });
});

describe("allowedAdminServiceTransitions", () => {
  it("matches the contract's Phase 6 status table exactly", () => {
    expect(allowedAdminServiceTransitions("received")).toEqual(["diagnosing", "in-service", "denied", "cancelled"]);
    expect(allowedAdminServiceTransitions("diagnosing")).toEqual(["in-service", "denied", "cancelled"]);
    expect(allowedAdminServiceTransitions("awaiting-approval")).toEqual(["in-service", "cancelled"]);
    expect(allowedAdminServiceTransitions("in-service")).toEqual(["ready"]);
    expect(allowedAdminServiceTransitions("ready")).toEqual(["delivered"]);
    expect(allowedAdminServiceTransitions("delivered")).toEqual([]);
    expect(allowedAdminServiceTransitions("denied")).toEqual([]);
    expect(allowedAdminServiceTransitions("cancelled")).toEqual([]);
  });

  it("never offers awaiting-approval as a direct admin transition from any status", () => {
    for (const status of SERVICE_STATUSES) {
      expect(allowedAdminServiceTransitions(status)).not.toContain("awaiting-approval");
    }
  });

  it("defaults an unrecognised status to the received transitions", () => {
    expect(allowedAdminServiceTransitions(null)).toEqual(allowedAdminServiceTransitions("received"));
    expect(allowedAdminServiceTransitions("bogus")).toEqual(allowedAdminServiceTransitions("received"));
  });
});

describe("canCreateEstimate", () => {
  it("is true only for received, diagnosing and awaiting-approval", () => {
    expect(canCreateEstimate("received")).toBe(true);
    expect(canCreateEstimate("diagnosing")).toBe(true);
    expect(canCreateEstimate("awaiting-approval")).toBe(true);
  });

  it("is false for every other status", () => {
    for (const status of ["in-service", "ready", "delivered", "denied", "cancelled"]) {
      expect(canCreateEstimate(status)).toBe(false);
    }
  });
});

describe("canCustomerCancelService / canCustomerRescheduleService", () => {
  it("cancel is allowed only from received and diagnosing", () => {
    expect(canCustomerCancelService("received")).toBe(true);
    expect(canCustomerCancelService("diagnosing")).toBe(true);
    for (const status of ["awaiting-approval", "in-service", "ready", "delivered", "denied", "cancelled"]) {
      expect(canCustomerCancelService(status)).toBe(false);
    }
  });

  it("reschedule is allowed only from received", () => {
    expect(canCustomerRescheduleService("received")).toBe(true);
    for (const status of ["diagnosing", "awaiting-approval", "in-service", "ready", "delivered", "denied", "cancelled"]) {
      expect(canCustomerRescheduleService(status)).toBe(false);
    }
  });
});

describe("isAtLeast24hAway", () => {
  // A fixed reference instant: 2026-11-18T10:00:00Z = 2026-11-18T15:30:00+05:30 (IST).
  const nowMs = Date.parse("2026-11-18T10:00:00Z");

  it("is true for a slot comfortably more than 24h away", () => {
    expect(isAtLeast24hAway(nowMs, "2026-11-21", "09:00")).toBe(true);
  });

  it("is true for a slot exactly 24h away", () => {
    // now (IST) = 2026-11-18 15:30; +24h = 2026-11-19 15:30.
    expect(isAtLeast24hAway(nowMs, "2026-11-19", "15:30")).toBe(true);
  });

  it("is false for a slot less than 24h away", () => {
    expect(isAtLeast24hAway(nowMs, "2026-11-19", "09:00")).toBe(false);
  });

  it("is false for a slot already in the past", () => {
    expect(isAtLeast24hAway(nowMs, "2026-11-17", "09:00")).toBe(false);
  });

  it("accepts an HH:MM:SS start time the same as HH:MM", () => {
    expect(isAtLeast24hAway(nowMs, "2026-11-21", "09:00:00")).toBe(isAtLeast24hAway(nowMs, "2026-11-21", "09:00"));
  });

  it("is false (too late to change) for a legacy row with no scheduledDate or no startTime", () => {
    expect(isAtLeast24hAway(nowMs, null, "09:00")).toBe(false);
    expect(isAtLeast24hAway(nowMs, "2026-11-21", null)).toBe(false);
    expect(isAtLeast24hAway(nowMs, undefined, undefined)).toBe(false);
  });
});

describe("istDateString", () => {
  it("renders the IST calendar date for a given instant, independent of the runner's local timezone", () => {
    // 2026-11-18T19:00:00Z = 2026-11-19T00:30 IST -- already the next day in Kolkata.
    expect(istDateString(Date.parse("2026-11-18T19:00:00Z"))).toBe("2026-11-19");
    // 2026-11-18T10:00:00Z = 2026-11-18T15:30 IST -- same day.
    expect(istDateString(Date.parse("2026-11-18T10:00:00Z"))).toBe("2026-11-18");
  });
});

describe("isBookableWeekday", () => {
  it("accepts every weekday and rejects both weekend days", () => {
    // 2026-11-16 is a Monday, 2026-11-20 a Friday, 2026-11-21/22 are Sat/Sun (per the Gregorian calendar).
    expect(isBookableWeekday("2026-11-16")).toBe(true);
    expect(isBookableWeekday("2026-11-17")).toBe(true);
    expect(isBookableWeekday("2026-11-18")).toBe(true);
    expect(isBookableWeekday("2026-11-19")).toBe(true);
    expect(isBookableWeekday("2026-11-20")).toBe(true);
    expect(isBookableWeekday("2026-11-21")).toBe(false);
    expect(isBookableWeekday("2026-11-22")).toBe(false);
  });
});

describe("serviceStatusProgress", () => {
  it("returns the step index for every non-terminal-off-path status", () => {
    expect(serviceStatusProgress("received")).toBe(0);
    expect(serviceStatusProgress("diagnosing")).toBe(1);
    expect(serviceStatusProgress("awaiting-approval")).toBe(2);
    expect(serviceStatusProgress("in-service")).toBe(3);
    expect(serviceStatusProgress("ready")).toBe(4);
    expect(serviceStatusProgress("delivered")).toBe(5);
  });

  it("returns null for denied and cancelled (handled separately by callers, no negative progress width)", () => {
    expect(serviceStatusProgress("denied")).toBeNull();
    expect(serviceStatusProgress("cancelled")).toBeNull();
  });

  it("SERVICE_PROGRESS_STEP_COUNT matches the number of forward-timeline statuses", () => {
    expect(SERVICE_PROGRESS_STEP_COUNT).toBe(6);
  });
});

describe("sumEstimateItems", () => {
  it("sums valid amounts", () => {
    expect(sumEstimateItems([{ description: "a", amount: 100 }, { description: "b", amount: 50.5 }])).toBe(150.5);
  });

  it("treats non-finite or negative amounts as 0, never producing NaN", () => {
    expect(sumEstimateItems([{ description: "a", amount: NaN }, { description: "b", amount: -10 }])).toBe(0);
  });

  it("returns 0 for an empty list", () => {
    expect(sumEstimateItems([])).toBe(0);
  });
});

describe("isValidEstimateDraft", () => {
  it("is true for 1-30 items each with a non-empty description and a non-negative amount", () => {
    expect(isValidEstimateDraft([{ description: "Brake pads", amount: 300 }])).toBe(true);
    expect(isValidEstimateDraft([{ description: "Free inspection", amount: 0 }])).toBe(true);
  });

  it("is false for an empty list or more than 30 items", () => {
    expect(isValidEstimateDraft([])).toBe(false);
    expect(isValidEstimateDraft(Array.from({ length: 31 }, () => ({ description: "x", amount: 1 })))).toBe(false);
  });

  it("is false for a blank description or a negative/non-finite amount", () => {
    expect(isValidEstimateDraft([{ description: "  ", amount: 1 }])).toBe(false);
    expect(isValidEstimateDraft([{ description: "x", amount: -1 }])).toBe(false);
    expect(isValidEstimateDraft([{ description: "x", amount: NaN }])).toBe(false);
  });
});
