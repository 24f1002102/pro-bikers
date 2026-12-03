import type { SVGProps } from "react";

/**
 * Natural (non-blueprint) side-view road cyclist for the home page "Top brands" story.
 *
 * Drawn as vector parts, facing right, in a 1000 x 800 artboard, and posed per frame by
 * createNaturalRiderRenderer(svg)(crankAngleDeg): both legs are solved with two-bone IK so the shoes stay on the
 * pedals, the crank arms turn, and the spoke fields spin. Same contract as the old PhotoRider (props, renderer,
 * rear-hub constant), so the scroll story that drives it is unchanged.
 *
 * Colours are chosen to read on the story's near-black backdrop: light kit, cyan metallic frame, and a thin
 * rim-light edge on the black tyres.
 */

export const NATURAL_RIDER_VB = { w: 1000, h: 800 };

const REAR = { x: 245, y: 600 };
const FRONT = { x: 745, y: 600 };
const WHEEL_R = 168;
const BB = { x: 452, y: 628 };
const CRANK = 86;
const WHEEL_RATIO = 2.2; // wheel turns per crank turn

/** Rear hub as fractions of the artboard (the story mirrors this for the left-facing rider). */
export const NATURAL_REAR_HUB = { x: REAR.x / NATURAL_RIDER_VB.w, y: REAR.y / NATURAL_RIDER_VB.h };

// Rider skeleton
const HIP = { x: 372, y: 300 };
const THIGH_L = 206;
const SHIN_L = 198;
const ANKLE_FROM_PEDAL = { x: -16, y: -40 }; // ankle sits above and just behind the pedal spindle

const C = {
  skin: "#b07250",
  skinShade: "#8c5538",
  skinFar: "#7a4a33",
  bib: "#121418",
  bibHi: "#2c313b",
  bibFar: "#08090b",
  jersey: "#eef2f6",
  jerseyShade: "#c9d3df",
  navy: "#14244a",
  cyan: "#19A7DB",
  frame: "#1489c2",
  frameHi: "#6fd3f7",
  frameEdge: "#0a3c57",
  black: "#15181f",
  tyre: "#0c0d10",
  rimLight: "#4a5568",
  metal: "#9aa3ad",
  metalDark: "#5b6574",
  shoe: "#f4f6f8",
  shoeFar: "#9aa3ad",
};

/** Tapered band from a (width w1) to b (width w2), as an SVG points string. */
const tube = (ax: number, ay: number, bx: number, by: number, w1: number, w2: number) => {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / l;
  const ny = (bx - ax) / l;
  const p = (x: number, y: number) => `${x.toFixed(1)},${y.toFixed(1)}`;
  return [
    p(ax + (nx * w1) / 2, ay + (ny * w1) / 2),
    p(bx + (nx * w2) / 2, by + (ny * w2) / 2),
    p(bx - (nx * w2) / 2, by - (ny * w2) / 2),
    p(ax - (nx * w1) / 2, ay - (ny * w1) / 2),
  ].join(" ");
};

/** Highlight band along the upper/front edge of a limb (light comes from the upper right). */
const sheen = (ax: number, ay: number, bx: number, by: number, w1: number, w2: number) => {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / l;
  const ny = (bx - ax) / l;
  const side = ny < 0 ? 1 : -1; // pick the normal pointing up
  const o1 = (w1 / 2) * 0.55 * side;
  const o2 = (w2 / 2) * 0.55 * side;
  return tube(ax + nx * o1, ay + ny * o1, bx + nx * o2, by + ny * o2, w1 * 0.28, w2 * 0.28);
};

const SHOE = [
  [-50, -6],
  [-34, -38],
  [-4, -40],
  [38, -16],
  [46, -4],
  [-50, 2],
] as const;

/** Shoe outline around the pedal, rotated by the ankle angle (degrees). */
const shoePoints = (px: number, py: number, angleDeg: number) => {
  const a = (angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return SHOE.map(([x, y]) => `${(px + x * c - y * s).toFixed(1)},${(py + x * s + y * c).toFixed(1)}`).join(" ");
};

/** Pose for one leg with its pedal at `a` radians (0 = forward, clockwise positive). */
export const legPose = (a: number) => {
  const px = BB.x + CRANK * Math.cos(a);
  const py = BB.y + CRANK * Math.sin(a);
  const ankling = 10 * Math.sin(a - Math.PI / 2); // toe drops slightly through the downstroke
  const ax = px + ANKLE_FROM_PEDAL.x;
  const ay = py + ANKLE_FROM_PEDAL.y;
  const d = Math.min(Math.max(Math.hypot(ax - HIP.x, ay - HIP.y), Math.abs(THIGH_L - SHIN_L) + 1), THIGH_L + SHIN_L - 0.5);
  const phi = Math.atan2(ay - HIP.y, ax - HIP.x);
  const beta = Math.acos((THIGH_L * THIGH_L + d * d - SHIN_L * SHIN_L) / (2 * THIGH_L * d));
  const kx = HIP.x + THIGH_L * Math.cos(phi - beta); // knee bends forward
  const ky = HIP.y + THIGH_L * Math.sin(phi - beta);
  return { px, py, ax, ay, kx, ky, ankling };
};

const spokeLines = (n: number, inner: number, outer: number) =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const lace = i % 2 ? 0.12 : -0.12;
    return [Math.cos(t + lace) * inner, Math.sin(t + lace) * inner, Math.cos(t) * outer, Math.sin(t) * outer] as const;
  });

const Wheel = ({ cx, cy, k, disc }: { cx: number; cy: number; k: string; disc?: boolean }) => (
  <g>
    <circle cx={cx} cy={cy} r={WHEEL_R} fill="none" stroke={C.rimLight} strokeWidth={20} />
    <circle cx={cx} cy={cy} r={WHEEL_R} fill="none" stroke={C.tyre} strokeWidth={16} />
    <circle cx={cx} cy={cy} r={WHEEL_R - 22} fill="none" stroke={C.black} strokeWidth={28} />
    <path
      d={`M ${cx - (WHEEL_R - 22) * 0.92} ${cy - (WHEEL_R - 22) * 0.38} A ${WHEEL_R - 22} ${WHEEL_R - 22} 0 0 1 ${cx - (WHEEL_R - 22) * 0.38} ${cy - (WHEEL_R - 22) * 0.92}`}
      fill="none"
      stroke="#3a4152"
      strokeWidth={6}
      strokeLinecap="round"
    />
    <g data-nr={k} transform={`rotate(0 ${cx} ${cy})`}>
      {spokeLines(24, 11, WHEEL_R - 36).map(([x1, y1, x2, y2], i) => (
        <line key={i} x1={cx + x1} y1={cy + y1} x2={cx + x2} y2={cy + y2} stroke={C.metalDark} strokeWidth={2} />
      ))}
      {disc && <circle cx={cx} cy={cy} r={30} fill="none" stroke={C.metal} strokeWidth={5} strokeDasharray="7 5" />}
    </g>
    <circle cx={cx} cy={cy} r={13} fill={C.metal} stroke={C.metalDark} strokeWidth={3} />
  </g>
);

const tubeLine = (x1: number, y1: number, x2: number, y2: number, w = 18) => (
  <g>
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.frameEdge} strokeWidth={w + 3} strokeLinecap="round" />
    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={C.frame} strokeWidth={w} strokeLinecap="round" />
  </g>
);

export const NaturalRider = ({
  mirror = false,
  idPrefix: _idPrefix,
  style,
  ...svgProps
}: SVGProps<SVGSVGElement> & { mirror?: boolean; idPrefix?: string; "data-brand"?: string }) => {
  // initial pose (the renderer takes over on the first frame)
  const near = legPose(0);
  const far = legPose(Math.PI);
  const leg = (p: ReturnType<typeof legPose>, side: "near" | "far") => {
    const isNear = side === "near";
    return (
      <g>
        <polygon data-nr={`${side}-thigh`} points={tube(HIP.x, HIP.y, p.kx, p.ky, 78, 54)} fill={isNear ? C.bib : C.bibFar} />
        {/* rounded hip joint, so the thigh never shows a flat cut where it meets the body */}
        <circle cx={HIP.x} cy={HIP.y} r={40} fill={isNear ? C.bib : C.bibFar} />
        {isNear && <polygon data-nr="near-thigh-hi" points={sheen(HIP.x, HIP.y, p.kx, p.ky, 78, 54)} fill={C.bibHi} opacity={0.9} />}
        <polygon data-nr={`${side}-shin`} points={tube(p.kx, p.ky, p.ax, p.ay, 46, 28)} fill={isNear ? C.skin : C.skinFar} />
        {isNear && <polygon data-nr="near-shin-hi" points={sheen(p.kx, p.ky, p.ax, p.ay, 46, 28)} fill="#c98a64" opacity={0.75} />}
        <circle data-nr={`${side}-knee`} cx={p.kx} cy={p.ky} r={25} fill={isNear ? C.skin : C.skinFar} />
        <polygon data-nr={`${side}-shoe`} points={shoePoints(p.px, p.py, p.ankling)} fill={isNear ? C.shoe : C.shoeFar} stroke={isNear ? "#0b1220" : "#2a2f3a"} strokeWidth={3} strokeLinejoin="round" />
      </g>
    );
  };
  const crankArm = (p: ReturnType<typeof legPose>, side: "near" | "far") => (
    <g>
      <line data-nr={`${side}-arm`} x1={BB.x} y1={BB.y} x2={p.px} y2={p.py} stroke={side === "near" ? "#2a2f3a" : "#1a1d24"} strokeWidth={14} strokeLinecap="round" />
      <rect data-nr={`${side}-pedal`} x={p.px - 18} y={p.py - 5} width={36} height={10} rx={3} fill={side === "near" ? "#2a2f3a" : "#1a1d24"} />
    </g>
  );

  return (
    <svg viewBox={`0 0 ${NATURAL_RIDER_VB.w} ${NATURAL_RIDER_VB.h}`} aria-hidden="true" style={style} {...svgProps}>
      <g transform={mirror ? `translate(${NATURAL_RIDER_VB.w} 0) scale(-1 1)` : undefined}>
        {/* ground shadow */}
        <ellipse cx={495} cy={782} rx={360} ry={14} fill="#000" opacity={0.45} />

        {/* far arm (behind the body) */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="598,226 646,296 728,350" stroke={C.skinFar} strokeWidth={26} />
        </g>

        {/* far side: crank arm, leg */}
        {crankArm(far, "far")}
        {leg(far, "far")}

        {/* wheels */}
        <Wheel cx={REAR.x} cy={REAR.y} k="wheel-rear" />
        <Wheel cx={FRONT.x} cy={FRONT.y} k="wheel-front" disc />

        {/* drivetrain behind the frame: cassette, chain, rear derailleur */}
        <circle cx={REAR.x} cy={REAR.y} r={34} fill="#2a2f3a" stroke={C.metal} strokeWidth={3} />
        <line data-nr="chain-top" x1={REAR.x} y1={REAR.y - 34} x2={BB.x} y2={BB.y - 44} stroke={C.metal} strokeWidth={5} strokeDasharray="6 4" />
        <line data-nr="chain-bottom" x1={REAR.x + 8} y1={REAR.y + 62} x2={BB.x} y2={BB.y + 44} stroke={C.metal} strokeWidth={5} strokeDasharray="6 4" />
        <path d={`M${REAR.x - 6} ${REAR.y + 20} l22 4 l4 44 l-22 2 z`} fill="#1a1d24" stroke={C.metalDark} strokeWidth={3} />

        {/* frame */}
        {tubeLine(REAR.x, REAR.y, BB.x, BB.y, 14)}
        {tubeLine(REAR.x, REAR.y, 380, 372, 12)}
        {tubeLine(BB.x, BB.y, 372, 360, 20)}
        {tubeLine(372, 360, 668, 348, 18)}
        {tubeLine(BB.x, BB.y, 690, 432, 24)}
        {tubeLine(668, 348, 690, 432, 24)}
        {tubeLine(690, 432, FRONT.x, FRONT.y, 15)}
        <line x1={384} y1={354} x2={660} y2={343} stroke={C.frameHi} strokeWidth={4} strokeLinecap="round" opacity={0.8} />
        <line x1={466} y1={612} x2={680} y2={425} stroke={C.frameHi} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
        <line x1={672} y1={354} x2={688} y2={420} stroke={C.frameHi} strokeWidth={4} strokeLinecap="round" opacity={0.7} />

        {/* chainring + crank spider */}
        <circle cx={BB.x} cy={BB.y} r={46} fill="#1f232b" stroke={C.metal} strokeWidth={4} strokeDasharray="5 3" />
        <circle cx={BB.x} cy={BB.y} r={20} fill={C.metal} />

        {/* seatpost, saddle, stem, bars */}
        <line x1={372} y1={360} x2={362} y2={318} stroke={C.black} strokeWidth={14} strokeLinecap="round" />
        <path d="M312 316 C340 304 392 304 414 312 L410 322 C380 318 340 320 316 326 Z" fill={C.black} />
        <line x1={666} y1={344} x2={716} y2={334} stroke={C.black} strokeWidth={13} strokeLinecap="round" />
        <path d="M716 334 C752 334 760 352 754 378 C750 396 738 404 722 402" fill="none" stroke={C.black} strokeWidth={13} strokeLinecap="round" />
        <path d="M722 330 C738 322 754 326 758 340" fill="none" stroke={C.black} strokeWidth={16} strokeLinecap="round" />

        {/* rider: hips (bib shorts) and torso (jersey) */}
        <ellipse cx={366} cy={300} rx={58} ry={42} fill={C.bib} />
        {/* back line arcs from the hips to the shoulders; the belly drops toward the saddle for real volume */}
        <path d="M326 296 C348 232 452 184 588 168 C634 163 666 188 658 228 C628 268 534 316 440 350 C388 366 330 344 326 296 Z" fill={C.jersey} />
        <path d="M360 304 C398 268 474 236 562 222 C604 216 636 222 654 234 C620 266 532 310 442 342 C400 354 366 336 360 304 Z" fill={C.jerseyShade} />
        <path d="M372 306 C430 268 520 238 640 224" fill="none" stroke={C.cyan} strokeWidth={12} strokeLinecap="round" />
        <path d="M560 172 C600 166 640 170 658 196 C650 214 626 214 600 206 C584 196 570 184 560 172 Z" fill={C.navy} />

        {/* near side: crank arm + leg (in front of the bike) */}
        {crankArm(near, "near")}
        {leg(near, "near")}

        {/* neck, head, helmet, glasses */}
        <line x1={636} y1={200} x2={658} y2={184} stroke={C.skinShade} strokeWidth={28} strokeLinecap="round" />
        <circle cx={670} cy={164} r={33} fill={C.skin} />
        <path d="M662 196 C676 200 694 196 702 186" fill="none" stroke={C.skinShade} strokeWidth={6} strokeLinecap="round" />
        <path d="M626 160 C628 114 694 98 726 146 C716 154 694 156 672 152 C654 152 640 156 626 160 Z" fill="#f7f9fb" />
        <path d="M640 128 C660 112 692 110 712 124" fill="none" stroke={C.cyan} strokeWidth={8} strokeLinecap="round" />
        <path d="M630 150 C660 146 700 146 726 148" fill="none" stroke="#c9d3df" strokeWidth={4} />
        <path d="M682 160 L712 158 L708 172 L686 174 Z" fill="#0b1220" />

        {/* near arm: sleeve, forearm, glove on the hoods */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <line x1={612} y1={214} x2={656} y2={286} stroke={C.jersey} strokeWidth={42} />
          <line x1={624} y1={222} x2={650} y2={268} stroke={C.navy} strokeWidth={10} />
          <line x1={656} y1={290} x2={734} y2={340} stroke={C.skin} strokeWidth={28} />
          <line x1={666} y1={290} x2={728} y2={330} stroke="#c98a64" strokeWidth={6} opacity={0.7} />
        </g>
        <circle cx={740} cy={340} r={17} fill="#0b1220" />
      </g>
    </svg>
  );
};

/** Returns a renderer that poses the rider for a crank angle in degrees (0 = near pedal forward). */
export const createNaturalRiderRenderer = (svg: Element) => {
  const get = <T extends Element>(k: string) => svg.querySelector<T>(`[data-nr='${k}']`);
  const side = (s: "near" | "far") => ({
    thigh: get<SVGPolygonElement>(`${s}-thigh`)!,
    thighHi: get<SVGPolygonElement>(`${s}-thigh-hi`),
    shin: get<SVGPolygonElement>(`${s}-shin`)!,
    shinHi: get<SVGPolygonElement>(`${s}-shin-hi`),
    knee: get<SVGCircleElement>(`${s}-knee`)!,
    shoe: get<SVGPolygonElement>(`${s}-shoe`)!,
    arm: get<SVGLineElement>(`${s}-arm`)!,
    pedal: get<SVGRectElement>(`${s}-pedal`)!,
  });
  const legs = [
    [side("near"), 0],
    [side("far"), Math.PI],
  ] as const;
  const rear = get<SVGGElement>("wheel-rear")!;
  const front = get<SVGGElement>("wheel-front")!;
  const chains = [get<SVGLineElement>("chain-top"), get<SVGLineElement>("chain-bottom")];

  return (angleDeg: number) => {
    const a = (angleDeg * Math.PI) / 180;
    for (const [p, offset] of legs) {
      const pose = legPose(a + offset);
      p.thigh.setAttribute("points", tube(HIP.x, HIP.y, pose.kx, pose.ky, 78, 54));
      p.thighHi?.setAttribute("points", sheen(HIP.x, HIP.y, pose.kx, pose.ky, 78, 54));
      p.shin.setAttribute("points", tube(pose.kx, pose.ky, pose.ax, pose.ay, 46, 28));
      p.shinHi?.setAttribute("points", sheen(pose.kx, pose.ky, pose.ax, pose.ay, 46, 28));
      p.knee.setAttribute("cx", pose.kx.toFixed(1));
      p.knee.setAttribute("cy", pose.ky.toFixed(1));
      p.shoe.setAttribute("points", shoePoints(pose.px, pose.py, pose.ankling));
      p.arm.setAttribute("x2", pose.px.toFixed(1));
      p.arm.setAttribute("y2", pose.py.toFixed(1));
      p.pedal.setAttribute("x", (pose.px - 18).toFixed(1));
      p.pedal.setAttribute("y", (pose.py - 5).toFixed(1));
    }
    const w = (angleDeg * WHEEL_RATIO).toFixed(2);
    rear.setAttribute("transform", `rotate(${w} ${REAR.x} ${REAR.y})`);
    front.setAttribute("transform", `rotate(${w} ${FRONT.x} ${FRONT.y})`);
    chains.forEach((c) => c?.setAttribute("stroke-dashoffset", (-angleDeg * 0.4).toFixed(1)));
  };
};
