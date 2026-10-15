import { useState, useEffect, useCallback } from "react";
import { supabase, CommunityEvent } from "@/lib/supabase";

export const DEFAULT_EVENTS: CommunityEvent[] = [
  {
    id: "default-1",
    name: "The Enduro Series",
    description: "Experience the ultimate endurance cycling challenge through scenic mountain passes and rolling hills.",
    banner_image: "https://images.unsplash.com/photo-1544197150-b99a580bb7a8?auto=format&fit=crop&q=80&w=1200",
    faqs: "What should I bring? Bring your helmet, water bottle, and enthusiasm!\nIs there support? Yes, support vehicles will accompany the ride.",
    register_details: "Register online or at Pro-Bikers store before the event date.",
    rules: "Helmets mandatory. Follow all traffic regulations and ride leader instructions.",
    event_count: "4 Curated Events",
    date_range: "Feb - Aug 2026",
    location: "Blue Hills & Valleys",
    reward: "Finisher Medal & Jersey",
    created_at: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "default-2",
    name: "50 Days Commute Challenge",
    description: "Transform your daily commute into a fitness journey. Ride 50 days to win exclusive gear and bragging rights.",
    banner_image: "https://images.unsplash.com/photo-1471506480208-91b3a4cc78be?auto=format&fit=crop&q=80&w=1200",
    faqs: "How do I log rides? Strava or manual submission.\nCan I participate anywhere? Yes, anywhere in Chennai!",
    register_details: "Sign up via our website or visit the shop.",
    rules: "Log at least 5km daily. Track via GPS app.",
    event_count: "50 Days Challenge",
    date_range: "Jul - Aug 2026",
    location: "Chennai City Wide",
    reward: "Commuter Badge & Gift Pack",
    created_at: "2026-01-02T00:00:00.000Z",
  },
  {
    id: "default-3",
    name: "Weekend Coastal Ride",
    description: "Join us every Saturday morning for a relaxed 40km spin along the East Coast Road with coffee stops.",
    banner_image: "https://images.unsplash.com/photo-1517649763962-0c623266ddc0?auto=format&fit=crop&q=80&w=1200",
    faqs: "What is the pace? Social 22-25 km/h.\nWhere is start point? Pro-Bikers Perungudi store.",
    register_details: "Free registration. Just arrive by 5:45 AM.",
    rules: "Front & rear lights required. Helmet mandatory.",
    event_count: "Weekly Event",
    date_range: "Every Saturday",
    location: "ECR, Chennai",
    reward: "Free Coffee & Breakfast",
    created_at: "2026-01-03T00:00:00.000Z",
  },
];

export const getEventTag = (name?: string): string => {
  if (!name) return "Group Ride";
  const t = name.toLowerCase();
  if (t.includes("enduro")) return "Enduro";
  if (t.includes("commute")) return "Commute";
  if (t.includes("brevet")) return "Brevet";
  return "Weekend Group Ride";
};

export const useCommunityEvents = () => {
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("community_events")
        .select("*")
        .order("created_at", { ascending: false });

      const local = localStorage.getItem("community_events");
      const localEvents: CommunityEvent[] = local ? JSON.parse(local) : [];

      const eventMap = new Map<string, CommunityEvent>();

      // Seed with default events first
      DEFAULT_EVENTS.forEach((e) => eventMap.set(e.id || e.name, e));

      // Overwrite with DB events
      if (!error && data && data.length > 0) {
        data.forEach((e) => eventMap.set(e.id || e.name, e));
      }

      // Overwrite with local events
      localEvents.forEach((e) => eventMap.set(e.id || e.name, e));

      setEvents(Array.from(eventMap.values()));
    } catch (err) {
      console.warn("Failed to load events from Supabase, falling back to local/default:", err);
      const local = localStorage.getItem("community_events");
      const localEvents: CommunityEvent[] = local ? JSON.parse(local) : [];
      if (localEvents.length > 0) {
        setEvents(localEvents);
      } else {
        setEvents(DEFAULT_EVENTS);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  return { events, loading, refetch: fetchEvents };
};
