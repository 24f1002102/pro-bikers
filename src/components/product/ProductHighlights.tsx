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

/** Accent blue of the highlights card design (icons, values, rules, decorative waves). */
const ACCENT = "#1a73e8";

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
 * "Why this product" card: a light, rounded panel with soft blue waves in two corners, a two-line headline with an
 * accent underline, a short lead from the product's own description (with an accent rule), and up to three
 * headline facts from its specifications, each with an icon tile. Renders nothing if there is nothing to say.
 */
const ProductHighlights = ({ headline, lead, highlights }: Props) => {
  if (highlights.length === 0 && !lead) return null;

  const cols = highlights.length === 1 ? "md:grid-cols-1" : highlights.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3";

  return (
    <section className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pt-6 pb-4 md:pt-10" aria-labelledby="pdp-highlights-title">
      <div className="relative overflow-hidden rounded-[28px] bg-white px-6 py-9 sm:px-10 md:px-14 md:py-14 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.28)] ring-1 ring-[#eef2f6]">
        {/* Decorative waves (top-right, bottom-left) */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 -top-4 h-[150px] w-[340px] sm:h-[190px] sm:w-[460px]"
          viewBox="0 0 460 190"
          preserveAspectRatio="none"
        >
          <path d="M60 0 C150 70 300 40 460 150 L460 0 Z" fill={ACCENT} opacity="0.07" />
          <path d="M170 0 C250 50 360 30 460 95 L460 0 Z" fill={ACCENT} opacity="0.09" />
        </svg>
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-2 -left-4 h-[110px] w-[300px] sm:h-[140px] sm:w-[380px]"
          viewBox="0 0 380 140"
          preserveAspectRatio="none"
        >
          <path d="M0 20 C90 70 200 100 300 140 L0 140 Z" fill={ACCENT} opacity="0.07" />
          <path d="M0 70 C70 100 150 120 220 140 L0 140 Z" fill={ACCENT} opacity="0.09" />
        </svg>

        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-14">
          <div className="min-w-0">
            <h2
              id="pdp-highlights-title"
              className="uppercase leading-[1.12] tracking-tight text-[#111111] text-[clamp(1.6rem,3.6vw,2.75rem)]"
              style={{ fontWeight: 600 }}
            >
              {headline[0]}
              <br />
              {headline[1]}
            </h2>
            <span aria-hidden="true" className="mt-6 block h-1 w-20 rounded-full" style={{ background: ACCENT }} />
          </div>
          {lead && (
            <p
              className="min-w-0 border-l-2 pl-5 text-[15px] leading-relaxed text-[#1f2937] lg:justify-self-end lg:max-w-[560px]"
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
                  className="flex min-w-0 items-center gap-4 sm:gap-5 rounded-2xl border border-[#e8eef6] bg-gradient-to-br from-white to-[#f3f8fe] p-4 sm:p-5 shadow-[0_10px_30px_-18px_rgba(15,23,42,0.25)]"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-12 w-12 sm:h-16 sm:w-16 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#eef5fe] to-[#dcebfd]"
                  >
                    <Icon className="h-6 w-6 sm:h-8 sm:w-8" style={{ color: ACCENT }} strokeWidth={1.8} />
                  </span>
                  <span aria-hidden="true" className="h-12 sm:h-14 w-px flex-shrink-0 bg-[#d6e2f0]" />
                  <span className="min-w-0">
                    <span
                      className={`block font-display uppercase leading-[1.1] break-words ${
                        h.value.length <= 16 ? "text-[clamp(1.4rem,2.4vw,2rem)]" : "text-[clamp(1.05rem,1.6vw,1.3rem)]"
                      }`}
                      style={{ color: ACCENT, fontWeight: 600 }}
                    >
                      {h.value}
                    </span>
                    <span className="mt-2 block text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.2em] text-[#111111]">
                      {h.label}
                    </span>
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
