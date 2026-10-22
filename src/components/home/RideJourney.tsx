import { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import buyBikesImg from "@/assets/journey/buy-bikes.jpg";
import bikeFitImg from "@/assets/journey/bike-fit.jpg";
import shopGearImg from "@/assets/journey/shop-gear.jpg";
import serviceBikeImg from "@/assets/journey/service-bike.jpg";
import groupRideImg from "@/assets/journey/group-ride.jpg";
import { gsap, useGsap, useReducedMotion, revealOnScroll, EASE } from "@/lib/motion";

const stages = [
  {
    title: "Choose",
    copy: "Road, gravel, mountain or city — find the bike that matches the way you want to ride.",
    link: { to: "/shop", label: "Explore bikes" },
    image: buyBikesImg,
    alt: "Carbon road bike parked on a coastal mountain road at sunset",
  },
  {
    title: "Fit",
    copy: "A professional bike fit dials in your position for comfort, power and fewer aches.",
    link: { to: "/services", label: "Our services" },
    image: bikeFitImg,
    alt: "Fitter adjusting a rider's position on a road bike mounted on an indoor trainer",
  },
  {
    title: "Gear up",
    copy: "Components, apparel, helmets and the small essentials that make every ride better.",
    link: { to: "/accessories", label: "Shop accessories" },
    image: shopGearImg,
    alt: "Close-up of a carbon road bike drivetrain with a Shimano Dura-Ace groupset",
  },
  {
    title: "Service",
    copy: "Shimano TEC certified mechanics keep your bike shifting crisp and rolling smooth.",
    link: { to: "/servicing", label: "Book a service" },
    image: serviceBikeImg,
    alt: "Bicycle being serviced in a workshop",
  },
  {
    title: "Ride together",
    copy: "Join group rides and challenges with Chennai's cycling community.",
    link: { to: "/community", label: "Meet the community" },
    image: groupRideImg,
    alt: "Three cyclists riding together on a scenic mountain road",
  },
];

const pad = (n: number) => String(n).padStart(2, "0");
const TOTAL = pad(stages.length);

// Vertical route through 5 stops (x=40; y = 20 + 140i). Mirrored segments keep equal lengths.
const STOP_Y = stages.map((_, i) => 20 + i * 140);
const ROUTE_D = STOP_Y.slice(0, -1)
  .map((y, i) => {
    const [a, b] = i % 2 === 0 ? [75, 5] : [5, 75];
    return `${i === 0 ? `M40 ${y} ` : ""}C${a} ${y + 45} ${b} ${y + 95} 40 ${y + 140}`;
  })
  .join(" ");

const SectionHeading = ({ id }: { id: string }) => (
  <div className="max-w-md">
    <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
      <span className="h-px w-8 bg-primary" aria-hidden="true" />
      The ProBikers journey
    </p>
    <h2 id={id} className="font-heading text-4xl font-black uppercase leading-[1.02] tracking-tight text-slate-950 md:text-5xl">
      Your ride <span className="text-primary">starts here.</span>
    </h2>
  </div>
);

const StageLink = ({ to, label }: { to: string; label: string }) => (
  <Link
    to={to}
    className="group inline-flex items-center gap-2 rounded-sm font-heading text-xs font-bold uppercase tracking-[0.14em] text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 md:text-sm"
  >
    <span className="border-b-2 border-primary pb-0.5">{label}</span>
    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
  </Link>
);

const RideJourney = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();

  useGsap(
    sectionRef,
    ({ reduced: isReduced }) => {
      const q = gsap.utils.selector(sectionRef);

      // Stacked list (mobile / reduced motion)
      q<HTMLElement>("[data-journey-card]").forEach((card) => {
        revealOnScroll(card, { trigger: card, reduced: isReduced, y: 48 });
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
        const counter = q<HTMLElement>("[data-journey-counter]")[0];
        if (!pinEl || !route || !marker) return;

        const n = stages.length;
        const len = route.getTotalLength();
        gsap.set(route, { strokeDasharray: len, strokeDashoffset: len });
        gsap.set(texts, { autoAlpha: 0, y: 28 });
        gsap.set(texts[0], { autoAlpha: 1, y: 0 });
        gsap.set(images, { autoAlpha: 0, scale: 1.08 });
        gsap.set(images[0], { autoAlpha: 1, scale: 1 });
        stops.forEach((stop, i) => stop.classList.toggle("is-reached", i === 0));
        if (counter) counter.textContent = pad(1);

        let active = 0;
        const setActive = (next: number) => {
          if (next === active) return;
          const dir = next > active ? 1 : -1;
          gsap.to(texts[active], { autoAlpha: 0, y: -24 * dir, duration: 0.4, ease: EASE.out, overwrite: true });
          gsap.fromTo(
            texts[next],
            { autoAlpha: 0, y: 28 * dir },
            { autoAlpha: 1, y: 0, duration: 0.6, ease: EASE.out, delay: 0.1, overwrite: true },
          );
          gsap.to(images[active], { autoAlpha: 0, scale: 1.04, duration: 0.7, ease: EASE.inOut, overwrite: true });
          gsap.fromTo(
            images[next],
            { autoAlpha: 0, scale: 1.12 },
            { autoAlpha: 1, scale: 1, duration: 0.9, ease: EASE.out, overwrite: true },
          );
          stops.forEach((stop, i) => stop.classList.toggle("is-reached", i <= next));
          if (counter) counter.textContent = pad(next + 1);
          active = next;
        };

        const proxy = { p: 0 };
        const update = () => {
          const p = proxy.p;
          // Marker sits on stop i at the centre of stage i's scroll slice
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
            scrub: 0.6,
            invalidateOnRefresh: true,
          },
        });
      });
    },
    [reduced],
  );

  return (
    <section ref={sectionRef} aria-labelledby="ride-journey-title" className="relative bg-white">
      {/* Desktop: pinned scroll story */}
      {!reduced && (
        <div data-journey-pin className="hidden h-screen lg:block">
          <div className="container mx-auto grid h-full grid-cols-12 gap-10 px-6 pb-12 pt-[calc(var(--header-total-height-lg)+2.5rem)]">
            <div className="col-span-5 flex h-full flex-col">
              <SectionHeading id="ride-journey-title" />

              <div className="mt-10 flex min-h-0 flex-1 gap-8">
                <svg
                  className="h-full max-h-[440px] w-16 shrink-0 overflow-visible"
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

                <div className="flex min-w-0 flex-1 flex-col justify-between py-2">
                  <div className="grid">
                    {stages.map((stage, i) => (
                      <div
                        key={stage.title}
                        data-journey-text
                        className={`[grid-area:1/1] ${i === 0 ? "" : "invisible opacity-0"}`}
                      >
                        <p className="font-heading text-sm font-bold uppercase tracking-[0.2em] text-primary">Stage {pad(i + 1)}</p>
                        <h3 className="mt-3 font-heading text-5xl font-black uppercase leading-none tracking-tight text-slate-950 xl:text-6xl">
                          {stage.title}
                        </h3>
                        <p className="mt-5 max-w-sm font-body text-lg leading-relaxed text-slate-600">{stage.copy}</p>
                        <div className="mt-7">
                          <StageLink {...stage.link} />
                        </div>
                      </div>
                    ))}
                  </div>

                  <p className="font-heading text-sm font-bold uppercase tracking-[0.2em] text-slate-400" aria-hidden="true">
                    <span data-journey-counter className="text-slate-950">01</span> / {TOTAL}
                  </p>
                </div>
              </div>
            </div>

            <div className="col-span-7 h-full">
              <div className="relative h-full overflow-hidden rounded-[2rem] bg-slate-100 shadow-[0_40px_80px_-40px_rgba(2,6,23,0.45)]">
                {stages.map((stage, i) => (
                  <div
                    key={stage.title}
                    data-journey-image
                    className={`absolute inset-0 will-change-transform ${i === 0 ? "" : "invisible opacity-0"}`}
                  >
                    <img
                      src={stage.image}
                      alt={stage.alt}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
                    <span
                      className="absolute bottom-6 left-8 font-heading text-[7rem] font-black leading-none tracking-tight text-white/90"
                      aria-hidden="true"
                    >
                      {pad(i + 1)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile / reduced motion: stacked stage cards */}
      <div className={`container mx-auto px-4 py-16 md:px-6 md:py-24 ${reduced ? "" : "lg:hidden"}`}>
        <SectionHeading id={reduced ? "ride-journey-title" : "ride-journey-title-mobile"} />
        <ol className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {stages.map((stage, i) => (
            <li
              key={stage.title}
              data-journey-card
              className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_20px_50px_-30px_rgba(2,6,23,0.35)]"
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                <img src={stage.image} alt={stage.alt} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                <span
                  className="absolute left-4 top-4 rounded-full bg-black/70 px-3 py-1 font-heading text-xs font-bold uppercase tracking-[0.16em] text-white backdrop-blur-sm"
                  aria-hidden="true"
                >
                  {pad(i + 1)} / {TOTAL}
                </span>
              </div>
              <div className="p-6">
                <p className="font-heading text-xs font-bold uppercase tracking-[0.2em] text-primary">Stage {pad(i + 1)}</p>
                <h3 className="mt-2 font-heading text-2xl font-black uppercase tracking-tight text-slate-950">{stage.title}</h3>
                <p className="mt-3 font-body text-base leading-relaxed text-slate-600">{stage.copy}</p>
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
