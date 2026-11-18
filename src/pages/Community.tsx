import { useEffect, useState } from "react";
import PageShell from "@/components/PageShell";
import type { CommunityEvent } from "@/lib/supabase";
import { useCommunityEvents } from "@/hooks/useCommunityEvents";
import { ScrollTrigger } from "@/lib/motion";
import CommunityHero from "@/components/community/CommunityHero";
import ClubValues from "@/components/community/ClubValues";
import ClubStats from "@/components/community/ClubStats";
import RideFormats from "@/components/community/RideFormats";
import HumansOfProBikers from "@/components/community/HumansOfProBikers";
import RiderIdCard from "@/components/community/RiderIdCard";
import NextUpEvents from "@/components/community/NextUpEvents";
import JoinCta from "@/components/community/JoinCta";
import EventDetail from "@/components/community/EventDetail";

const Community = () => {
  const { events, loading, error } = useCommunityEvents();
  const [selectedEvent, setSelectedEvent] = useState<CommunityEvent | null>(null);

  // Event rows change page height below the pinned story section; re-measure triggers.
  useEffect(() => {
    if (loading || selectedEvent) return;
    const id = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(id);
  }, [loading, events.length, selectedEvent]);

  const handleOpenDetails = (event: CommunityEvent) => {
    setSelectedEvent(event);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCloseDetails = () => {
    setSelectedEvent(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <PageShell>
      {selectedEvent ? (
        <EventDetail key={selectedEvent.id || selectedEvent.name} event={selectedEvent} onBack={handleCloseDetails} />
      ) : (
        <div className="min-h-screen overflow-x-clip bg-white">
          <CommunityHero events={events} loading={loading} onOpenEvent={handleOpenDetails} />
          <ClubValues />
          <ClubStats eventCount={events.length} loading={loading} />
          <RideFormats events={events} loading={loading} onOpenEvent={handleOpenDetails} />
          <HumansOfProBikers />
          <RiderIdCard />
          <NextUpEvents events={events} loading={loading} error={error} onOpenEvent={handleOpenDetails} />
          <JoinCta />
        </div>
      )}
    </PageShell>
  );
};

export default Community;
