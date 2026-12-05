import { useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpRight, Award, Bike, Check, Mountain, Users, type LucideIcon } from "lucide-react";
import ArrowCta from "@/components/motion/ArrowCta";
import { EASE, useReducedMotion } from "@/lib/motion";
import { getEventTag } from "@/hooks/useCommunityEvents";
import type { CommunityEvent } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import groupRide from "@/assets/community/freedom-group-ride.jpg";
import coastal from "@/assets/community/aero-tt-rider.jpg";
import commute from "@/assets/cool-bicycle-outdoors.jpg.jpeg";
import rewards from "@/assets/community-ride.jpg";
import SectionIntro from "./SectionIntro";
import { WHATSAPP_URL, formatKeyForTag, scrollToEvents, type RideFormatKey } from "./constants";

interface Format {
  key: RideFormatKey;
  name: string;
  icon: LucideIcon;
  line: string;
  image: string;
  alt: string;
  description: string;
  expect: string[];
}

const FORMATS: Format[] = [
  {
    key: "group",
    name: "Group Rides",
    icon: Users,
    line: "Connect, ride and build friendships.",
    image: groupRide,
    alt: "Riders cycling together on a group ride",
    description: "The heart of the club. Ride out together from the store, at a pace where nobody gets left behind and everyone gets home with a few new riding friends.",
    expect: ["Starts at Probikers, OMR", "Helmets mandatory, lights on", "Open to every level"],
  },
  {
    key: "endurance",
    name: "Endurance Challenges",
    icon: Mountain,
    line: "Test yourself. Improve with every ride.",
    image: coastal,
    alt: "A cyclist riding a long coastal road",
    description: "The CC Enduro Series, run with Chennai Cyclists and powered by Probikers: a season of long, scenic and demanding rides for riders who want a goal on the calendar.",
    expect: ["Series of curated events", "Start point: Probikers, OMR", "Unique finisher medal"],
  },
  {
    key: "commute",
    name: "Commute Challenges",
    icon: Bike,
    line: "Build daily habits. Make an impact.",
    image: commute,
    alt: "A cyclist with a bicycle outdoors in the city",
    description: "Turn the ride to work or college into training. Log every commute and watch the streak grow — good for your legs, good for the city.",
    expect: ["Minimum 5 km per commute", "Logged via the Strava club", "Work and study commutes count"],
  },
  {
    key: "rewards",
    name: "Rewards & Recognition",
    icon: Award,
    line: "Celebrate milestones that matter.",
    image: rewards,
    alt: "Club riders celebrating after a ride",
    description: "Finishing matters. Enduro Series finishers earn a special, unique medal, and commute challengers are rewarded for the habit they've built.",
    expect: ["Enduro Series finisher medals", "Commute challenge rewards", "Milestones shared with the club"],
  },
];

interface RideFormatsProps {
  events: CommunityEvent[];
  loading: boolean;
  onOpenEvent: (event: CommunityEvent) => void;
}

const RideFormats = ({ events, loading, onOpenEvent }: RideFormatsProps) => {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduced = useReducedMotion();
  const format = FORMATS[active];

  const matching = events.filter((e) => {
    const k = formatKeyForTag(getEventTag(e.name));
    return format.key === "rewards" ? k !== "group" : k === format.key;
  });

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = FORMATS.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = i === last ? 0 : i + 1;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = i === 0 ? last : i - 1;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <section aria-labelledby="formats-title" className="bg-white py-20 md:py-28">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <SectionIntro id="formats-title" index="04" eyebrow="Ride formats" lines={["Find your", "kind of ride."]}>
          Four ways to ride with the club. Choose one to see what to expect and what's coming up.
        </SectionIntro>

        <div role="tablist" aria-label="Ride formats" className="mt-12 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          {FORMATS.map((f, i) => {
            const selected = i === active;
            return (
              <button
                key={f.key}
                ref={(el) => (tabRefs.current[i] = el)}
                type="button"
                role="tab"
                id={`format-tab-${f.key}`}
                aria-selected={selected}
                aria-controls="format-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(i)}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={cn(
                  "flex flex-col items-start gap-3 rounded-2xl border p-4 text-left transition-colors md:p-5",
                  selected ? "border-slate-950 bg-slate-950 text-white" : "border-slate-200 bg-white text-slate-900 hover:border-slate-400",
                )}
              >
                <f.icon className={cn("h-5 w-5", selected ? "text-primary" : "text-slate-700")} aria-hidden="true" />
                <span className="font-heading text-xs font-extrabold uppercase leading-tight tracking-wider md:text-sm">{f.name}</span>
                <span className={cn("hidden font-body text-xs leading-snug sm:block", selected ? "text-slate-300" : "text-slate-600")}>{f.line}</span>
              </button>
            );
          })}
        </div>

        <div id="format-panel" role="tabpanel" aria-labelledby={`format-tab-${format.key}`} className="mt-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={format.key}
              initial={{ opacity: 0, y: reduced ? 0 : 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0.2 : 0.5, ease: EASE.css }}
              className="grid gap-8 overflow-hidden rounded-[2rem] bg-slate-50 p-4 md:p-6 lg:grid-cols-2 lg:gap-12"
            >
              <div className="overflow-hidden rounded-[1.5rem] bg-slate-200">
                <motion.img
                  src={format.image}
                  alt={format.alt}
                  loading="lazy"
                  decoding="async"
                  initial={{ scale: reduced ? 1 : 1.08 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 1, ease: EASE.css }}
                  className="aspect-[4/3] h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-col p-2 pb-4 md:p-4">
                <h3 className="font-heading text-2xl font-extrabold uppercase leading-tight text-slate-950 md:text-3xl">{format.name}</h3>
                <p className="mt-4 font-body text-sm leading-relaxed text-slate-600 md:text-base">{format.description}</p>

                <h4 className="mt-8 font-heading text-[11px] font-bold uppercase tracking-[0.25em] text-slate-500">What to expect</h4>
                <ul className="mt-3 space-y-2">
                  {format.expect.map((x) => (
                    <li key={x} className="flex items-center gap-3 font-body text-sm text-slate-800">
                      <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      {x}
                    </li>
                  ))}
                </ul>

                <h4 className="mt-8 font-heading text-[11px] font-bold uppercase tracking-[0.25em] text-slate-500">On the calendar</h4>
                <div className="mt-3">
                  {loading ? (
                    <p className="font-body text-sm text-slate-500">Loading events…</p>
                  ) : matching.length === 0 ? (
                    <p className="font-body text-sm text-slate-600">
                      Nothing scheduled in this format right now — ask us on WhatsApp what's next.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-200 border-y border-slate-200">
                      {matching.map((e) => (
                        <li key={e.id || e.name}>
                          <button
                            type="button"
                            onClick={() => onOpenEvent(e)}
                            className="group flex w-full items-center justify-between gap-4 py-3 text-left"
                          >
                            <span className="font-heading text-sm font-bold text-slate-900 group-hover:underline">{e.name}</span>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="mt-auto flex flex-wrap gap-3 pt-8">
                  <ArrowCta variant="dark" onClick={scrollToEvents}>
                    All events
                  </ArrowCta>
                  <ArrowCta variant="outline-dark" href={WHATSAPP_URL} external aria-label="Ask about rides on WhatsApp (opens in a new tab)">
                    Ask on WhatsApp
                  </ArrowCta>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};

export default RideFormats;
