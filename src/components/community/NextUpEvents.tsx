import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, MapPin, CalendarDays } from "lucide-react";
import { EASE, revealOnScroll, useGsap, useReducedMotion } from "@/lib/motion";
import { getEventTag } from "@/hooks/useCommunityEvents";
import type { CommunityEvent } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import EventImage from "./EventImage";
import SectionIntro from "./SectionIntro";
import { getEventChecklistItems } from "./eventHelpers";
import { EVENTS_ANCHOR } from "./constants";

interface NextUpEventsProps {
  events: CommunityEvent[];
  loading: boolean;
  /** Set when the `community_events` fetch itself failed (as opposed to it simply returning zero rows). */
  error?: string | null;
  onOpenEvent: (event: CommunityEvent) => void;
}

const NextUpEvents = ({ events, loading, error, onOpenEvent }: NextUpEventsProps) => {
  const ref = useRef<HTMLElement>(null);
  const [preview, setPreview] = useState(0);
  const reduced = useReducedMotion();
  const previewEvent = events[preview] ?? events[0];

  useGsap(
    ref,
    ({ reduced: r, scope }) => {
      const rows = scope.querySelectorAll("[data-event-row]");
      if (rows.length) revealOnScroll(rows, { trigger: scope.querySelector("[data-event-list]") ?? scope, reduced: r, y: 30 });
    },
    [loading, events.length],
  );

  return (
    <section ref={ref} id={EVENTS_ANCHOR} aria-labelledby="events-title" className="scroll-mt-20 bg-white py-20 md:py-28 lg:scroll-mt-24">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <SectionIntro id="events-title" index="07" eyebrow="Upcoming experiences" lines={["Next up", "on the road."]}>
          Every event starts with the same thing: a group of riders at the start line. Pick one to see the details, rules and how to register.
        </SectionIntro>

        <div className="mt-14">
          {loading ? (
            <p className="py-12 text-center font-heading text-sm text-slate-500" aria-live="polite">
              Loading community events...
            </p>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 py-16 text-center shadow-sm" role="alert">
              <p className="font-heading text-sm font-medium text-red-700">{error}</p>
            </div>
          ) : events.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center shadow-sm">
              <p className="font-heading text-sm font-medium text-slate-700">No upcoming events at this moment.</p>
              <p className="mt-1 text-xs text-slate-500">Check back later for updates!</p>
            </div>
          ) : (
            <div className="grid gap-10 lg:grid-cols-12">
              <ol data-event-list className="border-t border-slate-200 lg:col-span-8">
                {events.map((event, idx) => {
                  const tag = getEventTag(event.name);
                  const checklist = getEventChecklistItems(event);
                  const active = idx === preview;
                  return (
                    <li key={event.id || event.name} data-event-row className="border-b border-slate-200">
                      <button
                        type="button"
                        onClick={() => onOpenEvent(event)}
                        onMouseEnter={() => setPreview(idx)}
                        onFocus={() => setPreview(idx)}
                        className="group grid w-full grid-cols-[auto_1fr_auto] items-start gap-4 py-7 text-left md:gap-8 md:py-9"
                      >
                        <span
                          className={cn(
                            "font-heading text-sm font-extrabold tabular-nums transition-colors md:text-base",
                            active ? "text-slate-950" : "text-slate-400",
                          )}
                        >
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0">
                          <span className="mb-3 inline-flex rounded-full border border-slate-300 px-2.5 py-0.5 font-heading text-[10px] font-black uppercase tracking-wider text-slate-600">
                            {tag}
                          </span>
                          <span className="block font-heading text-xl font-extrabold uppercase leading-tight text-slate-950 transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:group-hover:translate-x-2 md:text-3xl">
                            {event.name}
                          </span>
                          <span className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-body text-xs text-slate-600 md:text-sm">
                            {event.date_range && (
                              <span className="inline-flex items-center gap-1.5">
                                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> {event.date_range}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {event.location || "Probikers, OMR"}
                            </span>
                          </span>
                          <span className="mt-4 flex flex-wrap gap-2">
                            {checklist.map((item) => (
                              <span key={item.text} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-body text-xs text-slate-700">
                                {item.icon}
                                {item.text}
                              </span>
                            ))}
                          </span>
                          {/* mobile / tablet thumbnail */}
                          <span className="mt-5 block overflow-hidden rounded-2xl lg:hidden">
                            <EventImage src={event.banner_image} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover" />
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className="mt-1 flex h-10 w-10 items-center justify-center rounded-full border border-slate-300 text-slate-900 transition-colors group-hover:border-slate-950 group-hover:bg-slate-950 group-hover:text-white md:h-12 md:w-12"
                        >
                          <ArrowRight className="h-4 w-4 -rotate-45 transition-transform duration-300 group-hover:rotate-0" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>

              {/* Desktop preview of hovered / focused row */}
              <div className="hidden lg:col-span-4 lg:block" aria-hidden="true">
                <div className="sticky top-32 aspect-[3/4] overflow-hidden rounded-[1.75rem] bg-slate-900">
                  <AnimatePresence initial={false}>
                    {previewEvent && (
                      <motion.div
                        key={previewEvent.id || previewEvent.name}
                        className="absolute inset-0"
                        initial={{ opacity: 0, scale: reduced ? 1 : 1.06 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: reduced ? 0.2 : 0.7, ease: EASE.css }}
                      >
                        <EventImage src={previewEvent.banner_image} alt="" loading="lazy" className="h-full w-full object-cover" />
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-transparent" />
                        <p className="absolute bottom-6 left-6 right-6 font-heading text-sm font-extrabold uppercase tracking-wider text-white">
                          {getEventTag(previewEvent.name)}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default NextUpEvents;
