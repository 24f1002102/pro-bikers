import { STORY } from "./aboutStory.config";

/** Mechanical year counter. GSAP writes each strip's translateY (in em) from `odometerPositions`. */
export function Odometer() {
  return (
    <div
      data-odometer
      aria-hidden="true"
      className="pointer-events-none absolute right-4 top-4 z-40 flex items-end gap-3 rounded-xl border border-white/10 bg-[#0B1220]/70 px-3 py-2 backdrop-blur-sm lg:bottom-[64px] lg:left-[clamp(24px,6vw,96px)] lg:right-auto lg:top-auto lg:px-4 lg:py-3"
    >
      <span className="hidden font-mono text-[10px] uppercase tracking-[0.2em] text-[#C9D3DF]/70 lg:block">Year</span>
      <span className="flex font-display text-[28px] leading-none text-white lg:text-[44px]">
        {[1, 9, 7, 5].map((d, i) => (
          <span key={i} className="relative h-[1em] w-[0.64em] overflow-hidden text-center">
            <span data-odo-strip className="absolute inset-x-0 top-0 flex flex-col" style={{ transform: `translate3d(0, ${-d}em, 0)` }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n, j) => (
                <span key={j} className="block h-[1em] leading-none">
                  {n}
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </div>
  );
}

/** Thin bottom rail: overall progress line + the story years, which light up as the odometer passes them. */
export function ProgressRail() {
  return (
    // Right padding keeps the last year clear of the site-wide floating WhatsApp button (fixed bottom-right).
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-40 pb-5 pl-6 pr-[84px] lg:pb-6 lg:pl-[clamp(24px,6vw,96px)] lg:pr-[max(clamp(24px,6vw,96px),96px)]">
      <div className="relative h-px bg-white/15">
        <div data-rail-fill className="absolute inset-0 origin-left scale-x-0 bg-[#19A7DB]" />
      </div>
      <ol className="mt-3 flex justify-between">
        {STORY.railYears.map((y) => (
          <li
            key={y}
            data-rail-year
            className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.15em] text-white/35 transition-colors duration-300 lg:text-[11px] [&.is-lit]:text-[#5CC8F0]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {y}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Static film grain across the whole stage: the illustration "paper" texture. Never animated. */
export function Grain() {
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .6 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>";
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[35] opacity-[0.07]"
      style={{ backgroundImage: `url("data:image/svg+xml;utf8,${svg}")` }}
    />
  );
}
