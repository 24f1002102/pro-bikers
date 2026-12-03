import { createContext, useContext, type SVGProps } from "react";
import { NaturalRider } from "./NaturalRider";

/**
 * Decorative layers for the "Top brands" scroll story: a blackish-grey backdrop and a wireframe
 * hologram rider (styled after the intro artwork) that actually pedals — legs follow the cranks via
 * two-segment IK and the wheels/chain turn with them. Faces left (rides right → left).
 * Both start hidden; the scroll timeline reveals and drives them.
 */

const HOLO = "#8be3ff";

// Geometry in a right-facing 800×500 space (the group is mirrored to face left).
const BB = { x: 390, y: 365 };
const REAR = { x: 240, y: 365 };
const FRONT = { x: 580, y: 365 };
const WHEEL_R = 88;
const CRANK = 30;
const HIP = { x: 352, y: 205 };
const LEG = 106; // thigh = shin
const WHEEL_RATIO = 2.4;

type Pt = [number, number];
const fmt = (pts: Pt[]) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

/** Tapered tube between two points as a polygon (w1 at start, w2 at end). */
const tube = (x1: number, y1: number, x2: number, y2: number, w1: number, w2: number) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return fmt([
    [x1 + (nx * w1) / 2, y1 + (ny * w1) / 2],
    [x2 + (nx * w2) / 2, y2 + (ny * w2) / 2],
    [x2 - (nx * w2) / 2, y2 - (ny * w2) / 2],
    [x1 - (nx * w1) / 2, y1 - (ny * w1) / 2],
  ]);
};

/** Knee for a leg from hip to ankle, bending forward. */
const knee = (ax: number, ay: number): Pt => {
  const dx = ax - HIP.x;
  const dy = ay - HIP.y;
  const d = Math.min(Math.hypot(dx, dy), LEG * 2 - 0.01);
  const a = Math.atan2(dy, dx);
  const b = Math.acos(d / (LEG * 2));
  return [HIP.x + LEG * Math.cos(a - b), HIP.y + LEG * Math.sin(a - b)];
};

const shoe = (ax: number, ay: number, px: number, py: number) =>
  fmt([
    [ax - 9, ay - 3],
    [ax + 5, ay - 8],
    [px + 17, py - 3],
    [px + 19, py + 3],
    [ax - 7, ay + 5],
  ]);

// Mesh pattern id is per-instance so several riders (intro + brand section) can coexist.
const MeshId = createContext("pb-holo-mesh");
const useMesh = () => `url(#${useContext(MeshId)})`;

const Panel = (props: SVGProps<SVGPolygonElement> & { dim?: boolean }) => {
  const { dim, ...rest } = props;
  return <polygon fill={useMesh()} stroke={HOLO} strokeWidth={1.3} strokeOpacity={dim ? 0.5 : 0.95} strokeLinejoin="round" {...rest} />;
};

/** Curved tube drawn as a soft wide stroke under a crisp centre line. */
const CurveTube = ({ d, w = 6 }: { d: string; w?: number }) => (
  <>
    <path d={d} stroke={HOLO} strokeOpacity={0.28} strokeWidth={w} strokeLinecap="round" fill="none" />
    <path d={d} stroke={HOLO} strokeWidth={1.3} strokeLinecap="round" fill="none" />
  </>
);

const Wheel = ({ cx, cy }: { cx: number; cy: number }) => (
  <g transform={`translate(${cx} ${cy})`}>
    <circle r={WHEEL_R} fill="none" stroke={HOLO} strokeWidth={2} />
    <circle r={WHEEL_R - 4} fill="none" stroke={HOLO} strokeOpacity={0.25} strokeWidth={6} />
    <circle r={WHEEL_R - 9} fill="none" stroke={HOLO} strokeOpacity={0.7} strokeWidth={1} />
    <g data-holo-spokes>
      <circle r={WHEEL_R - 4} fill="none" stroke={HOLO} strokeOpacity={0.6} strokeWidth={1} strokeDasharray="2 4" />
      {Array.from({ length: 20 }, (_, i) => {
        const a = (i / 20) * Math.PI * 2;
        const off = i % 2 ? 0.12 : -0.12; // laced (tangential) spokes
        return (
          <line
            key={i}
            x1={Math.cos(a + off) * 6}
            y1={Math.sin(a + off) * 6}
            x2={Math.cos(a) * (WHEEL_R - 9)}
            y2={Math.sin(a) * (WHEEL_R - 9)}
            stroke={HOLO}
            strokeOpacity={0.55}
            strokeWidth={0.8}
          />
        );
      })}
    </g>
    <circle r={7} fill={useMesh()} stroke={HOLO} strokeWidth={1.3} />
    <circle r={2.5} fill={HOLO} />
  </g>
);

/**
 * The wireframe hologram rider (drawn facing right). Pose it with createRiderRenderer(svgElement).
 * Used by the brand-section story (mirrored, riding right → left) and the loading intro.
 */
export const HoloRiderSvg = ({
  mirror = true,
  meshId = "pb-holo-mesh",
  ...svgProps
}: SVGProps<SVGSVGElement> & { mirror?: boolean; meshId?: string; "data-brand"?: string }) => {
  const mesh = `url(#${meshId})`;
  return (
    <MeshId.Provider value={meshId}>
    <svg viewBox="120 80 580 400" {...svgProps}>
      <defs>
        <pattern id={meshId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
          <path d="M0 0H6M0 0V6" stroke={HOLO} strokeOpacity={0.42} strokeWidth={0.6} fill="none" />
        </pattern>
      </defs>

      {/* Drawn facing right; mirrored to face left when needed */}
      <g transform={mirror ? "translate(820 0) scale(-1 1)" : undefined}>
        {/* Far leg (behind the bike) */}
        <g opacity={0.45}>
          <Panel data-holo="thigh-far" points="" dim />
          <Panel data-holo="shin-far" points="" dim />
          <Panel data-holo="shoe-far" points="" dim />
        </g>

        <Wheel cx={REAR.x} cy={REAR.y} />
        <Wheel cx={FRONT.x} cy={FRONT.y} />

        {/* Chain */}
        <g stroke={HOLO} strokeWidth={1.2} strokeDasharray="3 2.5" fill="none" opacity={0.85}>
          <line data-holo="chain" x1={REAR.x} y1={REAR.y - 11} x2={BB.x} y2={BB.y - 27} />
          <line data-holo="chain" x1={REAR.x} y1={REAR.y + 11} x2={BB.x} y2={BB.y + 27} />
        </g>

        {/* Frame */}
        <Panel points={tube(BB.x, BB.y, REAR.x, REAR.y, 7, 5)} />
        <Panel points={tube(352, 228, REAR.x, REAR.y, 6, 4)} />
        <Panel points={tube(BB.x, BB.y, 352, 228, 9, 8)} />
        <Panel points={tube(352, 228, 520, 232, 8, 8)} />
        <Panel points={tube(BB.x, BB.y, 530, 278, 11, 9)} />
        <Panel points={tube(520, 232, 530, 280, 10, 10)} />
        <CurveTube d={`M530 278 Q547 330 ${FRONT.x} ${FRONT.y}`} w={7} />
        <Panel points={tube(352, 228, 347, 211, 6, 6)} />
        <Panel points={fmt([[320, 213], [348, 203], [378, 206], [374, 213], [348, 211], [324, 218]])} />
        <Panel points={tube(520, 232, 549, 225, 7, 6)} />
        <CurveTube d="M549 225 H566 Q585 227 583 246 Q581 263 566 263" w={6} />

        {/* Rider: torso, arm, head + helmet */}
        <Panel points="338,214 352,170 414,141 476,132 500,129 516,142 512,162 506,176 470,184 430,194 396,210 372,226" />
        <Panel points={tube(488, 151, 521, 192, 16, 12)} />
        <Panel points={tube(521, 192, 562, 226, 12, 9)} />
        <circle cx={565} cy={228} r={6.5} fill={mesh} stroke={HOLO} strokeWidth={1.3} />
        <Panel points={tube(497, 150, 506, 137, 11, 10)} />
        <ellipse cx={515} cy={124} rx={15} ry={17} fill={mesh} stroke={HOLO} strokeWidth={1.3} />
        <Panel points="492,122 494,104 506,95 526,94 542,101 549,116 546,124 528,114 508,114" />
        <path d="M500 108 L540 104 M498 116 L544 112" stroke={HOLO} strokeOpacity={0.6} strokeWidth={0.9} />
        <path d="M527 125 L545 127" stroke={HOLO} strokeWidth={1.6} strokeLinecap="round" />

        {/* Crank assembly */}
        <g data-holo="crank" transform={`translate(${BB.x} ${BB.y})`}>
          <circle r={29} fill="none" stroke={HOLO} strokeWidth={1.4} strokeDasharray="2.5 2" />
          <circle r={24} fill={mesh} stroke={HOLO} strokeWidth={1.2} />
          <circle r={14} fill="none" stroke={HOLO} strokeOpacity={0.7} strokeWidth={1} />
          <path d="M0 -14 V14 M-14 0 H14 M-10 -10 L10 10 M10 -10 L-10 10" stroke={HOLO} strokeOpacity={0.6} strokeWidth={0.9} />
          <circle r={4.5} fill={HOLO} />
        </g>
        <Panel data-holo="arm-far" points="" dim />
        <rect data-holo="pedal-far" width={18} height={5} rx={1.5} fill={mesh} stroke={HOLO} strokeOpacity={0.5} />
        <Panel data-holo="arm-near" points="" />
        <rect data-holo="pedal-near" width={18} height={5} rx={1.5} fill={mesh} stroke={HOLO} />

        {/* Near leg (in front of the bike) */}
        <Panel data-holo="thigh-near" points="" />
        <Panel data-holo="shin-near" points="" />
        <Panel data-holo="shoe-near" points="" />
      </g>
    </svg>
    </MeshId.Provider>
  );
};

export const BrandBackdrop = () => (
  <div data-brand="backdrop" className="pointer-events-none absolute inset-0 bg-[#0d1117]" style={{ visibility: "hidden" }} aria-hidden="true" />
);

export const BrandRider = () => (
  <div
    data-brand="rider-layer"
    className="pointer-events-none absolute inset-0 z-[2] overflow-hidden"
    style={{ visibility: "hidden" }}
    aria-hidden="true"
  >
    {/* Outer travels the layer's width, inner travels its own width: right edge → fully off the left, at any size. */}
    <div data-brand="rider-track" className="absolute inset-x-0 top-[17rem] md:top-40">
      <div data-brand="rider" className="w-[min(70vw,520px)]">
        {/* Natural-colour rider (replaced the wireframe/blueprint figure, which read as sloppy on screen) */}
        <NaturalRider data-brand="rider-svg" mirror className="block h-auto w-full overflow-visible" />
      </div>
    </div>
  </div>
);

/** Returns a renderer that poses the rider for a crank angle in degrees (0 = near pedal forward). */
export const createRiderRenderer = (root: Element) => {
  const get = (k: string) => root.querySelector<SVGElement>(`[data-holo='${k}']`)!;
  const crank = get("crank");
  const spokes = Array.from(root.querySelectorAll<SVGGElement>("[data-holo-spokes]"));
  const chains = Array.from(root.querySelectorAll<SVGLineElement>("[data-holo='chain']"));
  const sides = (["near", "far"] as const).map((side) => ({
    arm: get(`arm-${side}`),
    pedal: get(`pedal-${side}`),
    thigh: get(`thigh-${side}`),
    shin: get(`shin-${side}`),
    shoe: get(`shoe-${side}`),
  }));

  return (angleDeg: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    crank.setAttribute("transform", `translate(${BB.x} ${BB.y}) rotate(${angleDeg})`);
    spokes.forEach((s) => s.setAttribute("transform", `rotate(${angleDeg * WHEEL_RATIO})`));
    chains.forEach((c) => (c.style.strokeDashoffset = String(-angleDeg * 0.25)));

    sides.forEach((s, i) => {
      const a = rad + i * Math.PI;
      const px = BB.x + Math.cos(a) * CRANK;
      const py = BB.y + Math.sin(a) * CRANK;
      s.arm.setAttribute("points", tube(BB.x, BB.y, px, py, 7, 5));
      s.pedal.setAttribute("x", (px - 9).toFixed(1));
      s.pedal.setAttribute("y", (py - 2.5).toFixed(1));
      const ax = px - 2;
      const ay = py - 7;
      const [kx, ky] = knee(ax, ay);
      s.thigh.setAttribute("points", tube(HIP.x, HIP.y, kx, ky, 27, 18));
      s.shin.setAttribute("points", tube(kx, ky, ax, ay, 17, 10));
      s.shoe.setAttribute("points", shoe(ax, ay, px, py));
    });
  };
};
