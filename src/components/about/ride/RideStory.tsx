/**
 * About page: one continuous, scroll-driven ride. The camera drops out of the clouds onto a rider seen from
 * straight above, the rider sets off, the camera swings down behind them into a chase view, and they ride
 * through the city, along the coast and on to the Pro-Bikers store, while every section of the About page
 * plays out around them. Scroll position fully determines the frame (scrubbing backwards rewinds the ride).
 *
 * Reduced motion or no WebGL2: the same content renders as a normal stacked page.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { useReducedMotion } from "@/lib/motion";
import { BeatFrame } from "./Beats";
import { cameraAt } from "./camera";
import { MeshBuilder } from "./geometry";
import { RideRenderer } from "./renderer";
import { buildBike } from "./rider";
import { buildChennaiRoute } from "./chennai";
import { curvatureAt, offsetPoint, routeAt, zoneAt } from "./route";
import { drawAtlas, drawCloud, drawGroundMask, fontsReady } from "./textures";
import {
  BEATS,
  CHAPTERS,
  DistanceMap,
  INTRO,
  beatHoldTime,
  beatIndexAt,
  beatPhase,
  chapterIndexAt,
  chapterStart,
  clamp01,
  easeOutCubic,
  easeOutExpo,
  layoutBeats,
  smoothstep,
  yearAt,
} from "./timeline";
import { ROAD, buildWorld, type World } from "./world";

const HEADER = { mobile: 80, desktop: 96 };
const LG = 1024;

function webgl2Available() {
  if (typeof window === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2");
    const ok = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/** Builds the route, timeline and world once (deterministic). */
function useRideModel() {
  return useMemo(() => {
    const layout = layoutBeats(BEATS);
    const route = buildChennaiRoute();
    const dmap = new DistanceMap(layout, route.length);
    const yearBeats = layout.beats.filter((b) => b.roadText);
    const gantryBeats = layout.beats.filter((b) => b.gantry);
    const markers = {
      years: yearBeats.map((b, i) => ({ s: dmap.at(b.start + (b.end - b.start) * 0.55) + ROAD.half, slot: i })),
      gantries: gantryBeats.map((b, i) => ({ s: dmap.at(b.start) + 34, slot: i })),
    };
    const gantryTexts = gantryBeats.map((b, i) => ({ title: b.gantry!, place: zoneAt(route, markers.gantries[i].s).name }));
    return { layout, route, dmap, markers, yearTexts: yearBeats.map((b) => b.roadText!), gantryTexts };
  }, []);
}

const RideStory = () => {
  const reduced = useReducedMotion();
  const [gl2] = useState(webgl2Available);
  const mode: "ride" | "static" = reduced || !gl2 ? "static" : "ride";
  const model = useRideModel();
  const { layout } = model;

  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [current, setCurrent] = useState(0);
  const [loaded, setLoaded] = useState<Set<number>>(() => new Set([0, 1, 2]));
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // keep photos of the current and next two beats loaded (and never unload)
  useEffect(() => {
    setLoaded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (let i = current - 1; i <= current + 2; i++)
        if (i >= 0 && i < layout.beats.length && !next.has(i)) {
          next.add(i);
          changed = true;
        }
      return changed ? next : prev;
    });
  }, [current, layout.beats.length]);

  const scrollToTime = useCallback(
    (t: number) => {
      const root = rootRef.current;
      const stage = stageRef.current;
      if (!root || !stage) return;
      const header = window.innerWidth >= LG ? HEADER.desktop : HEADER.mobile;
      const top = root.getBoundingClientRect().top + window.scrollY - header;
      window.scrollTo({ top: top + (t / 100) * stage.clientHeight, behavior: "smooth" });
    },
    [],
  );

  useLayoutEffect(() => {
    if (mode !== "ride" || failed) return;
    const root = rootRef.current!;
    const stage = stageRef.current!;
    const canvas = canvasRef.current!;
    let disposed = false;
    let renderer: RideRenderer | null = null;
    let world: World | null = null;
    let raf = 0;
    let visible = true;

    const q = <E extends Element = HTMLElement>(sel: string) => Array.from(stage.querySelectorAll<E>(sel));
    const beatEls = q("[data-beat]");
    const reveal = beatEls.map((el) => Array.from(el.querySelectorAll<HTMLElement>("[data-r]")));
    const counters = q("[data-count]");
    const odoStrips = q("[data-odo]");
    const hud = stage.querySelector<HTMLElement>("[data-hud]")!;
    const mist = stage.querySelector<HTMLElement>("[data-mist]")!;
    const sky = stage.querySelector<HTMLElement>("[data-sky]")!;
    const fill = stage.querySelector<HTMLElement>("[data-progress]")!;
    const chapterLabel = stage.querySelector<HTMLElement>("[data-chapter-label]")!;
    const chapterNum = stage.querySelector<HTMLElement>("[data-chapter-num]")!;
    const placeLabel = stage.querySelector<HTMLElement>("[data-place]")!;
    let lastPlace = "";
    const navItems = q("[data-nav]");
    const radar = stage.querySelector<HTMLCanvasElement>("[data-radar]")!;
    const radarCtx = radar.getContext("2d");

    const rider = new MeshBuilder(6000);
    const { route, dmap } = model;
    let tShown = -1;
    let tTarget = 0;
    let last = performance.now();
    let lastCurrent = -1;
    let lastChapter = -1;
    let lastYear = -1;
    let radarBase: HTMLCanvasElement | null = null;
    let mapScale = 1;
    let mapOrigin = { x: 0, z: 0 };

    const measure = () => {
      const r = root.getBoundingClientRect();
      const header = window.innerWidth >= LG ? HEADER.desktop : HEADER.mobile;
      const scrollLen = r.height - stage.clientHeight;
      return clamp01((header - r.top) / Math.max(1, scrollLen)) * layout.total;
    };

    const resize = () => {
      if (!renderer) return;
      const mobile = window.innerWidth < LG;
      const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.6 : 1.5);
      renderer.resize(stage.clientWidth, stage.clientHeight, dpr);
      const rs = radar.clientWidth;
      radar.width = Math.round(rs * Math.min(2, window.devicePixelRatio || 1));
      radar.height = radar.width;
      tShown = -1; // force a redraw
    };

    /* ── per-frame DOM: beats, counters, HUD ─────────────────────────── */
    const applyBeats = (t: number) => {
      const idx = beatIndexAt(layout, t);
      for (let i = 0; i < beatEls.length; i++) {
        const el = beatEls[i];
        if (Math.abs(i - idx) > 1) {
          if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
          continue;
        }
        const b = layout.beats[i];
        const ph = beatPhase(b, t, i === 0, i === layout.beats.length - 1);
        if (!ph.visible) {
          if (el.style.visibility !== "hidden") el.style.visibility = "hidden";
          continue;
        }
        el.style.visibility = "visible";
        const items = reveal[i];
        const n = items.length;
        const span = 0.55; // share of the enter phase used by the stagger
        items.forEach((it, k) => {
          const d = n > 1 ? (k / (n - 1)) * span : 0;
          const e = easeOutExpo(clamp01((ph.enter - d) / (1 - span)));
          const dx = n > 1 ? ((n - 1 - k) / (n - 1)) * 0.35 : 0;
          const x = easeOutCubic(clamp01((ph.exit - dx) / 0.65));
          const isImg = it.dataset.r === "img";
          const y = (1 - e) * (isImg ? 60 : 34) - x * 26;
          it.style.opacity = String(e * (1 - x));
          it.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)${isImg ? ` scale(${(1.04 - 0.04 * e).toFixed(4)})` : ""}`;
          if (isImg) it.style.clipPath = `inset(${((1 - e) * 100).toFixed(2)}% 0 0 0 round 12px)`;
        });
        if (b.layout === "stats") {
          const k = easeOutExpo(clamp01((ph.enter - 0.05) / 0.95));
          for (const c of counters) {
            const v = Number(c.dataset.count);
            const val = Math.round(v * k);
            c.textContent = `${val.toLocaleString("en-IN")}${c.dataset.suffix ?? ""}`;
          }
        }
      }
      if (idx !== lastCurrent) {
        lastCurrent = idx;
        setCurrent(idx);
      }
    };

    const applyHud = (t: number, s: number) => {
      // HUD fades in once the rider sets off
      const show = smoothstep(INTRO.descentEnd - 10, INTRO.descentEnd + 40, t);
      hud.style.opacity = String(show);
      hud.style.visibility = show < 0.01 ? "hidden" : "visible";
      fill.style.transform = `scaleX(${(t / layout.total).toFixed(4)})`;
      const ch = chapterIndexAt(layout, t);
      if (ch !== lastChapter) {
        lastChapter = ch;
        chapterLabel.textContent = CHAPTERS[ch].label;
        chapterNum.textContent = String(ch + 1).padStart(2, "0");
        navItems.forEach((n, i) => n.setAttribute("aria-current", i === ch ? "step" : "false"));
        root.querySelector("[data-live]")!.textContent = `${CHAPTERS[ch].label}`;
      }
      const place = zoneAt(route, s).name;
      if (place !== lastPlace) {
        lastPlace = place;
        placeLabel.textContent = place;
        placeLabel.animate?.([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 600, easing: "cubic-bezier(0.16,1,0.3,1)" });
      }
      const year = yearAt(layout, t);
      if (year !== lastYear) {
        lastYear = year;
        String(year)
          .split("")
          .forEach((d, i) => {
            if (odoStrips[i]) odoStrips[i].style.transform = `translate3d(0, ${-Number(d) * 10}%, 0)`;
          });
      }
      drawRadar(s);
    };

    const buildRadarBase = (w: World) => {
      const { minX, maxX, minZ, maxZ } = w.bounds;
      const size = 1400;
      mapScale = size / Math.max(maxX - minX, maxZ - minZ);
      mapOrigin = { x: minX, z: minZ };
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const g = c.getContext("2d")!;
      const X = (x: number) => (x - minX) * mapScale;
      const Z = (z: number) => (z - minZ) * mapScale;
      g.fillStyle = "#18222c";
      g.fillRect(0, 0, size, size);
      const poly = (pts: { x: number; z: number }[], fillStyle: string) => {
        if (pts.length < 3) return;
        g.fillStyle = fillStyle;
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))));
        g.closePath();
        g.fill();
      };
      poly(w.sand, "#4a4636");
      poly(w.sea, "#1d5873");
      for (const r of w.rivers) poly(r, "#1d5873");
      g.fillStyle = "#2b3742";
      for (const f of w.footprints) {
        g.save();
        g.translate(X(f.x), Z(f.z));
        g.rotate(f.yaw);
        g.fillRect((-f.w / 2) * mapScale, (-f.d / 2) * mapScale, f.w * mapScale, f.d * mapScale);
        g.restore();
      }
      g.fillStyle = "#c9cfd4";
      for (const [a, b] of w.bridges) {
        g.save();
        g.strokeStyle = "#c9cfd4";
        g.lineWidth = 20 * mapScale;
        g.beginPath();
        for (let s = a - 8; s <= b + 8; s += 2) {
          const p = routeAt(route, s);
          if (s === a - 8) g.moveTo(X(p.x), Z(p.z));
          else g.lineTo(X(p.x), Z(p.z));
        }
        g.stroke();
        g.restore();
      }
      g.strokeStyle = "#6d7a86";
      g.lineCap = "round";
      g.lineWidth = 9 * mapScale;
      for (const st of w.sideStreets) {
        g.beginPath();
        g.moveTo(X(st.ax), Z(st.az));
        g.lineTo(X(st.bx), Z(st.bz));
        g.stroke();
      }
      g.strokeStyle = "#e9eef2";
      g.lineWidth = 12 * mapScale;
      g.beginPath();
      for (let s = 0; s <= route.length; s += 4) {
        const p = routeAt(route, s);
        if (s === 0) g.moveTo(X(p.x), Z(p.z));
        else g.lineTo(X(p.x), Z(p.z));
      }
      g.stroke();
      radarBase = c;
    };

    const drawRadar = (s: number) => {
      if (!radarCtx || !radarBase || !world) return;
      const W = radar.width;
      const R = W / 2;
      const p = routeAt(route, s);
      const metres = 260; // radius shown
      const k = R / metres / mapScale; // radar px per base px
      radarCtx.save();
      radarCtx.clearRect(0, 0, W, W);
      radarCtx.beginPath();
      radarCtx.arc(R, R, R - 1, 0, Math.PI * 2);
      radarCtx.clip();
      radarCtx.translate(R, R);
      // heading up
      radarCtx.rotate(-p.h - Math.PI / 2);
      radarCtx.scale(k, k);
      radarCtx.translate(-(p.x - mapOrigin.x) * mapScale, -(p.z - mapOrigin.z) * mapScale);
      radarCtx.drawImage(radarBase, 0, 0);
      // travelled route
      radarCtx.strokeStyle = "#00c2f2";
      radarCtx.lineCap = "round";
      radarCtx.lineWidth = 14 * mapScale;
      radarCtx.beginPath();
      for (let d = Math.max(0, s - 600); d <= s; d += 4) {
        const q = routeAt(route, d);
        const x = (q.x - mapOrigin.x) * mapScale;
        const z = (q.z - mapOrigin.z) * mapScale;
        if (d === Math.max(0, s - 600)) radarCtx.moveTo(x, z);
        else radarCtx.lineTo(x, z);
      }
      radarCtx.stroke();
      radarCtx.restore();
      // destination blip (clamped to the rim)
      const shop = world.shop;
      const dx = shop.x - p.x;
      const dz = shop.z - p.z;
      const ang = Math.atan2(dz, dx) - p.h - Math.PI / 2;
      const dist = Math.min(Math.hypot(dx, dz) / metres, 0.86) * R;
      const bx = R + Math.cos(ang) * dist;
      const by = R + Math.sin(ang) * dist;
      radarCtx.fillStyle = "#00c2f2";
      radarCtx.strokeStyle = "#0b1220";
      radarCtx.lineWidth = W * 0.012;
      radarCtx.beginPath();
      radarCtx.arc(bx, by, W * 0.045, 0, Math.PI * 2);
      radarCtx.fill();
      radarCtx.stroke();
      // rider arrow
      radarCtx.fillStyle = "#ffffff";
      radarCtx.beginPath();
      radarCtx.moveTo(R, R - W * 0.06);
      radarCtx.lineTo(R + W * 0.04, R + W * 0.045);
      radarCtx.lineTo(R, R + W * 0.02);
      radarCtx.lineTo(R - W * 0.04, R + W * 0.045);
      radarCtx.closePath();
      radarCtx.fill();
    };

    /* ── the loop ─────────────────────────────────────────────────────── */
    const frame = (now: number) => {
      raf = 0;
      if (disposed || !renderer || !world) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      tTarget = measure();
      if (tShown < 0 || Math.abs(tTarget - tShown) > 260) tShown = tTarget;
      else tShown += (tTarget - tShown) * (1 - Math.exp(-dt / 0.085));
      const settled = Math.abs(tTarget - tShown) < 0.02;
      if (settled) tShown = tTarget;
      const t = tShown;
      const mobile = stage.clientWidth < LG;

      const s = dmap.at(t);
      const p = routeAt(route, s);
      const pos = offsetPoint(p, 0, ROAD.lane);
      const speed = dmap.speed(t);
      const lean = Math.max(-0.32, Math.min(0.32, curvatureAt(route, s) * 7.5 * Math.min(1, speed * 1.4)));
      rider.reset();
      buildBike(rider, { x: pos.x, z: pos.z, h: p.h, lean, dist: s, rider: true });
      const cam = cameraAt(t, route, layout, dmap, world.shop, mobile);
      const cloudOpacity = 1 - smoothstep(INTRO.cloudsEnd * 0.55, INTRO.cloudsEnd * 0.95, t);
      renderer.render({ cam, rider, riderPos: [pos.x, 0, pos.z], riderHeading: p.h, time: now / 1000, cloudOpacity });

      // mist: thickest while the camera passes through the cloud layer
      const inCloud = smoothstep(620, 470, cam.altitude) * (1 - smoothstep(330, 200, cam.altitude));
      mist.style.opacity = String(inCloud * 0.8);
      // sky: keep the horizon glow on the real horizon
      const fwd = [cam.target[0] - cam.eye[0], cam.target[2] - cam.eye[2]];
      const fl = Math.hypot(fwd[0], fwd[1]) || 1;
      const hz = renderer.toScreen([cam.eye[0] + (fwd[0] / fl) * 6000, cam.eye[1] * 0.98, cam.eye[2] + (fwd[1] / fl) * 6000]);
      const horizon = hz ? Math.max(-20, Math.min(120, (hz.y / renderer.height) * 100)) : -20;
      sky.style.setProperty("--hz", `${horizon.toFixed(2)}%`);

      applyBeats(t);
      applyHud(t, s);

      const coastVisible = route.coast.some(([a, b]) => s > a - 120 && s < b + 120);
      if (visible && (!settled || coastVisible)) raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf && visible && !disposed) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    (async () => {
      try {
        await fontsReady();
        if (disposed) return;
        world = buildWorld(route, model.markers);
        const atlas = drawAtlas(model.yearTexts, model.gantryTexts);
        renderer = new RideRenderer(canvas, world, atlas, drawCloud(), drawGroundMask(world));
        buildRadarBase(world);
        resize();
        setReady(true);
        kick();
      } catch (err) {
        console.warn("[about-ride] falling back to the static page:", err);
        if (!disposed) setFailed(true);
      }
    })();

    const onScroll = () => kick();
    const ro = new ResizeObserver(() => {
      resize();
      kick();
    });
    ro.observe(stage);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) kick();
    });
    io.observe(root);
    window.addEventListener("scroll", onScroll, { passive: true });
    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      canvas.removeEventListener("webglcontextlost", onLost);
      ro.disconnect();
      io.disconnect();
      renderer?.dispose();
    };
  }, [mode, failed, model, layout]);

  /* ── static fallback ───────────────────────────────────────────────── */
  if (mode === "static" || failed) {
    return (
      <section id="journey" data-mode="static" aria-label="Our journey: the Pro-Bikers story from 1975" className="relative scroll-mt-20 bg-[#0B1220] text-white lg:scroll-mt-24">
        {layout.beats.map((b) => (
          <div key={b.id} id={b.anchor && b.anchor !== "journey" ? b.anchor : undefined} data-beat={b.id} className="scroll-mt-20 border-b border-white/5 lg:scroll-mt-24 [container-type:inline-size]">
            <BeatFrame b={b} mode="static" load />
          </div>
        ))}
      </section>
    );
  }

  const total = layout.total;
  return (
    <section
      id="journey"
      ref={rootRef}
      data-mode="ride"
      data-total={total}
      aria-label="Our journey: the Pro-Bikers story from 1975"
      className="relative scroll-mt-20 bg-[#0B1220] [--stage-h:calc(100svh-5rem)] lg:scroll-mt-24 lg:[--stage-h:calc(100svh-6rem)]"
      style={{ height: `calc(var(--stage-h) * ${(1 + total / 100).toFixed(3)})` }}
    >
      <style>{`
        @keyframes ridecue { 0% { transform: translateY(-100%); } 100% { transform: translateY(200%); } }
        @keyframes ridein { from { opacity: 0; transform: translate3d(0, 44px, 0); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
        [data-beat="intro"] [data-r] { animation: ridein 1.3s cubic-bezier(0.16, 1, 0.3, 1) backwards; }
        [data-beat="intro"] [data-r]:nth-of-type(1) { animation-delay: 0.15s; }
        [data-beat="intro"] h1 [data-r]:nth-child(1) { animation-delay: 0.3s; }
        [data-beat="intro"] h1 [data-r]:nth-child(2) { animation-delay: 0.42s; }
        [data-beat="intro"] h1 [data-r]:nth-child(3) { animation-delay: 0.54s; }
        [data-beat="intro"] [data-cue] { animation-delay: 1s; }
        [data-sky] { background: linear-gradient(to bottom, #6fa6cf 0%, #a9c9de calc(var(--hz, 40%) - 30%), #e4dccd calc(var(--hz, 40%) - 2%), #eddec9 var(--hz, 40%), #eddec9 100%); }
        [data-nav][aria-current="step"] [data-dot] { background: #fff; transform: scale(1.35); }
      `}</style>
      {/* header deep links land on their beat: 1u = 1% of the stage height */}
      {layout.beats
        .filter((b) => b.anchor && b.anchor !== "journey")
        .map((b) => (
          <span
            key={b.anchor}
            id={b.anchor}
            aria-hidden="true"
            className="pointer-events-none absolute left-0 h-px w-px scroll-mt-20 lg:scroll-mt-24"
            style={{ top: `calc(var(--stage-h) * ${(beatHoldTime(b) / 100).toFixed(3)})` }}
          />
        ))}

      <div ref={stageRef} className="sticky top-20 h-[var(--stage-h)] overflow-hidden [container-type:size] lg:top-24">
        <div data-sky aria-hidden className="absolute inset-0" />
        <canvas ref={canvasRef} aria-hidden className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`} />
        {/* film: vignette + soft grain-free tone */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_45%,transparent_55%,rgba(8,14,26,0.38)_100%)]" />
        <div data-mist aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_50%,rgba(255,255,255,0.95),rgba(240,244,248,0.85)_60%,rgba(230,236,242,0.7))]" style={{ opacity: 0 }} />

        {/* beats */}
        {layout.beats.map((b, i) => (
          <div key={b.id} data-beat={b.id} data-hold={beatHoldTime(b).toFixed(1)} className="pointer-events-none absolute inset-0" style={{ visibility: i === 0 ? "visible" : "hidden" }}>
            <BeatFrame b={b} mode="ride" load={loaded.has(i)} />
          </div>
        ))}

        {/* HUD */}
        <div data-hud className="pointer-events-none absolute inset-0" style={{ opacity: 0, visibility: "hidden" }}>
          <div className="absolute left-4 top-3 flex items-center gap-3 rounded-full bg-[#0b1220]/70 py-1.5 pl-3 pr-4 text-white ring-1 ring-white/10 backdrop-blur-sm lg:left-[4cqw] lg:top-5">
            <span data-chapter-num className="font-heading text-[11px] font-bold tabular-nums tracking-[0.2em] text-white/70">
              01
            </span>
            <span aria-hidden className="h-px w-6 bg-white/50" />
            <span data-chapter-label className="font-heading text-[11px] font-bold uppercase tracking-[0.28em] [text-shadow:0_1px_10px_rgba(0,0,0,0.35)]">
              Our Journey
            </span>
          </div>
          {/* where the rider is in Chennai */}
          <p className="absolute left-4 top-[46px] flex max-w-[calc(100%-118px)] items-center gap-1.5 text-white lg:left-[4cqw] lg:top-[62px] lg:max-w-none">
            <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#5fd8f7] [filter:drop-shadow(0_1px_4px_rgba(0,0,0,0.5))]" />
            <span data-place className="truncate font-heading text-[10px] font-bold uppercase tracking-[0.18em] [text-shadow:0_1px_8px_rgba(0,0,0,0.65)] lg:text-[11px]">
              Anna Salai · Mount Road
            </span>
          </p>
          <div className="absolute right-4 top-3 flex flex-col items-end gap-2 lg:right-[4cqw] lg:top-5">
            <div className="flex items-center gap-2 rounded-full bg-[#0b1220]/70 py-1 pl-3 pr-3.5 text-white ring-1 ring-white/10 backdrop-blur-sm">
              <span className="font-heading text-[9px] font-bold uppercase tracking-[0.25em] text-[#5fd8f7]">Year</span>
              <span className="flex h-[1.1em] overflow-hidden font-heading text-[17px] font-black leading-[1.1] tabular-nums lg:text-[20px]" aria-hidden>
                {[0, 1, 2, 3].map((d) => (
                  <span key={d} className="relative block h-full w-[0.62em]">
                    <span data-odo className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-700 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)]">
                      {Array.from({ length: 10 }, (_, k) => (
                        <span key={k} className="block h-[1.1em] text-center">
                          {k}
                        </span>
                      ))}
                    </span>
                  </span>
                ))}
              </span>
            </div>
          </div>
          <canvas
            data-radar
            aria-hidden
            className="absolute right-4 top-14 h-[72px] w-[72px] rounded-full shadow-[0_8px_30px_rgba(0,0,0,0.35)] ring-2 ring-white/80 lg:bottom-5 lg:left-[2.2cqw] lg:right-auto lg:top-auto lg:h-[104px] lg:w-[104px]"
          />
          {/* chapter nav (desktop) */}
          <nav aria-label="About chapters" className="pointer-events-auto absolute right-[1.2cqw] top-1/2 hidden -translate-y-1/2 lg:block">
            <ol className="space-y-3 rounded-full bg-[#0b1220]/55 px-2 py-3 backdrop-blur-sm">
              {CHAPTERS.map((c, i) => (
                <li key={c.id}>
                  <button
                    type="button"
                    data-nav
                    aria-current={i === 0 ? "step" : "false"}
                    onClick={() => scrollToTime(chapterStart(layout, c.id))}
                    className="group relative flex h-3 w-3 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <span data-navlabel className="pointer-events-none absolute right-6 translate-x-1 whitespace-nowrap rounded-full bg-[#0b1220]/80 px-2.5 py-1 font-heading text-[10px] font-bold uppercase tracking-[0.2em] text-white opacity-0 transition-all duration-300 [text-shadow:0_1px_8px_rgba(0,0,0,0.5)] group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                      {c.label}
                    </span>
                    <span data-dot aria-hidden className="block h-1.5 w-1.5 rounded-full bg-white/55 ring-1 ring-black/20 transition-transform duration-300" />
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
            <div data-progress className="h-full origin-left bg-gradient-to-r from-[#00a8d6] to-[#5fd8f7]" style={{ transform: "scaleX(0)" }} />
          </div>
        </div>
        <p data-live className="sr-only" aria-live="polite" />
      </div>
    </section>
  );
};

export default RideStory;
