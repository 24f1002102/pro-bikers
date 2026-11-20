import { STORE } from "@/lib/storeInfo";

export const WHATSAPP_URL = STORE.whatsappUrl();
export const MAPS_URL = "https://maps.google.com/?q=Pro-Bikers+Perungudi+Chennai";
export const FOUNDED_YEAR = 1975;
export const EVENTS_ANCHOR = "upcoming-experiences";

export const scrollToEvents = () => {
  const section = document.getElementById(EVENTS_ANCHOR);
  if (!section) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
};

/** Ride-format keys, derived from the event tag returned by getEventTag. */
export type RideFormatKey = "group" | "endurance" | "commute" | "rewards";

export const formatKeyForTag = (tag: string): Exclude<RideFormatKey, "rewards"> => {
  const t = tag.toLowerCase();
  if (t.includes("enduro")) return "endurance";
  if (t.includes("commute")) return "commute";
  return "group";
};
