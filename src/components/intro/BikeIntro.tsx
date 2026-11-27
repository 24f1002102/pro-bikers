import { useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import logo from "@/assets/logo.png";

/**
 * Landing-page intro: the Pro-Bikers logo loads in (left-to-right reveal with a light sweep),
 * then flies into the header logo's measured position and the overlay unmounts.
 *
 * Plays on every full page load (reload); not replayed on in-app navigation back to Home.
 * Skipped entirely for prefers-reduced-motion.
 */

// Module state resets on every reload but survives SPA route changes.
let playedThisPageLoad = false;
const HEADER_LOGO_SELECTOR = 'header a[href="/"] img';

const shouldPlayIntro = () => {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !playedThisPageLoad;
};

const BikeIntro = () => {
  const [playing, setPlaying] = useState(shouldPlayIntro);
  const rootRef = useRef<HTMLDivElement>(null);
  const flyLogoRef = useRef<HTMLImageElement>(null);

  // Lock page scroll while the overlay is up.
  useEffect(() => {
    if (!playing) return;
    playedThisPageLoad = true;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, [playing]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!playing || !root) return;

    const sceneLogo = root.querySelector<HTMLImageElement>("[data-scene-logo]")!;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: 0.2, onComplete: () => flyToHeader() });

      // Logo loads in: left-to-right reveal with a soft light sweep, then a short hold.
      tl.fromTo(
        sceneLogo,
        { clipPath: "inset(0% 100% 0% 0%)", autoAlpha: 1 },
        { clipPath: "inset(0% 0% 0% 0%)", duration: 1.2, ease: "power2.inOut" },
        0,
      )
        .fromTo("[data-logo-sweep]", { xPercent: -120, autoAlpha: 1 }, { xPercent: 120, duration: 1.2, ease: "power2.inOut" }, 0)
        .to("[data-logo-sweep]", { autoAlpha: 0, duration: 0.2 }, 1.0)
        .to({}, { duration: 0.5 });

      // Hand the logo to an HTML <img> and fly it onto the header logo.
      const flyToHeader = () => {
        const fly = flyLogoRef.current;
        const target = document.querySelector<HTMLImageElement>(HEADER_LOGO_SELECTOR);
        const from = sceneLogo.getBoundingClientRect();
        const to = target?.getBoundingClientRect();
        const finish = gsap.timeline({ onComplete: () => setPlaying(false) });

        if (!fly || !target || !to || to.width === 0 || from.width === 0) {
          finish.to(root, { autoAlpha: 0, duration: 0.5, ease: "power2.out" });
          return;
        }

        gsap.set(fly, { left: from.left, top: from.top, width: from.width, height: from.height, x: 0, y: 0, scaleX: 1, scaleY: 1, autoAlpha: 1 });
        gsap.set(sceneLogo, { opacity: 0 });
        finish
          .to("[data-layer], [data-skip]", { opacity: 0, duration: 0.5, ease: "power2.out" }, 0)
          .to(
            fly,
            {
              x: to.left - from.left,
              y: to.top - from.top,
              scaleX: to.width / from.width,
              scaleY: to.height / from.height,
              duration: 0.95,
              ease: "power3.inOut",
            },
            0.05,
          )
          // Re-measure and snap out any sub-pixel drift so it lands exactly over the real logo,
          // then the page is revealed beneath it.
          .call(() => {
            const now = fly.getBoundingClientRect();
            const goal = target.getBoundingClientRect();
            gsap.set(fly, {
              x: `+=${goal.left - now.left}`,
              y: `+=${goal.top - now.top}`,
              scaleX: (Number(gsap.getProperty(fly, "scaleX")) * goal.width) / now.width,
              scaleY: (Number(gsap.getProperty(fly, "scaleY")) * goal.height) / now.height,
            });
          })
          .set(root, { pointerEvents: "none" })
          .to("[data-backdrop]", { opacity: 0, duration: 0.45, ease: "power2.out" });
      };

      const skip = () => {
        tl.kill();
        gsap.to(root, { autoAlpha: 0, duration: 0.35, ease: "power2.out", onComplete: () => setPlaying(false) });
      };
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && skip();
      const skipBtn = root.querySelector<HTMLButtonElement>("[data-skip]");
      skipBtn?.addEventListener("click", skip);
      window.addEventListener("keydown", onKey);

      return () => {
        window.removeEventListener("keydown", onKey);
        skipBtn?.removeEventListener("click", skip);
      };
    }, root);

    return () => ctx.revert();
  }, [playing]);

  if (!playing) return null;

  return (
    <div ref={rootRef} className="fixed inset-0 z-[200] overflow-hidden" role="presentation">
      <div
        data-backdrop
        className="absolute inset-0"
        style={{ background: "radial-gradient(ellipse 80% 70% at 50% 48%, #10253f 0%, #091629 52%, #040a14 100%)" }}
      />
      <p className="sr-only" role="status">
        Loading Pro-Bikers
      </p>

      {/* The logo, revealed left to right */}
      <div data-layer="front" className="pointer-events-none absolute inset-0 flex items-center justify-center px-6" aria-hidden="true">
        <div className="relative overflow-hidden" style={{ width: "min(80vw, 560px)" }}>
          <img data-scene-logo src={logo} alt="" className="block h-auto w-full" style={{ visibility: "hidden" }} />
          <span
            data-logo-sweep
            className="absolute inset-y-0 left-0 w-1/3"
            style={{
              visibility: "hidden",
              background: "linear-gradient(90deg, transparent, rgba(139,227,255,0.45), transparent)",
              mixBlendMode: "screen",
            }}
          />
        </div>
      </div>

      {/* Hand-off copy of the logo that travels to the header */}
      <img
        ref={flyLogoRef}
        src={logo}
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 max-w-none origin-top-left"
        style={{ visibility: "hidden" }}
      />

      <button
        type="button"
        data-skip
        className="absolute bottom-6 right-6 z-10 rounded-full border border-white/20 px-5 py-2.5 font-heading text-[11px] font-bold uppercase tracking-[0.2em] text-white/70 transition-colors hover:border-white/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        Skip intro
      </button>
    </div>
  );
};

export default BikeIntro;
