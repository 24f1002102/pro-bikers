import { useRef } from "react";
import { MapPin, CalendarDays } from "lucide-react";
import { motion } from "framer-motion";
import ArrowCta from "@/components/motion/ArrowCta";
import { DURATION, EASE, gsap, useGsap, useReducedMotion } from "@/lib/motion";
import { getEventTag } from "@/hooks/useCommunityEvents";
import type { CommunityEvent } from "@/lib/supabase";
import heroImage from "@/assets/community/aero-tt-rider.jpg";
import groupRideImage from "@/assets/community/freedom-group-ride.jpg";
import { imageLoadingProps } from "@/lib/image";
import { FOUNDED_YEAR, WHATSAPP_URL, scrollToEvents } from "./constants";

interface CommunityHeroProps {
  events: CommunityEvent[];
  loading: boolean;
  onOpenEvent: (event: CommunityEvent) => void;
}

const HEADLINE = ["Ride", "beyond the", "ordinary."];

const CommunityHero = ({ events, loading, onOpenEvent }: CommunityHeroProps) => {
  const ref = useRef<HTMLElement>(null);
  const nextEvent = events[0];
  const reducedMotion = useReducedMotion();

  useGsap(ref, ({ reduced }) => {
    const tl = gsap.timeline({ defaults: { ease: EASE.expo } });

    if (reduced) {
      tl.from("[data-hero-fade], .pb-line-mask > span, [data-hero-media]", {
        autoAlpha: 0,
        duration: 0.5,
        stagger: 0.05,
        clearProps: "opacity,visibility",
      });
      return;
    }

    tl.from(".pb-line-mask > span", { yPercent: 110, duration: DURATION.hero, stagger: 0.1, clearProps: "transform" })
      .from("[data-hero-fade]", { autoAlpha: 0, y: 20, duration: 0.8, stagger: 0.08, clearProps: "transform,opacity,visibility" }, "-=0.8")
      .from(
        "[data-hero-media]",
        { autoAlpha: 0, scale: 1.06, y: 30, duration: DURATION.hero, stagger: 0.12, clearProps: "opacity,visibility" },
        0.15,
      )
      .from("[data-hero-chip]", { autoAlpha: 0, y: 14, duration: 0.6, stagger: 0.1, clearProps: "opacity,visibility" }, "-=0.7");

    // Layered parallax on large screens only.
    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
      const st = { trigger: ref.current, start: "top top", end: "bottom top", scrub: true };
      gsap.to("[data-parallax='main']", { yPercent: -6, ease: "none", scrollTrigger: st });
      gsap.to("[data-parallax='second']", { yPercent: -22, ease: "none", scrollTrigger: st });
      gsap.to("[data-parallax='chips']", { yPercent: -40, ease: "none", scrollTrigger: st });
    });
    return () => mm.revert();
  });

  return (
    <section ref={ref} aria-labelledby="community-hero-title" className="relative bg-white pt-10 pb-20 md:pt-16 lg:pb-28">
      {/* faint grid texture */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:linear-gradient(to_right,rgb(241_245_249)_1px,transparent_1px)] [background-size:calc(100%/6)_100%]"
      />
      <div className="container relative mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid grid-cols-1 items-center gap-14 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <p data-hero-fade className="mb-6 flex items-center gap-3 font-heading text-[11px] font-bold uppercase tracking-[0.3em] text-slate-500">
              <span className="inline-block h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              The ProBikers Club · Chennai
            </p>
            <h1
              id="community-hero-title"
              className="font-heading font-extrabold uppercase leading-none tracking-[0.01em] text-slate-950 text-[10.5vw] sm:text-[9.5vw] lg:text-[6.6vw] xl:text-[80px]"
            >
              {HEADLINE.map((line, i) => (
                <span key={line} className="pb-line-mask">
                  <span className={i === HEADLINE.length - 1 ? "text-primary" : undefined}>{line}</span>
                </span>
              ))}
            </h1>
            <p data-hero-fade className="mt-8 max-w-lg font-body text-base leading-relaxed text-slate-600 md:text-lg">
              A riding club for people who chase more than distance. Group rides, enduro series and commute
              challenges — all starting from our store on OMR, backed by a workshop that's kept Chennai rolling since{" "}
              {FOUNDED_YEAR}.
            </p>
            <div data-hero-fade className="mt-10 flex flex-wrap gap-3">
              <ArrowCta variant="primary" onClick={scrollToEvents}>
                Explore events
              </ArrowCta>
              <ArrowCta variant="outline-dark" href={WHATSAPP_URL} external aria-label="Join the community on WhatsApp (opens in a new tab)">
                Join on WhatsApp
              </ArrowCta>
            </div>
          </div>

          {/* Layered image composition */}
          <div className="relative lg:col-span-5">
            <div className="relative mx-auto w-full max-w-md pb-14 pr-8 sm:pr-14 lg:max-w-none">
              <div data-parallax="main">
                <div data-hero-media className="overflow-hidden rounded-[2rem] shadow-2xl shadow-slate-900/15">
                  <img
                    src={heroImage}
                    alt="ProBikers rider pausing on a ride"
                    {...imageLoadingProps({ priority: true })}
                    className="aspect-[4/5] w-full object-cover"
                  />
                </div>
              </div>
              <div data-parallax="second" className="absolute bottom-0 right-0 w-[48%]">
                <div data-hero-media className="overflow-hidden rounded-2xl border-4 border-white shadow-xl">
                  <img src={groupRideImage} alt="Club riders on a group ride" className="aspect-square w-full object-cover" />
                </div>
              </div>

              {/* Honest floating chips */}
              <div data-parallax="chips" className="pointer-events-none absolute inset-0">
                <div
                  data-hero-chip
                  className="absolute -left-2 top-6 rounded-full bg-slate-950 px-4 py-2 font-heading text-[11px] font-bold uppercase tracking-[0.2em] text-white shadow-lg sm:-left-6"
                >
                  Since {FOUNDED_YEAR}
                </div>
                <div
                  data-hero-chip
                  className="absolute -left-2 bottom-24 flex items-center gap-2 rounded-xl bg-white px-3.5 py-2.5 text-left shadow-lg ring-1 ring-slate-200 sm:-left-8"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="font-heading text-[11px] font-bold uppercase leading-tight tracking-wider text-slate-900">
                    Rides start at
                    <br />
                    Probikers, OMR
                  </span>
                </div>
              </div>
            </div>

            {/* Real next-event chip (interactive, so outside the pointer-events-none layer) */}
            {!loading && nextEvent && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: reducedMotion ? 0 : 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: EASE.css }}
                onClick={() => onOpenEvent(nextEvent)}
                className="group relative z-10 mx-auto -mt-4 flex w-full max-w-md items-center gap-3 rounded-2xl bg-white/95 p-3.5 text-left shadow-lg ring-1 ring-slate-200 transition-shadow hover:shadow-xl lg:absolute lg:-left-10 lg:top-[38%] lg:mt-0 lg:w-auto lg:max-w-[260px]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
                  <CalendarDays className="h-4 w-4 text-slate-900" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-heading text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                    Next up · {getEventTag(nextEvent.name)}
                  </span>
                  <span className="block truncate font-heading text-sm font-extrabold text-slate-900 group-hover:underline">
                    {nextEvent.name}
                  </span>
                </span>
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default CommunityHero;
