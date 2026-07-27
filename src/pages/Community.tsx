import { useEffect, useState } from "react";
import PageShell from "@/components/PageShell";
import { motion } from "framer-motion";
import { supabase, CommunityEvent } from "@/lib/supabase";
import communityHeroImage from "@/assets/community-ride.jpg";
import { Calendar, ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";

// Mock data matching the layout and text in the provided screenshots
const MOCK_EVENTS: CommunityEvent[] = [
  {
    id: "mock-1",
    name: "CC Enduro Series - 2026 - Season 1",
    banner_image: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?q=80&w=1400&auto=format&fit=crop",
    description: `Chennai Cyclists\n\nPresents\n\nEnduro Series - Season 1 - Ancient Series\n\nPowered by\n\nProbikers\n\nWe are excited to present the First Season of "CC Enduro Series 2026-27", an ancient series.\n\nRegister for the first 4 events at discounted price.\n\nHere are the 4 events -\n\nStamina 222 - Nadavavi Well\n\nFortitude 333 - TBA\n\nPersistence 444- TBA\n\nResilience 555 - TBA\n\nStarting Point for all 4 events - Probikers, OMR\n\nRule book for Enduro Series\n\nREWARDS: A special and unique medal for all the finishers\n\nBulk Registration closes on 23rd July, 2026`,
    faqs: `Q: What are the events in Season 1?\nA: The season includes Stamina 222 (Nadavavi Well), Fortitude 333, Persistence 444, and Resilience 555.\n\nQ: Where is the starting point?\nA: The starting point for all 4 events is Probikers, OMR.\n\nQ: Is a helmet mandatory?\nA: Yes, helmets are strictly mandatory for all riders during the events.\n\nQ: Are there any finishers rewards?\nA: Yes! A special and unique medal will be given to all the finishers of the series.`,
    register_details: `Register for the first 4 events at discounted price.\n\nBulk Registration closes on 23rd July, 2026.\n\nTo register, visit the Probikers store in OMR or contact the Chennai Cyclists community representatives directly.`,
    rules: `1. Riders must wear a certified helmet at all times during the event.\n2. Bicycles must be in good working condition with front and rear lights.\n3. Respect other road users and strictly follow all traffic regulations.\n4. Drafting behind non-participant vehicles is strictly prohibited.\n5. Keep the environment clean. Do not litter along the route.`
  },
  {
    id: "mock-2",
    name: "CBC 2026 Winter Commute Series + July Commute Challenge",
    banner_image: "https://images.unsplash.com/photo-1571188654248-7a89213fe7e7?q=80&w=1400&auto=format&fit=crop",
    description: `Chennai Cyclists & Probikers\n\nPresents\n\n10 Days Commute & Winter 50 Days Commute Challenge\n\nJoin our annual winter commuting series and the special July commuter challenge! Stay active, reduce your carbon footprint, and earn rewards for daily commutes.`,
    faqs: `Q: How can I track my commutes?\nA: You can track and log your rides using our Strava club or by submitting daily ride sheets at the workshop.\n\nQ: What is the distance requirement?\nA: A minimum of 5 km per commute is required to log progress.\n\nQ: Who can join this challenge?\nA: Anyone who commutes to work or study can participate in this challenge.`,
    register_details: `Registration is free and open to all cyclists.\n\nRegister online on the Chennai Cyclists Strava club or sign up at our Probikers service desk to receive your logging kit.`,
    rules: `1. Only rides made on work/educational commuting days will count.\n2. Rides must be logged via Strava or verified manual logs.\n3. Safe riding practices and traffic compliance are mandatory.`
  }
];

// Fallback image handling component for broken event images
const EventImage = ({ src, alt }: { src?: string; alt: string }) => {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex flex-col items-center justify-center p-6 text-center select-none min-h-[180px]">
        <Calendar className="w-10 h-10 text-primary/30 mb-2" />
        <span className="text-[10px] font-heading font-black text-slate-400 uppercase tracking-widest">
          Pro-Bikers Event
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setHasError(true)}
      className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
    />
  );
};

const getEventTag = (name: string) => {
  if (name.toLowerCase().includes("enduro")) return "Enduro Series";
  if (name.toLowerCase().includes("commute")) return "Commute Challenge";
  return "Community Ride";
};

const formatDate = (dateString?: string) => {
  if (!dateString) return "Upcoming Event";
  return new Date(dateString).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
};

const Community = () => {
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<CommunityEvent | null>(null);
  const [activeTab, setActiveTab] = useState<"description" | "faqs" | "register" | "rules">("description");

  useEffect(() => {
    const fetchEvents = async () => {
      try {
        const { data, error } = await supabase
          .from("community_events")
          .select("*")
          .order("created_at", { ascending: false });

        const local = localStorage.getItem("community_events");
        const localEvents: CommunityEvent[] = local ? JSON.parse(local) : [];

        const eventMap = new Map<string, CommunityEvent>();
        
        if (!error && data) {
          data.forEach((e) => eventMap.set(e.id || e.name, e));
        }
        localEvents.forEach((e) => eventMap.set(e.id || e.name, e));

        const userEvents = Array.from(eventMap.values());

        if (userEvents.length === 0) {
          setEvents(MOCK_EVENTS);
        } else {
          // Combine admin-created events with mock events that aren't duplicates
          const combined = [...userEvents, ...MOCK_EVENTS.filter((m) => !eventMap.has(m.id))];
          setEvents(combined);
        }
      } catch (err) {
        console.warn("Table community_events error. Falling back to local storage and mock events.", err);
        const local = localStorage.getItem("community_events");
        const localEvents: CommunityEvent[] = local ? JSON.parse(local) : [];
        if (localEvents.length > 0) {
          const map = new Map<string, CommunityEvent>();
          localEvents.forEach((e) => map.set(e.id || e.name, e));
          const combined = [...localEvents, ...MOCK_EVENTS.filter((m) => !map.has(m.id))];
          setEvents(combined);
        } else {
          setEvents(MOCK_EVENTS);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchEvents();
  }, []);

  const handleOpenDetails = (event: CommunityEvent) => {
    setSelectedEvent(event);
    setActiveTab("description");
  };

  const handleCloseDetails = () => {
    setSelectedEvent(null);
  };

  return (
    <PageShell>
      {selectedEvent ? (
        /* Detailed Event Page (Second Image Layout) */
        <div className="bg-[#F8FAFC] min-h-screen py-12">
          <div className="container mx-auto px-5 md:px-8 max-w-4xl">
            {/* Back Button and Title */}
            <div className="flex items-center mb-6">
              <button
                onClick={handleCloseDetails}
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-black uppercase tracking-wider transition-colors cursor-pointer font-heading"
              >
                <ChevronLeft className="w-4 h-4" /> Back to Events
              </button>
            </div>
            
            <h1 className="text-center font-heading text-2xl md:text-3xl font-black text-slate-900 uppercase tracking-wide mb-6">
              {selectedEvent.name}
            </h1>

            {/* Banner Image */}
            <div className="w-full rounded-2xl overflow-hidden shadow-lg mb-8 aspect-[21/9] border border-slate-200 bg-white">
              <EventImage
                src={selectedEvent.banner_image}
                alt={selectedEvent.name}
              />
            </div>

            {/* Horizontal Tabs */}
            <div className="border-b border-slate-200 mb-8">
              <div className="flex gap-8 overflow-x-auto pb-px">
                {(["description", "faqs", "register", "rules"] as const).map((tab) => {
                  const label =
                    tab === "description"
                      ? "Description"
                      : tab === "faqs"
                      ? "FAQs"
                      : tab === "register"
                      ? "Register"
                      : "Rules";
                  
                  const isActive = activeTab === tab;

                  return (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`pb-3.5 text-xs font-heading font-bold uppercase tracking-wider transition-all border-b-2 cursor-pointer whitespace-nowrap ${
                        isActive
                          ? "border-primary text-primary"
                          : "border-transparent text-slate-400 hover:text-slate-700"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tab Contents inside a Paper-like Box */}
            <div className="bg-white border border-slate-200/80 shadow-[0_15px_40px_-15px_rgba(0,0,0,0.06),0_5px_12px_rgba(0,0,0,0.02)] rounded-[4px] p-8 md:p-12 min-h-[350px] relative overflow-hidden">
              <div className="text-slate-700 text-sm md:text-[15px] font-body whitespace-pre-wrap leading-relaxed text-left">
                {activeTab === "description" && selectedEvent.description}
                {activeTab === "faqs" && selectedEvent.faqs}
                {activeTab === "register" && selectedEvent.register_details}
                {activeTab === "rules" && selectedEvent.rules}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Event List Page (First Image Layout) */
        <div className="bg-[#f9fafb] min-h-screen">
          {/* Hero Section */}
          <section className="relative h-[40vh] flex items-center overflow-hidden">
            <div className="absolute inset-0">
              <img src={communityHeroImage} alt="Community ride" className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-[hsl(216,16%,7%)]/70" />
            </div>
            <div className="relative z-10 container mx-auto px-5 md:px-8">
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                <p className="text-primary text-xs uppercase tracking-[0.3em] font-heading font-semibold mb-3">Tamil Nadu Cycling Club</p>
                <h1 className="font-heading text-hero-sm md:text-section text-[#FFFFFF] mb-4">Community</h1>
                <p className="text-muted-foreground font-body text-body max-w-xl">Group rides, events, and a community that pushes your limits.</p>
              </motion.div>
            </div>
          </section>

          {/* Events list */}
          <section className="container mx-auto px-5 md:px-8 py-16 max-w-5xl">
            {loading ? (
              <div className="text-center py-12 text-slate-400 font-heading">
                Loading community events...
              </div>
            ) : events.length === 0 ? (
              <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl shadow-sm text-slate-400">
                <p className="font-medium text-slate-700 font-heading">No upcoming events at this moment.</p>
                <p className="text-sm mt-1">Check back later for updates!</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-8">
                {events.map((event, idx) => {
                  const descSnippet = event.description
                    ? event.description.replace(/\n+/g, " ").slice(0, 140) + "..."
                    : "";
                  return (
                    <motion.div
                      key={event.id}
                      initial={{ opacity: 0, y: 25 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: "-50px" }}
                      transition={{ duration: 0.5, delay: idx * 0.05 }}
                      className="group bg-white border border-slate-200/60 rounded-2xl shadow-sm hover:shadow-xl hover:border-slate-200 transition-all duration-300 overflow-hidden flex flex-col md:flex-row items-stretch"
                    >
                      {/* Left Event Image Card */}
                      <div 
                        onClick={() => handleOpenDetails(event)}
                        className="relative w-full md:w-[320px] aspect-[16/10] md:aspect-auto overflow-hidden shrink-0 bg-slate-100 border-b md:border-b-0 md:border-r border-slate-100 cursor-pointer"
                      >
                        <EventImage
                          src={event.banner_image}
                          alt={event.name}
                        />
                        <div className="absolute inset-0 bg-black/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                      </div>

                      {/* Right Details Panel */}
                      <div className="p-6 md:p-8 flex-1 flex flex-col justify-between text-left">
                        <div>
                          {/* Event Badging */}
                          <div className="flex flex-wrap items-center gap-3 mb-3">
                            <span className="inline-flex items-center px-2.5 py-0.5 bg-primary/10 text-primary border border-primary/20 rounded-md text-[10px] font-heading font-black uppercase tracking-wider">
                              {getEventTag(event.name)}
                            </span>
                            <div className="flex items-center gap-1.5 text-xs text-slate-400 font-heading font-medium">
                              <Calendar className="w-3.5 h-3.5" />
                              <span>{formatDate(event.created_at)}</span>
                            </div>
                          </div>

                          {/* Event Title */}
                          <h3 
                            onClick={() => handleOpenDetails(event)}
                            className="font-heading text-lg md:text-xl font-bold text-slate-900 hover:text-primary transition-colors cursor-pointer leading-tight mb-3"
                          >
                            {event.name}
                          </h3>

                          {/* Description Snippet */}
                          <p className="text-slate-500 font-body text-xs md:text-sm leading-relaxed mb-6">
                            {descSnippet}
                          </p>
                        </div>

                        {/* CTA View Details Button */}
                        <button
                          onClick={() => handleOpenDetails(event)}
                          className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-heading font-bold uppercase tracking-wider hover:bg-primary hover:text-white transition-all w-fit cursor-pointer flex items-center gap-1.5 shadow-sm group/btn"
                        >
                          View Details 
                          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover/btn:translate-x-1" />
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </PageShell>
  );
};

export default Community;
