/**
 * The intro's crankset, drawn once and shared by every scene that shows it (the loader crank, the
 * mechanic's bike and the rider) so the hand-overs between scenes are pixel-identical. Modelled on a real
 * crankset seen from the drive side: a toothed chainring, a five-arm spider, two tapered crank arms set
 * 180° apart and a rounded pedal platform on each arm tip.
 *
 * Units: ring units (chainring tip radius 28). It is stroke-only; the caller supplies the transform, the
 * stroke colour/width and the rotating wrapper group (the whole crank turns with that group). Pedals sit
 * inside the rotating group, so the poser (createCrankPoser) counter-rotates them each frame to keep them
 * level, the way a real pedal stays flat.
 */

export const CRANK_RING_R = 28;
/** The far-side arm and pedal are dimmed for depth. */
const FAR_OPACITY = 0.5;

const TEETH = 40;
const R_TIP = 28;
const R_ROOT = 25;
const SPIDER_ARMS = 5;
const SPIDER_IN = 5;
const SPIDER_OUT = 21.5;
const PEDAL = { w: 20, h: 8.5, r: 2.4 };

/** Stroke starts hidden; revealed by tweening strokeDashoffset 1 → 0. */
export const DRAW = { pathLength: 1, style: { strokeDasharray: 1, strokeDashoffset: 1, visibility: "hidden" } } as const;

const pt = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;

/** Chainring outline: 40 flat-topped teeth. */
const TEETH_PATH = (() => {
  const step = (Math.PI * 2) / TEETH;
  const pts: string[] = [];
  for (let i = 0; i < TEETH; i++) {
    const c = i * step;
    pts.push(pt(R_ROOT, c - 0.5 * step), pt(R_TIP, c - 0.17 * step), pt(R_TIP, c + 0.17 * step));
  }
  return `M${pts.join(" L")} Z`;
})();

/** One spider arm along +x (hub end narrower than the ring end), rotated into place by the caller. */
const SPIDER_PATH = `M${SPIDER_IN},-1.5 L${SPIDER_OUT},-2.6 L${SPIDER_OUT},2.6 L${SPIDER_IN},1.5 Z`;

/** Tapered crank arm from the hub to its tip at x = `len` (negative = the opposite arm). */
export const crankArmPath = (len: number) => `M0,-3.4 L${len},-2.3 L${len},2.3 L0,3.4 Z`;

export const CrankArt = ({ arm, draw = false }: { arm: number; draw?: boolean }) => {
  // `draw`: strokes start hidden so the loader can draw the crank on.
  const d = draw ? { ...DRAW, "data-crank-draw": "" } : {};
  const limb = (i: 0 | 1) => {
    const len = i ? -arm : arm;
    return (
      <g data-crank-limb="" opacity={i ? FAR_OPACITY : undefined}>
        <path data-crank-arm="" d={crankArmPath(len)} strokeWidth={1.6} strokeLinejoin="round" {...d} />
        <g data-crank-pedal="" data-arm-len={arm} transform={`translate(${len} 0)`}>
          <rect x={-PEDAL.w / 2} y={-PEDAL.h / 2} width={PEDAL.w} height={PEDAL.h} rx={PEDAL.r} strokeWidth={1.6} {...d} />
          <rect x={-PEDAL.w / 2 + 2.2} y={-PEDAL.h / 2 + 2.2} width={PEDAL.w - 4.4} height={PEDAL.h - 4.4} rx={1.1} strokeWidth={1} opacity={0.6} {...d} />
          <circle r={1.9} strokeWidth={1.3} {...d} />
        </g>
      </g>
    );
  };

  return (
    <>
      <path d={TEETH_PATH} strokeWidth={1.2} strokeLinejoin="round" {...d} />
      <circle r={21.5} {...d} />
      <circle r={14.5} opacity={0.6} {...d} />
      {Array.from({ length: SPIDER_ARMS - 1 }, (_, i) => (
        <path key={i} d={SPIDER_PATH} transform={`rotate(${((i + 1) * 360) / SPIDER_ARMS})`} strokeWidth={1.2} strokeLinejoin="round" {...d} />
      ))}
      <circle r={5} {...d} />
      <circle r={2} {...d} />
      {limb(0)}
      {limb(1)}
    </>
  );
};

/**
 * Returns a poser for the crank drawn inside `root`: keeps both pedals on their arm tips and level at the
 * crank's current angle, and (optionally) resizes the arms — the loader crank changes arm length as it
 * docks onto each bike.
 */
export const createCrankPoser = (root: Element) => {
  const arms = Array.from(root.querySelectorAll("[data-crank-arm]"));
  const pedals = Array.from(root.querySelectorAll("[data-crank-pedal]"));
  let len = Number(pedals[0]?.getAttribute("data-arm-len")) || 0;
  return (angleDeg: number, armLen?: number) => {
    if (armLen !== undefined && armLen !== len) {
      len = armLen;
      arms.forEach((el, i) => el.setAttribute("d", crankArmPath(i ? -len : len)));
    }
    pedals.forEach((el, i) => el.setAttribute("transform", `translate(${i ? -len : len} 0) rotate(${(-angleDeg).toFixed(3)})`));
  };
};
