import { useRef } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Award,
  Wrench,
  Compass,
  HeartHandshake,
  ArrowUpRight,
} from "lucide-react";
import heroImg from "@/assets/coastal_road_cyclist.jpg";
import ArrowCta from "@/components/motion/ArrowCta";
import { imageLoadingProps } from "@/lib/image";
import { gsap, useGsap, EASE, DURATION } from "@/lib/motion";

const trustPoints = [
  { icon: ShieldCheck, text: "100% Genuine Products" },
  { icon: Award, text: "Authorised Dealer" },
  { icon: Wrench, text: "Shimano TEC Certified" },
  { icon: Compass, text: "Expert Advice & Bike Fitting" },
  { icon: HeartHandshake, text: "Service & Support You Can Trust" },
];

const headlineLines = [
  { text: "More than a store." },
  { text: "We're your cycling" },
  { text: "partner.", accent: true },
];

const HomeHero = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useGsap(sectionRef, ({ reduced }) => {
    const q = gsap.utils.selector(sectionRef);

    if (reduced) {
      gsap.from(q("[data-hero-fade]"), { autoAlpha: 0, duration: 0.5, ease: "none", stagger: 0.05 });
      return;
    }

    const tl = gsap.timeline({ defaults: { ease: EASE.out } });
    tl.fromTo(q("[data-hero-img]"), { scale: 1.12 }, { scale: 1, duration: 2.4, ease: EASE.expo }, 0)
      .from(q("[data-hero-eyebrow]"), { autoAlpha: 0, y: 12, duration: 0.6 }, 0.25)
      .from(q("[data-line]"), { yPercent: 110, duration: DURATION.hero, ease: EASE.expo, stagger: 0.1 }, 0.35)
      .from(q("[data-hero-sub]"), { autoAlpha: 0, y: 20, duration: DURATION.reveal }, 0.85)
      .from(q("[data-hero-cta]"), { autoAlpha: 0, y: 20, duration: 0.7, stagger: 0.08 }, 1)
      .from(q("[data-hero-trust]"), { autoAlpha: 0, y: 16, duration: 0.7 }, 1.2)
      .from(q("[data-hero-scroll]"), { autoAlpha: 0, duration: 0.6 }, 1.4);

    // Scroll cue bob
    gsap.to(q("[data-hero-scroll-dot]"), { y: 14, duration: 1.1, ease: "power1.inOut", repeat: -1, yoyo: true });

    // Desktop: parallax + content drift as the hero scrolls out
    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px)", () => {
      const st = { trigger: sectionRef.current, start: "top top", end: "bottom top", scrub: true };
      gsap.to(q("[data-hero-media]"), { yPercent: 14, ease: "none", scrollTrigger: st });
      gsap.to(q("[data-hero-content]"), { y: -90, opacity: 0.15, ease: "none", scrollTrigger: st });
    });
  });

  return (
    <section
      ref={sectionRef}
      aria-labelledby="home-hero-title"
      className="relative flex min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-black pt-[var(--header-total-height)] lg:pt-[var(--header-total-height-lg)]"
    >
      {/* Background image */}
      <div data-hero-media className="absolute inset-x-0 -top-[6%] z-0 h-[112%] will-change-transform">
        <img
          data-hero-img
          src={heroImg}
          alt="Road cyclist riding along a coastal highway"
          width={1376}
          height={768}
          {...imageLoadingProps({ priority: true })}
          className="h-full w-full object-cover object-center"
        />
      </div>
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-r from-black/90 via-black/60 to-black/20" />
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-t from-black/85 via-transparent to-black/40" />

      {/* Main content */}
      <div className="container relative z-10 mx-auto flex flex-1 items-center px-4 py-12 md:px-6 lg:py-20">
        <div className="grid w-full grid-cols-1 items-end gap-10 lg:grid-cols-12 lg:items-center">
          <div data-hero-content className="max-w-2xl lg:col-span-12">
            <p
              data-hero-eyebrow
              data-hero-fade
              className="mb-5 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary md:text-sm"
            >
              <span className="h-px w-8 bg-primary" aria-hidden="true" />
              Chennai&apos;s premium cycling store
            </p>

            <h1
              id="home-hero-title"
              data-hero-fade
              className="mb-6 font-display text-[clamp(2rem,11vw,3rem)] font-black uppercase leading-none tracking-[0.01em] text-white md:text-6xl lg:text-[52px] xl:text-[64px]"
            >
              {headlineLines.map((line) => (
                <span key={line.text} className="pb-line-mask">
                  <span data-line className={line.accent ? "text-primary" : undefined}>
                    {line.text}
                  </span>
                </span>
              ))}
            </h1>

            <p
              data-hero-sub
              data-hero-fade
              className="mb-9 max-w-md font-body text-base leading-relaxed text-slate-200 sm:text-lg md:text-xl"
            >
              Buy the best. Service the best. Ride with the best.
            </p>

            <div className="flex flex-wrap items-center gap-3 sm:gap-4" data-hero-fade>
              <div data-hero-cta>
                <ArrowCta variant="light" to="/shop">
                  Shop Bikes
                </ArrowCta>
              </div>
              <div data-hero-cta>
                <ArrowCta variant="outline-light" to="/community">
                  Join a Ride
                </ArrowCta>
              </div>
              <Link
                data-hero-cta
                to="/servicing"
                className="group ml-1 inline-flex items-center gap-1.5 rounded-sm font-heading text-xs font-bold uppercase tracking-[0.14em] text-white/80 underline-offset-[6px] transition-colors hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-black md:text-sm"
              >
                Book a service
                <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Scroll indicator */}
      <div
        data-hero-scroll
        className="pointer-events-none absolute bottom-20 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-2 md:flex"
        aria-hidden="true"
      >
        <span className="font-heading text-[10px] font-semibold uppercase tracking-[0.3em] text-white/60">Scroll</span>
        <span className="relative flex h-10 w-6 justify-center rounded-full border border-white/30 pt-2">
          <span data-hero-scroll-dot className="h-1.5 w-1 rounded-full bg-primary" />
        </span>
      </div>

      {/* Trust strip */}
      <div data-hero-trust data-hero-fade className="relative z-10 border-t border-white/10 bg-black/60 backdrop-blur-md">
        <div className="container mx-auto px-0 md:px-6">
          <ul className="flex snap-x items-center gap-6 overflow-x-auto px-4 py-3.5 font-heading text-xs font-semibold uppercase tracking-wider text-slate-300 [scrollbar-width:none] md:px-0 lg:justify-between [&::-webkit-scrollbar]:hidden">
            {trustPoints.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.text} className="flex shrink-0 snap-start items-center gap-2 whitespace-nowrap">
                  <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{item.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
};

export default HomeHero;
