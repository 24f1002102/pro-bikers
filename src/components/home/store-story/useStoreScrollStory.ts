import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

/**
 * Scroll-scrubbed, fully reversible store story:
 * outline shop grows into the real storefront card (in place) → the section's own content reveals.
 *
 * Desktop (≥1024px) pins the section for the sequence; smaller screens scrub over natural scroll.
 * prefers-reduced-motion: nothing is animated and the section renders exactly as authored.
 */
export const useStoreScrollStory = (sectionRef: RefObject<HTMLElement>) => {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    const q = <T extends Element = HTMLElement>(sel: string) => section.querySelector<T>(sel)!;
    const qa = (sel: string) => Array.from(section.querySelectorAll<HTMLElement>(sel));

    const cardBox = q("[data-story='card-box']");
    const card = q("[data-story='card']");
    const shopIcon = q("[data-story='shop-icon']");
    const header = document.querySelector("header");

    const buildTimeline = (desktop: boolean) => {
      const reveals = qa("[data-story-reveal]");
      const pills = qa("[data-story-pill]");
      const t0 = 0.4;

      const tl = gsap.timeline({ defaults: { ease: "none" } });

      tl
        // Outline shop arrives and grows into the real storefront, in place
        .fromTo(shopIcon, { autoAlpha: 0, scale: 0.2 }, { autoAlpha: 1, scale: 1, duration: 0.7, ease: "back.out(1.6)" }, t0 - 0.4)
        .fromTo(card, { clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(150% at 50% 50%)", duration: 1.4, ease: "power2.inOut" }, t0 + 0.4)
        .to(shopIcon, { autoAlpha: 0, scale: 2.6, duration: 0.9, ease: "power2.in" }, t0 + 0.5)
        // The section's own content evolves in
        .fromTo(reveals, { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.35, ease: "power2.out" }, t0 + 1.8);

      // On desktop the info bar is inside the pinned view; on stacked layouts it sits below it
      // and gets its own scrubbed reveal as it scrolls in (see below).
      if (desktop) {
        tl.fromTo("[data-story='pill-bar']", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 }, ">-0.3").fromTo(
          pills,
          { autoAlpha: 0, y: 16 },
          { autoAlpha: 1, y: 0, duration: 0.6, stagger: 0.2, ease: "power2.out" },
          ">-0.2",
        );
      }
      tl.to({}, { duration: 0.6 }); // short hold at the end

      return tl;
    };

    const mm = gsap.matchMedia();
    mm.add(
      { desktop: "(min-width: 1024px)", reduce: "(prefers-reduced-motion: reduce)" },
      (ctx) => {
        const { desktop, reduce } = ctx.conditions as { desktop: boolean; reduce: boolean };
        if (reduce || !desktop) return; // static, as authored on mobile & reduced-motion

        const tl = buildTimeline(desktop);

        const headerH = () => header?.getBoundingClientRect().height ?? 0;
        const pinStart = () => {
          const head = headerH();
          const visible = window.innerHeight - head;
          if (desktop) {
            // Whole section fits under the fixed header → pin with it fully in view; else pin its top under the header.
            return section.offsetHeight <= visible ? "bottom bottom" : `top ${head}px`;
          }
          // Stacked layout: pin so the storefront card is on screen.
          const sectionTop = section.getBoundingClientRect().top;
          const cardBottom = cardBox.getBoundingClientRect().bottom - sectionTop;
          const offset = Math.max(0, Math.round(cardBottom + 16 - visible));
          return `top+=${offset} ${head}px`;
        };

        ScrollTrigger.create({
          trigger: section,
          start: pinStart,
          // Scroll distance per story: larger = slower relative to scroll.
          end: () => `+=${Math.round(window.innerHeight * (desktop ? 2.1 : 1.9))}`,
          pin: true,
          anticipatePin: 1,
          scrub: 1,
          // Compute after pinned sections higher up the page (they add scroll distance above us).
          refreshPriority: -1,
          animation: tl,
        });

        if (!desktop) {
          const bar = q("[data-story='pill-bar']");
          gsap
            .timeline({ scrollTrigger: { trigger: bar, pinnedContainer: section, start: "top 95%", end: "top 45%", scrub: 1, refreshPriority: -2 } })
            .fromTo(bar, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, ease: "none" })
            .fromTo(qa("[data-story-pill]"), { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, stagger: 0.15, ease: "none" }, "<0.2");
        }
      },
    );

    // Content above (async product grids, images) changes page height after mount; keep trigger
    // positions in sync. Guarded so the refresh's own pin-spacing change doesn't loop.
    let lastHeight = document.documentElement.scrollHeight;
    let timer = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const h = document.documentElement.scrollHeight;
        if (Math.abs(h - lastHeight) < 2) return;
        ScrollTrigger.refresh();
        lastHeight = document.documentElement.scrollHeight;
      }, 200);
    });
    ro.observe(document.body);

    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
      mm.revert();
    };
  }, [sectionRef]);
};
