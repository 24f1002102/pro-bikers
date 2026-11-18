import { useRef } from "react";
import communityRideImg from "@/assets/community-ride.jpg";
import ArrowCta from "@/components/motion/ArrowCta";
import { gsap, useGsap, revealOnScroll, EASE, DURATION } from "@/lib/motion";
import { STORE } from "@/lib/storeInfo";

const steps = [
  { title: "Gear up", copy: "Get the right bike, kit and fit at our Perungudi store." },
  { title: "Ride out", copy: "Roll out from Probikers, OMR on group rides and challenges." },
  { title: "Meet riders", copy: "Find your pace with people who share the road and the passion." },
  { title: "Belong", copy: "Become part of Chennai's cycling family, one ride at a time." },
];

const lines = [{ text: "Every ride is" }, { text: "better together.", accent: true }];

const JoinTheRide = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useGsap(sectionRef, ({ reduced }) => {
    const q = gsap.utils.selector(sectionRef);

    if (reduced) {
      revealOnScroll(q("[data-join-fade]"), { trigger: sectionRef.current!, reduced: true });
      return;
    }

    gsap
      .timeline({ scrollTrigger: { trigger: q("[data-join-copy]")[0], start: "top 78%", once: true } })
      .from(q("[data-line]"), { yPercent: 110, duration: DURATION.hero, ease: EASE.expo, stagger: 0.1 })
      .from(q("[data-join-sub]"), { autoAlpha: 0, y: 20, duration: DURATION.reveal, ease: EASE.out }, 0.4)
      .from(q("[data-join-cta]"), { autoAlpha: 0, y: 20, duration: 0.7, ease: EASE.out, stagger: 0.08 }, 0.55);

    // Connecting line draws with scroll; steps light up along it
    const stepsEl = q("[data-join-steps]")[0];
    const st = { trigger: stepsEl, start: "top 85%", end: "bottom 55%", scrub: 0.6 };
    gsap.fromTo(q("[data-join-line-x]"), { scaleX: 0 }, { scaleX: 1, transformOrigin: "0% 50%", ease: "none", scrollTrigger: st });
    gsap.fromTo(q("[data-join-line-y]"), { scaleY: 0 }, { scaleY: 1, transformOrigin: "50% 0%", ease: "none", scrollTrigger: st });
    revealOnScroll(q("[data-join-step]"), { trigger: stepsEl, y: 30, stagger: 0.14 });

    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px)", () => {
      gsap.fromTo(
        q("[data-join-media]"),
        { yPercent: -8 },
        { yPercent: 8, ease: "none", scrollTrigger: { trigger: sectionRef.current, start: "top bottom", end: "bottom top", scrub: true } },
      );
    });
  });

  return (
    <section ref={sectionRef} aria-labelledby="join-ride-title" className="relative overflow-hidden bg-slate-950 text-white">
      <div data-join-media className="absolute inset-x-0 -top-[10%] h-[120%] will-change-transform">
        <img
          src={communityRideImg}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/85 via-slate-950/70 to-slate-950/95" aria-hidden="true" />

      <div className="container relative mx-auto px-4 py-20 md:px-6 md:py-28 lg:py-36">
        <div data-join-copy className="max-w-3xl">
          <p data-join-fade className="mb-5 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
            <span className="h-px w-8 bg-primary" aria-hidden="true" />
            Join the ride
          </p>
          <h2
            id="join-ride-title"
            data-join-fade
            className="font-heading text-[2.5rem] font-black uppercase leading-[1.02] tracking-tight sm:text-5xl md:text-6xl lg:text-7xl"
          >
            {lines.map((line) => (
              <span key={line.text} className="pb-line-mask">
                <span data-line className={line.accent ? "text-primary" : undefined}>
                  {line.text}
                </span>
              </span>
            ))}
          </h2>
          <p data-join-sub data-join-fade className="mt-6 max-w-xl font-body text-base leading-relaxed text-slate-300 md:text-lg">
            Whether it&apos;s your first group ride or your next big challenge, there&apos;s a place for you in the ProBikers
            community.
          </p>
          <div data-join-fade className="mt-9 flex flex-wrap gap-3 sm:gap-4">
            <div data-join-cta>
              <ArrowCta variant="primary" to="/community">
                Join the community
              </ArrowCta>
            </div>
            <div data-join-cta>
              <ArrowCta variant="outline-light" href={STORE.whatsappUrl()} external>
                Chat on WhatsApp
              </ArrowCta>
            </div>
          </div>
        </div>

        <div data-join-steps data-join-fade className="relative mt-16 md:mt-20">
          {/* Connecting lines: horizontal on desktop, vertical on mobile */}
          <div className="pointer-events-none absolute left-0 right-0 top-5 hidden h-px bg-white/15 lg:block" aria-hidden="true">
            <div data-join-line-x className="h-full w-full bg-primary" />
          </div>
          <div className="pointer-events-none absolute bottom-5 left-5 top-5 w-px bg-white/15 lg:hidden" aria-hidden="true">
            <div data-join-line-y className="h-full w-full bg-primary" />
          </div>

          <ol className="relative grid gap-8 lg:grid-cols-4 lg:gap-8">
            {steps.map((step, i) => (
              <li key={step.title} data-join-step className="flex gap-5 lg:flex-col lg:gap-6">
                <span className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary bg-slate-950 font-heading text-xs font-black text-primary">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3 className="font-heading text-xl font-black uppercase tracking-tight md:text-2xl">{step.title}</h3>
                  <p className="mt-2 max-w-xs font-body text-sm leading-relaxed text-slate-400 md:text-base">{step.copy}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
};

export default JoinTheRide;
