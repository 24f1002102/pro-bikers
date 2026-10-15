import { useLayoutEffect, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { PIN_ORIGIN, SCENE_PIN_TIP, SCENE_VIEWBOX, TYPED_TEXT_WIDTH, TYPED_X } from "./StoreStoryArt";

gsap.registerPlugin(ScrollTrigger);

/**
 * Scroll-scrubbed, fully reversible store story:
 * search on phone → pin drops → route draws to the shop → outline shop grows into the real
 * storefront card (in place) → the section's own content reveals.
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

    const container = q("[data-story='container']");
    const sceneBox = q("[data-story='scene-box']");
    const cardBox = q("[data-story='card-box']");
    const card = q("[data-story='card']");
    const scene = q("[data-story='scene']");
    // Entrance animates the art, exit animates the wrapper — separate targets keep reverse playback exact.
    const sceneArt = scene.querySelector("svg")!;
    const shopIcon = q("[data-story='shop-icon']");
    const routeLayer = q<SVGSVGElement>("[data-story='route-layer']");
    const route = q<SVGPathElement>("[data-story='route']");
    const routeShadow = q<SVGPathElement>("[data-story='route-shadow']");
    const dot = q<SVGGElement>("[data-story='dot']");
    const typedClip = q<SVGRectElement>("[data-story='typed-clip']");
    const caret = q<SVGLineElement>("[data-story='caret']");
    const header = document.querySelector("header");

    /** Route endpoints from untransformed layout boxes, so mid-animation transforms never skew it. */
    const layoutRoute = () => {
      const c = container.getBoundingClientRect();
      const s = sceneBox.getBoundingClientRect();
      const k = Math.min(s.width / SCENE_VIEWBOX.w, s.height / SCENE_VIEWBOX.h);
      const ox = s.left - c.left + (s.width - SCENE_VIEWBOX.w * k) / 2;
      const oy = s.top - c.top + (s.height - SCENE_VIEWBOX.h * k) / 2;
      const sx = ox + SCENE_PIN_TIP.x * k;
      const sy = oy + SCENE_PIN_TIP.y * k;
      const e = cardBox.getBoundingClientRect();
      const ex = e.left - c.left + e.width / 2;
      const ey = e.top - c.top + e.height / 2;
      // Gentle S-curve: control points offset perpendicular to the straight line.
      const dx = ex - sx;
      const dy = ey - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const bend = len * 0.22;
      const d = `M${sx} ${sy} C${sx + dx * 0.3 + nx * bend} ${sy + dy * 0.3 + ny * bend} ${sx + dx * 0.7 - nx * bend} ${sy + dy * 0.7 - ny * bend} ${ex} ${ey}`;
      route.setAttribute("d", d);
      routeShadow.setAttribute("d", d);
    };

    const drawRoute = (p: number) => {
      const offset = String(1 - p);
      route.style.strokeDashoffset = offset;
      routeShadow.style.strokeDashoffset = offset;
      placeDot(p);
    };

    const placeDot = (p: number) => {
      const total = route.getTotalLength();
      if (!total) return;
      const pt = route.getPointAtLength(total * p);
      dot.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
    };

    const typing = { p: 0 };
    const travel = { p: 0 };
    const applyTyping = () => {
      const w = TYPED_TEXT_WIDTH * typing.p;
      typedClip.setAttribute("width", w.toFixed(2));
      caret.setAttribute("x1", (TYPED_X + w).toFixed(2));
      caret.setAttribute("x2", (TYPED_X + w).toFixed(2));
    };

    const buildTimeline = (desktop: boolean) => {
      const reveals = qa("[data-story-reveal]");
      const pills = qa("[data-story-pill]");
      const t0 = 0;
      // Route drawing gets most of the scroll; later stages keep their original durations and are
      // offset by `end` (the moment the route reaches the shop), so only the route phase is slower.
      const ROUTE = 4.5;
      const end = t0 + 2.8 + ROUTE;

      const tl = gsap.timeline({ defaults: { ease: "none" } });

      tl
        // Stage 1 — search
        .fromTo(typing, { p: 0 }, { p: 1, duration: 1.4, onUpdate: applyTyping }, t0)
        .fromTo("[data-story='map']", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5 }, t0 + 1.3)
        .fromTo("[data-story='result']", { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: "power2.out" }, t0 + 1.6)
        // Stage 2 — marker pops and settles
        .fromTo("[data-story='pin']", { scale: 0, svgOrigin: PIN_ORIGIN }, { scale: 1, svgOrigin: PIN_ORIGIN, duration: 0.6, ease: "back.out(2.2)" }, t0 + 2.0)
        .fromTo(
          "[data-story='pulse']",
          { scale: 0.4, autoAlpha: 0, svgOrigin: PIN_ORIGIN },
          { keyframes: { scale: [0.4, 1.4, 1.8], autoAlpha: [0, 1, 0] }, svgOrigin: PIN_ORIGIN, duration: 0.8 },
          t0 + 2.3,
        )
        // Stage 3 — route travels from the pin to the shop
        .set(routeLayer, { autoAlpha: 1 }, t0 + 2.75)
        // Line and dot share one scrubbed progress value, so they draw (and reverse) together.
        .fromTo(travel, { p: 0 }, { p: 1, duration: ROUTE, ease: "power1.inOut", onUpdate: () => drawRoute(travel.p) }, t0 + 2.8)
        .fromTo(dot, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.2 }, t0 + 2.8)
        // Stage 4 — outline shop arrives and grows into the real storefront, in place
        .fromTo(shopIcon, { autoAlpha: 0, scale: 0.2 }, { autoAlpha: 1, scale: 1, duration: 0.7, ease: "back.out(1.6)" }, end - 0.4)
        .fromTo(card, { clipPath: "circle(0% at 50% 50%)" }, { clipPath: "circle(150% at 50% 50%)", duration: 1.4, ease: "power2.inOut" }, end + 0.4)
        .to(shopIcon, { autoAlpha: 0, scale: 2.6, duration: 0.9, ease: "power2.in" }, end + 0.5)
        .to([route, routeShadow, dot], { autoAlpha: 0, duration: 0.6 }, end + 0.8)
        .fromTo(scene, { autoAlpha: 1, x: 0 }, { autoAlpha: 0, x: -40, duration: 0.9, ease: "power2.in", immediateRender: false }, end + 0.4)
        // Stage 6 — the section's own content evolves in
        .fromTo(reveals, { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.35, ease: "power2.out" }, end + 1.8);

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
      { desktop: "(min-width: 1024px)", mobile: "(max-width: 1023.98px)", reduce: "(prefers-reduced-motion: reduce)" },
      (ctx) => {
        const { desktop, reduce } = ctx.conditions as { desktop: boolean; reduce: boolean };
        if (reduce) return; // static, as authored

        gsap.set(scene, { autoAlpha: 1 });
        layoutRoute();
        const tl = buildTimeline(desktop);

        const headerH = () => header?.getBoundingClientRect().height ?? 0;
        const pinStart = () => {
          const head = headerH();
          const visible = window.innerHeight - head;
          if (desktop) {
            // Whole section fits under the fixed header → pin with it fully in view; else pin its top under the header.
            return section.offsetHeight <= visible ? "bottom bottom" : `top ${head}px`;
          }
          // Stacked layout: pin so the phone, route and storefront card are all on screen together.
          const sectionTop = section.getBoundingClientRect().top;
          const cardBottom = cardBox.getBoundingClientRect().bottom - sectionTop;
          const offset = Math.max(0, Math.round(cardBottom + 16 - visible));
          return `top+=${offset} ${head}px`;
        };

        // Scene rises in as the section scrolls into view (scrubbed, reversible).
        gsap.fromTo(
          sceneArt,
          { autoAlpha: 0, y: 50 },
          {
            autoAlpha: 1,
            y: 0,
            ease: "none",
            scrollTrigger: { trigger: section, start: "top 85%", end: pinStart, scrub: true, refreshPriority: -1 },
          },
        );
        ScrollTrigger.create({
          trigger: section,
          start: pinStart,
          // Scroll distance per story: larger = slower relative to scroll.
          end: () => `+=${Math.round(window.innerHeight * (desktop ? 5.1 : 4.7))}`,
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

        const onRefresh = () => {
          layoutRoute();
          drawRoute(travel.p);
        };
        ScrollTrigger.addEventListener("refresh", onRefresh);
        return () => ScrollTrigger.removeEventListener("refresh", onRefresh);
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
