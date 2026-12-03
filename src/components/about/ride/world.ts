/**
 * Procedural city for the About ride, generated once from the route (seeded, so it is identical on every visit):
 * the main road with junctions and zebra crossings, side streets, three rows of buildings, trees, street lights,
 * parked cars, the coast (beach + sea mask), gantry signs, the 1975 Balaji Cycles shop at the start and the
 * Pro-Bikers store at the end.
 */
import { SLOTS, gantrySlot, uv, yearSlot, type Slot } from "./atlas";
import { MAT, MeshBuilder, hex, rng, shade, type RGB, type V3 } from "./geometry";
import { buildBike } from "./rider";
import { RouteIndex, offsetPoint, routeAt, routePoints, zoneAt, type District, type Route, type RoutePoint } from "./route";
import { LANDMARKS, RIVERS, project, riverPolygon, seaAndSand } from "./chennai";

export const ROAD = {
  /** Asphalt half width of the main road (two lanes + parking strip each side). */
  half: 6,
  sidewalk: 3.4,
  sideHalf: 4.4,
  sideWalk: 2.4,
  /** The rider keeps left (Indian traffic): lateral offset from the centre line. */
  lane: -2.3,
};

export interface WorldMarkers {
  /** Year painted on the road at distance s. */
  years: { s: number; slot: number }[];
  /** Gantry signs: distance + atlas slot index. */
  gantries: { s: number; slot: number }[];
}

export interface Shop {
  x: number;
  z: number;
  yaw: number;
  /** Unit vector pointing from the facade towards the road. */
  nx: number;
  nz: number;
  w: number;
  d: number;
  h: number;
}

export interface World {
  lit: MeshBuilder;
  /** pos3 + road4 (u across, v along, junction distance, half width). */
  roads: Float32Array;
  /** pos3: shadow polygons (triangles). */
  shadows: Float32Array;
  /** pos3 + uv2: atlas decals (painted years, signs). */
  decals: Float32Array;
  /** pos3 + uv2 + alpha. */
  clouds: Float32Array;
  footprints: { x: number; z: number; w: number; d: number; yaw: number; h: number }[];
  sideStreets: { ax: number; az: number; bx: number; bz: number }[];
  sea: { x: number; z: number }[];
  sand: { x: number; z: number }[];
  /** River polygons (Cooum, Adyar). */
  rivers: { x: number; z: number }[][];
  /** Distance ranges where the road is a bridge over water. */
  bridges: [number, number][];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  shop: Shop;
  start: RoutePoint;
}

const PALETTE = {
  old: ["#e9d9b8", "#d9a477", "#c98b6b", "#b8c9a8", "#d8c08f", "#e3b9a5", "#cfc6b0"].map(hex),
  city: ["#efe6d2", "#d7d0c4", "#c7826a", "#9ec4b4", "#a9c6d8", "#e1b765", "#e6aca3", "#f1efe9", "#b5aea2", "#d7c9a8"].map(hex),
  coast: ["#f3ede0", "#bfe0e0", "#f0d7a6", "#e5b8b0", "#cfe3c4"].map(hex),
  modern: ["#c8d2dc", "#a7b6c3", "#d9dee3", "#8fa3b3", "#e4e7ea"].map(hex),
  roof: ["#d9d4ca", "#cfc8bb", "#bdb5a7", "#a8553f", "#c46a4c"].map(hex),
};

export function buildWorld(route: Route, markers: WorldMarkers, seed = 1975): World {
  const rand = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length) % a.length];
  const lit = new MeshBuilder(60000);
  const pts = routePoints(route, 2);
  const index = new RouteIndex(pts);
  const sOf = (i: number) => i * 2;
  const L = route.length;
  const coastAt = (s: number) => route.coast.some(([a, b]) => s >= a - 10 && s <= b + 10);
  const district = (s: number): District => (s < 0 ? "old" : zoneAt(route, Math.min(s, L)).district);

  /* ── Chennai: sea, Marina sand, the Cooum and the Adyar ────────────── */
  const { sea, sand } = seaAndSand();
  const rivers = RIVERS.map((r) => riverPolygon(r.path));
  const riverLines = RIVERS.map((r) => r.path.map((q) => ({ ...project(q.at), w: q.w })));
  /** Distance from (x, z) to the nearest river bank (negative inside the water). */
  const riverDist = (x: number, z: number) => {
    let best = Infinity;
    for (const line of riverLines)
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i];
        const b = line[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) - (a.w + (b.w - a.w) * t) / 2;
        if (d < best) best = d;
      }
    return best;
  };
  const wet = (x: number, z: number, pad = 0) => inPoly(sea, x, z) || inPoly(sand, x, z) || riverDist(x, z) < pad;
  // the sea is east of Chennai: which side of the road faces it along the Marina
  const coastMid = route.coast.length ? (route.coast[0][0] + route.coast[route.coast.length - 1][1]) / 2 : 0;
  const cm = routeAt(route, coastMid);
  const seaSide = -Math.sin(cm.h) > 0 ? 1 : -1;
  // bridges: where the road runs over a river
  const bridges: [number, number][] = [];
  for (let s = 0; s <= L; s += 1) {
    const p = routeAt(route, s);
    if (riverDist(p.x, p.z) < 7) {
      const last = bridges[bridges.length - 1];
      if (last && s - last[1] <= 1.01) last[1] = s;
      else bridges.push([s, s]);
    }
  }
  const onBridge = (s: number, pad = 0) => bridges.some(([a, b]) => s >= a - pad && s <= b + pad);

  /* ── junctions + side streets ──────────────────────────────────────── */
  const reserved = [...markers.years.map((m) => m.s), ...markers.gantries.map((g) => g.s)];
  const junctions: number[] = [];
  for (const [a, b] of route.straights) {
    if (coastAt((a + b) / 2)) continue;
    for (let s = a + 38; s < b - 38; s += 95 + rand() * 40) {
      if (reserved.some((r) => Math.abs(r - s) < 26)) continue;
      if (onBridge(s, 30)) continue;
      if (s > L - 120 || s < 40) continue;
      junctions.push(s);
    }
  }
  const sideStreets: World["sideStreets"] = [];
  const sideSegs: { ax: number; az: number; bx: number; bz: number }[] = [];
  for (const s of junctions) {
    const p = routeAt(route, s);
    const rx = -Math.sin(p.h);
    const rz = Math.cos(p.h);
    const ends: { x: number; z: number }[] = [];
    for (const dir of [-1, 1]) {
      let reach = 0;
      for (let d = 12; d <= 150; d += 2) {
        const x = p.x + rx * d * dir;
        const z = p.z + rz * d * dir;
        const n = index.nearest(x, z, 2);
        if (n.d < 16 && Math.abs(sOf(n.i) - s) > 40) break;
        if (wet(x, z, 4)) break;
        reach = d;
      }
      ends.push({ x: p.x + rx * reach * dir, z: p.z + rz * reach * dir });
    }
    sideStreets.push({ ax: ends[0].x, az: ends[0].z, bx: ends[1].x, bz: ends[1].z });
    sideSegs.push({ ax: ends[0].x, az: ends[0].z, bx: ends[1].x, bz: ends[1].z });
  }
  const segDist = (x: number, z: number) => {
    let best = Infinity;
    for (const sg of sideSegs) {
      const dx = sg.bx - sg.ax;
      const dz = sg.bz - sg.az;
      const t = Math.max(0, Math.min(1, ((x - sg.ax) * dx + (z - sg.az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - (sg.ax + dx * t), z - (sg.az + dz * t));
      if (d < best) best = d;
    }
    return best;
  };

  /* ── road meshes ───────────────────────────────────────────────────── */
  const road: number[] = [];
  const roadPoint = (s: number): RoutePoint => {
    if (s < 0) {
      const p = routeAt(route, 0);
      return { x: p.x + Math.cos(p.h) * s, z: p.z + Math.sin(p.h) * s, h: p.h };
    }
    if (s > L) {
      const p = routeAt(route, L);
      return { x: p.x + Math.cos(p.h) * (s - L), z: p.z + Math.sin(p.h) * (s - L), h: p.h };
    }
    return routeAt(route, s);
  };
  const jDist = (s: number) => {
    let best = 99;
    for (const j of junctions) if (Math.abs(s - j) < Math.abs(best)) best = s - j;
    return best;
  };
  const W = ROAD.half + ROAD.sidewalk;
  const pushRoadQuad = (a: number[], b: number[], c: number[], d: number[]) => road.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let s = -260; s < L + 260; s += 1) {
    const p0 = roadPoint(s);
    const p1 = roadPoint(s + 1);
    const l0 = offsetPoint(p0, 0, -W);
    const r0 = offsetPoint(p0, 0, W);
    const l1 = offsetPoint(p1, 0, -W);
    const r1 = offsetPoint(p1, 0, W);
    const y = 0.05;
    pushRoadQuad(
      [l0.x, y, l0.z, -W, s, jDist(s), ROAD.half],
      [r0.x, y, r0.z, W, s, jDist(s), ROAD.half],
      [r1.x, y, r1.z, W, s + 1, jDist(s + 1), ROAD.half],
      [l1.x, y, l1.z, -W, s + 1, jDist(s + 1), ROAD.half],
    );
  }
  const SW = ROAD.sideHalf + ROAD.sideWalk;
  for (const sg of sideStreets) {
    const dx = sg.bx - sg.ax;
    const dz = sg.bz - sg.az;
    const l = Math.hypot(dx, dz);
    const fx = dx / l;
    const fz = dz / l;
    const rx = -fz;
    const rz = fx;
    const y = 0.03;
    for (let d = 0; d < l; d += 4) {
      const e = Math.min(l, d + 4);
      const a = [sg.ax + fx * d, sg.az + fz * d];
      const b = [sg.ax + fx * e, sg.az + fz * e];
      pushRoadQuad(
        [a[0] - rx * SW, y, a[1] - rz * SW, -SW, d, 99, ROAD.sideHalf],
        [a[0] + rx * SW, y, a[1] + rz * SW, SW, d, 99, ROAD.sideHalf],
        [b[0] + rx * SW, y, b[1] + rz * SW, SW, e, 99, ROAD.sideHalf],
        [b[0] - rx * SW, y, b[1] - rz * SW, -SW, e, 99, ROAD.sideHalf],
      );
    }
  }

  /* ── collision helpers ─────────────────────────────────────────────── */
  type Rect = { x: number; z: number; w: number; d: number; yaw: number; h: number };
  const placed: Rect[] = [];
  /** Real buildings only (reservations such as the plaza are not footprints). */
  const footprints: Rect[] = [];
  const cellOf = (x: number, z: number) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
  const grid = new Map<string, Rect[]>();
  const corners = (r: Rect) => {
    const c = Math.cos(r.yaw);
    const s = Math.sin(r.yaw);
    return [
      [-r.w / 2, -r.d / 2],
      [r.w / 2, -r.d / 2],
      [r.w / 2, r.d / 2],
      [-r.w / 2, r.d / 2],
    ].map(([u, v]) => ({ x: r.x + u * c - v * s, z: r.z + u * s + v * c }));
  };
  const overlaps = (a: Rect, b: Rect) => {
    const ca = corners(a);
    const cb = corners(b);
    for (const r of [a, b]) {
      for (const ang of [r.yaw, r.yaw + Math.PI / 2]) {
        const ax = Math.cos(ang);
        const az = Math.sin(ang);
        const pa = ca.map((p) => p.x * ax + p.z * az);
        const pb = cb.map((p) => p.x * ax + p.z * az);
        if (Math.max(...pa) + 0.6 < Math.min(...pb) || Math.max(...pb) + 0.6 < Math.min(...pa)) return false;
      }
    }
    return true;
  };
  const free = (r: Rect, roadClear: number) => {
    const cs = corners(r);
    const probe = [...cs, { x: r.x, z: r.z }, ...cs.map((p, i) => ({ x: (p.x + cs[(i + 1) % 4].x) / 2, z: (p.z + cs[(i + 1) % 4].z) / 2 }))];
    for (const p of probe) {
      if (index.distance(p.x, p.z, 2) < roadClear) return false;
      if (segDist(p.x, p.z) < SW + 0.8) return false;
      if (wet(p.x, p.z, 2.5)) return false;
    }
    const k = Math.floor(r.x / 40);
    const m = Math.floor(r.z / 40);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const o of grid.get(`${k + i},${m + j}`) ?? []) if (overlaps(r, o)) return false;
    return true;
  };
  const occupy = (r: Rect) => {
    placed.push(r);
    const k = cellOf(r.x, r.z);
    const list = grid.get(k);
    if (list) list.push(r);
    else grid.set(k, [r]);
  };

  /* ── landmark shops (reserved first) ───────────────────────────────── */
  const endP = routeAt(route, L - 14);
  const shopSet = ROAD.half + ROAD.sidewalk + 6 + 8;
  const shopC = offsetPoint(endP, 0, -shopSet);
  const shop: Shop = { x: shopC.x, z: shopC.z, yaw: endP.h, nx: -Math.sin(endP.h), nz: Math.cos(endP.h), w: 30, d: 16, h: 10.5 };
  occupy({ x: shop.x, z: shop.z, w: shop.w + 16, d: shop.d + 14, yaw: shop.yaw, h: shop.h });
  // open plaza across the road: the final camera stands here to frame the store
  const plazaC = offsetPoint(routeAt(route, L - 10), 0, W + 1 + 27);
  occupy({ x: plazaC.x, z: plazaC.z, w: 84, d: 54, yaw: endP.h, h: 0 });

  const startP = routeAt(route, 0);
  const balajiP = routeAt(route, 16);
  const balajiC = offsetPoint(balajiP, 0, -(W + 1 + 7));
  const balaji: Rect = { x: balajiC.x, z: balajiC.z, w: 16, d: 14, yaw: balajiP.h, h: 8 };
  occupy({ ...balaji, w: 17 });

  /* ── Chennai landmarks (reserved before the generic city) ──────────── */
  const chepauk = project(LANDMARKS.chepauk);
  const tidel = project(LANDMARKS.tidel);
  const santhome = project(LANDMARKS.santhome);
  occupy({ x: chepauk.x, z: chepauk.z, w: 34, d: 30, yaw: 0, h: 0 });
  occupy({ x: tidel.x, z: tidel.z, w: 34, d: 30, yaw: 0, h: 0 });
  occupy({ x: santhome.x, z: santhome.z, w: 14, d: 22, yaw: 0, h: 0 });

  /* ── buildings ─────────────────────────────────────────────────────── */
  const shadowTris: number[] = [];
  const SUN = { x: 0.55, z: 0.35 }; // shadow direction on the ground per metre of height
  const addShadow = (r: Rect) => {
    const cs = corners(r);
    const k = Math.min(r.h, 40) * 0.42;
    const all = [...cs, ...cs.map((p) => ({ x: p.x + SUN.x * k, z: p.z + SUN.z * k }))];
    const hull = convexHull(all);
    for (let i = 1; i < hull.length - 1; i++) shadowTris.push(hull[0].x, 0.09, hull[0].z, hull[i].x, 0.09, hull[i].z, hull[i + 1].x, 0.09, hull[i + 1].z);
  };

  const building = (r: Rect, dist: District) => {
    footprints.push(r);
    const wall =
      dist === "old" ? pick(PALETTE.old) : dist === "coast" ? pick(PALETTE.coast) : dist === "modern" ? pick(PALETTE.modern) : pick(PALETTE.city);
    const glassy = dist === "modern" && r.h > 18 && rand() < 0.7;
    const roof = glassy ? hex("#5f6f7c") : pick(PALETTE.roof);
    lit.box(r.x, r.z, 0, r.w, r.d, r.h, r.yaw, glassy ? hex("#7d99ad") : wall, roof, glassy ? MAT.glass : r.h > 4.5 ? MAT.wall : MAT.plain, MAT.plain);
    // parapet band + roof furniture
    if (!glassy && r.h > 4) {
      lit.box(r.x, r.z, r.h, r.w + 0.3, r.d + 0.3, 0.5, r.yaw, shade(wall, 0.92), shade(roof, 1.04));
      const c = Math.cos(r.yaw);
      const s = Math.sin(r.yaw);
      if (rand() < 0.65) {
        const u = (rand() - 0.5) * r.w * 0.5;
        const v = (rand() - 0.5) * r.d * 0.5;
        const tx = r.x + u * c - v * s;
        const tz = r.z + u * s + v * c;
        lit.tube([tx, r.h + 0.5, tz], [tx, r.h + 1.9, tz], 0.75, hex("#1d2024"), 8, MAT.plain, 0.75, true);
      }
      if (rand() < 0.5) {
        const u = (rand() - 0.5) * r.w * 0.4;
        const v = (rand() - 0.5) * r.d * 0.4;
        lit.box(r.x + u * c - v * s, r.z + u * s + v * c, r.h + 0.5, 3, 3.4, 2.4, r.yaw, shade(wall, 0.9), shade(roof, 0.95), MAT.plain);
      }
    } else if (glassy) {
      lit.box(r.x, r.z, r.h, r.w * 0.6, r.d * 0.6, 2.2, r.yaw, hex("#c9d1d8"), hex("#8f9aa3"));
    }
    addShadow(r);
  };

  // Row 1 and row 2 along both sides of the route.
  for (const side of [-1, 1]) {
    for (const row of [0, 1, 2]) {
      let s = -160 + rand() * 6;
      while (s < L + 120) {
        const dist = district(Math.min(s, L));
        const w = dist === "modern" ? 16 + rand() * 12 : dist === "coast" ? 9 + rand() * 7 : 9 + rand() * 11;
        const d = dist === "modern" ? 16 + rand() * 10 : 10 + rand() * 12;
        const h =
          dist === "old"
            ? 5 + rand() * 7
            : dist === "coast"
              ? 3.5 + rand() * 6
              : dist === "modern"
                ? 14 + rand() * (row === 0 ? 30 : 46)
                : 7 + rand() * (row === 0 ? 16 : 28);
        const mid = Math.min(s + w / 2, L + 200);
        const p = roadPoint(mid);
        if (dist === "coast" && side === seaSide) {
          s += 30;
          continue;
        }
        const off = W + 1.2 + row * 26 + d / 2 + (row > 0 ? rand() * 4 : 0);
        const c = offsetPoint(p, 0, side * off);
        const r: Rect = { x: c.x, z: c.z, w, d, yaw: p.h, h };
        if (free(r, W + 1)) {
          occupy(r);
          building(r, dist);
          s += w + 0.6 + rand() * 2.4;
        } else s += 3;
      }
    }
  }
  // Filler blocks further out (the city seen from the air).
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  }
  const bounds = { minX: minX - 420, maxX: maxX + 420, minZ: minZ - 420, maxZ: maxZ + 420 };
  const coarse = routePoints(route, 10);
  for (let x = bounds.minX + 120; x < bounds.maxX - 120; x += 24) {
    for (let z = bounds.minZ + 120; z < bounds.maxZ - 120; z += 24) {
      const jx = x + (rand() - 0.5) * 10;
      const jz = z + (rand() - 0.5) * 10;
      let d2 = Infinity;
      let ci = 0;
      for (let k = 0; k < coarse.length; k++) {
        const q = (coarse[k].x - jx) ** 2 + (coarse[k].z - jz) ** 2;
        if (q < d2) {
          d2 = q;
          ci = k;
        }
      }
      const d = Math.sqrt(d2);
      const n = { i: ci * 5 };
      if (d < 60 || d > 175) continue;
      if (wet(jx, jz, 3)) continue;
      if (rand() < 0.2) continue;
      const dist = district(sOf(n.i));
      const r: Rect = {
        x: jx,
        z: jz,
        w: 10 + rand() * 12,
        d: 10 + rand() * 12,
        yaw: routeAt(route, sOf(n.i)).h + (rand() < 0.5 ? 0 : Math.PI / 2),
        h: (dist === "modern" ? 18 : 6) + rand() * (dist === "modern" ? 40 : 20) * (1 - (d - 60) / 200),
      };
      if (free(r, W + 1)) {
        occupy(r);
        building(r, dist === "coast" ? "city" : dist);
      }
    }
  }

  /* ── street furniture ─────────────────────────────────────────────── */
  const nearJunction = (s: number, pad: number) => junctions.some((j) => Math.abs(j - s) < ROAD.sideHalf + ROAD.sideWalk + pad);
  const nearMarker = (s: number, pad: number) => reserved.some((r) => Math.abs(r - s) < pad);
  const treeAt = (x: number, z: number, kind: "rain" | "palm", k = 1) => {
    if (kind === "palm") {
      const lean = (rand() - 0.5) * 1.2;
      const top: V3 = [x + lean, 8.5 * k, z + lean * 0.4];
      lit.tube([x, 0, z], top, 0.24 * k, hex("#7b6247"), 6, MAT.plain, 0.17 * k, false);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + rand() * 0.3;
        const tip: V3 = [top[0] + Math.cos(a) * 3.6 * k, top[1] - 1.6 * k, top[2] + Math.sin(a) * 3.6 * k];
        const midp: V3 = [top[0] + Math.cos(a) * 1.8 * k, top[1] + 0.4 * k, top[2] + Math.sin(a) * 1.8 * k];
        const side: V3 = [-Math.sin(a) * 0.55 * k, 0, Math.cos(a) * 0.55 * k];
        const g = rand() < 0.5 ? hex("#3f7f3a") : hex("#4d8f3f");
        lit.tri(top, [midp[0] + side[0], midp[1], midp[2] + side[2]], midp, g, MAT.leaf);
        lit.tri(top, midp, [midp[0] - side[0], midp[1], midp[2] - side[2]], g, MAT.leaf);
        lit.tri(midp, [midp[0] + side[0], midp[1], midp[2] + side[2]], tip, g, MAT.leaf);
        lit.tri(midp, tip, [midp[0] - side[0], midp[1], midp[2] - side[2]], g, MAT.leaf);
      }
      shadowTris.push(...disc(x + 2.2, z + 1.4, 2.6 * k));
    } else {
      lit.tube([x, 0, z], [x, 3.2 * k, z], 0.28 * k, hex("#6b5442"), 6, MAT.plain, 0.22 * k);
      const g = pick([hex("#4e7f3b"), hex("#5b8c40"), hex("#44733a")]);
      lit.sphere([x, 4.6 * k, z], 3.1 * k, g, 4, 7, MAT.leaf, 0.72);
      lit.sphere([x + 1.2 * k, 5.4 * k, z - 0.8 * k], 2.1 * k, shade(g, 1.08), 3, 6, MAT.leaf, 0.8);
      shadowTris.push(...disc(x + 2.4, z + 1.5, 3.2 * k));
    }
  };

  for (let s = 6; s < L + 60; s += 15 + rand() * 6) {
    const dist = district(Math.min(s, L));
    if (nearJunction(s, 3) || s > L - 52 || onBridge(s, 6)) continue;
    for (const side of [-1, 1]) {
      if (rand() < (dist === "old" ? 0.35 : 0.22)) continue;
      const p = roadPoint(s);
      const seaward = dist === "coast" && side === seaSide;
      const off = seaward ? W + 3 + rand() * 18 : ROAD.half + ROAD.sidewalk * 0.62;
      const c = offsetPoint(p, 0, side * off);
      if (s < 30 && side === -1) continue;
      if (riverDist(c.x, c.z) < 3 || inPoly(sea, c.x, c.z)) continue;
      treeAt(c.x, c.z, dist === "coast" || dist === "modern" ? "palm" : "rain", 0.85 + rand() * 0.35);
    }
  }
  // Street lights.
  for (let s = 20; s < L - 40; s += 34) {
    if (nearJunction(s, 4) || onBridge(s, 2)) continue;
    const side = Math.floor(s / 34) % 2 === 0 ? 1 : -1;
    const p = roadPoint(s);
    const base = offsetPoint(p, 0, side * (ROAD.half + ROAD.sidewalk - 0.5));
    const arm = offsetPoint(p, 0, side * (ROAD.half - 1.2));
    lit.tube([base.x, 0, base.z], [base.x, 7.6, base.z], 0.09, hex("#5b636b"), 5);
    lit.tube([base.x, 7.6, base.z], [arm.x, 7.9, arm.z], 0.06, hex("#5b636b"), 4);
    lit.box(arm.x, arm.z, 7.65, 0.9, 0.36, 0.22, p.h, hex("#3c4249"), hex("#fff3c9"), MAT.plain, MAT.glow);
  }
  // Parked cars (city + modern districts).
  const carColors = ["#c8312b", "#f2f2f0", "#1f2a37", "#d9a520", "#2e6fb5", "#9aa4ad", "#f2f2f0"].map(hex);
  for (let s = 40; s < L - 70; s += 22 + rand() * 30) {
    const dist = district(s);
    if (dist === "coast" || nearJunction(s, 6) || nearMarker(s, 12) || onBridge(s, 12)) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const p = roadPoint(s);
    if (Math.abs(routeAt(route, s + 6).h - p.h) > 0.05) continue; // straights only
    const c = offsetPoint(p, 0, side * (ROAD.half - 1.05));
    const col = pick(carColors);
    const yaw = p.h;
    lit.box(c.x, c.z, 0.28, 4.2, 1.75, 0.72, yaw, col, shade(col, 1.05));
    const cab = offsetPoint({ x: c.x, z: c.z, h: yaw }, -0.25, 0);
    lit.box(cab.x, cab.z, 1.0, 2.3, 1.55, 0.58, yaw, hex("#26313b"), shade(col, 0.95), MAT.glass);
    for (const [f, r] of [
      [1.35, 0.8],
      [-1.35, 0.8],
      [1.35, -0.8],
      [-1.35, -0.8],
    ]) {
      const wpt = offsetPoint({ x: c.x, z: c.z, h: yaw }, f, r);
      const rx2 = -Math.sin(yaw) * 0.12;
      const rz2 = Math.cos(yaw) * 0.12;
      lit.tube([wpt.x - rx2, 0.32, wpt.z - rz2], [wpt.x + rx2, 0.32, wpt.z + rz2], 0.32, hex("#111316"), 7, MAT.plain, 0.32, true);
    }
    shadowTris.push(...rectShadow(c.x + 0.4, c.z + 0.25, 4.4, 2.0, yaw));
  }

  /* ── Marina: the lighthouse and catamarans on the sand ─────────────── */
  {
    const lc = project(LANDMARKS.lighthouse);
    for (let i = 0; i < 6; i++) {
      const y0 = i * 4;
      lit.tube([lc.x, y0, lc.z], [lc.x, y0 + 4, lc.z], 3.1 - i * 0.25, i % 2 ? hex("#c8352b") : hex("#f4f1ea"), 10, MAT.plain, 3.1 - (i + 1) * 0.25, false);
    }
    lit.tube([lc.x, 24, lc.z], [lc.x, 24.6, lc.z], 2.6, hex("#2c3136"), 10, MAT.plain, 2.6, true);
    lit.tube([lc.x, 24.6, lc.z], [lc.x, 26.8, lc.z], 1.2, hex("#fff2b8"), 8, MAT.glow, 1.2, true);
    lit.cone([lc.x, 26.8, lc.z], [lc.x, 28.6, lc.z], 1.6, hex("#c8352b"), 10);
    shadowTris.push(...disc(lc.x + 5, lc.z + 3, 4));
    if (route.coast.length) {
      const a = route.coast[0][0];
      const b = route.coast[route.coast.length - 1][1];
      for (let i = 0; i < 9; i++) {
        const bp = routeAt(route, a + 30 + ((b - a - 60) * i) / 8 + rand() * 20);
        // walk seaward to just short of the water line
        let off = 20;
        while (off < 140 && !inPoly(sea, ...xz(offsetPoint(bp, 0, seaSide * (off + 6))))) off += 2;
        const bc = offsetPoint(bp, 0, seaSide * off);
        const yaw = bp.h + Math.PI / 2 + (rand() - 0.5) * 0.6;
        const col = pick([hex("#2e6fb5"), hex("#d9a520"), hex("#c8352b"), hex("#3f8f6a")]);
        lit.box(bc.x, bc.z, 0, 6.5, 1.3, 0.7, yaw, col, hex("#6b5442"));
        lit.box(bc.x, bc.z, 0.7, 1.8, 1.1, 0.5, yaw, hex("#f4f1ea"), hex("#e9e1cf"));
      }
    }
  }

  /* ── Santhome Cathedral: white neo-Gothic nave and spire ────────────── */
  {
    const { x, z } = santhome;
    const white = hex("#f5f3ee");
    lit.box(x, z + 2, 0, 9, 18, 9, Math.PI / 2, white, hex("#c9c3b6"), MAT.plain);
    lit.box(x, z - 8, 0, 6, 6, 15, 0, white, white);
    lit.cone([x, 15, z - 8], [x, 27, z - 8], 3.4, white, 8);
    lit.tube([x, 27, z - 8], [x, 29.5, z - 8], 0.12, hex("#c9a54a"), 4);
    lit.tube([x - 0.9, 28.6, z - 8], [x + 0.9, 28.6, z - 8], 0.12, hex("#c9a54a"), 4);
    addShadow({ x, z: z - 3, w: 9, d: 24, yaw: Math.PI / 2, h: 12 });
    footprints.push({ x, z, w: 9, d: 24, yaw: Math.PI / 2, h: 12 });
  }

  /* ── Chepauk stadium: oval stands round a green ───────────────────── */
  {
    const { x, z } = chepauk;
    const N = 22;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const cx = x + Math.cos(a) * 13;
      const cz = z + Math.sin(a) * 11;
      lit.box(cx, cz, 0, 4.2, 4.6, 4 + (i % 3 === 0 ? 2.5 : 0), a + Math.PI / 2, hex("#dfe3e6"), hex("#9fb2c2"));
    }
    lit.box(x, z, 0.02, 19, 16, 0.08, 0, hex("#4f8f3c"), hex("#5c9c45"));
    for (const [dx, dz] of [
      [-13, -11],
      [13, -11],
      [-13, 11],
      [13, 11],
    ]) {
      lit.tube([x + dx, 0, z + dz], [x + dx, 16, z + dz], 0.2, hex("#8a939b"), 5);
      lit.box(x + dx, z + dz, 16, 2.4, 0.6, 1.4, Math.atan2(dz, dx), hex("#3c4249"), hex("#fff3c9"), MAT.plain, MAT.glow);
    }
    footprints.push({ x, z, w: 30, d: 26, yaw: 0, h: 6 });
  }

  /* ── Tidel Park: the glass IT landmark at the start of OMR ─────────── */
  {
    const { x, z } = tidel;
    lit.box(x, z, 0, 30, 24, 26, 0, hex("#7d99ad"), hex("#5f6f7c"), MAT.glass);
    lit.box(x, z, 26, 18, 14, 4, 0, hex("#c9d1d8"), hex("#8f9aa3"));
    lit.box(x + 15.6, z, 0, 1.2, 26, 30, 0, hex("#dfe3e6"), hex("#dfe3e6"));
    addShadow({ x, z, w: 30, d: 24, yaw: 0, h: 28 });
    footprints.push({ x, z, w: 30, d: 24, yaw: 0, h: 28 });
  }

  /* ── Thiru Vi Ka Bridge parapets over the Adyar ────────────────────── */
  for (const [a, b] of bridges) {
    for (let s = a - 8; s < b + 8; s += 2) {
      const p = routeAt(route, s);
      for (const side of [-1, 1]) {
        const c = offsetPoint(p, 1, side * (W + 0.25));
        lit.box(c.x, c.z, 0, 2.05, 0.5, 1.15, p.h, hex("#d9d4ca"), hex("#efebe3"));
      }
      // the deck's shadow on the water
      const sh = offsetPoint(p, 1, 0);
      shadowTris.push(...rectShadow(sh.x + 1.2, sh.z + 0.8, 2.1, W * 2 + 1, p.h));
    }
  }

  /* ── 1975: Balaji Cycles at the start ──────────────────────────────── */
  const decals: number[] = [];
  const decalQuad = (a: V3, b: V3, c: V3, d: V3, slot: Slot) => {
    const [u0, v0, u1, v1] = uv(slot);
    // a = bottom-left, b = bottom-right, c = top-right, d = top-left (as seen by the viewer)
    decals.push(...a, u0, v1, ...b, u1, v1, ...c, u1, v0, ...a, u0, v1, ...c, u1, v0, ...d, u0, v0);
  };
  {
    building(balaji, "old");
    // shop front faces the road (towards +right of the route, since it is on the left)
    const fx = Math.cos(balaji.yaw);
    const fz = Math.sin(balaji.yaw);
    const nx = -Math.sin(balaji.yaw);
    const nz = Math.cos(balaji.yaw);
    const fc = { x: balaji.x + nx * (balaji.d / 2 + 0.06), z: balaji.z + nz * (balaji.d / 2 + 0.06) };
    // the viewer looks along -n, so their right is +f
    const P = (u: number, y: number, out = 0): V3 => [fc.x + fx * u + nx * out, y, fc.z + fz * u + nz * out];
    decalQuad(P(-6.5, 0.1), P(6.5, 0.1), P(6.5, 4.0), P(-6.5, 4.0), SLOTS.balajiFront);
    lit.box(fc.x + nx * 0.5, fc.z + nz * 0.5, 4.2, 14.4, 0.7, 2.0, balaji.yaw, hex("#7c2d1c"), hex("#6a2618"));
    decalQuad(P(-7, 4.25, 0.87), P(7, 4.25, 0.87), P(7, 6.1, 0.87), P(-7, 6.1, 0.87), SLOTS.balajiSign);
    // a few old bicycles leaning outside
    for (let i = 0; i < 3; i++) {
      const bp = P(-4 + i * 2.6, 0, 1.6);
      buildBike(lit, { x: bp[0], z: bp[2], h: balaji.yaw + Math.PI, lean: 0.08, dist: i * 0.7, rider: false, frame: [hex("#1f3a5a"), hex("#2b2b2b"), hex("#6b1f1a")][i] });
    }
  }

  /* ── Pro-Bikers store at the end ───────────────────────────────────── */
  {
    const { x, z, yaw, nx, nz, w, d, h } = shop;
    const fx = Math.cos(yaw);
    const fz = Math.sin(yaw);
    lit.box(x, z, 0, w, d, h, yaw, hex("#1a1e24"), hex("#2a2f36"));
    lit.box(x, z, h, w + 0.4, d + 0.4, 0.6, yaw, hex("#0f1216"), hex("#24292f"));
    // forecourt paving between the sidewalk and the store
    const fcC = { x: x + nx * (d / 2 + 4), z: z + nz * (d / 2 + 4) };
    lit.box(fcC.x, fcC.z, 0, w + 6, 8.4, 0.07, yaw, hex("#d8d4cc"), hex("#d8d4cc"));
    const front = { x: x + nx * (d / 2 + 0.07), z: z + nz * (d / 2 + 0.07) };
    const P = (u: number, y: number, out = 0): V3 => [front.x + fx * u + nx * out, y, front.z + fz * u + nz * out];
    decalQuad(P(-13.5, 0.1), P(13.5, 0.1), P(13.5, 6.4), P(-13.5, 6.4), SLOTS.shopFacade);
    // canopy + cyan light line
    lit.box(front.x + nx * 1.4, front.z + nz * 1.4, 6.5, w - 1, 2.8, 0.28, yaw, hex("#101317"), hex("#1b1f24"));
    lit.box(front.x + nx * 2.78, front.z + nz * 2.78, 6.45, w - 1, 0.08, 0.1, yaw, hex("#00c2f2"), hex("#00c2f2"), MAT.glow, MAT.glow);
    // sign board
    lit.box(front.x + nx * 0.3, front.z + nz * 0.3, 7.15, 22, 0.5, 2.9, yaw, hex("#0b0d10"), hex("#0b0d10"));
    decalQuad(P(-11, 7.2, 0.56), P(11, 7.2, 0.56), P(11, 10.0, 0.56), P(-11, 10.0, 0.56), SLOTS.shopSign);
    // bike rack + display bikes
    for (let i = 0; i < 4; i++) {
      const bp = P(-9 + i * 2.2, 0, 4.2);
      buildBike(lit, { x: bp[0], z: bp[2], h: yaw + Math.PI / 2, lean: 0, dist: i * 0.4, rider: false, frame: [hex("#00a8d6"), hex("#f2f2f0"), hex("#c8312b"), hex("#101317")][i] });
    }
    for (const u of [-12.5, 12.5]) {
      const pp = P(u, 0, 5.5);
      lit.box(pp[0], pp[2], 0, 1.4, 1.4, 0.8, yaw, hex("#3a3f45"), hex("#4b3a2a"));
      treeAt(pp[0], pp[2], "palm", 0.55);
    }
    addShadow({ x, z, w, d, yaw, h });
    footprints.push({ x, z, w, d, yaw, h });
  }

  /* ── painted road years + gantry signs ─────────────────────────────── */
  for (const m of markers.years) {
    const p = routeAt(route, m.s);
    // text runs along the lane, readable for the rider: bottom edge nearest the rider
    const lane = ROAD.lane;
    const P = (f: number, r: number): V3 => {
      const q = offsetPoint(p, f, r);
      return [q.x, 0.075, q.z];
    };
    decalQuad(P(-2.6, lane - 1.6), P(-2.6, lane + 1.6), P(2.6, lane + 1.6), P(2.6, lane - 1.6), yearSlot(m.slot));
  }
  for (const g of markers.gantries) {
    const p = routeAt(route, g.s);
    const P = (r: number, y: number, f = 0): V3 => {
      const q = offsetPoint(p, f, r);
      return [q.x, y, q.z];
    };
    const col = hex("#3d454e");
    for (const r of [-(ROAD.half + 1.2), ROAD.half + 1.2]) lit.tube(P(r, 0), P(r, 7.6), 0.18, col, 6);
    lit.tube(P(-(ROAD.half + 1.2), 7.4), P(ROAD.half + 1.2, 7.4), 0.14, col, 5);
    lit.tube(P(-(ROAD.half + 1.2), 5.2), P(ROAD.half + 1.2, 5.2), 0.1, col, 5);
    lit.box(p.x, p.z, 5.05, 0.22, 10.6, 2.6, p.h, hex("#0b1220"), hex("#0b1220"));
    // the sign faces the approaching rider (normal = -forward); their left is the route's -r side
    decalQuad(P(-5.2, 5.12, -0.13), P(5.2, 5.12, -0.13), P(5.2, 7.58, -0.13), P(-5.2, 7.58, -0.13), gantrySlot(g.slot));
  }

  /* ── clouds around the start (the opening dive) ────────────────────── */
  const clouds: number[] = [];
  const crand = rng(7);
  for (let i = 0; i < 26; i++) {
    const a = crand() * Math.PI * 2;
    const r = i < 6 ? crand() * 90 : 60 + crand() * 520;
    const cxx = startP.x + Math.cos(a) * r;
    const czz = startP.z + Math.sin(a) * r;
    const y = 230 + crand() * 330;
    const size = 140 + crand() * 260;
    const rot = crand() * Math.PI;
    const alpha = 0.55 + crand() * 0.4;
    const c = Math.cos(rot) * size;
    const s = Math.sin(rot) * size;
    const v = [
      [cxx - c + s, czz - s - c, 0, 0],
      [cxx + c + s, czz + s - c, 1, 0],
      [cxx + c - s, czz + s + c, 1, 1],
      [cxx - c - s, czz - s + c, 0, 1],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) clouds.push(v[k][0], y, v[k][1], v[k][2], v[k][3], alpha);
  }

  return {
    lit,
    roads: new Float32Array(road),
    shadows: new Float32Array(shadowTris),
    decals: new Float32Array(decals),
    clouds: new Float32Array(clouds),
    footprints,
    sideStreets,
    sea,
    sand,
    rivers,
    bridges,
    bounds,
    shop,
    start: startP,
  };
}

/* ── small geometry utilities ───────────────────────────────────────── */

function disc(x: number, z: number, r: number, n = 10): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    out.push(x, 0.09, z, x + Math.cos(a1) * r, 0.09, z + Math.sin(a1) * r, x + Math.cos(a0) * r, 0.09, z + Math.sin(a0) * r);
  }
  return out;
}

function rectShadow(x: number, z: number, w: number, d: number, yaw: number): number[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const P = (u: number, v: number) => [x + u * c - v * s, 0.09, z + u * s + v * c];
  const a = P(-w / 2, -d / 2);
  const b = P(w / 2, -d / 2);
  const cc = P(w / 2, d / 2);
  const dd = P(-w / 2, d / 2);
  return [...a, ...b, ...cc, ...a, ...cc, ...dd];
}

export function convexHull(points: { x: number; z: number }[]) {
  const p = points.slice().sort((a, b) => a.x - b.x || a.z - b.z);
  const crossZ = (o: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: typeof p = [];
  for (const pt of p) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) lower.pop();
    lower.push(pt);
  }
  const upper: typeof p = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const pt = p[i];
    while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) upper.pop();
    upper.push(pt);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

const xz = (p: { x: number; z: number }): [number, number] => [p.x, p.z];

export function inPoly(poly: { x: number; z: number }[], x: number, z: number): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}


