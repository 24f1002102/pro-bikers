import { useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Compass, HardHat, Heart, Repeat, Users, Handshake, type LucideIcon } from "lucide-react";
import { EASE, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import SectionIntro from "./SectionIntro";

interface Value {
  key: string;
  name: string;
  icon: LucideIcon;
  line: string;
  body: string;
  points: string[];
}

const VALUES: Value[] = [
  {
    key: "safety",
    name: "Safety",
    icon: HardHat,
    line: "Helmet on. Lights on. Every ride.",
    body: "Nobody rolls out of Probikers without a certified helmet — it's mandatory on every club ride and event. A bike in good working order is part of the kit, not an afterthought.",
    points: ["Helmets mandatory on every ride", "Front and rear lights fitted", "Bikes checked before the start"],
  },
  {
    key: "respect",
    name: "Respect",
    icon: Handshake,
    line: "We share the road — and we act like it.",
    body: "Club riders follow traffic rules, give other road users room, and never draft behind vehicles. We leave every route the way we found it: no litter, no shortcuts.",
    points: ["Follow every traffic regulation", "No drafting behind vehicles", "Leave no trace on the route"],
  },
  {
    key: "community",
    name: "Community",
    icon: Users,
    line: "One start line: Probikers, OMR.",
    body: "First group ride or fiftieth enduro — everyone meets at the same store on OMR. The club grew out of a shop that has been fixing Chennai's bikes since 1975, and that's still the spirit: show up, ride together, look out for each other.",
    points: ["Rides start from Probikers, OMR", "Open to every level of rider", "Built with the Tamil Nadu Cycling Club"],
  },
  {
    key: "exploration",
    name: "Exploration",
    icon: Compass,
    line: "Ride somewhere you haven't been.",
    body: "Our routes push out beyond the city — scenic, sometimes tough, always worth it. The Enduro Series takes riders from OMR to places like Nadavavi Well and back.",
    points: ["Scenic and challenging routes", "Enduro Series route adventures", "New roads every season"],
  },
  {
    key: "consistency",
    name: "Consistency",
    icon: Repeat,
    line: "Habits beat heroics.",
    body: "The commute challenge rewards showing up: a minimum of 5 km per commute, logged through the club's Strava. Small rides, ridden often, add up to real fitness — and fewer cars on Chennai's roads.",
    points: ["5 km minimum per commute", "Logged via the Strava club", "Daily habits, real impact"],
  },
  {
    key: "passion",
    name: "Passion",
    icon: Heart,
    line: "Five decades and we still love the smell of chain lube.",
    body: "From truing a wheel by hand to fitting a rider's first road bike, the people behind ProBikers ride because they love it. That's the energy we bring to every club ride.",
    points: ["Workshop experts who ride", "Finisher medals worth earning", "A club that celebrates milestones"],
  },
];

const ClubValues = () => {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduced = useReducedMotion();
  const value = VALUES[active];

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = VALUES.length - 1;
    let next: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = i === last ? 0 : i + 1;
    if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = i === 0 ? last : i - 1;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = last;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <section aria-labelledby="values-title" className="bg-white py-20 md:py-28">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <SectionIntro id="values-title" index="02" eyebrow="What we ride for" lines={["Six values.", "One club."]}>
          These aren't slogans on a wall. They're how a ProBikers ride actually works — pick one to see what it means on the road.
        </SectionIntro>

        <div className="mt-14 grid gap-8 lg:mt-20 lg:grid-cols-12 lg:gap-12">
          <div
            role="tablist"
            aria-label="Club values"
            aria-orientation="vertical"
            className="flex gap-2 overflow-x-auto pb-2 lg:col-span-5 lg:flex-col lg:gap-0 lg:overflow-visible lg:pb-0 [scrollbar-width:none]"
          >
            {VALUES.map((v, i) => {
              const selected = i === active;
              return (
                <button
                  key={v.key}
                  ref={(el) => (tabRefs.current[i] = el)}
                  type="button"
                  role="tab"
                  id={`value-tab-${v.key}`}
                  aria-selected={selected}
                  aria-controls="value-panel"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(i)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={cn(
                    "group relative flex shrink-0 items-center gap-4 rounded-full border px-5 py-3 text-left transition-colors lg:rounded-none lg:border-0 lg:border-b lg:px-0 lg:py-5",
                    selected
                      ? "border-slate-950 bg-slate-950 text-white lg:border-slate-200 lg:bg-transparent lg:text-slate-950"
                      : "border-slate-200 text-slate-500 hover:text-slate-900 lg:border-slate-200",
                  )}
                >
                  <span className="hidden w-8 font-heading text-xs font-bold text-slate-400 lg:inline">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="font-heading text-sm font-extrabold uppercase tracking-[0.12em] lg:text-[clamp(1.5rem,2.6vw,2.5rem)] lg:tracking-tight">
                    {v.name}
                  </span>
                  {selected && (
                    <motion.span
                      layoutId="value-indicator"
                      aria-hidden="true"
                      className="absolute bottom-[-1px] left-0 hidden h-0.5 w-full origin-left bg-primary lg:block"
                      transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 38 }}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div
            id="value-panel"
            role="tabpanel"
            aria-labelledby={`value-tab-${value.key}`}
            tabIndex={0}
            className="relative min-h-[22rem] overflow-hidden rounded-[2rem] bg-slate-950 p-8 text-white md:p-12 lg:col-span-7"
          >
            {/* decorative chainring */}
            <svg
              aria-hidden="true"
              viewBox="0 0 200 200"
              className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 text-white/[0.06] md:h-80 md:w-80"
            >
              <circle cx="100" cy="100" r="80" fill="none" stroke="currentColor" strokeWidth="14" strokeDasharray="10 8" />
              <circle cx="100" cy="100" r="46" fill="none" stroke="currentColor" strokeWidth="6" />
              <circle cx="100" cy="100" r="10" fill="currentColor" />
            </svg>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={value.key}
                initial={{ opacity: 0, y: reduced ? 0 : 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: reduced ? 0 : -16 }}
                transition={{ duration: reduced ? 0.2 : 0.45, ease: EASE.css }}
                className="relative"
              >
                <value.icon className="mb-8 h-10 w-10 text-primary" aria-hidden="true" strokeWidth={1.5} />
                <h3 className="font-heading text-2xl font-extrabold leading-tight md:text-4xl">{value.line}</h3>
                <p className="mt-5 max-w-xl font-body text-sm leading-relaxed text-slate-300 md:text-base">{value.body}</p>
                <ul className="mt-8 grid gap-3 sm:grid-cols-3">
                  {value.points.map((p) => (
                    <li
                      key={p}
                      className="rounded-xl border border-white/10 px-4 py-3 font-heading text-xs font-bold uppercase leading-snug tracking-wider text-slate-200"
                    >
                      {p}
                    </li>
                  ))}
                </ul>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ClubValues;
