import { useRef, type ReactNode } from "react";
import { useGsap, revealOnScroll } from "@/lib/motion";

interface Reason {
  id: string;
  illustration: ReactNode;
  title: string;
  desc: string;
}

const HeritageWheelSvg = () => (
  <svg viewBox="0 0 88 64" fill="none" className="h-16 w-[88px]" aria-hidden="true">
    <circle cx="44" cy="34" r="24" fill="#e6f7fc" />
    <circle cx="44" cy="34" r="21" stroke="#0f172a" strokeWidth="2" />
    <circle cx="44" cy="34" r="16" stroke="#00a6d6" strokeWidth="1.25" strokeDasharray="3 3" />
    <path
      d="M44 13v42M23 34h42M29.2 19.2l29.6 29.6M58.8 19.2L29.2 48.8"
      stroke="#94a3b8"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
    <circle cx="44" cy="34" r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
    <circle cx="44" cy="34" r="2" fill="#00a6d6" />
    <rect x="25" y="45" width="38" height="14" rx="4" fill="#0f172a" />
    <text
      x="44"
      y="55"
      textAnchor="middle"
      fill="#ffffff"
      fontSize="8.5"
      fontWeight="800"
      fontFamily="Overpass, sans-serif"
      letterSpacing="1.4"
    >
      1975
    </text>
  </svg>
);

const PrecisionFitSvg = () => (
  <svg viewBox="0 0 88 64" fill="none" className="h-16 w-[88px]" aria-hidden="true">
    <path d="M22 44 A22 22 0 0 1 40 20" stroke="#00a6d6" strokeWidth="1.5" strokeDasharray="3 2.5" strokeLinecap="round" />
    <circle cx="29" cy="24" r="9" fill="#e6f7fc" />
    <path d="M22 45 L36 24 L58 24 L44 45 Z" stroke="#0f172a" strokeWidth="2" strokeLinejoin="round" />
    <path d="M36 24 L33 15 M28 15 H38" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" />
    <path d="M58 24 L65 45 M56 17 H64 C67 17 67 22 63 22" stroke="#0f172a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="22" cy="45" r="10" stroke="#0f172a" strokeWidth="1.75" />
    <circle cx="65" cy="45" r="10" stroke="#0f172a" strokeWidth="1.75" />
    <line x1="33" y1="9" x2="33" y2="54" stroke="#00a6d6" strokeWidth="1.4" strokeDasharray="2.5 2.5" />
    <circle cx="33" cy="24" r="3" fill="#00a6d6" />
    <circle cx="58" cy="24" r="2.5" fill="#00a6d6" />
  </svg>
);

const ShippingBoxSvg = () => (
  <svg viewBox="0 0 88 64" fill="none" className="h-16 w-[88px]" aria-hidden="true">
    <path d="M8 25 H18 M5 33 H15 M10 41 H19" stroke="#00a6d6" strokeWidth="1.75" strokeLinecap="round" />
    <rect x="23" y="16" width="46" height="32" rx="4" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
    <path d="M23 24 H69" stroke="#cbd5e1" strokeWidth="1.25" />
    <rect x="42" y="16" width="8" height="10" fill="#e6f7fc" stroke="#0f172a" strokeWidth="1.5" />
    <circle cx="38" cy="39" r="4.5" stroke="#00a6d6" strokeWidth="1.6" />
    <circle cx="54" cy="39" r="4.5" stroke="#00a6d6" strokeWidth="1.6" />
    <path d="M38 39 L45 31 H51 L54 39" stroke="#0f172a" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="69" cy="18" r="8" fill="#00a6d6" />
    <path d="M65.5 18 L68 20.5 L72.8 15.5" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const EasyReturnsSvg = () => (
  <svg viewBox="0 0 88 64" fill="none" className="h-16 w-[88px]" aria-hidden="true">
    <circle cx="44" cy="32" r="20" fill="#e6f7fc" />
    <path d="M25 25 A21 21 0 0 1 62 21" stroke="#00a6d6" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M56 16 L63 22 L55 24" stroke="#00a6d6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M63 39 A21 21 0 0 1 26 43" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M32 48 L25 42 L33 40" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="44" cy="32" r="10.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" strokeDasharray="3.2 2" />
    <path d="M39.5 32.5 L42.8 35.5 L49 29" stroke="#00a6d6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const reasons: Reason[] = [
  {
    id: "heritage",
    illustration: <HeritageWheelSvg />,
    title: "50 Years Strong",
    desc: "Genuine OEM spares & authorised global bicycles backed by Balaji Cycles heritage since 1975.",
  },
  {
    id: "fitting",
    illustration: <PrecisionFitSvg />,
    title: "Pre-Built & Expert Fitted",
    desc: "Every bike leaves assembled, torque-checked, and dialed to your posture—never shipped loose in a carton.",
  },
  {
    id: "shipping",
    illustration: <ShippingBoxSvg />,
    title: "Free Shipping & Easy EMI",
    desc: "Free dispatch on orders above ₹1,999, Chennai showroom white-glove delivery, and monthly EMI options.",
  },
  {
    id: "returns",
    illustration: <EasyReturnsSvg />,
    title: "7-Day Workshop Backing",
    desc: "30-day hassle-free exchange plus real Shimano TEC master mechanics in Perungudi Monday–Sunday.",
  },
];

const WhyChoose = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useGsap(sectionRef, ({ reduced }) => {
    revealOnScroll("[data-why-head]", { trigger: "[data-why-head]", reduced, y: 20 });
    revealOnScroll("[data-why-card]", { trigger: "[data-why-grid]", reduced, y: 24, stagger: 0.08 });
  });

  return (
    <section
      ref={sectionRef}
      aria-labelledby="why-choose-title"
      className="relative overflow-hidden border-y border-slate-200 bg-slate-50 py-16 md:py-24"
    >
      <div className="container relative mx-auto px-4 md:px-6">
        <div data-why-head className="mx-auto mb-12 max-w-4xl text-center md:mb-14">
          <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
            The Pro-Bikers Edge
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
          </p>
          <h2
            id="why-choose-title"
            className="font-display text-[clamp(1.75rem,7vw,2.5rem)] font-black uppercase leading-[1.06] tracking-tight text-slate-950 md:text-5xl"
          >
            Why Choose <span className="whitespace-nowrap text-primary">Pro-Bikers.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-xl font-body text-base leading-relaxed text-slate-600 md:text-lg">
            Five decades of rider-first craft, certified workshop precision, and real showroom accountability.
          </p>
        </div>

        <ul
          data-why-grid
          className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4"
        >
          {reasons.map((reason) => (
            <li key={reason.id} data-why-card className="bg-white">
              <article className="group flex h-full flex-col items-start p-7 text-left transition-colors duration-200 hover:bg-[#f4f6f8] md:p-8">
                <div className="mb-6 transition-transform duration-300 ease-out group-hover:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0">
                  {reason.illustration}
                </div>
                <h3 className="mb-2 font-heading text-lg font-extrabold tracking-tight text-slate-950">
                  {reason.title}
                </h3>
                <p className="font-body text-sm leading-relaxed text-slate-600">
                  {reason.desc}
                </p>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default WhyChoose;
