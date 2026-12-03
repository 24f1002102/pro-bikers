/**
 * The ride's road: a centre line built from straights and constant-radius turns, sampled every STEP metres.
 * Coordinates are metres on the ground plane (x, z); y is up. Heading 0 points along +x, and a positive turn
 * rotates the heading towards +z. Everything here is pure and deterministic (unit-tested).
 */

export type District = "old" | "coast" | "city" | "modern";

/** Where a stretch of road is: shown in the HUD and on the gantry signs, and used to dress the city. */
export interface Zone {
  name: string;
  district: District;
}

export type RouteCmd =
  | ({ kind: "straight"; len: number; coast?: boolean } & Partial<Zone>)
  | ({ kind: "turn"; deg: number; radius: number; coast?: boolean } & Partial<Zone>);

export interface Route {
  /** Total length in metres. */
  length: number;
  step: number;
  xs: Float32Array;
  zs: Float32Array;
  /** Unwrapped heading in radians (continuous across turns, safe to interpolate). */
  hs: Float32Array;
  /** Distance ranges [from, to] that run along the coast. */
  coast: [number, number][];
  /** Distance ranges [from, to] that are straight (used to place junctions and props). */
  straights: [number, number][];
  /** Named stretches of road, in order. */
  zones: ({ from: number; to: number } & Zone)[];
}

export const STEP = 0.5;

export function buildRoute(cmds: RouteCmd[], step = STEP, start: { x: number; z: number; h: number } = { x: 0, z: 0, h: 0 }): Route {
  const xs: number[] = [start.x];
  const zs: number[] = [start.z];
  const hs: number[] = [start.h];
  const coast: [number, number][] = [];
  const straights: [number, number][] = [];
  const zones: Route["zones"] = [];
  let x = start.x;
  let z = start.z;
  let h = start.h;
  let s = 0;
  for (const c of cmds) {
    const from = s;
    const len = c.kind === "straight" ? c.len : (Math.abs(c.deg) * Math.PI * c.radius) / 180;
    const n = Math.max(1, Math.round(len / step));
    const ds = len / n;
    const dh = c.kind === "turn" ? ((c.deg * Math.PI) / 180) / n : 0;
    for (let i = 0; i < n; i++) {
      // midpoint integration keeps arcs exact enough at 0.5 m steps
      const hm = h + dh / 2;
      x += Math.cos(hm) * ds;
      z += Math.sin(hm) * ds;
      h += dh;
      xs.push(x);
      zs.push(z);
      hs.push(h);
    }
    s += len;
    if (c.coast) {
      const last = coast[coast.length - 1];
      if (last && Math.abs(last[1] - from) < 1e-6) last[1] = s;
      else coast.push([from, s]);
    }
    if (c.kind === "straight") straights.push([from, s]);
    if (c.name) {
      const last = zones[zones.length - 1];
      if (last && last.name === c.name) last.to = s;
      else zones.push({ from, to: s, name: c.name, district: c.district ?? "city" });
    }
  }
  // Resample to an exact uniform step so lookups are a single index.
  const total = s;
  const count = Math.floor(total / step) + 1;
  const cum: number[] = [0];
  for (let i = 1; i < xs.length; i++) cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  const rx = new Float32Array(count);
  const rz = new Float32Array(count);
  const rh = new Float32Array(count);
  let j = 0;
  for (let i = 0; i < count; i++) {
    const target = (i * step * cum[cum.length - 1]) / total;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (target - cum[j]) / seg));
    rx[i] = xs[j] + (xs[j + 1] - xs[j]) * t;
    rz[i] = zs[j] + (zs[j + 1] - zs[j]) * t;
    rh[i] = hs[j] + (hs[j + 1] - hs[j]) * t;
  }
  return { length: (count - 1) * step, step, xs: rx, zs: rz, hs: rh, coast, straights, zones };
}

/**
 * Converts a polyline into straights joined by tangent arcs (corner radius clamped to fit the segments).
 * Segment i (from point i to i+1) carries meta[i].
 */
export function polylineToCmds(pts: { x: number; z: number }[], meta: ({ coast?: boolean; radius?: number } & Zone)[]): { cmds: RouteCmd[]; start: { x: number; z: number; h: number } } {
  const dirs = pts.slice(1).map((p, i) => {
    const dx = p.x - pts[i].x;
    const dz = p.z - pts[i].z;
    const l = Math.hypot(dx, dz);
    return { x: dx / l, z: dz / l, len: l };
  });
  const cut: number[] = new Array(pts.length).fill(0);
  const turns: { deg: number; radius: number }[] = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = dirs[i - 1];
    const b = dirs[i];
    const th = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
    let r = meta[i].radius ?? 18;
    const tanHalf = Math.tan(Math.abs(th) / 2);
    const maxT = 0.45 * Math.min(a.len, b.len);
    if (r * tanHalf > maxT) r = maxT / Math.max(tanHalf, 1e-6);
    cut[i] = r * tanHalf;
    turns.push({ deg: (th * 180) / Math.PI, radius: r });
  }
  const cmds: RouteCmd[] = [];
  for (let i = 0; i < dirs.length; i++) {
    const m = meta[i];
    const zone = { name: m.name, district: m.district, coast: m.coast };
    cmds.push({ kind: "straight", len: dirs[i].len - cut[i] - cut[i + 1], ...zone });
    if (i < turns.length && Math.abs(turns[i].deg) > 0.01) cmds.push({ kind: "turn", deg: turns[i].deg, radius: turns[i].radius, ...{ name: meta[i + 1].name, district: meta[i + 1].district, coast: m.coast && meta[i + 1].coast } });
  }
  return { cmds, start: { x: pts[0].x, z: pts[0].z, h: Math.atan2(dirs[0].z, dirs[0].x) } };
}

export function zoneAt(r: Route, s: number): Route["zones"][number] {
  for (const z of r.zones) if (s < z.to) return z;
  return r.zones[r.zones.length - 1];
}

export interface RoutePoint {
  x: number;
  z: number;
  /** Heading in radians. */
  h: number;
}

export function routeAt(r: Route, s: number): RoutePoint {
  const f = Math.min(Math.max(s, 0), r.length) / r.step;
  const i = Math.min(Math.floor(f), r.xs.length - 2);
  const t = f - i;
  return {
    x: r.xs[i] + (r.xs[i + 1] - r.xs[i]) * t,
    z: r.zs[i] + (r.zs[i + 1] - r.zs[i]) * t,
    h: r.hs[i] + (r.hs[i + 1] - r.hs[i]) * t,
  };
}

/** Signed curvature (rad/m), averaged over ±2 m. */
export function curvatureAt(r: Route, s: number): number {
  const a = routeAt(r, s - 2).h;
  const b = routeAt(r, s + 2).h;
  return (b - a) / 4;
}

/** Heading averaged over [s - back, s + ahead]: the camera's smoothed yaw, so turns sweep instead of snapping. */
export function smoothHeading(r: Route, s: number, back = 12, ahead = 4, samples = 9): number {
  let sum = 0;
  for (let i = 0; i < samples; i++) sum += routeAt(r, s - back + ((back + ahead) * i) / (samples - 1)).h;
  return sum / samples;
}

/** Point offset sideways from the centre line: `side` > 0 is to the rider's right. */
export function offsetPoint(p: RoutePoint, forward: number, side: number): { x: number; z: number } {
  const fx = Math.cos(p.h);
  const fz = Math.sin(p.h);
  // right-hand vector (seen from above with +y up, heading towards +z is a "right" turn)
  const rx = -fz;
  const rz = fx;
  return { x: p.x + fx * forward + rx * side, z: p.z + fz * forward + rz * side };
}

/** Distance from (x, z) to the route centre line, using a coarse spatial grid built once per route. */
export class RouteIndex {
  private cell = 20;
  private grid = new Map<string, number[]>();
  constructor(private pts: { x: number; z: number }[]) {
    pts.forEach((p, i) => {
      const k = this.key(p.x, p.z);
      const list = this.grid.get(k);
      if (list) list.push(i);
      else this.grid.set(k, [i]);
    });
  }
  private key(x: number, z: number) {
    return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
  }
  /** Nearest distance, searching `reach` cells around (good up to reach*cell metres). */
  distance(x: number, z: number, reach = 2): number {
    return this.nearest(x, z, reach).d;
  }
  /** Nearest point index and distance. */
  nearest(x: number, z: number, reach = 2): { d: number; i: number } {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let best = Infinity;
    let bi = -1;
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++) {
        const list = this.grid.get(`${cx + i},${cz + j}`);
        if (!list) continue;
        for (const idx of list) {
          const p = this.pts[idx];
          const d = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d < best) {
            best = d;
            bi = idx;
          }
        }
      }
    return { d: Math.sqrt(best), i: bi };
  }
}

export function routePoints(r: Route, every = 2): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let s = 0; s <= r.length; s += every) out.push(routeAt(r, s));
  return out;
}
