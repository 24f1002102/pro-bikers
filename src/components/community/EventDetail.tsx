import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, ChevronLeft } from "lucide-react";
import type { CommunityEvent } from "@/lib/supabase";
import { getEventTag } from "@/hooks/useCommunityEvents";
import { useReducedMotion } from "@/lib/motion";
import { getEventStats } from "./eventHelpers";

type DetailTab = "description" | "faqs" | "register" | "rules";

const TABS: { id: DetailTab; label: string }[] = [
  { id: "description", label: "Description" },
  { id: "faqs", label: "FAQs" },
  { id: "register", label: "Register" },
  { id: "rules", label: "Rules" },
];

interface EventDetailProps {
  event: CommunityEvent;
  onBack: () => void;
}

/** Event detail view (banner, stats, description/FAQs/register/rules tabs, register CTA). */
const EventDetail = ({ event, onBack }: EventDetailProps) => {
  const [activeTab, setActiveTab] = useState<DetailTab>("description");
  const tabsRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const eventStats = getEventStats(event);

  return (
    <div className="bg-[#f8fafc] min-h-screen">
      {/* Header Banner */}
      <div className="w-full h-[28vh] md:h-[35vh] relative overflow-hidden">
        <img src={event.banner_image} alt={event.name} className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-black/25" />
      </div>

      <div className="container mx-auto px-5 md:px-8 max-w-5xl py-10">
        {/* Back Button and Title */}
        <div className="flex flex-col items-start mb-6 text-left">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1 text-xs font-heading font-bold text-slate-500 hover:text-slate-900 uppercase tracking-widest transition-colors cursor-pointer mb-5"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Back to Events
          </button>

          <span className="inline-flex items-center px-2.5 py-0.5 border border-slate-300 text-slate-600 rounded-md text-[10px] font-heading font-black uppercase tracking-wider mb-4">
            {getEventTag(event.name)}
          </span>

          <h1 className="font-heading text-3xl md:text-4xl font-extrabold text-slate-900 uppercase tracking-wide leading-tight">
            {event.name}
          </h1>
        </div>

        {/* Description and Key Stats Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 items-start mb-12 text-left">
          <div className="lg:col-span-2 text-slate-600 font-body text-sm md:text-[15px] leading-relaxed whitespace-pre-wrap">
            {event.description
              ? event.description.split("\n\n")[0]
              : "Welcome to the community event! Stay active, challenge yourself, and join group rides."}
          </div>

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

        {/* Tabs */}
        <div ref={tabsRef} className="border-b border-slate-200 mb-6 text-left scroll-mt-28">
          <div role="tablist" aria-label="Event information" className="flex gap-6 overflow-x-auto pb-px">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`event-tab-${tab.id}`}
                  aria-selected={isActive}
                  aria-controls="event-tabpanel"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative pb-3 text-xs font-heading font-bold uppercase tracking-widest transition-colors cursor-pointer whitespace-nowrap ${
                    isActive ? "text-slate-900 font-extrabold" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {tab.label}
                  {isActive && (
                    <motion.span
                      layoutId="event-tab-underline"
                      aria-hidden="true"
                      className="absolute left-0 right-0 -bottom-px h-0.5 bg-slate-900"
                      transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 40 }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab content */}
        <div
          id="event-tabpanel"
          role="tabpanel"
          aria-labelledby={`event-tab-${activeTab}`}
          className="bg-white border border-slate-200/80 shadow-[0_12px_32px_-12px_rgba(0,0,0,0.05)] rounded-2xl p-6 md:p-10 min-h-[250px] relative overflow-hidden mb-12 text-left"
        >
          <div className="text-slate-700 text-sm md:text-[15px] font-body whitespace-pre-wrap leading-relaxed">
            {activeTab === "description" && event.description}
            {activeTab === "faqs" && event.faqs}
            {activeTab === "register" && event.register_details}
            {activeTab === "rules" && event.rules}
          </div>
        </div>

        {/* Register CTA Banner */}
        <div className="relative rounded-3xl overflow-hidden p-8 md:p-12 my-10 text-white bg-[#0f172a] shadow-lg flex flex-col items-start text-left">
          <div className="absolute inset-0 bg-slate-950/80 z-10" />
          <img
            src="https://images.unsplash.com/photo-1578269174936-2709b5a19aea?q=80&w=1200&auto=format&fit=crop"
            alt=""
            loading="lazy"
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
              type="button"
              onClick={() => {
                setActiveTab("register");
                tabsRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
              }}
              className="px-6 py-3 bg-white text-slate-900 font-heading font-bold text-xs rounded-full shadow-md hover:bg-slate-50 transition-all flex items-center gap-1.5 uppercase tracking-wider cursor-pointer"
            >
              Register Now <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="px-6 py-3 bg-transparent text-white border border-white/30 font-heading font-bold text-xs rounded-full hover:bg-white/10 transition-all uppercase tracking-wider cursor-pointer"
            >
              Share Event
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EventDetail;
