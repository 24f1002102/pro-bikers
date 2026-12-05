import { useRef } from "react";
import { Link } from "react-router-dom";
import balajiStoreVintage from "@/assets/about/balaji_store_vintage.jpg";
import balajiInsideStore from "@/assets/about/balaji_inside_store.jpg";
import balajiWorkshopStep from "@/assets/about/balaji_workshop_step.jpg";
import sureshEcrArticle from "@/assets/about/suresh_ecr_article.jpg";
import probikersStory from "@/assets/about/probikers_story.jpg";
import { gsap, ScrollTrigger, useGsap, useReducedMotion, revealOnScroll, EASE } from "@/lib/motion";

const stages = [
  {
    title: "Balaji Cycles, 1975",
    caption: "Mount Road · Est. 1975",
    copy: "Founded in 1975 by Mr. L. Bala Sundaram — Chennai's first family store dedicated to 100% original bicycle spares.",
    proof: "50-year zero-fake guarantee",
    link: { to: "/#legacy", label: "Explore our heritage" },
    image: balajiStoreVintage,
    alt: "The original Balaji Cycle Store in Chennai established in 1975",
  },
  {
    title: "Decades of Genuine Spares",
    caption: "Direct OEM Counter · Chennai",
    copy: "Through the 1980s and 1990s, L.B. Suresh Kumar and Viswanath built Chennai's deepest stock of authentic parts.",
    proof: "Spare parts still stocked 5+ years later",
    link: { to: "/shop", label: "Browse bikes & gear" },
    image: balajiInsideStore,
    alt: "Suresh, Viswanath and family serving customers inside the Balaji Cycles spares counter",
  },
  {
    title: "Precision Workshop Craft",
    caption: "Certified Wheel Trueing & Fitting",
    copy: "Every bicycle leaves our OMR workshop precision-trued, torque-checked, and sized to your posture.",
    proof: "Zero DIY assembly needed",
    link: { to: "/servicing", label: "Book a service" },
    image: balajiWorkshopStep,
    alt: "Inside our workshop preparing custom bicycle wheels and drivetrain precision service",
  },
  {
    title: "Championing ECR Safety",
    caption: "Times of India Feature",
    copy: "Voices for dedicated cycling lanes and safer dawn peloton rides across Chennai's East Coast Road.",
    proof: "Active Chennai riding stewards",
    link: { to: "/#achievements", label: "See awards & honors" },
    image: sureshEcrArticle,
    alt: "Times of India newspaper feature highlighting L.B. Suresh Kumar and Chennai ECR cycling safety",
  },
  {
    title: "50 Years Strong",
    caption: "Balaji Cycles → Pro-Bikers",
    copy: "Co-founders of the Tamil Nadu Cycling Club — uniting commuters, racers, and families across generations.",
    proof: "50,000+ bikes delivered",
    link: { to: "/community", label: "Meet the community" },
    image: probikersStory,
    alt: "50-Year Heritage poster celebrating Bala Sundaram, Suresh Kumar, and Viswanath from Balaji Cycles to Pro-Bikers",
  },
];

const pad = (n: number) => String(n).padStart(2, "0");
const TOTAL = pad(stages.length);

// Vertical curved cycling route through 5 stops (x=40; y = 20 + 140i).
const STOP_Y = stages.map((_, i) => 20 + i * 140);
const ROUTE_D = STOP_Y.slice(0, -1)
  .map((y, i) => {
    const [a, b] = i % 2 === 0 ? [75, 5] : [5, 75];
    return `${i === 0 ? `M40 ${y} ` : ""}C${a} ${y + 45} ${b} ${y + 95} 40 ${y + 140}`;
  })
  .join(" ");

const StageLink = ({ to, label }: { to: string; label: string }) => (
  <Link
    to={to}
    className="group inline-flex items-center gap-2.5 rounded-sm font-heading text-xs font-extrabold uppercase tracking-[0.14em] text-slate-950 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 md:text-sm"
  >
    <span aria-hidden="true" className="h-3.5 w-1 rounded-full bg-[#00a6d6] transition-transform duration-300 group-hover:scale-y-125" />
    <span>{label}</span>
  </Link>
);

const RideJourney = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  useGsap(
    sectionRef,
    ({ reduced: isReduced }) => {
      const q = gsap.utils.selector(sectionRef);

      q<HTMLElement>("[data-journey-card]").forEach((card) => {
        revealOnScroll(card, { trigger: card, reduced: isReduced, y: 40 });
      });

      if (isReduced) return;

      const mm = gsap.matchMedia();
      mm.add("(min-width: 1024px)", () => {
        const pinEl = q<HTMLElement>("[data-journey-pin]")[0];
        const route = q<SVGPathElement>("[data-journey-route]")[0];
        const marker = q<SVGGElement>("[data-journey-marker]")[0];
        const stops = q<SVGCircleElement>("[data-journey-stop]");
        const texts = q<HTMLElement>("[data-journey-text]");
        const images = q<HTMLElement>("[data-journey-image]");
        const dots = q<HTMLElement>("[data-journey-dot]");
        const stepLabel = q<HTMLElement>("[data-journey-step-label]")[0];
        if (!pinEl || !route || !marker) return;

        const syncProgressBar = (idx: number) => {
          dots.forEach((dot, i) => {
            dot.dataset.state = i === idx ? "active" : i < idx ? "done" : "todo";
          });
          if (stepLabel) {
            const next = stages[idx + 1];
            stepLabel.textContent = next ? `Next: ${next.title}` : "Final stage";
          }
        };

        const n = stages.length;
        const len = route.getTotalLength();
        gsap.set(route, { strokeDasharray: len, strokeDashoffset: len });
        gsap.set(texts, { autoAlpha: 0, y: 20 });
        gsap.set(texts[0], { autoAlpha: 1, y: 0 });
        gsap.set(images, { autoAlpha: 0, scale: 1.03 });
        gsap.set(images[0], { autoAlpha: 1, scale: 1 });
        stops.forEach((stop, i) => stop.classList.toggle("is-reached", i === 0));
        syncProgressBar(0);

        let active = 0;
        const setActive = (next: number) => {
          if (next === active) return;
          const prev = active;
          const dir = next > prev ? 1 : -1;
          active = next;

          gsap.killTweensOf(texts);
          gsap.killTweensOf(images);

          texts.forEach((el, idx) => {
            if (idx !== prev && idx !== next) gsap.set(el, { autoAlpha: 0, y: 0 });
          });
          images.forEach((el, idx) => {
            if (idx !== prev && idx !== next) gsap.set(el, { autoAlpha: 0, scale: 1 });
          });

          gsap.to(texts[prev], { autoAlpha: 0, y: -12 * dir, duration: 0.12, ease: EASE.out });
          gsap.fromTo(
            texts[next],
            { autoAlpha: 0, y: 14 * dir },
            { autoAlpha: 1, y: 0, duration: 0.24, ease: EASE.out, delay: 0.12 },
          );
          gsap.to(images[prev], { autoAlpha: 0, scale: 1.02, duration: 0.14, ease: EASE.inOut });
          gsap.fromTo(
            images[next],
            { autoAlpha: 0, scale: 1.02 },
            { autoAlpha: 1, scale: 1, duration: 0.26, ease: EASE.out, delay: 0.08 },
          );
          stops.forEach((stop, i) => stop.classList.toggle("is-reached", i <= next));
          syncProgressBar(next);
        };

        const proxy = { p: 0 };
        const update = () => {
          const p = proxy.p;
          const routeProgress = gsap.utils.clamp(0, 1, (p - 0.5 / n) / (1 - 1 / n));
          const at = len * routeProgress;
          route.style.strokeDashoffset = String(len - at);
          const pt = route.getPointAtLength(at);
          marker.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
          setActive(Math.min(n - 1, Math.floor(p * n)));
        };
        update();

        gsap.to(proxy, {
          p: 1,
          ease: "none",
          onUpdate: update,
          scrollTrigger: {
            trigger: pinEl,
            start: "top top",
            end: () => `+=${window.innerHeight * 0.8 * n}`,
            pin: true,
            anticipatePin: 1,
            scrub: 0.6,
            refreshPriority: 10,
            invalidateOnRefresh: true,
          },
        });
      });

      const raf = requestAnimationFrame(() => {
        ScrollTrigger.sort();
        ScrollTrigger.refresh();
      });

      return () => {
        cancelAnimationFrame(raf);
        mm.revert();
      };
    },
    [reduced],
  );

  return (
    <section
      id="journey"
      ref={sectionRef}
      aria-labelledby="ride-journey-title"
      className="scroll-mt-24 relative overflow-hidden isolate border-t border-slate-200 bg-white"
    >
      {/* Desktop: pinned scroll story with tightly aligned 2-column stage and hug-fit image frames */}
      {!reduced && (
        <div data-journey-pin className="hidden h-screen bg-white lg:block">
          <div className="container mx-auto flex h-full max-w-6xl flex-col justify-center px-6 pt-[calc(var(--header-total-height-lg)+1.25rem)] pb-8">
            <div className="mb-6 flex items-end justify-between border-b border-slate-200 pb-4">
              <div>
                <p className="mb-1.5 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                  <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
                  Est. 1975 · Real Story
                </p>
                <h2 id="ride-journey-title" className="font-display text-4xl font-black uppercase leading-none tracking-tight text-slate-950">
                  Built on real <span className="text-primary">riders.</span>
                </h2>
              </div>

              <div className="w-60 space-y-1.5" aria-hidden="true">
                <div className="flex items-center gap-1.5">
                  {stages.map((stage, i) => (
                    <span
                      key={stage.title}
                      data-journey-dot
                      data-state={i === 0 ? "active" : "todo"}
                      className="h-1.5 flex-1 rounded-full bg-slate-200 transition-colors duration-300 data-[state=active]:bg-[#00a6d6] data-[state=done]:bg-slate-900"
                    />
                  ))}
                </div>
                <p
                  data-journey-step-label
                  className="text-right font-heading text-[11px] font-bold uppercase tracking-[0.14em] text-slate-700"
                >
                  Next: {stages[1]?.title}
                </p>
              </div>
            </div>

            {/* Horizontally aligned row: Route + Stage Copy on left, tight hug-fit Photo on right */}
            <div className="grid grid-cols-12 items-center gap-8">
              <div className="col-span-6 flex items-center gap-7">
                <svg
                  className="h-[390px] w-14 shrink-0 overflow-visible"
                  viewBox="0 0 80 600"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d={ROUTE_D} stroke="rgb(226 232 240)" strokeWidth="2" strokeDasharray="1 8" strokeLinecap="round" />
                  <path data-journey-route d={ROUTE_D} stroke="hsl(var(--primary-solid))" strokeWidth="3" strokeLinecap="round" />
                  {STOP_Y.map((y, i) => (
                    <circle
                      key={y}
                      data-journey-stop
                      cx="40"
                      cy={y}
                      r="7"
                      className={`fill-white stroke-slate-300 transition-[fill,stroke] duration-500 [&.is-reached]:fill-primary [&.is-reached]:stroke-primary ${i === 0 ? "is-reached" : ""}`}
                      strokeWidth="2"
                    />
                  ))}
                  <g data-journey-marker transform={`translate(40 ${STOP_Y[0]})`}>
                    <circle r="16" fill="hsl(var(--primary-solid))" fillOpacity="0.18" />
                    <circle r="10" fill="rgb(2 6 23)" />
                    <circle r="4" fill="hsl(var(--primary-solid))" />
                  </g>
                </svg>

                <div className="grid min-w-0 flex-1">
                  {stages.map((stage, i) => (
                    <div
                      key={stage.title}
                      data-journey-text
                      className={`[grid-area:1/1] ${i === 0 ? "" : "invisible opacity-0"}`}
                    >
                      <p className="font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                        Stage {pad(i + 1)} <span className="text-slate-500">of {TOTAL}</span>
                      </p>
                      <h3 className="mt-2 font-display text-4xl font-black uppercase leading-none tracking-tight text-slate-950 xl:text-5xl">
                        {stage.title}
                      </h3>
                      <p className="mt-4 font-body text-base leading-relaxed text-slate-700 md:text-[17px]">
                        {stage.copy}
                      </p>
                      <p className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-[#f4f6f8] px-3.5 py-2 font-heading text-xs font-extrabold uppercase tracking-[0.1em] text-[#0b0f14]">
                        <span className="h-2 w-2 rounded-full bg-[#00a6d6]" aria-hidden="true" />
                        <span>{stage.proof}</span>
                      </p>
                      <div className="mt-6">
                        <StageLink {...stage.link} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tight hug-fit image column — ZERO empty black sidebars */}
              <div className="col-span-6 flex items-center justify-center">
                <div className="relative flex h-[min(58vh,490px)] w-full items-center justify-center">
                  {stages.map((stage, i) => (
                    <div
                      key={stage.title}
                      data-journey-image
                      className={`absolute inset-0 flex items-center justify-center will-change-transform ${i === 0 ? "" : "invisible opacity-0"}`}
                    >
                      <figure className="inline-flex max-h-full max-w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-[#0b0f14]">
                        <img
                          src={stage.image}
                          alt={stage.alt}
                          loading="eager"
                          decoding="async"
                          className={`block max-h-[calc(min(58vh,490px)-44px)] w-auto max-w-full object-contain ${
                            stage.image === sureshEcrArticle ? "bg-[#f8f7f3] p-1" : "bg-[#0b0f14]"
                          }`}
                        />
                        <figcaption className="flex items-center justify-between gap-4 border-t border-white/10 bg-[#0b0f14] px-4 py-2.5">
                          <span className="font-heading text-[11px] font-bold uppercase tracking-[0.16em] text-[#00a6d6]">
                            {stage.caption}
                          </span>
                          <span className="font-heading text-[10px] font-bold uppercase tracking-[0.14em] text-slate-300">
                            {pad(i + 1)} / {TOTAL}
                          </span>
                        </figcaption>
                      </figure>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile / reduced motion: stacked stage cards */}
      <div className={`container mx-auto px-4 py-16 md:px-6 md:py-24 ${reduced ? "" : "lg:hidden"}`}>
        <div className="mb-8">
          <p className="mb-2 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
            Est. 1975 · Real Story
          </p>
          <h2 id={reduced ? "ride-journey-title" : "ride-journey-title-mobile"} className="font-display text-3xl font-black uppercase leading-none tracking-tight text-slate-950">
            Built on real <span className="text-primary">riders.</span>
          </h2>
        </div>
        <ol className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {stages.map((stage, i) => (
            <li
              key={stage.title}
              data-journey-card
              className="overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <div className="flex aspect-[4/3] items-center justify-center bg-[#f4f6f8] p-2">
                <img
                  src={stage.image}
                  alt={stage.alt}
                  loading="lazy"
                  decoding="async"
                  className="max-h-full w-auto object-contain"
                />
              </div>
              <div className="p-6">
                <p className="font-heading text-[11px] font-extrabold uppercase tracking-[0.18em] text-primary">
                  Stage {pad(i + 1)} · {stage.caption}
                </p>
                <h3 className="mt-2 font-display text-2xl font-black uppercase leading-none tracking-tight text-slate-950">
                  {stage.title}
                </h3>
                <p className="mt-3 font-body text-sm leading-relaxed text-slate-600">{stage.copy}</p>
                <div className="mt-5">
                  <StageLink {...stage.link} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
};

export default RideJourney;
