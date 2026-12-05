import { useRef } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Award,
  Wrench,
  Compass,
  HeartHandshake,
} from "lucide-react";
import heroImg from "@/assets/coastal_road_cyclist.jpg";
import cyclistDark from "@/assets/brand/cyclist-dark.png";
import { imageLoadingProps } from "@/lib/image";
import { gsap, useGsap, EASE, DURATION } from "@/lib/motion";

const trustPoints = [
  { icon: ShieldCheck, text: "100% Genuine Products", sub: "Factory-sealed OEM spares" },
  { icon: Award, text: "Authorised Dealer", sub: "14 global bike brands" },
  { icon: Wrench, text: "Shimano TEC Certified", sub: "Master Perungudi mechanics" },
  { icon: Compass, text: "Expert Bike Fitting", sub: "Sized before you ride" },
  { icon: HeartHandshake, text: "Support You Can Trust", sub: "Open 7 days · Real spares" },
];

const headlineLines = [
  { text: "Fifty years fast." },
  { text: "Zero compromise." },
  { text: "The way to go.", accent: true },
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
      .from(q("[data-hero-trust]"), { autoAlpha: 0, y: 16, duration: 0.7 }, 1.2);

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
              className="mb-5 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.18em] text-primary md:text-sm"
            >
              <span className="h-px w-8 bg-primary" aria-hidden="true" />
              Riding forward since 1975
            </p>

            <h1
              id="home-hero-title"
              data-hero-fade
              className="mb-6 font-display text-[clamp(1.85rem,9vw,2.75rem)] font-black uppercase leading-[1.03] tracking-[0.01em] text-white md:text-5xl lg:text-[48px] xl:text-[58px]"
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
              className="mb-9 max-w-lg font-body text-base leading-relaxed text-slate-200 sm:text-lg"
            >
              Authorised carbon frames, millimeter bike fits, and pro technicians built around your fastest rides.
            </p>

            <div data-hero-fade>
              <div data-hero-cta>
                <Link
                  to="/shop"
                  className="group relative inline-flex items-center gap-3 rounded-xl bg-white px-7 py-3.5 font-heading text-xs font-extrabold uppercase tracking-[0.16em] text-slate-950 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45)] transition-[background-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#00a6d6] hover:shadow-[0_18px_40px_-10px_rgba(0,166,214,0.55)] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a6d6] focus-visible:ring-offset-2 focus-visible:ring-offset-black motion-reduce:transition-none motion-reduce:hover:translate-y-0 md:py-4 md:text-sm"
                >
                  <img
                    src={cyclistDark}
                    alt=""
                    aria-hidden="true"
                    width={114}
                    height={112}
                    className="h-6 w-6 shrink-0 object-contain transition-transform duration-200 ease-out group-hover:translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:transform-none md:h-7 md:w-7"
                  />
                  <span>Shop Bikes</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* High-contrast buyer proof bar */}
      <div data-hero-trust data-hero-fade className="relative z-10 border-t border-white/15 bg-[#0b0f14]/90 backdrop-blur-md">
        <div className="container mx-auto px-4 md:px-6">
          <ul className="flex snap-x items-stretch divide-x divide-white/10 overflow-x-auto [scrollbar-width:none] lg:grid lg:grid-cols-5 lg:overflow-visible [&::-webkit-scrollbar]:hidden">
            {trustPoints.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.text} className="flex min-w-[230px] shrink-0 snap-start items-center gap-3 px-4 py-4 lg:min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00a6d6]/30 bg-[#00a6d6]/15 text-[#00a6d6]">
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-heading text-xs font-extrabold uppercase tracking-wider text-white md:text-[13px]">
                      {item.text}
                    </p>
                    <p className="font-body text-[11px] leading-snug text-slate-300">
                      {item.sub}
                    </p>
                  </div>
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
