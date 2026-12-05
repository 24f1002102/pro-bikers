import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { NATURAL_REAR_HUB, createNaturalRiderRenderer } from "./NaturalRider";

gsap.registerPlugin(ScrollTrigger);

const HEADING_DARK = "#111111"; // the heading's authored colour

/**
 * Scroll-scrubbed, reversible "Top brands" story (one pin):
 *   A. on a blackish-grey backdrop the rider rides right → left, pedalling, wheels turning;
 *   B. the oversized heading's letters emerge one by one from behind the rider's rear wheel as it passes,
 *      then the heading shrinks into its original position; the backdrop fades back to white;
 *   C. only then do the brand logos reveal;
 *   D. the finished section holds for a stretch of scroll before the page moves on.
 * prefers-reduced-motion: nothing is animated; the section renders exactly as authored.
 */
export const useBrandScrollStory = (sectionRef: RefObject<HTMLElement>) => {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const q = <T extends Element = HTMLElement>(sel: string) => section.querySelector<T>(sel)!;
    const heading = q("[data-brand='heading']");
    const chars = Array.from(section.querySelectorAll<HTMLElement>("[data-brand-char]"));
    const backdrop = q("[data-brand='backdrop']");
    const riderLayer = q("[data-brand='rider-layer']");
    const track = q("[data-brand='rider-track']");
    const rider = q("[data-brand='rider']");
    const logos = Array.from(section.querySelectorAll<HTMLElement>("[data-brand-logo]"));
    const header = document.querySelector("header");
    const poseRider = createNaturalRiderRenderer(q("[data-brand='rider-svg']"));

    // Each letter's centre as fractions of the heading's box (re-measured on refresh).
    let charCentres: number[] = [];
    let charRows: number[] = [];
    const measureChars = () => {
      const prev = chars.map((c) => c.style.transform);
      chars.forEach((c) => (c.style.transform = "none"));
      const r = heading.getBoundingClientRect();
      charCentres = chars.map((c) => {
        const cr = c.getBoundingClientRect();
        return (cr.left + cr.width / 2 - r.left) / (r.width || 1);
      });
      charRows = chars.map((c) => {
        const cr = c.getBoundingClientRect();
        return (cr.top + cr.height / 2 - r.top) / (r.height || 1);
      });
      chars.forEach((c, i) => (c.style.transform = prev[i]));
    };

    const mm = gsap.matchMedia();
    mm.add({ desktop: "(min-width: 768px)", reduce: "(prefers-reduced-motion: reduce)" }, (ctx) => {
      const { desktop, reduce } = ctx.conditions as { desktop: boolean; reduce: boolean };
      if (reduce || !desktop) return; // static, as authored on mobile & reduced-motion

      const headerH = () => header?.getBoundingClientRect().height ?? 0;

      gsap.set([backdrop, riderLayer], { autoAlpha: 1 });
      gsap.set(heading, { color: "#ffffff" }); // white on the dark backdrop; only the timeline returns it to dark

      const crank = { a: 0 };
      const render = () => poseRider(crank.a);
      render();
      measureChars();

      // Letters emerge from behind the rear wheel: once the wheel has passed a letter's column, the letter
      // flies out of the rear hub up into its slot, growing to full size, over EMERGE px of wheel travel.
      const setA = chars.map((c) => gsap.quickSetter(c, "opacity"));
      const setX = chars.map((c) => gsap.quickSetter(c, "x", "px"));
      const setY = chars.map((c) => gsap.quickSetter(c, "y", "px"));
      const setS = chars.map((c) => gsap.quickSetter(c, "scale"));
      const EMERGE = desktop ? 240 : 110;
      const REAR_HUB = { x: 1 - NATURAL_REAR_HUB.x, y: NATURAL_REAR_HUB.y }; // rear hub within the (mirrored, left-facing) rider's box
      // ride = progress of the ride (0..1). Over its last 20% every letter still inside the wheel finishes
      // its flight, so the heading is always complete when the rider leaves — on narrow screens the wheel
      // exits before it has cleared the leftmost letters.
      let ride = 0;
      const revealLetters = () => {
        const finish = Math.min(1, Math.max(0, (ride - 0.8) / 0.2));
        const rr = rider.getBoundingClientRect();
        const wheelX = rr.left + rr.width * REAR_HUB.x;
        const wheelY = rr.top + rr.height * REAR_HUB.y;
        const hr = heading.getBoundingClientRect();
        const k = hr.width / (heading.offsetWidth || 1); // current heading scale (letter x is pre-scale)
        chars.forEach((_, i) => {
          const cx = hr.left + charCentres[i] * hr.width;
          const cy = hr.top + charRows[i] * hr.height;
          const p = Math.max(Math.min(1, Math.max(0, (cx - wheelX) / EMERGE)), finish * finish * (3 - 2 * finish));
          const e = 1 - (1 - p) * (1 - p); // ease-out flight
          setA[i](Math.min(1, p * 2.5));
          setX[i](((wheelX - cx) * (1 - e)) / k);
          setY[i](((wheelY - cy) * (1 - e)) / k);
          setS[i](0.3 + 0.7 * e);
        });
      };

      const BIG = desktop ? 3 : 1.5; // oversized heading scale while the rider passes
      const tl = gsap.timeline({ defaults: { ease: "none" } });
      tl
        // A — rider crosses, pedalling (crank turns are tied to distance travelled)
        .fromTo(track, { xPercent: 100 }, { xPercent: 0, duration: 6 }, 0)
        .fromTo(rider, { xPercent: 0 }, { xPercent: -100, duration: 6 }, 0)
        .fromTo(crank, { a: 0 }, { a: 360 * 9, duration: 6, onUpdate: render }, 0)
        // B — oversized heading in its own spot; letters emerge behind the rear wheel as the rider passes...
        .fromTo(heading, { scale: BIG }, {
            scale: BIG,
            duration: 6,
            onUpdate() {
              ride = this.progress();
              revealLetters();
            },
          }, 0)
        // ...then it shrinks into its original size
        .to(heading, { scale: 1, duration: 1.4, ease: "power2.inOut" }, 6)
        .to({}, { duration: 0.4 }) // heading settled — brief hold
        // the section returns to its authored white / dark heading while still in view
        .fromTo(backdrop, { autoAlpha: 1 }, { autoAlpha: 0, duration: 1.2, immediateRender: false })
        .fromTo(heading, { color: "#ffffff" }, { color: HEADING_DARK, duration: 1.2, immediateRender: false }, "<")
        // C — every logo reveals only after the backdrop is gone (none can appear over the dark phase)
        .fromTo(logos, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.12, ease: "power2.out" }, "+=0.2")
        // D — the finished section holds for a stretch of scroll (~1 screen) before the page moves on
        .to({}, { duration: 2.4 });

      // ~0.45 screen-heights of scroll per timeline unit.
      ScrollTrigger.create({
        trigger: section,
        start: () => `top ${headerH()}px`,
        end: () => `+=${Math.round(window.innerHeight * 0.45 * tl.duration())}`,
        pin: true,
        anticipatePin: 1,
        scrub: 1,
        refreshPriority: 1,
        animation: tl,
      });

      revealLetters(); // letters start hidden (rider is still off to the right)

      const onRefresh = () => {
        measureChars();
        revealLetters();
      };
      ScrollTrigger.addEventListener("refresh", onRefresh);
      return () => {
        ScrollTrigger.removeEventListener("refresh", onRefresh);
        gsap.set(chars, { clearProps: "opacity,transform" });
      };
    });

    // Refresh in document order once every section's triggers exist (pins above shift those below).
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    });

    return () => {
      cancelAnimationFrame(raf);
      mm.revert();
    };
  }, [sectionRef]);
};
