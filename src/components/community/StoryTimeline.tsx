import { useRef } from "react";
import { EASE, gsap, revealOnScroll, useGsap, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import storeVintage from "@/assets/about/balaji_store_vintage.jpg";
import workshopStep from "@/assets/about/balaji_workshop_step.jpg";
import groupRide from "@/assets/community-ride.jpg";
import clubMeet from "@/assets/about/raleigh_meet_2026.jpg";
import coastalRide from "@/assets/coastal_road_cyclist.jpg";

interface Chapter {
  key: string;
  label: string;
  span: string;
  title: string;
  image: string;
  alt: string;
  milestones: { year: string; text: string }[];
  note?: string;
}

const CHAPTERS: Chapter[] = [
  {
    key: "origin",
    label: "Origin",
    span: "1975 — 1980",
    title: "A neighbourhood cycle shop in Chennai.",
    image: storeVintage,
    alt: "The original Balaji Cycles storefront",
    milestones: [
      { year: "1975", text: "Mr. L Bala Sundaram founds Balaji Cycles." },
      { year: "1980", text: "Becomes the first in India to deal in original spares." },
    ],
  },
  {
    key: "growth",
    label: "Growth",
    span: "1994 — 2005",
    title: "A new generation takes the handlebars.",
    image: workshopStep,
    alt: "Balaji Cycles workshop in its early years",
    milestones: [
      { year: "1994", text: "Mr. Suresh (L. B. Suresh Kumar) joins the shop." },
      { year: "2000", text: "Mr. Viswanath (Vissu) joins the leadership." },
      { year: "2005", text: "Premium international bikes arrive in Chennai." },
    ],
  },
  {
    key: "riders",
    label: "Riders",
    span: "2010 — 2012",
    title: "From selling bikes to building riders.",
    image: groupRide,
    alt: "Riders out on a club ride",
    milestones: [
      { year: "2010", text: "Co-founded the Tamil Nadu Cycling Club (TCC)." },
      { year: "2012", text: "Pro-Bikers launches as a premium cycling store." },
    ],
  },
  {
    key: "community",
    label: "Community",
    span: "2015 — 2022",
    title: "A home port for riders from everywhere.",
    image: clubMeet,
    alt: "Riders gathered at a ProBikers club meet",
    milestones: [
      { year: "2015", text: "A hub for world travellers riding through Chennai." },
      { year: "2022", text: "GCN names us the “Best Bike Shop in the World”." },
    ],
  },
  {
    key: "future",
    label: "Future",
    span: "Next",
    title: "The next chapter is written on the road.",
    image: coastalRide,
    alt: "A cyclist riding along a coastal road",
    milestones: [],
    note: "More riders finding their first group ride. More finishers earning their medals. Same workshop care, same start line on OMR — and this time, your name is in the story.",
  },
];

const StoryTimeline = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGsap(
    sectionRef,
    ({ reduced: isReduced, scope }) => {
      const panels = scope.querySelectorAll<HTMLElement>("[data-chapter]");
      const mm = gsap.matchMedia();

      if (isReduced) {
        revealOnScroll(panels, { trigger: scope, reduced: true });
        return () => mm.revert();
      }

      // Desktop: pinned horizontal scroll with a filling progress rail.
      mm.add("(min-width: 1024px)", () => {
        const track = trackRef.current;
        if (!track) return;
        const distance = () => Math.max(0, track.scrollWidth - window.innerWidth);
        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: scope,
            start: "top top",
            end: () => `+=${distance()}`,
            pin: true,
            scrub: 0.8,
            invalidateOnRefresh: true,
            anticipatePin: 1,
          },
        });
        tl.to(track, { x: () => -distance() }, 0).fromTo("[data-rail-fill]", { scaleX: 0 }, { scaleX: 1 }, 0);

        panels.forEach((panel) => {
          const img = panel.querySelector("[data-chapter-img]");
          if (img) {
            gsap.fromTo(
              img,
              { xPercent: -8 },
              {
                xPercent: 8,
                ease: "none",
                scrollTrigger: {
                  trigger: panel,
                  containerAnimation: tl,
                  start: "left right",
                  end: "right left",
                  scrub: true,
                },
              },
            );
          }
        });
      });

      // Mobile / tablet: vertical list, line draws as you scroll.
      mm.add("(max-width: 1023px)", () => {
        gsap.fromTo(
          "[data-vline]",
          { scaleY: 0 },
          {
            scaleY: 1,
            ease: "none",
            scrollTrigger: { trigger: "[data-track]", start: "top 70%", end: "bottom 70%", scrub: true },
          },
        );
        panels.forEach((panel) =>
          gsap.from(panel, {
            autoAlpha: 0,
            y: 40,
            duration: 0.9,
            ease: EASE.out,
            clearProps: "transform,opacity,visibility",
            scrollTrigger: { trigger: panel, start: "top 85%", once: true },
          }),
        );
      });

      return () => mm.revert();
    },
    [reduced],
  );

  const horizontal = !reduced;

  return (
    <section
      ref={sectionRef}
      aria-labelledby="story-title"
      className={cn("relative bg-slate-950 text-white", horizontal ? "py-20 lg:flex lg:min-h-screen lg:flex-col lg:justify-center lg:overflow-hidden lg:pb-10 lg:pt-28" : "py-20 md:py-28")}
    >
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="mb-4 flex items-center gap-3 font-heading text-[11px] font-bold uppercase tracking-[0.28em] text-slate-400">
              <span className="text-primary">01</span>
              <span aria-hidden="true" className="h-px w-8 bg-white/25" />
              The story so far
            </p>
            <h2 id="story-title" className="font-heading text-[clamp(2.25rem,6vw,4rem)] lg:text-5xl xl:text-6xl font-extrabold uppercase leading-[0.95] tracking-tight">
              Fifty years in the saddle.
            </h2>
          </div>
          <p className="max-w-sm font-body text-sm leading-relaxed text-slate-400">
            Origin to future — how a Chennai cycle shop became a club of riders.
            <span className={cn("hidden", horizontal && "lg:inline")}> Keep scrolling to ride through it.</span>
          </p>
        </div>

        {/* Progress rail (desktop pinned only) */}
        {horizontal && (
          <div className="mt-10 hidden lg:block" aria-hidden="true">
            <div className="relative h-px w-full bg-white/15">
              <div data-rail-fill className="absolute inset-0 origin-left bg-primary" />
            </div>
            <div className="mt-3 flex justify-between font-heading text-[10px] font-bold uppercase tracking-[0.25em] text-slate-500">
              {CHAPTERS.map((c) => (
                <span key={c.key}>{c.label}</span>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className={cn("relative mt-12", horizontal && "lg:mt-10")}>
        <div
          ref={trackRef}
          data-track
          className={cn(
            "relative mx-auto flex max-w-7xl flex-col gap-12 px-5 md:px-8",
            horizontal
              ? "lg:mx-0 lg:w-max lg:max-w-none lg:flex-row lg:gap-8 lg:pl-[max(2rem,calc((100vw-80rem)/2+2rem))] lg:pr-[10vw]"
              : "md:grid md:grid-cols-2 md:gap-10 lg:grid-cols-3",
          )}
        >
          {/* vertical line for mobile */}
          <div
            aria-hidden="true"
            className={cn("absolute bottom-0 left-5 top-0 w-px bg-white/10 md:left-8", horizontal ? "lg:hidden" : "md:hidden")}
          >
            <div data-vline className="h-full w-full origin-top bg-primary" />
          </div>

          {CHAPTERS.map((chapter, i) => (
            <article
              key={chapter.key}
              data-chapter
              className={cn(
                "relative pl-8 md:pl-10",
                horizontal ? "lg:w-[min(28rem,34vw)] lg:shrink-0 lg:pl-0" : "md:pl-0",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-[-4.5px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-slate-950 md:left-[-4.5px]",
                  horizontal ? "lg:hidden" : "md:hidden",
                )}
              />
              <div className="mb-5 flex items-baseline justify-between gap-4 border-b border-white/10 pb-3">
                <h3 className="font-heading text-sm font-extrabold uppercase tracking-[0.25em] text-primary">
                  <span className="mr-3 text-slate-500">{String(i + 1).padStart(2, "0")}</span>
                  {chapter.label}
                </h3>
                <span className="font-heading text-xs font-bold uppercase tracking-widest text-slate-400">{chapter.span}</span>
              </div>
              <div className="relative mb-6 aspect-[16/10] lg:aspect-[2/1] overflow-hidden rounded-2xl bg-slate-900">
                <img
                  data-chapter-img
                  src={chapter.image}
                  alt={chapter.alt}
                  loading="lazy"
                  decoding="async"
                  className={cn("h-full w-full object-cover", horizontal && "lg:w-[120%] lg:max-w-none lg:-ml-[10%]")}
                />
              </div>
              <p className="mb-5 font-heading text-xl font-extrabold leading-snug md:text-2xl lg:text-xl xl:text-2xl">{chapter.title}</p>
              {chapter.milestones.length > 0 && (
                <ul className="space-y-2.5">
                  {chapter.milestones.map((m) => (
                    <li key={m.year} className="flex gap-4 font-body text-sm leading-snug text-slate-300">
                      <span className="w-12 shrink-0 font-heading font-extrabold text-white">{m.year}</span>
                      <span>{m.text}</span>
                    </li>
                  ))}
                </ul>
              )}
              {chapter.note && <p className="font-body text-sm leading-relaxed text-slate-300">{chapter.note}</p>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};

export default StoryTimeline;
