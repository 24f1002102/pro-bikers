import { useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import logo from "@/assets/logo.png";
import {
  PHOTO_BB,
  PHOTO_CRANK_R,
  PHOTO_RIDER_VB,
  PHOTO_RING_R,
  PhotoRider,
  createPhotoRiderRenderer,
} from "@/components/home/brand-story/PhotoRider";
import { MECHANIC_CHAINRING, MECHANIC_SIZE, MechanicScene, animateMechanic, createMechanicCrankRenderer } from "./MechanicScene";

/**
 * Landing-page intro in a wireframe-hologram style:
 * spinning crank (loader) → a mechanic repairing a bike materialises (crank docks on its chainring) →
 * a scan sweep turns it into the rider, who pedals with the wheels turning → the crank leaves the bike
 * and "writes" the real Pro-Bikers logo
 * → the logo flies into the header logo's measured position and the overlay unmounts.
 *
 * Plays on every full page load (reload); not replayed on in-app navigation back to Home.
 * Skipped entirely for prefers-reduced-motion.
 */

// Module state resets on every reload but survives SPA route changes.
let playedThisPageLoad = false;
const HEADER_LOGO_SELECTOR = 'header a[href="/"] img';

// Stage coordinates = rider image pixels (937 × 748).
const STAGE = { w: 937, h: 748 };
// Mechanic artwork fitted to the stage width, vertically centred.
const MECH_SCALE = STAGE.w / MECHANIC_SIZE.w;
const MECH_BOX = { left: 0, top: (STAGE.h - MECHANIC_SIZE.h * MECH_SCALE) / 2, width: STAGE.w };
// Pedalling rider artwork centred in the stage.
const RIDER_VB = PHOTO_RIDER_VB;
const RIDER_W = 860;
const RIDER_SCALE = RIDER_W / RIDER_VB.w;
const RIDER_BOX = { left: (STAGE.w - RIDER_W) / 2, top: (STAGE.h - RIDER_VB.h * RIDER_SCALE) / 2, width: RIDER_W };
const RING_R = 28; // crank ring radius in its own units
// Crank pose: position, uniform scale s, vertical squash sy (perspective) and arm length (ring units).
const LOADER = { x: STAGE.w / 2, y: STAGE.h / 2, s: 2.4, sy: 1, arm: 34 };
// Dock points (stage coords) — the crank lands exactly on each bike's chainring:
// the mechanic's bike (seen at an angle → elliptical ring), then the rider's bottom bracket.
const RING_EXPLODED = {
  x: MECH_BOX.left + MECHANIC_CHAINRING.x * MECH_SCALE,
  y: MECH_BOX.top + MECHANIC_CHAINRING.y * MECH_SCALE,
  s: (MECHANIC_CHAINRING.rx * MECH_SCALE) / RING_R,
  sy: MECHANIC_CHAINRING.ry / MECHANIC_CHAINRING.rx,
  arm: MECHANIC_CHAINRING.arm,
};
const RING_RIDER = {
  x: RIDER_BOX.left + (PHOTO_BB.x - RIDER_VB.x) * RIDER_SCALE,
  y: RIDER_BOX.top + (PHOTO_BB.y - RIDER_VB.y) * RIDER_SCALE,
  s: (PHOTO_RING_R * RIDER_SCALE) / RING_R,
  sy: 1,
  arm: (PHOTO_CRANK_R / PHOTO_RING_R) * RING_R, // the rider's feet sit on these arms' pedals
};
const LOGO_BOX = { x: 188.5, y: 339, w: 560, h: 70 };
const WRITE_SCALE = 1.32;

const HOLO = "#8be3ff"; // matches the wireframe line colour of the artwork

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** Stroke starts hidden; revealed by tweening strokeDashoffset 1 → 0. */
const DRAW = { pathLength: 1, style: { strokeDasharray: 1, strokeDashoffset: 1, visibility: "hidden" } } as const;

const shouldPlayIntro = () => {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !playedThisPageLoad;
};

// Feathers the artwork's rectangular edges into the overlay (fades stay clear of the bike/rider).
const FEATHER_MASK = {
  WebkitMaskImage:
    "linear-gradient(to right, transparent, #000 5%, #000 94%, transparent), linear-gradient(to bottom, transparent, #000 4%, #000 86%, transparent)",
  maskImage:
    "linear-gradient(to right, transparent, #000 5%, #000 94%, transparent), linear-gradient(to bottom, transparent, #000 4%, #000 86%, transparent)",
  WebkitMaskComposite: "source-in",
  maskComposite: "intersect",
} as const;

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

    const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
    const crankEl = q<SVGGElement>("[data-crank]");
    const ringEl = q<SVGGElement>("[data-ring]");
    const logoClip = q<SVGRectElement>("[data-logo-clip]");
    const sceneLogo = q<SVGImageElement>("[data-scene-logo]");
    const exploded = q<HTMLDivElement>("[data-holo='exploded']");
    const rider = q<HTMLDivElement>("[data-holo='rider']");
    const poseRider = createPhotoRiderRenderer(q("[data-intro-rider]"));
    const turnMechanicCrank = createMechanicCrankRenderer(exploded);
    const mechanicCrank = q<SVGGElement>("[data-mech='crank']");
    const riderCrank = q<SVGGElement>("[data-intro-rider] [data-pr='crank']");
    const arms = Array.from(root.querySelectorAll<SVGLineElement>("[data-arm]"));
    const scanH = q<HTMLDivElement>("[data-scan='h']");
    const scanV = q<HTMLDivElement>("[data-scan='v']");

    // Single source of truth for the crank; rendered every frame.
    const crank = { ...LOADER, angle: -90 };
    const render = () => {
      crankEl.setAttribute("transform", `translate(${crank.x} ${crank.y}) scale(${crank.s} ${crank.s * crank.sy})`);
      ringEl.setAttribute("transform", `rotate(${crank.angle})`);
      arms[0]?.setAttribute("x2", String(crank.arm));
      arms[1]?.setAttribute("x2", String(-crank.arm));
      poseRider(crank.angle); // the rider pedals with the crank; wheels and chain turn with it
      turnMechanicCrank(crank.angle);
    };

    const ctx = gsap.context(() => {
      render();
      gsap.ticker.add(render);

      const hidden = { top: "inset(100% 0% 0% 0%)", right: "inset(0% 100% 0% 0%)" };
      gsap.set([exploded, rider], { autoAlpha: 0 });
      gsap.set(exploded, { clipPath: hidden.top });
      gsap.set(rider, { clipPath: hidden.right });

      // Continuous pedalling, independent of the build timeline.
      const spin = gsap.to(crank, { angle: "+=360", duration: 1.15, ease: "none", repeat: -1 });
      // The mechanic works continuously while visible.
      animateMechanic(exploded);
      // Hologram hover.
      gsap.to("[data-stage-float]", { y: -6, duration: 1.8, ease: "sine.inOut", yoyo: true, repeat: -1 });

      // Restrained parallax: pointer offset on desktop only.
      const finePointer = window.matchMedia("(pointer: fine)").matches;
      const movers = finePointer
        ? ([
            ["mid", 8],
            ["front", 3],
          ] as const).map(([layer, depth]) => ({
            depth,
            x: gsap.quickTo(`[data-layer='${layer}']`, "x", { duration: 0.8, ease: "power3.out" }),
            y: gsap.quickTo(`[data-layer='${layer}']`, "y", { duration: 0.8, ease: "power3.out" }),
          }))
        : [];
      const onPointer = (e: PointerEvent) => {
        const nx = e.clientX / window.innerWidth - 0.5;
        const ny = e.clientY / window.innerHeight - 0.5;
        movers.forEach((m) => {
          m.x(-nx * m.depth * 2);
          m.y(-ny * m.depth * 2);
        });
      };
      if (finePointer) window.addEventListener("pointermove", onPointer, { passive: true });

      const tl = gsap.timeline({ onComplete: () => flyToHeader() });
      tl.timeScale(1.2);

      // Stage 1 — crank as loader
      tl.to("[data-crank-draw]", { strokeDashoffset: 0, visibility: "visible", duration: 0.5, ease: "power2.inOut", stagger: 0.05 }, 0)
        .to("[data-crank-teeth]", { opacity: 1, duration: 0.4 }, 0.15)

        // Stage 2 — the exploded bike materialises behind a rising scan line; the crank docks on its chainring
        .addLabel("materialise", 1.0)
        .set(exploded, { autoAlpha: 1 }, "materialise")
        .fromTo(scanH, { top: "98%", autoAlpha: 1 }, { top: "8%", duration: 1.0, ease: "power2.inOut" }, "materialise")
        .to(exploded, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.0, ease: "power2.inOut" }, "materialise")
        // Brief hologram flicker as it locks in
        .to(exploded, { keyframes: { opacity: [1, 0.45, 1, 0.7, 1] }, duration: 0.5, ease: "none" }, "materialise+=0.2")
        .to(scanH, { autoAlpha: 0, duration: 0.25 }, "materialise+=1.0")
        .to(crank, { ...RING_EXPLODED, duration: 0.9, ease: "power3.inOut" }, "materialise")
        // Docked: hand over to the bike's own (pixel-identical) crank, so the crank belongs to the bike
        // and is wiped away with it — it never detaches and travels between scenes.
        .set(crankEl, { opacity: 0 }, "materialise+=0.9")
        .set(mechanicCrank, { opacity: 1 }, "materialise+=0.9")

        // Stage 3 — a scan sweep assembles the parts into the rider
        .addLabel("assemble", "materialise+=1.4")
        .set(rider, { autoAlpha: 1 }, "assemble")
        .fromTo(scanV, { left: "0%", autoAlpha: 1 }, { left: "100%", duration: 1.1, ease: "power2.inOut" }, "assemble")
        .to(rider, { clipPath: "inset(0% 0% 0% 0%)", duration: 1.1, ease: "power2.inOut" }, "assemble")
        .to(exploded, { clipPath: "inset(0% 0% 0% 100%)", scale: 0.97, duration: 1.1, ease: "power2.inOut" }, "assemble")
        .to(scanV, { autoAlpha: 0, duration: 0.25 }, "assemble+=1.05")
        // (the rider brings its own crank; the hidden loader crank is parked on the rider's chainring)
        .set(crank, { ...RING_RIDER }, "assemble")

        // Ride for a beat, then the rider dematerialises top-down, leaving the crank
        .addLabel("dissolve", "assemble+=2.2")
        // Hand back from the rider's crank to the identical loader crank in place, which stays to write the logo
        .set(riderCrank, { opacity: 0 }, "dissolve")
        .set(crankEl, { opacity: 1 }, "dissolve")
        .fromTo(scanH, { top: "4%", autoAlpha: 1 }, { top: "96%", duration: 0.8, ease: "power2.in" }, "dissolve")
        .to(rider, { clipPath: "inset(100% 0% 0% 0%)", duration: 0.8, ease: "power2.in" }, "dissolve")
        .to("[data-arm]", { opacity: 0, duration: 0.3 }, "dissolve+=0.5")
        .to(scanH, { autoAlpha: 0, duration: 0.2 }, "dissolve+=0.8")
        .call(() => spin.kill(), undefined, "dissolve+=0.75")

        // Stage 5 — the crank rolls across and writes the real logo
        .to(crank, { x: LOGO_BOX.x, y: LOGO_BOX.y + LOGO_BOX.h / 2, s: WRITE_SCALE, sy: 1, duration: 0.6, ease: "power3.inOut" }, "dissolve+=0.75")
        .addLabel("write", "dissolve+=1.35");

      const roll = { p: 0 };
      const startAngle = { v: 0 };
      const rollRadius = RING_R * WRITE_SCALE;
      tl.call(() => (startAngle.v = crank.angle), undefined, "write")
        .to(
          roll,
          {
            p: 1,
            duration: 1.05,
            ease: "power2.inOut",
            onUpdate: () => {
              // Reveal edge trails the ring so the logo only ever appears behind it.
              const dist = roll.p * (LOGO_BOX.w + rollRadius);
              crank.x = LOGO_BOX.x + dist;
              crank.angle = startAngle.v + ((dist / rollRadius) * 180) / Math.PI;
              logoClip.setAttribute("width", Math.min(Math.max(dist - rollRadius, 0), LOGO_BOX.w).toFixed(2));
            },
          },
          "write",
        )
        .to(crank, { s: 0, duration: 0.3, ease: "power2.in" }, "write+=0.95");

      // Stage 6 — hand the logo to an HTML <img> and fly it onto the header logo.
      const flyToHeader = () => {
        gsap.ticker.remove(render);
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
        spin.kill();
        gsap.ticker.remove(render);
        gsap.to(root, { autoAlpha: 0, duration: 0.35, ease: "power2.out", onComplete: () => setPlaying(false) });
      };
      const onKey = (e: KeyboardEvent) => e.key === "Escape" && skip();
      const skipBtn = root.querySelector<HTMLButtonElement>("[data-skip]");
      skipBtn?.addEventListener("click", skip);
      window.addEventListener("keydown", onKey);

      return () => {
        window.removeEventListener("pointermove", onPointer);
        window.removeEventListener("keydown", onKey);
        skipBtn?.removeEventListener("click", skip);
        gsap.ticker.remove(render);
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

      {/* Midground: soft light beams */}
      <div data-layer="mid" className="pointer-events-none absolute -inset-8" style={{ color: HOLO }} aria-hidden="true">
        <div
          className="absolute inset-x-0 bottom-0 h-2/3 opacity-60"
          style={{
            background:
              "radial-gradient(ellipse 9% 60% at 38% 100%, rgba(139,227,255,.10), transparent 70%), radial-gradient(ellipse 7% 55% at 55% 100%, rgba(139,227,255,.12), transparent 70%), radial-gradient(ellipse 8% 50% at 70% 100%, rgba(139,227,255,.08), transparent 70%)",
          }}
        />
      </div>

      {/* Foreground: hologram artwork, crank, logo */}
      <div data-layer="front" className="pointer-events-none absolute inset-0 flex items-center justify-center"
        // lighten drops the artwork's dark background into the backdrop, leaving only the glowing wireframe
        style={{ mixBlendMode: "lighten" }}
        aria-hidden="true"
      >
        <div data-stage-float className="relative" style={{ width: "min(94vw, 980px, 100vh)", aspectRatio: `${STAGE.w} / ${STAGE.h}` }}>
          {/* Frame 2: mechanic repairing a bike (animated) */}
          <div
            data-holo="exploded"
            className="absolute"
            style={{
              left: pct(MECH_BOX.left, STAGE.w),
              top: pct(MECH_BOX.top, STAGE.h),
              width: pct(MECH_BOX.width, STAGE.w),
              ...FEATHER_MASK,
              visibility: "hidden",
            }}
          >
            <MechanicScene idPrefix="pb-intro-mech" />
          </div>
          {/* Frame 3: the rider, pedalling (puppet-rigged artwork; its feet ride the crank above) */}
          <div
            data-holo="rider"
            className="absolute"
            style={{
              left: pct(RIDER_BOX.left, STAGE.w),
              top: pct(RIDER_BOX.top, STAGE.h),
              width: pct(RIDER_BOX.width, STAGE.w),
              visibility: "hidden",
            }}
          >
            <PhotoRider
              data-intro-rider=""
              idPrefix="pb-intro-rider"
              crankStroke={(2 * PHOTO_RING_R) / RING_R}
              className="block h-auto w-full overflow-visible"
            />
          </div>

          {/* Scan lines */}
          <div
            data-scan="h"
            className="absolute inset-x-[6%] h-px"
            style={{ background: HOLO, boxShadow: `0 0 12px 2px ${HOLO}88`, visibility: "hidden" }}
          />
          <div
            data-scan="v"
            className="absolute inset-y-[8%] w-px"
            style={{ background: HOLO, boxShadow: `0 0 12px 2px ${HOLO}88`, visibility: "hidden" }}
          />

          <svg
            viewBox={`0 0 ${STAGE.w} ${STAGE.h}`}
            className="absolute inset-0 h-full w-full overflow-visible"
            fill="none"
            stroke={HOLO}
            strokeWidth={2}
            strokeLinecap="round"
          >
            <defs>
              <clipPath id="pb-intro-logo-clip">
                <rect data-logo-clip x={LOGO_BOX.x} y={LOGO_BOX.y - 10} width={0} height={LOGO_BOX.h + 20} />
              </clipPath>
            </defs>

            {/* Crank — the loader, then the bike's chainring, then the logo "pen" */}
            <g data-crank style={{ filter: `drop-shadow(0 0 3px ${HOLO}99)` }}>
              <g data-ring>
                <circle r={RING_R} strokeDasharray="3 3" data-crank-teeth opacity={0} />
                <circle r={22} {...DRAW} data-crank-draw />
                <circle r={14} {...DRAW} data-crank-draw opacity={0.6} />
                <circle r={4.5} {...DRAW} data-crank-draw />
                <line x1={0} y1={0} x2={34} y2={0} {...DRAW} data-crank-draw data-arm />
                <line x1={0} y1={0} x2={-34} y2={0} opacity={0.45} {...DRAW} data-crank-draw data-arm />
              </g>
            </g>

            {/* The real logo, revealed behind the rolling crank */}
            <image
              data-scene-logo
              href={logo}
              x={LOGO_BOX.x}
              y={LOGO_BOX.y}
              width={LOGO_BOX.w}
              height={LOGO_BOX.h}
              clipPath="url(#pb-intro-logo-clip)"
              preserveAspectRatio="xMidYMid meet"
            />
          </svg>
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
