import type { SVGProps } from "react";
import riderImg from "@/assets/intro/rider-pedal.webp";
import { CrankArt, createCrankPoser } from "@/components/intro/CrankArt";

/**
 * The wireframe rider artwork (1473 × 1068) rigged as a cut-out puppet so it genuinely pedals:
 * both wheels spin as their own layers, the leg is split into thigh / shin / foot pieces that bend at
 * hip, knee and ankle (two-bone IK) so the shoe follows the pedal round the crank, and the far leg is a
 * dimmed copy driven half a turn out of phase. The artwork's own crank is masked out and redrawn so it
 * can turn. Pose it with createPhotoRiderRenderer(svg)(crankAngleDeg). All coordinates are artwork pixels.
 */

const IMG = { w: 1473, h: 1068 };
export const PHOTO_RIDER_VB = { x: 150, y: 40, w: 1140, h: 920 };
const VB_RIGHT = PHOTO_RIDER_VB.x + PHOTO_RIDER_VB.w;

export const PHOTO_BB = { x: 664, y: 784 }; // chainring / bottom-bracket centre
export const PHOTO_RING_R = 62; // chainring radius
export const PHOTO_CRANK_R = 100; // pedal circle radius
/** Rear hub as fractions of the viewBox (for callers that track the rear wheel on screen). */
export const PHOTO_REAR_HUB = { x: (387.5 - PHOTO_RIDER_VB.x) / PHOTO_RIDER_VB.w, y: (738 - PHOTO_RIDER_VB.y) / PHOTO_RIDER_VB.h };

const REAR = { cx: 387.5, cy: 738, rx: 214, ry: 207 };
const FRONT = { cx: 1046, cy: 738, rx: 206, ry: 202 };
const WHEEL_RATIO = 2.2; // wheel turns per crank turn

// Rest pose of the (near) leg in the artwork
const HIP = { x: 575, y: 315 };
const KNEE = { x: 805, y: 385 };
const ANKLE = { x: 640, y: 585 };
const PEDAL = { x: 691, y: 681 };

const THIGH = "M548,262 L600,240 L705,262 L795,300 L842,348 L842,408 L800,434 L700,418 L592,392 L548,350 Z";
const SHIN = "M770,368 L838,388 L834,444 L700,602 L628,604 L612,566 L702,464 Z";
const FOOT = "M586,574 L652,556 L705,598 L760,652 L758,692 L726,704 L668,706 L590,644 Z";
const FAR_SHOE = "M694,768 L792,772 L794,834 L698,836 Z";

/** Band polygon around the segment a→b. */
const band = (ax: number, ay: number, bx: number, by: number, w: number) => {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const nx = (-(by - ay) / l) * (w / 2);
  const ny = ((bx - ax) / l) * (w / 2);
  return `M${ax + nx},${ay + ny} L${bx + nx},${by + ny} L${bx - nx},${by - ny} L${ax - nx},${ay - ny} Z`;
};

/*
 * Wheels: the rim (and tyre) is the same all the way round, so the artwork's own rim stays put, sharp.
 * Only the spoke field inside it is replaced — by drawn spokes that turn. The parts of the bike that sit
 * inside the wheel (stays, chain, derailleur, cassette, fork, hub) are kept from the artwork, in front.
 */
const RIM_W = 36; // rim + tyre depth: everything inside this is the spoke field
const REAR_KEEP = [
  band(387, 738, 562, 478, 26), // seat stay
  band(387, 738, 664, 784, 30), // chain stay
  band(395, 708, 664, 722, 14), // chain (top)
  band(405, 840, 664, 846, 14), // chain (bottom)
  "M336,744 L430,744 L430,858 L336,858 Z", // rear derailleur
];
const FRONT_KEEP = [band(952, 505, 1047, 738, 34)]; // fork
const HUBS = [
  { cx: 387, cy: 736, r: 46 }, // rear hub + cassette
  { cx: 1047, cy: 737, r: 16 }, // front hub
];

/** Spokes in the wheel's own (elliptical) frame: rim points on the inner rim, hub ends on the flange. */
const spokes = (w: typeof REAR, n: number, hubR: number, lace: number) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const h = a + (i % 2 ? lace : -lace);
    const sx = (w.rx - RIM_W + 2) / w.rx;
    return [
      w.cx + Math.cos(h) * hubR,
      w.cy + Math.sin(h) * hubR * (w.ry / w.rx),
      w.cx + Math.cos(a) * w.rx * sx,
      w.cy + Math.sin(a) * w.ry * sx,
    ] as const;
  });

// Artwork crank (replaced by the drawn, rotating one)
const CRANK_HOLES = [
  band(PHOTO_BB.x, PHOTO_BB.y, PEDAL.x, PEDAL.y, 30), // near arm
  band(PHOTO_BB.x, PHOTO_BB.y, 745, 822, 30), // far arm
];

// Clean plate: frame tubes redrawn where a leg used to cover them (only visible through those holes)
const TUBES = [
  [545, 425, 664, 784], // seat tube
  [565, 497, 905, 470], // top tube
  [680, 778, 915, 530], // down tube
  [387, 738, 664, 784], // chain stay
  [455, 358, 578, 380], // saddle
] as const;
const CHAIN = [
  [395, 708, 664, 722],
  [405, 840, 664, 846],
] as const;

const HOLO = "#8be3ff";

export const PhotoRider = ({
  idPrefix = "pb-photo-rider",
  mirror = false,
  showCrank = true,
  crankStroke = 2.4,
  detailedCrank = false,
  style,
  ...svgProps
}: SVGProps<SVGSVGElement> & { idPrefix?: string; mirror?: boolean; showCrank?: boolean; crankStroke?: number; detailedCrank?: boolean; "data-brand"?: string }) => {
  const id = (k: string) => `${idPrefix}-${k}`;
  const url = (k: string) => `url(#${id(k)})`;
  const Art = ({ mask }: { mask: string }) => (
    <image href={riderImg} width={IMG.w} height={IMG.h} filter={url("alpha")} mask={url(mask)} />
  );
  const soft = url("soft");
  const ring = PHOTO_RING_R / 28; // drawn crank uses a 28-unit ring

  return (
    <svg
      viewBox={`${PHOTO_RIDER_VB.x} ${PHOTO_RIDER_VB.y} ${PHOTO_RIDER_VB.w} ${PHOTO_RIDER_VB.h}`}
      style={{
        WebkitMaskImage: "linear-gradient(to bottom, #000 86%, transparent 99%)",
        maskImage: "linear-gradient(to bottom, #000 86%, transparent 99%)",
        ...style,
      }}
      aria-hidden="true"
      {...svgProps}
    >
      <defs>
        {/* Brightness → alpha: the artwork's dark backdrop becomes transparent so the layers composite */}
        <filter id={id("alpha")} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0.66 2.2 0.22 0 -0.78" />
        </filter>
        <filter id={id("spoke-glow")} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation={1.6} result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={id("soft")} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation={3} />
        </filter>
        <mask id={id("base")} maskUnits="userSpaceOnUse" x={0} y={0} width={IMG.w} height={IMG.h}>
          <rect width={IMG.w} height={IMG.h} fill="#fff" />
          {/* the artwork's spoke fields (redrawn below, turning) */}
          <g fill="#000" filter={soft}>
            <ellipse cx={REAR.cx} cy={REAR.cy} rx={REAR.rx - RIM_W} ry={REAR.ry - RIM_W} />
            <ellipse cx={FRONT.cx} cy={FRONT.cy} rx={FRONT.rx - RIM_W} ry={FRONT.ry - RIM_W} />
          </g>
          <g fill="#fff" filter={soft}>
            {[...REAR_KEEP, ...FRONT_KEEP].map((d, i) => (
              <path key={i} d={d} />
            ))}
            {HUBS.map((h, i) => (
              <circle key={i} cx={h.cx} cy={h.cy} r={h.r} />
            ))}
          </g>
          <g fill="#000" filter={soft}>
            <path d={THIGH} />
            <path d={SHIN} />
            <path d={FOOT} />
            <path d={FAR_SHOE} />
            <circle cx={PHOTO_BB.x} cy={PHOTO_BB.y} r={PHOTO_RING_R + 10} />
            {CRANK_HOLES.map((d, i) => (
              <path key={i} d={d} />
            ))}
            {/* the artwork's backdrop light beams under the bike */}
            <rect x={560} y={866} width={300} height={IMG.h - 866} />
          </g>
        </mask>
        {(
          [
            ["thigh", THIGH],
            ["shin", SHIN],
            ["foot", FOOT],
          ] as const
        ).map(([k, d]) => (
          <mask key={k} id={id(k)} maskUnits="userSpaceOnUse" x={0} y={0} width={IMG.w} height={IMG.h}>
            <path d={d} fill="#fff" filter={soft} />
          </mask>
        ))}
        <clipPath id={id("holes")}>
          <path d={THIGH} />
          <path d={SHIN} />
          <path d={FOOT} />
          <path d={FAR_SHOE} />
          <circle cx={PHOTO_BB.x} cy={PHOTO_BB.y} r={PHOTO_RING_R + 10} />
          {CRANK_HOLES.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </clipPath>
      </defs>

      <g transform={mirror ? `translate(${PHOTO_RIDER_VB.x + VB_RIGHT} 0) scale(-1 1)` : undefined}>
        {/* Far leg: the same leg pieces, dimmed, behind the bike and half a crank turn out of phase */}
        <g opacity={0.5}>
          <g data-pr="far-shin">
            <Art mask="shin" />
          </g>
          <g data-pr="far-foot">
            <Art mask="foot" />
          </g>
          <g data-pr="far-thigh">
            <Art mask="thigh" />
          </g>
        </g>

        {/* Turning spoke fields (behind the frame parts and in front of the far leg) */}
        <g fill="none" stroke={HOLO} strokeLinecap="round" filter={url("spoke-glow")}>
          {(
            [
              ["wheel-rear", REAR, 28, 20, 0.3],
              ["wheel-front", FRONT, 20, 11, 0],
            ] as const
          ).map(([k, w, n, hubR, lace]) => (
            <g key={k} data-pr={k}>
              {spokes(w, n, hubR, lace).map(([x1, y1, x2, y2], i) => (
                <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={1.6} strokeOpacity={0.78} />
              ))}
            </g>
          ))}
        </g>

        <g clipPath={url("holes")} fill="none" stroke={HOLO} strokeLinecap="round">
          {TUBES.map(([x1, y1, x2, y2], i) => (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={16} strokeOpacity={0.22} />
              <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={2.5} strokeOpacity={0.85} />
            </g>
          ))}
          {CHAIN.map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={4} strokeDasharray="5 4" strokeOpacity={0.8} />
          ))}
        </g>

        <Art mask="base" />

        {showCrank && (
          <g
            transform={`translate(${PHOTO_BB.x} ${PHOTO_BB.y}) scale(${ring})`}
            fill="none"
            stroke={HOLO}
            strokeWidth={crankStroke / ring}
            style={{ filter: `drop-shadow(0 0 3px ${HOLO}99)` }}
          >
            <g data-pr="crank">
              {detailedCrank ? (
                <CrankArt arm={PHOTO_CRANK_R / ring} />
              ) : (
                <>
                  <circle r={28} strokeDasharray="3 3" />
                  <circle r={22} />
                  <circle r={14} opacity={0.6} />
                  <circle r={4.5} />
                  <line x1={0} y1={0} x2={PHOTO_CRANK_R / ring} y2={0} />
                  <line x1={0} y1={0} x2={-PHOTO_CRANK_R / ring} y2={0} opacity={0.45} />
                </>
              )}
            </g>
          </g>
        )}

        {/* Near leg, in front of the bike */}
        <g data-pr="near-shin">
          <Art mask="shin" />
        </g>
        <g data-pr="near-foot">
          <Art mask="foot" />
        </g>
        <g data-pr="near-thigh">
          <Art mask="thigh" />
        </g>
      </g>
    </svg>
  );
};

const deg = (r: number) => (r * 180) / Math.PI;
const ang = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.atan2(b.y - a.y, b.x - a.x);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y);

const L1 = dist(HIP, KNEE);
const L2 = dist(KNEE, ANKLE);
const THIGH_REST = ang(HIP, KNEE);
const SHIN_REST = ang(KNEE, ANKLE);
const FOOT_VEC = { x: PEDAL.x - ANKLE.x, y: PEDAL.y - ANKLE.y };
const PEDAL_REST = ang(PHOTO_BB, PEDAL);

/** Transforms for one leg with its pedal at `angle` (radians, 0 = forward, clockwise positive). */
const legPose = (angle: number) => {
  const px = PHOTO_BB.x + PHOTO_CRANK_R * Math.cos(angle);
  const py = PHOTO_BB.y + PHOTO_CRANK_R * Math.sin(angle);
  const ankling = 6 * Math.sin(angle - PEDAL_REST); // degrees of natural ankle movement
  const c = Math.cos((ankling * Math.PI) / 180);
  const s = Math.sin((ankling * Math.PI) / 180);
  const ax = px - (FOOT_VEC.x * c - FOOT_VEC.y * s);
  const ay = py - (FOOT_VEC.x * s + FOOT_VEC.y * c);
  // two-bone IK, knee bending forward
  const d = Math.min(Math.max(Math.hypot(ax - HIP.x, ay - HIP.y), Math.abs(L1 - L2) + 1), L1 + L2 - 0.5);
  const phi = Math.atan2(ay - HIP.y, ax - HIP.x);
  const beta = Math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d));
  const kx = HIP.x + L1 * Math.cos(phi - beta);
  const ky = HIP.y + L1 * Math.sin(phi - beta);
  return {
    thigh: `rotate(${deg(Math.atan2(ky - HIP.y, kx - HIP.x) - THIGH_REST).toFixed(3)} ${HIP.x} ${HIP.y})`,
    shin: `translate(${kx.toFixed(2)} ${ky.toFixed(2)}) rotate(${deg(Math.atan2(ay - ky, ax - kx) - SHIN_REST).toFixed(3)}) translate(${-KNEE.x} ${-KNEE.y})`,
    foot: `translate(${ax.toFixed(2)} ${ay.toFixed(2)}) rotate(${ankling.toFixed(3)}) translate(${-ANKLE.x} ${-ANKLE.y})`,
  };
};

const wheelTf = (w: typeof REAR, a: number) =>
  `translate(${w.cx} ${w.cy}) scale(1 ${w.ry / w.rx}) rotate(${a.toFixed(3)}) scale(1 ${w.rx / w.ry}) translate(${-w.cx} ${-w.cy})`;

/** Returns a renderer that poses the rider for a crank angle in degrees (0 = near pedal forward). */
export const createPhotoRiderRenderer = (svg: Element) => {
  const get = (k: string) => svg.querySelector<SVGGElement>(`[data-pr='${k}']`);
  const parts = (side: "near" | "far") => ({ thigh: get(`${side}-thigh`)!, shin: get(`${side}-shin`)!, foot: get(`${side}-foot`)! });
  const near = parts("near");
  const far = parts("far");
  const rear = get("wheel-rear")!;
  const front = get("wheel-front")!;
  const crank = get("crank");
  const poseCrank = svg.querySelector("[data-crank-pedal]") ? createCrankPoser(svg) : null; // keeps the pedals level

  return (angleDeg: number) => {
    const a = (angleDeg * Math.PI) / 180;
    ([
      [near, legPose(a)],
      [far, legPose(a + Math.PI)],
    ] as const).forEach(([p, pose]) => {
      p.thigh.setAttribute("transform", pose.thigh);
      p.shin.setAttribute("transform", pose.shin);
      p.foot.setAttribute("transform", pose.foot);
    });
    rear.setAttribute("transform", wheelTf(REAR, angleDeg * WHEEL_RATIO));
    front.setAttribute("transform", wheelTf(FRONT, angleDeg * WHEEL_RATIO));
    crank?.setAttribute("transform", `rotate(${angleDeg.toFixed(3)})`);
    poseCrank?.(angleDeg);
  };
};
