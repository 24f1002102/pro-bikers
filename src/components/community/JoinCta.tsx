import { useRef } from "react";
import { Link } from "react-router-dom";
import ArrowCta from "@/components/motion/ArrowCta";
import { DURATION, EASE, gsap, useGsap } from "@/lib/motion";
import groupImage from "@/assets/cool-bicycle-outdoors.jpg.jpeg";
import { MAPS_URL, WHATSAPP_URL } from "./constants";

const LINES = ["More than miles.", "It's belonging."];

const JoinCta = () => {
  const ref = useRef<HTMLElement>(null);

  useGsap(ref, ({ reduced }) => {
    const tl = gsap.timeline({ scrollTrigger: { trigger: ref.current, start: "top 70%", once: true } });
    if (reduced) {
      tl.from(".pb-line-mask > span, [data-join-fade]", { autoAlpha: 0, duration: 0.4, clearProps: "opacity,visibility" });
      return;
    }
    tl.from(".pb-line-mask > span", { yPercent: 110, duration: DURATION.hero, ease: EASE.expo, stagger: 0.12, clearProps: "transform" }).from(
      "[data-join-fade]",
      { autoAlpha: 0, y: 20, duration: 0.8, ease: EASE.out, stagger: 0.08, clearProps: "transform,opacity,visibility" },
      "-=0.8",
    );
    gsap.fromTo(
      "[data-join-bg]",
      { scale: 1.12 },
      { scale: 1, ease: "none", scrollTrigger: { trigger: ref.current, start: "top bottom", end: "bottom bottom", scrub: true } },
    );
  });

  return (
    <section ref={ref} aria-labelledby="join-title" className="relative overflow-hidden bg-slate-950 text-white">
      <img
        data-join-bg
        src={groupImage}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute inset-0 h-full w-full object-cover opacity-35"
      />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-slate-950/50" />

      <div className="container relative mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-36">
        <p data-join-fade className="mb-6 font-heading text-[11px] font-bold uppercase tracking-[0.3em] text-slate-300">
          <span className="mr-3 text-primary">08</span>Join the club
        </p>
        <h2 id="join-title" className="font-heading text-[clamp(1.75rem,9.5vw,7.5rem)] font-extrabold uppercase leading-[0.9] tracking-tight">
          {LINES.map((line, i) => (
            <span key={line} className="pb-line-mask">
              <span className={i === 1 ? "text-primary" : undefined}>{line}</span>
            </span>
          ))}
        </h2>
        <p data-join-fade className="mt-8 max-w-xl font-body text-base leading-relaxed text-slate-300 md:text-lg">
          Real people. Real rides. Real community. Say hello on WhatsApp, drop by the store in Perungudi on OMR, or gear up for your first ride with us.
        </p>
        <div data-join-fade className="mt-10 flex flex-wrap gap-3">
          <ArrowCta variant="primary" href={WHATSAPP_URL} external aria-label="Chat with us on WhatsApp (opens in a new tab)">
            Join on WhatsApp
          </ArrowCta>
          <ArrowCta variant="outline-light" href={MAPS_URL} external aria-label="Visit the store — open directions in Google Maps (new tab)">
            Visit the store
          </ArrowCta>
          <ArrowCta variant="light" to="/shop">
            Shop gear
          </ArrowCta>
        </div>
        <Link
          data-join-fade
          to="/#legacy"
          className="mt-10 inline-block font-heading text-xs font-bold uppercase tracking-[0.2em] text-slate-300 underline-offset-4 hover:text-white hover:underline"
        >
          Explore our 50-year legacy
        </Link>
      </div>
    </section>
  );
};

export default JoinCta;
