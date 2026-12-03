/**
 * Low-poly road bike and rider, rebuilt every frame from a pose (pedal and wheel angles come from the distance
 * ridden, so scrolling backwards pedals backwards). Local frame: f = forward, y = up, r = rider's right.
 */
import { MAT, MeshBuilder, hex, solveTwoBone, type RGB, type V3 } from "./geometry";

export interface BikePose {
  x: number;
  z: number;
  /** Heading (rad). */
  h: number;
  /** Lean (rad), positive to the right. */
  lean: number;
  /** Distance ridden (m): drives wheel and crank rotation. */
  dist: number;
  rider: boolean;
  /** Frame colour override (display bikes at the shop). */
  frame?: RGB;
}

const C = {
  frame: hex("#0d1117"),
  accent: hex("#00a8d6"),
  tire: hex("#121417"),
  rim: hex("#2b3038"),
  spoke: hex("#9aa3ad"),
  metal: hex("#b9c0c8"),
  saddle: hex("#15181c"),
  jersey: hex("#00a8d6"),
  jerseyDark: hex("#0a6f8f"),
  shorts: hex("#111317"),
  skin: hex("#8a5a3c"),
  helmet: hex("#f4f6f8"),
  shoe: hex("#eef1f4"),
  glove: hex("#16191d"),
};

const WHEEL_R = 0.335;

export function buildBike(mb: MeshBuilder, pose: BikePose) {
  const ch = Math.cos(pose.h);
  const sh = Math.sin(pose.h);
  const cl = Math.cos(pose.lean);
  const sl = Math.sin(pose.lean);
  /** local (f, y, r) → world */
  const P = (f: number, y: number, r: number): V3 => {
    const r2 = r * cl + y * sl;
    const y2 = -r * sl + y * cl;
    return [pose.x + f * ch - r2 * sh, y2, pose.z + f * sh + r2 * ch];
  };
  const frame = pose.frame ?? C.frame;
  const tube = (a: V3, b: V3, r: number, col: RGB, sides = 6, rb = r, caps = false) => mb.tube(a, b, r, col, sides, MAT.plain, rb, caps);

  const wheelAngle = -pose.dist / WHEEL_R;
  const crank = -pose.dist / (WHEEL_R * 2.7);

  /* wheels */
  for (const ax of [-0.5, 0.5]) {
    const N = 18;
    const ring = (rad: number, col: RGB, w: number) => {
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2;
        const a1 = ((i + 1) / N) * Math.PI * 2;
        tube(P(ax + Math.cos(a0) * rad, WHEEL_R + Math.sin(a0) * rad, 0), P(ax + Math.cos(a1) * rad, WHEEL_R + Math.sin(a1) * rad, 0), w, col, 5);
      }
    };
    ring(0.318, C.tire, 0.026);
    ring(0.27, C.rim, 0.03);
    for (let i = 0; i < 6; i++) {
      const a = wheelAngle + (i / 6) * Math.PI * 2;
      tube(P(ax, WHEEL_R, 0), P(ax + Math.cos(a) * 0.25, WHEEL_R + Math.sin(a) * 0.25, 0), 0.007, C.spoke, 3);
    }
    // a cyan rim decal that visibly rotates
    const a = wheelAngle;
    tube(P(ax + Math.cos(a) * 0.27, WHEEL_R + Math.sin(a) * 0.27, -0.012), P(ax + Math.cos(a + 0.5) * 0.27, WHEEL_R + Math.sin(a + 0.5) * 0.27, -0.012), 0.031, C.accent, 5);
    tube(P(ax, WHEEL_R, -0.05), P(ax, WHEEL_R, 0.05), 0.022, C.metal, 6);
  }

  /* frame */
  const R: V3 = P(-0.5, WHEEL_R, 0);
  const BB = P(-0.06, 0.29, 0);
  const S = P(-0.2, 0.82, 0);
  const HT = P(0.38, 0.86, 0);
  const HB = P(0.42, 0.7, 0);
  tube(BB, S, 0.024, frame);
  tube(S, HT, 0.022, frame);
  tube(BB, HB, 0.03, C.accent);
  tube(HB, HT, 0.03, frame);
  for (const side of [-0.06, 0.06]) {
    tube(BB, P(-0.5, WHEEL_R, side), 0.014, frame);
    tube(S, P(-0.5, WHEEL_R, side), 0.012, frame);
    tube(HB, P(0.5, WHEEL_R, side * 0.85), 0.015, frame);
  }
  void R;
  // seat post + saddle
  tube(S, P(-0.24, 0.95, 0), 0.014, C.metal);
  tube(P(-0.36, 0.96, 0), P(-0.1, 0.955, 0), 0.04, C.saddle, 6, 0.018, true);
  // stem + bars + hoods/drops
  const stemEnd = P(0.48, 0.9, 0);
  tube(HT, stemEnd, 0.017, frame);
  tube(P(0.48, 0.9, -0.21), P(0.48, 0.9, 0.21), 0.013, C.saddle);
  for (const side of [-0.21, 0.21]) {
    tube(P(0.48, 0.9, side), P(0.57, 0.875, side), 0.014, C.saddle);
    tube(P(0.57, 0.875, side), P(0.55, 0.78, side), 0.013, C.saddle);
    tube(P(0.55, 0.78, side), P(0.47, 0.77, side), 0.013, C.saddle);
  }
  // chainring + chain
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    tube(P(-0.06 + Math.cos(a0) * 0.1, 0.29 + Math.sin(a0) * 0.1, 0.07), P(-0.06 + Math.cos(a1) * 0.1, 0.29 + Math.sin(a1) * 0.1, 0.07), 0.012, C.metal, 4);
  }
  tube(P(-0.06, 0.39, 0.07), P(-0.5, WHEEL_R + 0.04, 0.07), 0.006, C.rim, 3);
  tube(P(-0.06, 0.19, 0.07), P(-0.5, WHEEL_R - 0.04, 0.07), 0.006, C.rim, 3);

  // cranks + pedals
  const pedals: { side: number; p: V3; local: [number, number] }[] = [];
  for (const [side, phase] of [
    [0.1, 0],
    [-0.1, Math.PI],
  ] as const) {
    const a = crank + phase;
    const pf = -0.06 + Math.cos(a) * 0.17;
    const py = 0.29 + Math.sin(a) * 0.17;
    tube(P(-0.06, 0.29, side * 0.8), P(pf, py, side), 0.014, C.metal, 4);
    tube(P(pf - 0.05, py, side + Math.sign(side) * 0.02), P(pf + 0.05, py, side + Math.sign(side) * 0.02), 0.018, C.saddle, 4);
    pedals.push({ side, p: P(pf, py, side), local: [pf, py] });
  }

  if (!pose.rider) return;

  /* rider */
  const pelvis = P(-0.2, 1.02, 0);
  const neck = P(0.26, 1.36, 0);
  tube(pelvis, neck, 0.155, C.jersey, 7, 0.135, true);
  tube(P(-0.06, 1.12, 0), P(0.2, 1.31, 0), 0.165, C.jerseyDark, 7, 0.15, true);
  tube(P(-0.22, 1.0, -0.1), P(-0.22, 1.0, 0.1), 0.095, C.shorts, 6, 0.095, true);
  // head + helmet
  mb.sphere(P(0.4, 1.47, 0), 0.1, C.skin, 4, 7);
  mb.sphere(P(0.37, 1.53, 0), 0.135, C.helmet, 4, 8, MAT.plain, 0.72);
  tube(P(0.26, 1.55, 0), P(0.49, 1.53, 0), 0.03, C.accent, 5);
  // arms
  for (const side of [-0.18, 0.18]) {
    const sh2 = P(0.24, 1.35, side);
    const hand = P(0.56, 0.885, side * 1.17);
    const elbow = solveTwoBone(sh2, hand, 0.31, 0.3, sub3(P(0.1, 1.0, side * 2.2), sh2));
    tube(sh2, elbow, 0.055, C.jersey, 6, 0.045);
    tube(elbow, hand, 0.042, C.skin, 6, 0.035);
    mb.sphere(hand, 0.045, C.glove, 3, 5);
  }
  // legs
  for (const pd of pedals) {
    const hip = P(-0.2, 1.0, pd.side * 0.95);
    const ankle = P(pd.local[0] - 0.03, pd.local[1] + 0.07, pd.side);
    const knee = solveTwoBone(hip, ankle, 0.47, 0.46, sub3(P(0.6, 1.25, pd.side), hip));
    tube(hip, knee, 0.078, C.shorts, 6, 0.06);
    tube(knee, ankle, 0.055, C.skin, 6, 0.04);
    tube(P(pd.local[0] - 0.07, pd.local[1] + 0.04, pd.side), P(pd.local[0] + 0.09, pd.local[1] + 0.03, pd.side), 0.042, C.shoe, 5, 0.032, true);
  }
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
