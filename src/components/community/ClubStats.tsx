import type { RefObject } from "react";
import { useCountOnView } from "@/lib/motion";
import { FOUNDED_YEAR } from "./constants";

interface StatProps {
  end: number;
  suffix?: string;
  label: string;
  note: string;
  grouped?: boolean;
}

const Stat = ({ end, suffix = "", label, note, grouped = false }: StatProps) => {
  const { ref, value } = useCountOnView(end);
  const display = grouped ? value.toLocaleString("en-IN") : String(value);
  return (
    <div className="border-t border-slate-900/15 pt-6">
      <p className="font-heading text-[clamp(2.75rem,4.2vw,4rem)] font-extrabold leading-none tracking-tight text-slate-950 tabular-nums">
        <span ref={ref as RefObject<HTMLSpanElement>} aria-hidden="true">
          {display}
          {suffix && <span className="text-primary">{suffix}</span>}
        </span>
        <span className="sr-only">
          {grouped ? end.toLocaleString("en-IN") : end}
          {suffix}
        </span>
      </p>
      <h3 className="mt-4 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">{label}</h3>
      <p className="mt-1 font-body text-sm text-slate-600">{note}</p>
    </div>
  );
};

interface ClubStatsProps {
  eventCount: number;
  loading: boolean;
}

/** Big-number band using only figures the site already states, plus live event count. */
const ClubStats = ({ eventCount, loading }: ClubStatsProps) => {
  const years = new Date().getFullYear() - FOUNDED_YEAR;
  return (
    <section aria-labelledby="stats-title" className="bg-slate-50 py-20 md:py-24">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <h2 id="stats-title" className="mb-12 font-heading text-[11px] font-bold uppercase tracking-[0.28em] text-slate-500">
          <span className="mr-3 text-slate-900">03</span>The club in numbers
        </h2>
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          <Stat end={years} label="Years of riding" note={`Since Balaji Cycles opened in ${FOUNDED_YEAR}`} />
          <Stat end={50000} suffix="+" grouped label="Happy cyclists" note="Riders who've rolled out of our doors" />
          <Stat end={2010} label="TCC co-founded" note="The year we co-founded the Tamil Nadu Cycling Club" />
          {loading ? (
            <div className="border-t border-slate-900/15 pt-6" aria-live="polite">
              <p className="font-heading text-[clamp(2.75rem,4.2vw,4rem)] font-extrabold leading-none text-slate-300">—</p>
              <h3 className="mt-4 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">Experiences live</h3>
              <p className="mt-1 font-body text-sm text-slate-600">Loading the calendar…</p>
            </div>
          ) : eventCount > 0 ? (
            <Stat end={eventCount} label="Experiences live" note="Events open on the club calendar right now" />
          ) : (
            // A bare "0" read as broken; with nothing scheduled, say so honestly and point to what to do next.
            <div className="border-t border-slate-900/15 pt-6">
              <p className="font-heading text-[clamp(2.75rem,4.2vw,4rem)] font-extrabold leading-none tracking-tight text-slate-950">
                Soon<span className="text-primary">.</span>
              </p>
              <h3 className="mt-4 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-slate-950">Experiences live</h3>
              <p className="mt-1 font-body text-sm text-slate-600">New rides are being planned — ask us on WhatsApp what's next</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

export default ClubStats;
