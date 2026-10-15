import gsap from "gsap";
import mechanicImg from "@/assets/intro/mechanic-repair.webp";

/**
 * Intro frame: the wireframe mechanic servicing a bike, brought to life with hologram motion that never
 * distorts the artwork — the hands + screwdriver work back and forth (soft-masked layer), glints run
 * round the rear rim and cassette, light pulses travel along the chain and sparks flash at the tool tip.
 * (The chainring spin comes from the intro's crank, which docks onto it.)
 * Coordinates are the artwork's pixels (1473 × 1068).
 */

export const MECHANIC_SIZE = { w: 1473, h: 1068 };
/**
 * The bike in the stand is turned slightly, so its chainring is seen as an ellipse (artwork pixels).
 * The intro's crank docks onto exactly this ellipse; the artwork's own chainring and crank arm are masked
 * out underneath so only one (turning) crank is ever visible. `arm` = crank-arm length in ring units.
 */
export const MECHANIC_CHAINRING = { x: 1045.5, y: 659, rx: 61.5, ry: 84, arm: 52 };
const CRANK_ARM_HOLE = "M1040,672 L1072,654 L1108,744 L1186,744 L1186,782 L1084,782 Z"; // arm + pedal
// The pedal sits in front of the repair-stand pole; a clean stretch of the same pole (further down)
// is shifted up to patch it, so removing the pedal leaves the pole intact.
const POLE_PATCH = { x: 1106, y: 828, w: 60, h: 64, dy: -88 };

const HUB = { x: 799, y: 551 }; // rear hub / cassette
const RIM_R = 197;
const CASSETTE_R = 40;
const TOOL_TIP = { x: 609, y: 554 };
const HANDS = "M330 468 L600 438 L738 448 L742 566 L632 604 L330 612 Z";
const CHAIN_TOP = "M809 537 L1047 594";
const CHAIN_BOTTOM = "M694 694 L1046 723";
const GLINT = "#e6f8ff";
const HOLO = "#8be3ff";

export const MechanicScene = ({ idPrefix = "pb-mech" }: { idPrefix?: string }) => {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <svg viewBox={`0 0 ${MECHANIC_SIZE.w} ${MECHANIC_SIZE.h}`} className="block h-auto w-full overflow-visible" aria-hidden="true">
      <defs>
        <filter id={id("soft")} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={10} />
        </filter>
        <filter id={id("glow")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={4} result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* Base: everything but the hands (soft edge so the moving layer blends in) */}
        <mask id={id("base")} maskUnits="userSpaceOnUse" x={0} y={0} width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h}>
          <rect width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h} fill="#fff" />
          <path d={HANDS} fill="#000" filter={`url(#${id("soft")})`} />
          {/* the artwork's chainring + crank arm (replaced by the intro's turning crank) */}
          <ellipse
            cx={MECHANIC_CHAINRING.x}
            cy={MECHANIC_CHAINRING.y}
            rx={MECHANIC_CHAINRING.rx + 9}
            ry={MECHANIC_CHAINRING.ry + 9}
            fill="#000"
          />
          <path d={CRANK_ARM_HOLE} fill="#000" />
        </mask>
        <mask id={id("hands")} maskUnits="userSpaceOnUse" x={0} y={0} width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h}>
          <path d={HANDS} fill="#fff" filter={`url(#${id("soft")})`} />
        </mask>
      </defs>

      <image href={mechanicImg} width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h} mask={`url(#${id("base")})`} />
      <clipPath id={id("pole")}>
        <rect x={POLE_PATCH.x} y={POLE_PATCH.y} width={POLE_PATCH.w} height={POLE_PATCH.h} />
      </clipPath>
      <g transform={`translate(0 ${POLE_PATCH.dy})`}>
        <image href={mechanicImg} width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h} clipPath={`url(#${id("pole")})`} />
      </g>
      <g data-mech="hands">
        <image href={mechanicImg} width={MECHANIC_SIZE.w} height={MECHANIC_SIZE.h} mask={`url(#${id("hands")})`} />
      </g>

      <g filter={`url(#${id("glow")})`} fill="none" strokeLinecap="round">
        {/* Spinning glints on the rear rim and cassette */}
        <circle
          data-mech="rim-glint"
          cx={HUB.x}
          cy={HUB.y}
          r={RIM_R}
          stroke={GLINT}
          strokeWidth={5}
          strokeOpacity={0.85}
          strokeDasharray={`70 ${2 * Math.PI * RIM_R - 70}`}
        />
        <circle
          data-mech="cassette-glint"
          cx={HUB.x}
          cy={HUB.y}
          r={CASSETTE_R}
          stroke={GLINT}
          strokeWidth={4}
          strokeDasharray={`22 ${2 * Math.PI * CASSETTE_R - 22}`}
        />
        {/* Light running along the chain */}
        <path data-mech="chain" d={CHAIN_TOP} stroke={GLINT} strokeWidth={4} strokeDasharray="14 70" />
        <path data-mech="chain" d={CHAIN_BOTTOM} stroke={GLINT} strokeWidth={4} strokeDasharray="14 70" />
        {/* Sparks at the screwdriver tip */}
        <g data-mech="spark" transform={`translate(${TOOL_TIP.x} ${TOOL_TIP.y})`}>
          <path d="M-16 0 H16 M0 -16 V16 M-9 -9 L9 9 M9 -9 L-9 9" stroke={GLINT} strokeWidth={3} />
          <circle r={6} fill={GLINT} stroke="none" />
        </g>
      </g>

      {/* This bike's own crank, pinned to its chainring. Identical to the intro's loader crank (28-unit ring,
          stroke 2), so the loader can hand over to it in place; it turns via setMechanicCrank(). */}
      <g
        data-mech="crank"
        opacity={0}
        transform={`translate(${MECHANIC_CHAINRING.x} ${MECHANIC_CHAINRING.y}) scale(${MECHANIC_CHAINRING.rx / 28} ${MECHANIC_CHAINRING.ry / 28})`}
        fill="none"
        stroke={HOLO}
        strokeWidth={2}
        strokeLinecap="round"
        style={{ filter: `drop-shadow(0 0 3px ${HOLO}99)` }}
      >
        <g data-mech="crank-rot">
          <circle r={28} strokeDasharray="3 3" />
          <circle r={22} />
          <circle r={14} opacity={0.6} />
          <circle r={4.5} />
          <line x1={0} y1={0} x2={MECHANIC_CHAINRING.arm} y2={0} />
          <line x1={0} y1={0} x2={-MECHANIC_CHAINRING.arm} y2={0} opacity={0.45} />
        </g>
      </g>
    </svg>
  );
};

/** Turns the mechanic bike's own crank (degrees). */
export const createMechanicCrankRenderer = (root: Element) => {
  const rot = root.querySelector("[data-mech='crank-rot']");
  return (angleDeg: number) => rot?.setAttribute("transform", `rotate(${angleDeg})`);
};

/** Starts the looping repair motion inside `root` (call within a gsap.context so it is reverted). */
export const animateMechanic = (root: Element) => {
  const q = (sel: string) => root.querySelectorAll(`[data-mech='${sel}']`);
  // Hands + screwdriver: short working strokes along the tool axis with a little twist
  gsap.to(q("hands"), {
    keyframes: [
      { x: 6, y: -1.5, rotation: 0.6, duration: 0.18 },
      { x: -2, y: 1, rotation: -0.4, duration: 0.22 },
      { x: 4, y: -1, rotation: 0.4, duration: 0.18 },
      { x: 0, y: 0, rotation: 0, duration: 0.22 },
    ],
    svgOrigin: "360 540",
    ease: "sine.inOut",
    repeat: -1,
    repeatDelay: 0.25,
  });
  gsap.to(q("rim-glint"), { rotation: 360, svgOrigin: `${HUB.x} ${HUB.y}`, duration: 1.6, ease: "none", repeat: -1 });
  gsap.to(q("cassette-glint"), { rotation: 360, svgOrigin: `${HUB.x} ${HUB.y}`, duration: 0.9, ease: "none", repeat: -1 });
  gsap.fromTo(q("chain"), { strokeDashoffset: 0 }, { strokeDashoffset: -84, duration: 0.45, ease: "none", repeat: -1 });
  gsap.fromTo(
    q("spark"),
    { scale: 0, opacity: 0, svgOrigin: `${TOOL_TIP.x} ${TOOL_TIP.y}` },
    { keyframes: { scale: [0, 1.1, 0.4, 0], opacity: [0, 1, 0.6, 0] }, svgOrigin: `${TOOL_TIP.x} ${TOOL_TIP.y}`, duration: 0.45, repeat: -1, repeatDelay: 0.5 },
  );
};
