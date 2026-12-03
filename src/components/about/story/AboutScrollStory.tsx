import { useLayoutEffect, useRef, useState } from "react";
import { gsap, ScrollTrigger, useReducedMotion } from "@/lib/motion";
import { SCENE_ORDER, STORY } from "./aboutStory.config";
import { formatCount, layoutScenes, odometerPositions, odometerTimeline, railLit, sceneIndexAt } from "./storyMath";
import { SceneBeacon, SceneEstablish, SceneExplore, SceneRace, SceneTracking, SceneWorkshop } from "./Scenes";
import { Grain, Odometer, ProgressRail } from "./StoryChrome";
import type { StoryMode } from "./StoryParts";

/** Diagonal clip-path wipe, right to left. Both polygons have 4 points so GSAP can interpolate them. */
const WIPE_HIDDEN = "polygon(140% 0%, 140% 0%, 140% 100%, 120% 100%)";
const WIPE_SHOWN = "polygon(-20% 0%, 140% 0%, 140% 100%, -40% 100%)";

/** Header heights (PageShell's <main> is padded by pt-20 / lg:pt-24): the story pins right under the fixed header. */
const HEADER = { mobile: 80, desktop: 96 };

/**
 * About page scroll story (scenes 1-6). One pinned stage, one master timeline scrubbed by scroll, where
 * 1 timeline second = 1vh of scroll. With prefers-reduced-motion the same scenes render as a normal vertical page.
 */
const AboutScrollStory = () => {
  const reduced = useReducedMotion();
  const mode: StoryMode = reduced ? "static" : "pinned";
  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const statsRef = useRef<HTMLSpanElement>(null);
  const [chapter, setChapter] = useState<string>(STORY.establish.chapter);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (reduced || !root || !stage) return;

    const mm = gsap.matchMedia();
    mm.add({ desktop: "(min-width: 1024px)", mobile: "(max-width: 1023.98px)" }, (ctx) => {
      const desktop = Boolean(ctx.conditions?.desktop);
      const q = <E extends Element = HTMLElement>(sel: string) => gsap.utils.toArray<E>(sel, root);
      const one = <E extends Element = HTMLElement>(sel: string) => q<E>(sel)[0];
      const inScene = <E extends Element = HTMLElement>(id: string, sel: string) => q<E>(`[data-scene="${id}"] ${sel}`);
      const first = <E extends Element = HTMLElement>(id: string, sel: string) => inScene<E>(id, sel)[0];

      const { spans, total } = layoutScenes();
      const S = Object.fromEntries(spans.map((s) => [s.id, s])) as Record<(typeof spans)[number]["id"], (typeof spans)[number]>;
      const T = STORY.transitionLength;
      const vh = () => window.innerHeight / 100;
      const tl = gsap.timeline({ defaults: { ease: "none" } });
      /** Scroll-tied numbers: tweened proxies, drawn from the timeline's own onUpdate (see renderNumbers). */
      const counters: { el: HTMLElement; proxy: { v: number }; suffix: string }[] = [];
      tl.set({}, {}, total); // pin the timeline's duration to the total scroll length

      /* ── scene stacking + cuts ─────────────────────────────────────────── */
      const scenes = SCENE_ORDER.map((id) => one(`[data-scene="${id}"]`));
      scenes.forEach((el, i) => gsap.set(el, { zIndex: i + 1, visibility: i === 0 ? "visible" : "hidden" }));
      scenes.forEach((el, i) => {
        if (i === 0) return;
        const span = spans[i];
        const at = span.start - T;
        tl.set(el, { visibility: "visible" }, at);
        if (STORY[span.id].enter === "wipe") {
          tl.fromTo(el, { clipPath: WIPE_HIDDEN }, { clipPath: WIPE_SHOWN, duration: T, ease: "power2.inOut" }, at);
        } else {
          tl.fromTo(el, { autoAlpha: 0, scale: 1.04 }, { autoAlpha: 1, scale: 1, duration: T, ease: "power1.inOut" }, at);
        }
        // once covered, stop painting the previous scene
        tl.set(scenes[i - 1], { visibility: "hidden" }, span.start);
      });

      /* ── text in/out helpers ───────────────────────────────────────────── */
      const textIn = (el: Element | undefined, at: number, dur: number) =>
        el && tl.fromTo(el, { autoAlpha: 0, y: 50 }, { autoAlpha: 1, y: 0, duration: dur, ease: "power2.out" }, at);
      const textOut = (el: Element | undefined, at: number, dur: number) =>
        el && tl.to(el, { autoAlpha: 0, y: -50, duration: dur, ease: "power2.in" }, at);

      /* ── 1 establish: crane-out zoom, intro words, scroll cue ─────────── */
      {
        const s = S.establish;
        tl.fromTo(first("establish", "[data-media]"), { scale: 1.25 }, { scale: 1, duration: s.length }, s.start);
        const cue = first("establish", "[data-cue]");
        if (cue) tl.to(cue, { autoAlpha: 0, duration: s.length * 0.1 }, s.start + s.length * 0.02);
        textOut(first("establish", "[data-text]"), s.start + s.length * 0.78, s.length * 0.18);
        // Intro (time-based, not scroll): words rise in with a stagger and un-blur.
        gsap.from(inScene("establish", "[data-word]"), {
          yPercent: 70,
          autoAlpha: 0,
          filter: "blur(8px)",
          duration: 0.9,
          stagger: 0.08,
          ease: "power3.out",
          delay: 0.15,
          clearProps: "filter",
        });
        gsap.from(first("establish", "[data-badge]"), { autoAlpha: 0, y: 16, duration: 0.6, ease: "power2.out" });
      }

      /* ── 2 tracking: right-to-left pan, sepia → colour, odometer appears ─ */
      {
        const s = S.tracking;
        const half = STORY.tracking.panPercent / 2;
        tl.fromTo(
          first("tracking", "[data-pan]"),
          { xPercent: -half, scale: STORY.tracking.panScale },
          { xPercent: half, scale: STORY.tracking.panScale, duration: s.length + T },
          s.start - T,
        );
        tl.fromTo(first("tracking", "[data-sepia]"), { opacity: 1 }, { opacity: 0, duration: s.length * 0.85 }, s.start);
        textIn(first("tracking", "[data-text]"), s.start + s.length * 0.05, s.length * 0.18);
        textOut(first("tracking", "[data-text]"), s.start + s.length * 0.82, s.length * 0.15);
      }
      const odometer = one("[data-odometer]");
      gsap.set(odometer, { autoAlpha: 0 });
      tl.fromTo(odometer, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 20, immediateRender: false }, S.tracking.start - 10);

      /* ── 3 race: horizontal (desktop) / vertical (mobile) track, 3-layer parallax ── */
      const riderInner = first("race", "[data-rider-inner]");
      {
        const s = S.race;
        const L = s.length;
        tl.fromTo(first("race", "[data-road]"), { xPercent: 0 }, { xPercent: desktop ? -45 : -30, duration: L + T }, s.start - T);
        const streaks = first("race", "[data-streaks]");
        tl.fromTo(streaks, { xPercent: 0 }, { xPercent: -60, duration: L + T }, s.start - T);
        tl.fromTo(streaks, { opacity: 0 }, { opacity: 0.9, duration: T }, s.start - T * 0.5);
        tl.to(streaks, { opacity: 0, duration: L * 0.08 }, s.end - L * 0.1);

        const track = first("race", "[data-track]");
        const axis = desktop ? "xPercent" : "yPercent";
        gsap.set(track, { [axis]: 0 });
        tl.to(track, { [axis]: -100 / 3, duration: L * 0.18, ease: "power2.inOut" }, s.start + L * 0.32);
        tl.to(track, { [axis]: (-100 / 3) * 2, duration: L * 0.18, ease: "power2.inOut" }, s.start + L * 0.62);

        const rider = first("race", "[data-rider]");
        tl.fromTo(rider, { xPercent: -170 }, { xPercent: 0, duration: T + L * 0.08, ease: "power2.out" }, s.start - T);
        tl.to(rider, { xPercent: 190, duration: L * 0.08, ease: "power2.in" }, s.end - L * 0.08);

        const word = first("race", "[data-wordmark]");
        const streak = first("race", "[data-wordmark-streak]");
        tl.fromTo(word, { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: L * 0.1, ease: "power2.out" }, s.start + L * 0.82);
        tl.fromTo(streak, { xPercent: -150, opacity: 1 }, { xPercent: 480, opacity: 0, duration: L * 0.12, ease: "power2.out" }, s.start + L * 0.82);
      }

      /* ── 4 workshop: motion stops, slow push-in, callouts + leader lines ── */
      {
        const s = S.workshop;
        const L = s.length;
        tl.fromTo(first("workshop", "[data-media]"), { scale: 1 }, { scale: 1.06, duration: L + T }, s.start - T);
        textIn(first("workshop", "[data-text]"), s.start + L * 0.04, L * 0.18);
        textOut(first("workshop", "[data-text]"), s.start + L * 0.85, L * 0.14);
        const cards = inScene("workshop", "[data-callout]");
        const lines = inScene<SVGPathElement>("workshop", "[data-leader]");
        const dots = inScene<SVGCircleElement>("workshop", "[data-leader-dot]");
        cards.forEach((card, i) => {
          const at = s.start + L * (0.12 + i * 0.16);
          tl.fromTo(card, { autoAlpha: 0, x: 60 }, { autoAlpha: 1, x: 0, duration: L * 0.2, ease: "power2.out" }, at);
          if (lines[i]) tl.fromTo(lines[i], { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: L * 0.24 }, at + L * 0.06);
          if (dots[i]) tl.fromTo(dots[i], { autoAlpha: 0, scale: 0, transformOrigin: "50% 50%" }, { autoAlpha: 1, scale: 1, duration: L * 0.06 }, at + L * 0.28);
        });
      }

      /* ── 5 explore: image drifts slower than the text, scroll-tied counters ── */
      {
        const s = S.explore;
        const L = s.length;
        tl.fromTo(first("explore", "[data-media]"), { yPercent: 0 }, { yPercent: -8, duration: L + T }, s.start - T);
        tl.fromTo(first("explore", "[data-drift]"), { yPercent: 30 }, { yPercent: -30, duration: L + T }, s.start - T);
        textIn(first("explore", "[data-text]"), s.start + L * 0.02, L * 0.16);
        textOut(first("explore", "[data-text]"), s.start + L * 0.86, L * 0.12);
        inScene("explore", "[data-counter]").forEach((el) => {
          const proxy = { v: 0 };
          counters.push({ el, proxy, suffix: el.dataset.suffix ?? "" });
          tl.fromTo(proxy, { v: 0 }, { v: Number(el.dataset.counter), duration: L * 0.5, ease: "power1.out" }, s.start + L * 0.1);
        });
      }

      /* ── 6 beacon: pull-back, cyan glow, portrait, then the title card ── */
      {
        const s = S.beacon;
        const L = s.length;
        tl.fromTo(first("beacon", "[data-media]"), { scale: 1.3 }, { scale: 1, duration: T + L * 0.75, ease: "power1.out" }, s.start - T);
        tl.fromTo(first("beacon", "[data-glow]"), { autoAlpha: 0, scale: 0.35 }, { autoAlpha: 1, scale: 1, duration: L * 0.5, ease: "power2.out" }, s.start + L * 0.08);
        tl.fromTo(first("beacon", "[data-portrait]"), { autoAlpha: 0, scale: 0.9, y: 60 }, { autoAlpha: 1, scale: 1, y: 0, duration: L * 0.2, ease: "power2.out" }, s.start + L * 0.18);
        textIn(first("beacon", "[data-text]"), s.start + L * 0.14, L * 0.18);
        tl.fromTo(inScene("beacon", "[data-award]"), { autoAlpha: 0, y: 20 }, { autoAlpha: 1, y: 0, duration: L * 0.08, stagger: L * 0.04 }, s.start + L * 0.3);
        tl.to([first("beacon", "[data-text]"), first("beacon", "[data-portrait]")], { autoAlpha: 0, duration: L * 0.1 }, s.start + L * 0.66);
        tl.fromTo(first("beacon", "[data-dim]"), { opacity: 0 }, { opacity: 0.7, duration: L * 0.15 }, s.start + L * 0.66);
        tl.fromTo(first("beacon", "[data-endcard]"), { autoAlpha: 0, y: 30, scale: 0.96 }, { autoAlpha: 1, y: 0, scale: 1, duration: L * 0.16, ease: "power2.out" }, s.start + L * 0.74);
      }

      /* ── odometer + rail ───────────────────────────────────────────────── */
      const strips = q("[data-odo-strip]");
      const railYears = q("[data-rail-year]");
      const railFill = one("[data-rail-fill]");
      const year = { v: 1975 };
      odometerTimeline(spans).forEach((k) => {
        tl.fromTo(year, { v: k.from }, { v: k.to, duration: k.end - k.start, ease: "power2.inOut", immediateRender: false }, k.start);
      });
      /*
       * Odometer, rail years and counters are drawn from the proxies on EVERY timeline render (not per-tween
       * onUpdate): ScrollTrigger renders the timeline to the end and back while measuring, and a per-tween callback
       * can leave the digits showing a year the playhead is no longer at. Writes only, no layout reads.
       */
      const renderNumbers = () => {
        odometerPositions(year.v, strips.length).forEach((p, i) => {
          strips[i].style.transform = `translate3d(0, ${-p}em, 0)`;
        });
        railLit(year.v).forEach((lit, i) => railYears[i]?.classList.toggle("is-lit", lit));
        for (const c of counters) c.el.textContent = formatCount(c.proxy.v, c.suffix);
      };
      tl.eventCallback("onUpdate", renderNumbers);
      renderNumbers();

      /* ── rider velocity skew/blur (max 2px), settles back when scrolling stops ── */
      const skewTo = riderInner ? gsap.quickTo(riderInner, "skewX", { duration: 0.35, ease: "power3.out" }) : null;
      const blur = { v: 0 };
      const setBlur = (v: number) =>
        gsap.to(blur, { v, duration: 0.3, overwrite: true, onUpdate: () => riderInner && (riderInner.style.filter = blur.v > 0.05 ? `blur(${blur.v.toFixed(2)}px)` : "") });
      const settle = gsap.delayedCall(0.15, () => {
        skewTo?.(0);
        setBlur(0);
      }).pause();

      /* ── the ScrollTrigger ─────────────────────────────────────────────── */
      let active = -1;
      const raceIndex = SCENE_ORDER.indexOf("race");
      /** Marks the current scene and its neighbours active (will-change on) and announces the chapter. */
      const applyActive = (idx: number) => {
        if (idx === active) return;
        scenes.forEach((el, i) => (el.dataset.active = String(Math.abs(i - idx) <= 1)));
        active = idx;
        setChapter(STORY[SCENE_ORDER[idx]].chapter);
      };
      const st = ScrollTrigger.create({
        trigger: root,
        start: `top ${desktop ? HEADER.desktop : HEADER.mobile}px`,
        end: () => `+=${total * vh()}`,
        pin: stage,
        pinSpacing: true,
        anticipatePin: 1,
        scrub: STORY.scrub,
        animation: tl,
        invalidateOnRefresh: true,
        onRefresh: () => {
          // "/about#stats" ("Our Impact" in the header) lands at the start of scene 5.
          if (statsRef.current) statsRef.current.style.top = `${(S.explore.start + T * 0.5) * vh()}px`;
        },
        onUpdate: (self) => {
          if (railFill) railFill.style.transform = `scaleX(${self.progress})`;
          const idx = sceneIndexAt(self.progress * total, spans);
          applyActive(idx);
          if (idx === raceIndex && skewTo) {
            const v = self.getVelocity();
            skewTo(gsap.utils.clamp(-8, 8, -v / 260));
            setBlur(Math.min(2, Math.abs(v) / 2200));
            settle.restart(true);
          }
        },
      });

      applyActive(sceneIndexAt(st.progress * total, spans));

      return () => {
        settle.kill();
        st.kill();
        scenes.forEach((el) => delete el.dataset.active);
      };
    }, root);

    return () => mm.revert();
  }, [reduced]);

  const scenes = (
    <>
      <SceneEstablish mode={mode} />
      <SceneTracking mode={mode} />
      <SceneRace mode={mode} />
      <SceneWorkshop mode={mode} />
      <SceneExplore mode={mode} />
      <SceneBeacon mode={mode} />
    </>
  );

  return (
    <section
      id="journey"
      ref={rootRef}
      aria-label="Our journey: the Pro-Bikers story from 1975"
      className="relative scroll-mt-20 bg-[#0B1220] text-white lg:scroll-mt-24"
      data-mode={mode}
    >
      {mode === "pinned" ? (
        <>
          <span ref={statsRef} id="stats" aria-hidden="true" className="pointer-events-none absolute left-0 top-0 h-px w-px scroll-mt-20 lg:scroll-mt-24" />
          <div ref={stageRef} className="relative h-[calc(100svh-5rem)] overflow-hidden [container-type:size] lg:h-[calc(100svh-6rem)]">
            {scenes}
            <Grain />
            <Odometer />
            <ProgressRail />
          </div>
          <p className="sr-only" aria-live="polite">
            {chapter}
          </p>
        </>
      ) : (
        <div>{scenes}</div>
      )}
    </section>
  );
};

export default AboutScrollStory;
