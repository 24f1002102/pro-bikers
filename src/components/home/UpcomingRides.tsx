import { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Flag, MapPin } from "lucide-react";
import { useCommunityEvents, getEventTag } from "@/hooks/useCommunityEvents";
import ArrowCta from "@/components/motion/ArrowCta";
import { gsap, useGsap, revealOnScroll, EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

const MAX = 4;
const pad = (n: number) => String(n).padStart(2, "0");
const LG_COLS: Record<number, string> = { 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3", 4: "lg:grid-cols-4" };

const UpcomingRides = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const { events, loading } = useCommunityEvents();
  const rides = events.slice(0, MAX);

  useGsap(
    sectionRef,
    ({ reduced }) => {
      if (loading || rides.length === 0) return;
      revealOnScroll("[data-ride-head]", { trigger: "[data-ride-head]", reduced, y: 24 });
      revealOnScroll("[data-ride-card]", { trigger: "[data-ride-rail]", reduced, y: 60, stagger: 0.1 });
      if (!reduced) {
        gsap.from("[data-ride-line]", {
          scaleX: 0,
          transformOrigin: "0% 50%",
          duration: 1.6,
          ease: EASE.inOut,
          scrollTrigger: { trigger: "[data-ride-rail]", start: "top 80%", once: true },
        });
      }
    },
    [loading, rides.length],
  );

  if (!loading && rides.length === 0) return null;

  return (
    <section ref={sectionRef} aria-labelledby="upcoming-rides-title" className="relative overflow-hidden bg-slate-950 py-16 text-white md:py-24">
      <div
        className="pointer-events-none absolute -right-40 -top-40 h-[28rem] w-[28rem] rounded-full bg-primary/10 blur-3xl"
        aria-hidden="true"
      />
      <div className="container relative mx-auto px-4 md:px-6">
        <div data-ride-head className="mb-10 flex flex-col gap-6 md:mb-14 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              <span className="h-px w-8 bg-primary" aria-hidden="true" />
              Community calendar
            </p>
            <h2 id="upcoming-rides-title" className="font-display text-[clamp(1.75rem,10vw,2.25rem)] font-black uppercase leading-[1.02] tracking-tight md:text-5xl">
              Upcoming <span className="text-primary">rides.</span>
            </h2>
            <p className="mt-4 font-body text-base leading-relaxed text-slate-400 md:text-lg">
              Series, challenges and group rides rolling out with the ProBikers community.
            </p>
          </div>
          <ArrowCta variant="outline-light" to="/community" className="self-start md:self-auto">
            All events
          </ArrowCta>
        </div>

        <div className="relative">
          {/* Route dot-line between tickets (desktop) */}
          <div
            data-ride-line
            className="pointer-events-none absolute inset-x-0 top-[3.25rem] hidden h-px bg-[repeating-linear-gradient(90deg,rgb(255_255_255/0.45)_0_4px,transparent_4px_12px)] lg:block"
            aria-hidden="true"
          />
          <ul
            data-ride-rail
            aria-busy={loading}
            className={cn(
              "-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 pt-2 [scrollbar-width:none] md:-mx-6 md:px-6 lg:mx-0 lg:grid lg:gap-6 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden",
              LG_COLS[Math.max(1, rides.length)] ?? "lg:grid-cols-4",
            )}
          >
            {loading
              ? Array.from({ length: 3 }).map((_, i) => (
                  <li key={i} className="h-80 w-[82%] shrink-0 animate-pulse rounded-3xl bg-white/5 sm:w-[48%] lg:w-auto" aria-hidden="true" />
                ))
              : rides.map((event, i) => (
                  <li
                    key={event.id ?? event.name}
                    data-ride-card
                    className="w-[82%] shrink-0 snap-start sm:w-[48%] md:w-[42%] lg:w-auto"
                  >
                    <article className="group relative flex h-full flex-col rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.08] to-white/[0.02] p-6 transition-[transform,border-color] duration-500 hover:-translate-y-1.5 hover:border-primary/50 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                      <div className="flex items-center justify-between gap-3">
                        <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-primary text-slate-950" aria-hidden="true">
                          <Flag className="h-4 w-4" />
                        </span>
                        <span className="rounded-full border border-white/15 px-3 py-1 font-heading text-[10px] font-bold uppercase tracking-[0.16em] text-slate-300">
                          {getEventTag(event.name)}
                        </span>
                      </div>

                      <p className="mt-6 font-heading text-xs font-bold uppercase tracking-[0.24em] text-slate-500">Event</p>
                      <p className="font-display text-6xl font-black leading-none tracking-tight text-white/90" aria-hidden="true">
                        {pad(i + 1)}
                      </p>

                      <h3 className="mt-5 line-clamp-2 font-heading text-xl font-black uppercase leading-tight tracking-tight">{event.name}</h3>

                      {/* Ticket perforation */}
                      <div className="relative -mx-6 my-6 border-t border-dashed border-white/15" aria-hidden="true">
                        <span className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-slate-950" />
                        <span className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-slate-950" />
                      </div>

                      <dl className="space-y-2.5 text-sm text-slate-300">
                        <div className="flex items-center gap-2.5">
                          <dt className="sr-only">Dates</dt>
                          <CalendarDays className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          <dd>{event.date_range || "Dates announced soon"}</dd>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <dt className="sr-only">Location</dt>
                          <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                          <dd>{event.location || "Probikers, OMR"}</dd>
                        </div>
                        {event.event_count ? (
                          <div className="flex items-center gap-2.5">
                            <dt className="sr-only">Number of events</dt>
                            <Flag className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                            <dd>
                              {/^\d+$/.test(event.event_count.trim())
                                ? `${event.event_count.trim()} ${event.event_count.trim() === "1" ? "event" : "events"}`
                                : event.event_count}
                            </dd>
                          </div>
                        ) : null}
                      </dl>

                      <Link
                        to="/community"
                        aria-label={`View ride: ${event.name}`}
                        className="mt-auto inline-flex items-center gap-2 self-start rounded-sm pt-7 font-heading text-xs font-bold uppercase tracking-[0.14em] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                      >
                        <span className="border-b-2 border-primary pb-0.5">View ride</span>
                        <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
                      </Link>
                    </article>
                  </li>
                ))}
          </ul>
        </div>
      </div>
    </section>
  );
};

export default UpcomingRides;
