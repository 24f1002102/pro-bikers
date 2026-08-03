import { useEffect, useState } from "react";
import PageShell from "@/components/PageShell";
import { motion } from "framer-motion";
import { supabase, CommunityEvent } from "@/lib/supabase";
import communityHeroImage from "@/assets/community-hero.png";
import groupCyclistsImage from "@/assets/cool-bicycle-outdoors.jpg.jpeg";
import { 
  Calendar, 
  ChevronLeft, 
  ArrowRight,
  Users,
  Mountain,
  Bike,
  Award,
  Clock,
  Compass,
  MapPin,
  Map,
  Shield,
  Activity,
  Heart,
  Trophy
} from "lucide-react";

// Mock data matching the layout and text in the provided screenshots
const MOCK_EVENTS: CommunityEvent[] = [
  {
    id: "mock-1",
    name: "CC Enduro Series 2026 - Season 1",
    banner_image: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?q=80&w=1400&auto=format&fit=crop",
    description: `Chennai Cyclists\n\nPresents\n\nEnduro Series - Season 1 - Ancient Series\n\nPowered by\n\nProbikers\n\nWe are excited to present the First Season of "CC Enduro Series 2026-27", an ancient series.\n\nRegister for the first 4 events at discounted price.\n\nHere are the 4 events -\n\nStamina 222 - Nadavavi Well\n\nFortitude 333 - TBA\n\nPersistence 444- TBA\n\nResilience 555 - TBA\n\nStarting Point for all 4 events - Probikers, OMR\n\nRule book for Enduro Series\n\nREWARDS: A special and unique medal for all the finishers\n\nBulk Registration closes on 23rd July, 2026`,
    faqs: `Q: What are the events in Season 1?\nA: The season includes Stamina 222 (Nadavavi Well), Fortitude 333, Persistence 444, and Resilience 555.\n\nQ: Where is the starting point?\nA: The starting point for all 4 events is Probikers, OMR.\n\nQ: Is a helmet mandatory?\nA: Yes, helmets are strictly mandatory for all riders during the events.\n\nQ: Are there any finishers rewards?\nA: Yes! A special and unique medal will be given to all the finishers of the series.`,
    register_details: `Register for the first 4 events at discounted price.\n\nBulk Registration closes on 23rd July, 2026.\n\nTo register, visit the Probikers store in OMR or contact the Chennai Cyclists community representatives directly.`,
    rules: `1. Riders must wear a certified helmet at all times during the event.\n2. Bicycles must be in good working condition with front and rear lights.\n3. Respect other road users and strictly follow all traffic regulations.\n4. Drafting behind non-participant vehicles is strictly prohibited.\n5. Keep the environment clean. Do not litter along the route.`
  },
  {
    id: "mock-2",
    name: "Winter Commute Challenge",
    banner_image: "https://images.unsplash.com/photo-1571188654248-7a89213fe7e7?q=80&w=1400&auto=format&fit=crop",
    description: `Chennai Cyclists & Probikers\n\nPresents\n\n10 Days Commute & Winter 50 Days Commute Challenge\n\nJoin our annual winter commuting series and the special July commuter challenge! Stay active, reduce your carbon footprint, and earn rewards for daily commutes.`,
    faqs: `Q: How can I track my commutes?\nA: You can track and log your rides using our Strava club or by submitting daily ride sheets at the workshop.\n\nQ: What is the distance requirement?\nA: A minimum of 5 km per commute is required to log progress.\n\nQ: Who can join this challenge?\nA: Anyone who commutes to work or study can participate in this challenge.`,
    register_details: `Registration is free and open to all cyclists.\n\nRegister online on the Chennai Cyclists Strava club or sign up at our Probikers service desk to receive your logging kit.`,
    rules: `1. Only rides made on work/educational commuting days will count.\n2. Rides must be logged via Strava or verified manual logs.\n3. Safe riding practices and traffic compliance are mandatory.`
  }
];

// Fallback image handling component for broken event images
const EventImage = ({ src, alt, className = "" }: { src?: string; alt: string; className?: string }) => {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div className={`bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex flex-col items-center justify-center p-6 text-center select-none ${className}`}>
        <Calendar className="w-8 h-8 text-white/20 mb-2" />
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
      className={className}
    />
  );
};

const getEventTag = (name: string) => {
  const nameLower = name.toLowerCase();
  if (nameLower.includes("enduro")) return "Enduro Series";
  if (nameLower.includes("commute")) return "Commute Challenge";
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

const getEventChecklistItems = (event: CommunityEvent) => {
  const nameLower = event.name.toLowerCase();
  if (nameLower.includes("enduro")) {
    return [
      { icon: <Clock className="w-3.5 h-3.5" />, text: "4 Curated Events" },
      { icon: <Compass className="w-3.5 h-3.5" />, text: "Scenic & Challenging Routes" },
      { icon: <Award className="w-3.5 h-3.5" />, text: "Finisher Medal" }
    ];
  }
  if (nameLower.includes("commute")) {
    return [
      { icon: <Clock className="w-3.5 h-3.5" />, text: "50 Days Challenge" },
      { icon: <Activity className="w-3.5 h-3.5" />, text: "Daily Habit Building" },
      { icon: <Award className="w-3.5 h-3.5" />, text: "Rewards & Recognition" }
    ];
  }
  return [
    { icon: <MapPin className="w-3.5 h-3.5" />, text: "Scenic Routes" },
    { icon: <Clock className="w-3.5 h-3.5" />, text: "Professional Support" },
    { icon: <Award className="w-3.5 h-3.5" />, text: "Community Vibes" }
  ];
};

const getEventStats = (event: CommunityEvent) => {
  const nameLower = event.name.toLowerCase();
  if (nameLower.includes("enduro")) {
    return [
      { icon: <Calendar className="w-4 h-4 text-slate-700" />, label: "4 Events" },
      { icon: <Clock className="w-4 h-4 text-slate-700" />, label: "Apr - Oct 2026" },
      { icon: <MapPin className="w-4 h-4 text-slate-700" />, label: "Chennai & Nearby" },
      { icon: <Award className="w-4 h-4 text-slate-700" />, label: "Finisher Medal" }
    ];
  }
  if (nameLower.includes("commute")) {
    return [
      { icon: <Calendar className="w-4 h-4 text-slate-700" />, label: "50 Days Challenge" },
      { icon: <Clock className="w-4 h-4 text-slate-700" />, label: "Winter Commute Series" },
      { icon: <MapPin className="w-4 h-4 text-slate-700" />, label: "Virtual / Log Rides" },
      { icon: <Award className="w-4 h-4 text-slate-700" />, label: "Rewards & Recognition" }
    ];
  }
  return [
    { icon: <Calendar className="w-4 h-4 text-slate-700" />, label: "Community Ride" },
    { icon: <Clock className="w-4 h-4 text-slate-700" />, label: formatDate(event.created_at) },
    { icon: <MapPin className="w-4 h-4 text-slate-700" />, label: "Probikers, OMR" },
    { icon: <Award className="w-4 h-4 text-slate-700" />, label: "Finisher Medal" }
  ];
};

const getEventTimeline = (event: CommunityEvent) => {
  const nameLower = event.name.toLowerCase();
  if (nameLower.includes("enduro")) {
    return [
      { step: "01", date: "22 Feb 2026", title: "Blue Hills Challenge" },
      { step: "02", date: "26 Apr 2026", title: "Valley Crusher" },
      { step: "03", date: "28 Jun 2026", title: "Hill Climb Classic" },
      { step: "04", date: "31 Aug 2026", title: "Summit Finish" }
    ];
  }
  if (nameLower.includes("commute")) {
    return [
      { step: "01", date: "01 Jul 2026", title: "Challenge Commences" },
      { step: "02", date: "10 Jul 2026", title: "10 Days Streak" },
      { step: "03", date: "15 Aug 2026", title: "30 Days Completed" },
      { step: "04", date: "31 Aug 2026", title: "50 Days Finisher" }
    ];
  }
  return null;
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCloseDetails = () => {
    setSelectedEvent(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const timelineItems = selectedEvent ? getEventTimeline(selectedEvent) : null;
  const eventStats = selectedEvent ? getEventStats(selectedEvent) : [];

  return (
    <PageShell>
      {selectedEvent ? (
        /* Detailed Event Page (Second Image Layout) */
        <div className="bg-[#f8fafc] min-h-screen">
          {/* Header Banner */}
          <div className="w-full h-[28vh] md:h-[35vh] relative overflow-hidden">
            <img 
              src={selectedEvent.banner_image} 
              alt={selectedEvent.name} 
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/25" />
          </div>

          <div className="container mx-auto px-5 md:px-8 max-w-5xl py-10">
            {/* Back Button and Title */}
            <div className="flex flex-col items-start mb-6 text-left">
              <button
                onClick={handleCloseDetails}
                className="flex items-center gap-1 text-xs font-heading font-bold text-slate-500 hover:text-slate-900 uppercase tracking-widest transition-colors cursor-pointer mb-5"
              >
                <ChevronLeft className="w-4 h-4" /> Back to Events
              </button>
              
              {/* Event Badge */}
              <span className="inline-flex items-center px-2.5 py-0.5 border border-slate-300 text-slate-500 rounded-md text-[10px] font-heading font-black uppercase tracking-wider mb-4">
                {getEventTag(selectedEvent.name)}
              </span>

              <h1 className="font-heading text-3xl md:text-4xl font-extrabold text-slate-900 uppercase tracking-wide leading-tight">
                {selectedEvent.name}
              </h1>
            </div>

            {/* Description and Key Stats Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 items-start mb-12 text-left">
              {/* Left description text */}
              <div className="lg:col-span-2 text-slate-600 font-body text-sm md:text-[15px] leading-relaxed whitespace-pre-wrap">
                {selectedEvent.description ? (
                  selectedEvent.description.split("\n\n")[0] // Extract first summary paragraph for top description
                ) : (
                  "Welcome to the community event! Stay active, challenge yourself, and join group rides."
                )}
              </div>

              {/* Right key stats block */}
              <div className="bg-white border border-slate-200/80 rounded-2xl p-6 shadow-sm space-y-4 lg:col-span-1">
                {eventStats.map((stat, i) => (
                  <div key={i} className="flex items-center gap-3.5">
                    <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center shrink-0">
                      {stat.icon}
                    </div>
                    <span className="text-xs md:text-sm font-heading font-bold text-slate-800">{stat.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Timeline Section */}
            {timelineItems && (
              <div className="mb-12 text-left">
                <div className="flex items-center gap-3 mb-8">
                  <h3 className="font-heading text-xs font-bold uppercase tracking-widest text-slate-800">The Series</h3>
                  <div className="h-px bg-slate-200 flex-1" />
                </div>

                <div className="relative flex flex-col md:flex-row justify-between items-center gap-8 md:gap-4 px-4 py-2">
                  {/* Timeline Horizontal Connector Line */}
                  <div className="absolute hidden md:block top-[22px] left-[10%] right-[10%] h-[1.5px] bg-slate-200 z-0" />
                  
                  {timelineItems.map((item, idx) => (
                    <div key={idx} className="relative flex flex-col items-center text-center z-10 flex-1">
                      {/* Timeline Circle */}
                      <div className="w-11 h-11 rounded-full bg-slate-900 border border-slate-700 text-white flex items-center justify-center font-heading text-xs font-bold shadow-md">
                        {item.step}
                      </div>
                      
                      {/* Milestone Details */}
                      <span className="text-[10px] text-slate-400 font-bold uppercase mt-3 tracking-wider">
                        {item.date}
                      </span>
                      <span className="text-xs font-bold text-slate-800 mt-1 max-w-[140px] leading-tight">
                        {item.title}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Highlights Grid Block */}
            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-6 md:p-8 my-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-left">
              <div className="flex flex-col gap-2">
                <Compass className="w-5 h-5 text-slate-600" />
                <h4 className="font-heading font-bold text-slate-800 text-xs uppercase tracking-wider">Scenic & Tough Routes</h4>
                <p className="text-slate-500 text-[11px] font-body leading-relaxed">Experience the best roads and climbs.</p>
              </div>
              <div className="flex flex-col gap-2 border-t sm:border-t-0 sm:pt-0 pt-4 border-slate-200/50 sm:border-l sm:border-slate-200/50 sm:pl-6">
                <Shield className="w-5 h-5 text-slate-600" />
                <h4 className="font-heading font-bold text-slate-800 text-xs uppercase tracking-wider">Professional Support</h4>
                <p className="text-slate-500 text-[11px] font-body leading-relaxed">Hydration, mechanics and safety on route.</p>
              </div>
              <div className="flex flex-col gap-2 border-t lg:border-t-0 lg:pt-0 pt-4 border-slate-200/50 lg:border-l lg:border-slate-200/50 lg:pl-6">
                <Award className="w-5 h-5 text-slate-600" />
                <h4 className="font-heading font-bold text-slate-800 text-xs uppercase tracking-wider">Finisher Medal</h4>
                <p className="text-slate-500 text-[11px] font-body leading-relaxed">Unique medal for every finisher.</p>
              </div>
              <div className="flex flex-col gap-2 border-t sm:border-t-0 sm:pt-0 pt-4 border-slate-200/50 sm:border-l sm:border-slate-200/50 sm:pl-6">
                <Users className="w-5 h-5 text-slate-600" />
                <h4 className="font-heading font-bold text-slate-800 text-xs uppercase tracking-wider">Community Vibes</h4>
                <p className="text-slate-500 text-[11px] font-body leading-relaxed">Ride together, celebrate together.</p>
              </div>
            </div>

            {/* Retained Tab Buttons */}
            <div className="border-b border-slate-200 mb-6 text-left">
              <div className="flex gap-6 overflow-x-auto pb-px">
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
                      className={`pb-3 text-xs font-heading font-bold uppercase tracking-widest transition-all border-b-2 cursor-pointer whitespace-nowrap ${
                        isActive
                          ? "border-slate-900 text-slate-900 font-extrabold"
                          : "border-transparent text-slate-400 hover:text-slate-600"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Retained Tab Contents Container */}
            <div className="bg-white border border-slate-200/80 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.05)] rounded-2xl p-6 md:p-10 min-h-[250px] relative overflow-hidden mb-12 text-left">
              <div className="text-slate-700 text-sm md:text-[15px] font-body whitespace-pre-wrap leading-relaxed">
                {activeTab === "description" && selectedEvent.description}
                {activeTab === "faqs" && selectedEvent.faqs}
                {activeTab === "register" && selectedEvent.register_details}
                {activeTab === "rules" && selectedEvent.rules}
              </div>
            </div>

            {/* Register CTA Banner */}
            <div className="relative rounded-3xl overflow-hidden p-8 md:p-12 my-10 text-white bg-[#0f172a] shadow-lg flex flex-col items-start text-left">
              {/* Medal Background Image with Dark Tint Overlay */}
              <div className="absolute inset-0 bg-slate-950/80 z-10" />
              <img 
                src="https://images.unsplash.com/photo-1578269174936-2709b5a19aea?q=80&w=1200&auto=format&fit=crop" 
                alt="Finisher Medal" 
                className="absolute inset-0 w-full h-full object-cover z-0 filter saturate-50 contrast-125"
              />

              <h2 className="font-heading text-2xl md:text-3xl font-extrabold tracking-tight mb-2 z-20 relative">
                Earn more than miles. Earn your medal.
              </h2>
              <p className="text-slate-300 font-body text-xs md:text-sm mb-6 z-20 relative">
                Challenge yourself. Complete the series.
              </p>
              
              <div className="flex flex-wrap gap-4 z-20 relative">
                <button
                  onClick={() => {
                    setActiveTab("register");
                    const el = document.querySelector(".border-b-2");
                    el?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="px-6 py-3 bg-white text-slate-900 font-heading font-bold text-xs rounded-full shadow-md hover:bg-slate-50 transition-all flex items-center gap-1.5 uppercase tracking-wider cursor-pointer"
                >
                  Register Now <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button 
                  className="px-6 py-3 bg-transparent text-white border border-white/30 font-heading font-bold text-xs rounded-full hover:bg-white/10 transition-all uppercase tracking-wider cursor-pointer"
                >
                  Share Event
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Event List Page (First Image Layout) */
        <div className="bg-[#f9fafb] min-h-screen">
          {/* Hero Section */}
          <section className="relative overflow-visible pt-8 pb-16 md:py-20 bg-white">
            <div className="container mx-auto px-5 md:px-8 max-w-6xl">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-16 items-center">
                {/* Hero Left Content */}
                <motion.div 
                  initial={{ opacity: 0, x: -20 }} 
                  animate={{ opacity: 1, x: 0 }} 
                  transition={{ duration: 0.5 }}
                  className="text-left"
                >
                  <p className="text-slate-400 text-[10px] md:text-xs uppercase tracking-[0.25em] font-heading font-bold mb-3">
                    Pro-Bikers Community
                  </p>
                  <h1 className="font-heading text-4xl sm:text-5xl md:text-6xl font-extrabold text-slate-900 tracking-tight leading-[1.05] mb-6">
                    Ride beyond <br className="hidden sm:inline" />the ordinary.
                  </h1>
                  <p className="text-slate-500 font-body text-sm md:text-base leading-relaxed max-w-md mb-8">
                    A community for riders who chase more than distance. Together, we ride, grow and achieve more.
                  </p>

                  <div className="flex flex-wrap gap-4">
                    <button
                      onClick={() => {
                        const section = document.getElementById("upcoming-experiences");
                        section?.scrollIntoView({ behavior: "smooth" });
                      }}
                      className="px-6 py-3 bg-slate-900 text-white font-heading font-bold text-xs rounded-full shadow-md hover:bg-slate-800 transition-all flex items-center gap-1.5 uppercase tracking-wider cursor-pointer"
                    >
                      Explore Events <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button className="px-6 py-3 bg-white text-slate-900 border border-slate-200 font-heading font-bold text-xs rounded-full hover:bg-slate-50 transition-all uppercase tracking-wider cursor-pointer">
                      Join the Community
                    </button>
                  </div>
                </motion.div>

                {/* Hero Right Image & Floating Overlays */}
                <motion.div 
                  initial={{ opacity: 0, x: 20 }} 
                  animate={{ opacity: 1, x: 0 }} 
                  transition={{ duration: 0.6 }}
                  className="relative w-full aspect-[4/3] sm:aspect-video lg:aspect-square shrink-0"
                >
                  <img 
                    src={communityHeroImage} 
                    alt="Cyclist looking at phone" 
                    className="w-full h-full object-cover rounded-3xl shadow-xl border border-slate-100" 
                  />

                  {/* Card 1 Overlay (Group Ride Invite) */}
                  <div className="absolute -top-5 -right-2 sm:-right-4 bg-white/95 backdrop-blur-sm p-3.5 rounded-xl shadow-lg border border-slate-100 flex flex-col gap-1.5 max-w-[190px] text-left">
                    <span className="text-[9px] text-slate-400 font-black uppercase tracking-wider">Group Ride Invite</span>
                    <span className="text-[11px] font-extrabold text-slate-800 leading-tight">Saturday Morning Ride</span>
                    <div className="flex items-center justify-between gap-4 mt-0.5">
                      <div className="flex -space-x-1.5">
                        <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=60&auto=format&fit=crop" className="w-4.5 h-4.5 rounded-full border border-white object-cover" />
                        <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?q=80&w=60&auto=format&fit=crop" className="w-4.5 h-4.5 rounded-full border border-white object-cover" />
                        <img src="https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=60&auto=format&fit=crop" className="w-4.5 h-4.5 rounded-full border border-white object-cover" />
                        <span className="flex items-center justify-center w-4.5 h-4.5 rounded-full bg-slate-100 border border-white text-[8px] font-bold text-slate-500">+12</span>
                      </div>
                      <span className="text-[9px] text-slate-400 font-semibold">10m</span>
                    </div>
                  </div>

                  {/* Card 2 Overlay (Enduro Progress) */}
                  <div className="absolute top-[40%] -right-4 sm:-right-6 bg-white/95 backdrop-blur-sm p-3.5 rounded-xl shadow-lg border border-slate-100 flex flex-col gap-1.5 w-[165px] text-left">
                    <span className="text-[9px] text-slate-400 font-black uppercase tracking-wider">Enduro Progress</span>
                    <div className="flex justify-between items-center text-[10px] font-black text-slate-800">
                      <span>3 of 4 completed</span>
                      <span className="text-blue-600">75%</span>
                    </div>
                    <div className="w-full bg-slate-100 h-1 rounded-full overflow-hidden">
                      <div className="bg-blue-600 h-full rounded-full" style={{ width: "75%" }} />
                    </div>
                  </div>

                  {/* Card 3 Overlay (Achievement Unlocked) */}
                  <div className="absolute bottom-5 -left-3 sm:-left-5 bg-white/95 backdrop-blur-sm p-3 rounded-xl shadow-lg border border-slate-100 flex items-center gap-3 max-w-[190px] text-left">
                    <div className="w-7.5 h-7.5 rounded-full bg-amber-50 flex items-center justify-center border border-amber-100 shrink-0">
                      <Trophy className="w-3.5 h-3.5 text-amber-500" />
                    </div>
                    <div>
                      <span className="text-[8px] text-slate-400 font-black uppercase tracking-wider block leading-none">Achievement Unlocked</span>
                      <span className="text-[11px] font-extrabold text-slate-800 leading-tight">Century Rider</span>
                    </div>
                  </div>
                </motion.div>
              </div>
            </div>
          </section>

          {/* Feature Icons Bar */}
          <section className="bg-white border-y border-slate-100 py-10">
            <div className="container mx-auto px-5 md:px-8 max-w-6xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {/* Group Rides */}
              <div className="flex items-start gap-4 text-left">
                <div className="p-3 bg-slate-50 rounded-xl shrink-0">
                  <Users className="w-5 h-5 text-slate-700" />
                </div>
                <div>
                  <h4 className="font-heading font-extrabold text-slate-900 text-xs uppercase tracking-wider mb-1">Group Rides</h4>
                  <p className="text-slate-500 text-xs font-body leading-relaxed">Connect, ride and build friendships.</p>
                </div>
              </div>

              {/* Endurance Challenges */}
              <div className="flex items-start gap-4 text-left sm:border-l sm:border-slate-100 sm:pl-8 lg:border-l lg:pl-8">
                <div className="p-3 bg-slate-50 rounded-xl shrink-0">
                  <Mountain className="w-5 h-5 text-slate-700" />
                </div>
                <div>
                  <h4 className="font-heading font-extrabold text-slate-900 text-xs uppercase tracking-wider mb-1">Endurance Challenges</h4>
                  <p className="text-slate-500 text-xs font-body leading-relaxed">Test yourself. Improve with every ride.</p>
                </div>
              </div>

              {/* Commute Challenges */}
              <div className="flex items-start gap-4 text-left lg:border-l lg:border-slate-100 lg:pl-8">
                <div className="p-3 bg-slate-50 rounded-xl shrink-0">
                  <Bike className="w-5 h-5 text-slate-700" />
                </div>
                <div>
                  <h4 className="font-heading font-extrabold text-slate-900 text-xs uppercase tracking-wider mb-1">Commute Challenges</h4>
                  <p className="text-slate-500 text-xs font-body leading-relaxed">Build daily habits. Make an impact.</p>
                </div>
              </div>

              {/* Rewards & Recognition */}
              <div className="flex items-start gap-4 text-left sm:border-l sm:border-slate-100 sm:pl-8 lg:border-l lg:pl-8">
                <div className="p-3 bg-slate-50 rounded-xl shrink-0">
                  <Award className="w-5 h-5 text-slate-700" />
                </div>
                <div>
                  <h4 className="font-heading font-extrabold text-slate-900 text-xs uppercase tracking-wider mb-1">Rewards & Recognition</h4>
                  <p className="text-slate-500 text-xs font-body leading-relaxed">Celebrate milestones that matter.</p>
                </div>
              </div>
            </div>
          </section>

          {/* Events list / Upcoming Experiences */}
          <section id="upcoming-experiences" className="container mx-auto px-5 md:px-8 py-16 max-w-6xl">
            {/* Upcoming Experiences Header */}
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-4 flex-1">
                <h2 className="font-heading text-xs md:text-sm font-bold uppercase tracking-widest text-slate-900 whitespace-nowrap">
                  Upcoming Experiences
                </h2>
                <div className="h-[1px] bg-slate-200 w-full hidden sm:block" />
              </div>
              <a 
                href="#upcoming-experiences" 
                className="text-slate-500 hover:text-slate-900 text-[10px] md:text-xs font-bold font-heading uppercase tracking-widest flex items-center gap-1 shrink-0 ml-4 transition-colors"
              >
                View all events <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>

            {loading ? (
              <div className="text-center py-12 text-slate-400 font-heading text-sm">
                Loading community events...
              </div>
            ) : events.length === 0 ? (
              <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl shadow-sm text-slate-400">
                <p className="font-medium text-slate-700 font-heading text-sm">No upcoming events at this moment.</p>
                <p className="text-xs mt-1">Check back later for updates!</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {events.map((event, idx) => {
                  const tag = getEventTag(event.name);
                  const isEnduro = tag.toLowerCase().includes("enduro");
                  const isCommute = tag.toLowerCase().includes("commute");
                  
                  const badgeStyles = isEnduro 
                    ? "bg-sky-500/10 text-sky-300 border-sky-400/20" 
                    : isCommute 
                    ? "bg-amber-500/10 text-amber-300 border-amber-400/20" 
                    : "bg-emerald-500/10 text-emerald-300 border-emerald-400/20";

                  const checklistItems = getEventChecklistItems(event);

                  return (
                    <motion.div
                      key={event.id || event.name}
                      initial={{ opacity: 0, y: 25 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: "-50px" }}
                      transition={{ duration: 0.5, delay: idx * 0.05 }}
                      onClick={() => handleOpenDetails(event)}
                      className="group relative rounded-2xl overflow-hidden shadow-md hover:shadow-xl transition-all duration-500 cursor-pointer h-[320px] border border-slate-100"
                    >
                      {/* Event Banner Image Background */}
                      <div className="absolute inset-0 z-0">
                        <EventImage 
                          src={event.banner_image} 
                          alt={event.name}
                          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                        />
                        {/* Dark Gradient Overlay */}
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
                      </div>

                      {/* Event Card Content Details */}
                      <div className="relative h-full flex flex-col justify-end p-8 text-left z-10">
                        {/* Event Tag */}
                        <span className={`inline-flex items-center px-2 py-0.5 border rounded-md text-[9px] font-heading font-black uppercase tracking-wider w-fit mb-3 ${badgeStyles}`}>
                          {tag}
                        </span>

                        {/* Title */}
                        <h3 className="font-heading text-lg md:text-xl font-bold text-white leading-tight mb-4 group-hover:text-slate-100 transition-colors">
                          {event.name}
                        </h3>

                        {/* Checklist Details */}
                        <div className="flex flex-col gap-2 mb-6">
                          {checklistItems.map((item, i) => (
                            <div key={i} className="flex items-center gap-2 text-slate-300 text-xs">
                              {item.icon}
                              <span>{item.text}</span>
                            </div>
                          ))}
                        </div>

                        {/* CTA Link */}
                        <div className="flex items-center gap-1.5 text-[10px] md:text-xs font-heading font-black uppercase tracking-widest text-white group-hover:text-primary transition-colors">
                          <span>Explore {isEnduro ? "Series" : isCommute ? "Challenge" : "Event"}</span>
                          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Bottom Community Banner */}
          <section className="container mx-auto px-5 md:px-8 pb-16 max-w-6xl">
            <div className="bg-slate-50 border border-slate-100 rounded-3xl overflow-hidden p-8 md:p-12 flex flex-col lg:flex-row items-center justify-between gap-8 text-left">
              {/* Text Area */}
              <div className="max-w-md">
                <h2 className="font-heading text-3xl md:text-4xl font-extrabold text-slate-900 tracking-tight leading-none mb-3">
                  More than miles.<br className="hidden sm:inline" /> It's belonging.
                </h2>
                <p className="text-slate-500 font-body text-xs md:text-sm leading-relaxed mb-6">
                  Real people. Real rides. Real stories. Real community.
                </p>
                <a 
                  href="#about"
                  className="inline-flex items-center gap-1 text-[10px] font-heading font-black uppercase tracking-widest text-slate-900 hover:text-primary transition-colors"
                >
                  Our Story <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Group Rides Image Area */}
              <div className="w-full lg:w-[480px] aspect-[16/10] shrink-0 rounded-2xl overflow-hidden shadow-md">
                <img 
                  src={groupCyclistsImage} 
                  alt="Group of cyclists on coastal highway" 
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </section>
        </div>
      )}
    </PageShell>
  );
};

export default Community;
