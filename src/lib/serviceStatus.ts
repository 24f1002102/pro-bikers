/**
 * Pure service-request status / estimate logic for Phase 6 (see
 * docs/orchestration/phase-04-06-07-contract.md, "Phase 6: Service management"). No Supabase calls, no React —
 * fully unit-tested in src/test/serviceStatus.test.ts. Mirrors src/lib/orderStatus.ts's shape.
 */

/** The 8 canonical service statuses (contract "Statuses"). `cancelled` is the only one Phase 2 never wrote. */
export const SERVICE_STATUSES = [
  "received",
  "diagnosing",
  "awaiting-approval",
  "in-service",
  "ready",
  "delivered",
  "denied",
  "cancelled",
] as const;

export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

/** Customer-friendly labels for the 8 statuses. */
export const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  received: "Received",
  diagnosing: "Diagnosing",
  "awaiting-approval": "Awaiting Approval",
  "in-service": "In Service",
  ready: "Ready to Collect",
  delivered: "Delivered & Done",
  denied: "Denied / Rejected",
  cancelled: "Cancelled",
};

const SERVICE_STATUS_SET: ReadonlySet<string> = new Set(SERVICE_STATUSES);

/** Normalizes any stored `status` (a canonical value, or null/undefined/unrecognised) to one of the 8 canonical
 * values, falling back to `received` — the same default `service_requests.status` itself uses. */
export function normalizeServiceStatus(raw: string | null | undefined): ServiceStatus {
  if (raw && SERVICE_STATUS_SET.has(raw)) return raw as ServiceStatus;
  return "received";
}

/**
 * Admin-allowed next statuses, per the contract's Phase 6 status table. `awaiting-approval` is deliberately absent
 * from every list: it is reached only through `admin_create_estimate` (`use_estimate` is raised by the RPC if an
 * admin tries to set it directly), never offered as a status button.
 */
const ADMIN_TRANSITIONS: Record<ServiceStatus, ServiceStatus[]> = {
  received: ["diagnosing", "in-service", "denied", "cancelled"],
  diagnosing: ["in-service", "denied", "cancelled"],
  "awaiting-approval": ["in-service", "cancelled"],
  "in-service": ["ready"],
  ready: ["delivered"],
  delivered: [],
  denied: [],
  cancelled: [],
};

/** The statuses an admin may move `status` into next. Empty when terminal or when the status needs an estimate. */
export function allowedAdminServiceTransitions(status: string | null | undefined): ServiceStatus[] {
  return ADMIN_TRANSITIONS[normalizeServiceStatus(status)];
}

/** `admin_create_estimate` is allowed only from these 3 statuses (contract: "allowed when the status is in
 * received, diagnosing or awaiting-approval"). */
export function canCreateEstimate(status: string | null | undefined): boolean {
  const s = normalizeServiceStatus(status);
  return s === "received" || s === "diagnosing" || s === "awaiting-approval";
}

/** A customer may cancel their own request only while it is `received` or `diagnosing` (contract: "customer_cancel_service... must be received or diagnosing"), subject also to the 24h rule (see `isAtLeast24hAway`). */
export function canCustomerCancelService(status: string | null | undefined): boolean {
  const s = normalizeServiceStatus(status);
  return s === "received" || s === "diagnosing";
}

/** A customer may reschedule their own request only while it is `received` (contract: "customer_reschedule_service... requires... status received"), subject also to the 24h rule. */
export function canCustomerRescheduleService(status: string | null | undefined): boolean {
  return normalizeServiceStatus(status) === "received";
}

const MS_PER_HOUR = 60 * 60 * 1000;
/** Asia/Kolkata is UTC+5:30 year-round (no DST). */
const IST_OFFSET_MS = 5.5 * MS_PER_HOUR;

/**
 * Whether a booked slot's start is at least 24 hours away from `nowMs`, matching the server-side rule in
 * `customer_cancel_service`/`customer_reschedule_service` (owner decision: "customers can cancel or reschedule
 * online until 24 hours before the slot start (Asia/Kolkata)"). A legacy row with no `scheduledDate`/`startTime`
 * is always "too late" — the server's rule for rows it cannot compute a slot start for.
 *
 * @param scheduledDate local "YYYY-MM-DD"
 * @param startTime local "HH:MM" or "HH:MM:SS" (the slot's `start_time`, interpreted in Asia/Kolkata)
 */
export function isAtLeast24hAway(
  nowMs: number,
  scheduledDate: string | null | undefined,
  startTime: string | null | undefined
): boolean {
  if (!scheduledDate || !startTime) return false;
  const time = startTime.length === 5 ? `${startTime}:00` : startTime;
  const slotStartMs = new Date(`${scheduledDate}T${time}+05:30`).getTime();
  if (Number.isNaN(slotStartMs)) return false;
  return slotStartMs - nowMs >= 24 * MS_PER_HOUR;
}

/** Local "YYYY-MM-DD" for `nowMs`, in Asia/Kolkata — used to disable past dates in the reschedule calendar. */
export function istDateString(nowMs: number): string {
  return new Date(nowMs + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Only Monday-Friday are bookable (contract: "Only weekdays are bookable"). `dateIso` is local "YYYY-MM-DD". */
export function isBookableWeekday(dateIso: string): boolean {
  // Parsed as a UTC midnight instant purely to read back the calendar weekday of the literal date string; no
  // timezone conversion is involved since the string already carries no time-of-day component.
  const dow = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
  return dow >= 1 && dow <= 5;
}

/** The non-terminal, non-"awaiting-approval"-skippable statuses, in timeline order, for `ServiceStatusTracker`. */
const PROGRESS_STEPS: ServiceStatus[] = ["received", "diagnosing", "awaiting-approval", "in-service", "ready", "delivered"];

/**
 * The 0-based step index of `status` within the service timeline. `denied` and `cancelled` are terminal and out of
 * band for a forward timeline, so both return `null`; callers render those states separately (mirrors
 * `statusProgress` in src/lib/orderStatus.ts).
 */
export function serviceStatusProgress(status: string | null | undefined): number | null {
  const normalized = normalizeServiceStatus(status);
  if (normalized === "denied" || normalized === "cancelled") return null;
  return PROGRESS_STEPS.indexOf(normalized);
}

export const SERVICE_PROGRESS_STEP_COUNT = PROGRESS_STEPS.length;

/** One line item of an admin-authored estimate (mirrors `service_estimates.items`'s jsonb shape). */
export interface EstimateItemInput {
  description: string;
  amount: number;
}

/** Sums an estimate builder's line items into a live total, mirroring the server's computation in
 * `admin_create_estimate` (so the dialog's displayed total matches what the RPC will return). Non-finite or
 * negative amounts contribute 0, so a draft row being typed into never produces NaN/negative totals. */
export function sumEstimateItems(items: EstimateItemInput[]): number {
  return items.reduce((sum, item) => {
    const amount = Number(item.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
}

/** Whether an estimate builder's line items would currently pass the server's `admin_create_estimate` validation
 * (1-30 items, each with a non-empty description and a non-negative amount) — used to enable/disable "Send". */
export function isValidEstimateDraft(items: EstimateItemInput[]): boolean {
  if (items.length < 1 || items.length > 30) return false;
  return items.every((item) => item.description.trim().length > 0 && Number.isFinite(item.amount) && item.amount >= 0);
}
