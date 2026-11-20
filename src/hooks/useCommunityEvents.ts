import { useState, useEffect, useCallback } from "react";
import { supabase, CommunityEvent } from "@/lib/supabase";

export const getEventTag = (name?: string): string => {
  if (!name) return "Group Ride";
  const t = name.toLowerCase();
  if (t.includes("enduro")) return "Enduro";
  if (t.includes("commute")) return "Commute";
  if (t.includes("brevet")) return "Brevet";
  return "Weekend Group Ride";
};

/**
 * Community events, read directly from `community_events` -- the database is the only source of truth
 * (Phase 8 Slice B, docs/orchestration/phase-08-contract.md: "remove the three hardcoded DEFAULT_EVENTS from
 * the public list" and "remove the localStorage override and fallback"). On a fetch failure the hook returns
 * an empty list plus a non-null `error`, so the page can show a proper error state instead of silently
 * substituting stale or fabricated events.
 */
export const useCommunityEvents = () => {
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from("community_events")
        .select("*")
        .order("created_at", { ascending: false });

      if (fetchError) {
        console.error("Failed to load community events:", fetchError);
        setEvents([]);
        setError("We couldn't load community events right now. Please try again shortly.");
        return;
      }

      setEvents(data || []);
    } catch (err) {
      console.error("Failed to load community events:", err);
      setEvents([]);
      setError("We couldn't load community events right now. Please try again shortly.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  return { events, loading, error, refetch: fetchEvents };
};
