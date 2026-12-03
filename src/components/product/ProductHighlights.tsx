import type { LucideIcon } from "lucide-react";
import {
  BatteryCharging, CircleDot, Settings, Droplets, Gauge, Layers, Link2, Ruler, ShieldCheck, Sparkles, Sun, Weight, Wind, Disc,
} from "lucide-react";
import type { Highlight } from "@/lib/productDetail";

interface Props {
  headline: [string, string];
  lead: string;
  highlights: Highlight[];
}

/** Pro-Bikers logo blue (sampled from src/assets/logo.png): values, icons, underline and rule. */
const ACCENT = "#018cb3";

/** Icon for a highlight, chosen from its spec label (first match wins). */
const ICONS: [RegExp, LucideIcon][] = [
  [/(gears?|speed|chain)/i, Link2],
  [/(groupset|drivetrain|derailleur|crank|cassette)/i, Settings],
  [/brak/i, Disc],
  [/(wheel|tyre|tire|rim)/i, CircleDot],
  [/(certif|rotational|mips|protection|safety)/i, ShieldCheck],
  [/(vent|aero|airflow)/i, Wind],
  [/(lumen|output|beam|light)/i, Sun],
  [/(battery|charg|run ?time)/i, BatteryCharging],
  [/(pressure|psi|gauge)/i, Gauge],
  [/(capacity|volume|water)/i, Droplets],
  [/weight/i, Weight],
  [/(fit|size|sizes|torque|range)/i, Ruler],
  [/(frame|fork|material|shell|construction|fabric|compound|type|sole)/i, Layers],
];
const iconFor = (label: string): LucideIcon => ICONS.find(([re]) => re.test(label))?.[1] ?? Sparkles;

/**
 * "Why this product" card: a light, rounded panel with a two-line headline and an accent underline, a short lead from the product's own description (with an accent rule), and up to three
 * headline facts from its specifications, each with an icon tile. Renders nothing if there is nothing to say.
 */
const ProductHighlights = ({ headline, lead, highlights }: Props) => {
  if (highlights.length === 0 && !lead) return null;

  const cols = highlights.length === 1 ? "md:grid-cols-1" : highlights.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3";

  return (
    <section className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pt-6 pb-4 md:pt-10" aria-labelledby="pdp-highlights-title">
      <div className="relative overflow-hidden rounded-[28px] bg-[#0b0f14] px-6 py-9 sm:px-10 md:px-14 md:py-14 lg:-mx-5 lg:px-5 xl:-mx-6 xl:px-6 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.55)] ring-1 ring-white/10">
        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-14">
          <div className="min-w-0">
            <h2
              id="pdp-highlights-title"
              // Same type as the old "Designed for Performance" heading: bold caps, 30px mobile / 36px desktop.
              className="uppercase leading-[1.15] text-white text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-4xl"
            >
              {headline[0]}
              <br />
              <span style={{ color: ACCENT }}>{headline[1]}</span>
            </h2>
            <span aria-hidden="true" className="mt-6 block h-1 w-20 rounded-full" style={{ background: ACCENT }} />
          </div>
          {lead && (
            <p
              className="min-w-0 border-l-[3px] pl-5 text-[15px] leading-relaxed text-white/75 lg:justify-self-end lg:max-w-[560px]"
              style={{ borderColor: ACCENT }}
            >
              {lead}
            </p>
          )}
        </div>

        {highlights.length > 0 && (
          <ul className={`relative mt-10 md:mt-14 grid grid-cols-1 gap-4 md:gap-6 ${cols}`}>
            {highlights.map((h) => {
              const Icon = iconFor(h.label);
              return (
                <li
                  key={`${h.label}-${h.value}`}
                  className="flex min-w-0 items-center gap-4 sm:gap-5 rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-4 sm:p-5"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-12 w-12 sm:h-16 sm:w-16 flex-shrink-0 items-center justify-center rounded-xl bg-[#018cb3]/15 ring-1 ring-[#018cb3]/25"
                  >
                    <Icon className="h-6 w-6 sm:h-8 sm:w-8" style={{ color: ACCENT }} strokeWidth={1.8} />
                  </span>
                  <span aria-hidden="true" className="h-12 sm:h-14 w-px flex-shrink-0 bg-white/15" />
                  <span className="min-w-0">
                    {/* Same type as the old promo cards: 18px bold caps title, 14px soft description. */}
                    <span
                      className="block font-display text-lg uppercase leading-snug break-words"
                      // tracking-wider, inline because .font-display sets its own letter-spacing
                      style={{ color: ACCENT, letterSpacing: "0.05em" }}
                    >
                      {h.value}
                    </span>
                    <span className="mt-1 block text-sm text-white/60">{h.label}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

export default ProductHighlights;
