import { Activity, Award, Calendar, Clock, Compass, MapPin } from "lucide-react";
import type { CommunityEvent } from "@/lib/supabase";

export const formatDate = (dateString?: string) => {
  if (!dateString) return "Upcoming Event";
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

export const getEventChecklistItems = (event: CommunityEvent) => {
  const nameLower = event.name.toLowerCase();
  if (nameLower.includes("enduro")) {
    return [
      { icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />, text: "4 Curated Events" },
      { icon: <Compass className="w-3.5 h-3.5" aria-hidden="true" />, text: "Scenic & Challenging Routes" },
      { icon: <Award className="w-3.5 h-3.5" aria-hidden="true" />, text: "Finisher Medal" },
    ];
  }
  if (nameLower.includes("commute")) {
    return [
      { icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />, text: "50 Days Challenge" },
      { icon: <Activity className="w-3.5 h-3.5" aria-hidden="true" />, text: "Daily Habit Building" },
      { icon: <Award className="w-3.5 h-3.5" aria-hidden="true" />, text: "Rewards & Recognition" },
    ];
  }
  return [
    { icon: <MapPin className="w-3.5 h-3.5" aria-hidden="true" />, text: "Scenic Routes" },
    { icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />, text: "Professional Support" },
    { icon: <Award className="w-3.5 h-3.5" aria-hidden="true" />, text: "Community Vibes" },
  ];
};

export const getEventStats = (event: CommunityEvent) => [
  { icon: <Calendar className="w-4 h-4 text-slate-700" aria-hidden="true" />, label: event.event_count || "1 Event" },
  { icon: <Clock className="w-4 h-4 text-slate-700" aria-hidden="true" />, label: event.date_range || formatDate(event.created_at) },
  { icon: <MapPin className="w-4 h-4 text-slate-700" aria-hidden="true" />, label: event.location || "Probikers, OMR" },
  { icon: <Award className="w-4 h-4 text-slate-700" aria-hidden="true" />, label: event.reward || "Finisher Medal" },
];

export const getEventTimeline = (event: CommunityEvent) => {
  const nameLower = event.name.toLowerCase();
  if (nameLower.includes("enduro")) {
    return [
      { step: "01", date: "22 Feb 2026", title: "Blue Hills Challenge" },
      { step: "02", date: "26 Apr 2026", title: "Valley Crusher" },
      { step: "03", date: "28 Jun 2026", title: "Hill Climb Classic" },
      { step: "04", date: "31 Aug 2026", title: "Summit Finish" },
    ];
  }
  if (nameLower.includes("commute")) {
    return [
      { step: "01", date: "01 Jul 2026", title: "Challenge Commences" },
      { step: "02", date: "10 Jul 2026", title: "10 Days Streak" },
      { step: "03", date: "15 Aug 2026", title: "30 Days Completed" },
      { step: "04", date: "31 Aug 2026", title: "50 Days Finisher" },
    ];
  }
  return null;
};
