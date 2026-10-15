import { useRef } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Award,
  Wrench,
  Compass,
  HeartHandshake,
  MessageCircle,
  Phone,
  MapPin,
  ArrowUpRight,
} from "lucide-react";
import heroImg from "@/assets/coastal_road_cyclist.jpg";
import ArrowCta from "@/components/motion/ArrowCta";
import { gsap, useGsap, EASE, DURATION } from "@/lib/motion";

const trustPoints = [
  { icon: ShieldCheck, text: "100% Genuine Products" },
  { icon: Award, text: "Authorised Dealer" },
  { icon: Wrench, text: "Shimano TEC Certified" },
  { icon: Compass, text: "Expert Advice & Bike Fitting" },
  { icon: HeartHandshake, text: "Service & Support You Can Trust" },
];

const quickContacts = [
  {
    icon: MessageCircle,
    label: "Chat on",
    short: "WhatsApp",
    value: "WhatsApp",
    href: "https://wa.me/919884057575",
    external: true,
    accent: "group-hover:bg-[#25D366] group-hover:border-[#25D366] text-[#25D366]",
  },
  {
    icon: Phone,
    label: "Call us",
    short: "Call",
    value: "+91 98840 57575",
    href: "tel:+919884057575",
    external: false,
    accent: "group-hover:bg-primary group-hover:border-primary text-primary",
  },
  {
    icon: MapPin,
    label: "Visit the store",
    short: "Visit",
    value: "Perungudi, OMR, Chennai",
    href: "https://maps.google.com/?q=Pro-Bikers+Perungudi+Chennai",
    external: true,
    accent: "group-hover:bg-white group-hover:border-white text-white group-hover:text-slate-950",
  },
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
    const route = q<SVGPathElement>("[data-hero-route]")[0];

    if (reduced) {
      gsap.from(q("[data-hero-fade]"), { autoAlpha: 0, duration: 0.5, ease: "none", stagger: 0.05 });
      return;
    }

    // Prepare the route line for drawing
    let routeLength = 0;
    if (route) {
      routeLength = route.getTotalLength();
      gsap.set(route, { strokeDasharray: routeLength, strokeDashoffset: routeLength });
    }

    const tl = gsap.timeline({ defaults: { ease: EASE.out } });
    tl.fromTo(q("[data-hero-img]"), { scale: 1.12 }, { scale: 1, duration: 2.4, ease: EASE.expo }, 0)
      .from(q("[data-hero-eyebrow]"), { autoAlpha: 0, y: 12, duration: 0.6 }, 0.25)
      .from(q("[data-line]"), { yPercent: 110, duration: DURATION.hero, ease: EASE.expo, stagger: 0.1 }, 0.35)
      .from(q("[data-hero-sub]"), { autoAlpha: 0, y: 20, duration: DURATION.reveal }, 0.85)
      .from(q("[data-hero-cta]"), { autoAlpha: 0, y: 20, duration: 0.7, stagger: 0.08 }, 1)
      .from(q("[data-hero-contact]"), { autoAlpha: 0, x: 24, duration: 0.7, stagger: 0.08 }, 1.05)
      .from(q("[data-hero-trust]"), { autoAlpha: 0, y: 16, duration: 0.7 }, 1.2)
      .from(q("[data-hero-scroll]"), { autoAlpha: 0, duration: 0.6 }, 1.4);

    if (route) {
      tl.to(route, { strokeDashoffset: 0, duration: 2.2, ease: EASE.inOut }, 0.5).from(
        q("[data-hero-marker]"),
        { autoAlpha: 0, scale: 0, transformOrigin: "50% 50%", duration: 0.5, ease: "back.out(2)" },
        2.5,
      );
    }

    // Soft pulse on the route end marker
    gsap.fromTo(
      q("[data-hero-pulse]"),
      { scale: 0.6, autoAlpha: 0.7, transformOrigin: "50% 50%" },
      { scale: 2.4, autoAlpha: 0, duration: 1.8, ease: "power1.out", repeat: -1, delay: 3 },
    );

    // Scroll cue bob
    gsap.to(q("[data-hero-scroll-dot]"), { y: 14, duration: 1.1, ease: "power1.inOut", repeat: -1, yoyo: true });

    // Desktop: parallax + content drift as the hero scrolls out
    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px)", () => {
      const st = { trigger: sectionRef.current, start: "top top", end: "bottom top", scrub: true };
      gsap.to(q("[data-hero-media]"), { yPercent: 14, ease: "none", scrollTrigger: st });
      gsap.to(q("[data-hero-content]"), { y: -90, opacity: 0.15, ease: "none", scrollTrigger: st });
      gsap.to(q("[data-hero-route-wrap]"), { yPercent: -10, opacity: 0, ease: "none", scrollTrigger: st });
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
          decoding="async"
          className="h-full w-full object-cover object-center"
        />
      </div>
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-r from-black/90 via-black/60 to-black/20" />
      <div className="pointer-events-none absolute inset-0 z-0 bg-gradient-to-t from-black/85 via-transparent to-black/40" />

      {/* Decorative route line */}
      <div data-hero-route-wrap className="pointer-events-none absolute inset-0 z-[1]" aria-hidden="true">
        <svg
          className="h-full w-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          focusable="false"
        >
          <path
            data-hero-route
            d="M-40 760 C 180 700, 300 820, 520 740 S 860 560, 1010 600 S 1240 520, 1290 380"
            stroke="hsl(var(--primary))"
            strokeOpacity="0.75"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M-40 760 C 180 700, 300 820, 520 740 S 860 560, 1010 600 S 1240 520, 1290 380"
            stroke="white"
            strokeOpacity="0.08"
            strokeWidth="1"
            strokeDasharray="2 10"
          />
          <g data-hero-marker>
            <circle data-hero-pulse cx="1290" cy="380" r="9" fill="hsl(var(--primary))" fillOpacity="0.5" />
            <circle cx="1290" cy="380" r="5" fill="hsl(var(--primary))" />
            <circle cx="1290" cy="380" r="2" fill="white" />
          </g>
        </svg>
      </div>

      {/* Main content */}
      <div className="container relative z-10 mx-auto flex flex-1 items-center px-4 py-12 md:px-6 lg:py-20">
        <div className="grid w-full grid-cols-1 items-end gap-10 lg:grid-cols-12 lg:items-center">
          <div data-hero-content className="max-w-2xl lg:col-span-8">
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
              className="mb-6 font-heading text-[2.6rem] font-black uppercase leading-[1.02] tracking-tight text-white sm:text-5xl md:text-6xl lg:text-[72px]"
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
                <ArrowCta variant="primary" to="/shop">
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

          {/* Quick contact */}
          <ul
            aria-label="Quick contact"
            data-hero-fade
            className="flex gap-2 sm:gap-3 lg:col-span-4 lg:flex-col lg:items-end lg:justify-self-end"
          >
            {quickContacts.map((c) => {
              const Icon = c.icon;
              return (
                <li key={c.short} data-hero-contact className="min-w-0 flex-1 lg:w-64 lg:flex-none">
                  <a
                    href={c.href}
                    {...(c.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    aria-label={`${c.label}: ${c.value}`}
                    className="group flex items-center justify-center gap-2.5 rounded-full border border-white/15 bg-white/[0.07] px-3 py-2.5 backdrop-blur-md transition-[background-color,border-color,transform] duration-300 hover:-translate-y-0.5 hover:border-white/35 hover:bg-white/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:justify-start lg:rounded-2xl lg:p-3"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/5 transition-colors duration-300 group-hover:text-white lg:h-10 lg:w-10 ${c.accent}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="font-heading text-[11px] font-bold uppercase tracking-wider text-white lg:hidden">{c.short}</span>
                    <span className="hidden min-w-0 text-left lg:block">
                      <span className="block font-heading text-[10px] font-semibold uppercase leading-tight tracking-[0.16em] text-white/60">
                        {c.label}
                      </span>
                      <span className="block truncate font-heading text-sm font-bold leading-tight text-white">{c.value}</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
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
