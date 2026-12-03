/**
 * Camera for the ride as a pure function of scroll time. One orbit rig (yaw, pitch, distance around a pivot)
 * covers every shot: the dive through the clouds, the top-down descent onto the rider, the tilt into the chase
 * camera, the ride itself and the final orbit onto the Pro-Bikers store.
 */
import type { V3 } from "./geometry";
import { routeAt, smoothHeading, offsetPoint, type Route } from "./route";
import { INTRO, beatIndexAt, easeInOutCubic, lerp, smoothstep, type BeatSpan, type DistanceMap, type Layout } from "./timeline";
import { ROAD, type Shop } from "./world";

export interface CameraState {
  eye: V3;
  target: V3;
  /** Horizontal right vector: keeps the view stable when looking straight down. */
  right: V3;
  fov: number;
  /** Where the rider should sit on screen (NDC); applied as a lens shift. */
  frameX: number;
  frameY: number;
  near: number;
  far: number;
  fogNear: number;
  fogFar: number;
  /** Camera altitude above the ground (m). */
  altitude: number;
  /** Haze colour: warm at street level, cooler aerial perspective from high up. */
  fogColor: V3;
}

export interface Rig {
  yaw: number;
  /** Degrees above the horizon (90 = straight down). */
  pitch: number;
  dist: number;
  pivot: V3;
  fov: number;
}

const DEG = Math.PI / 180;

/** Screen position of the rider for a beat (NDC), so the content and the rider never overlap. */
export function framingFor(b: BeatSpan, mobile: boolean): { x: number; y: number } {
  if (b.layout === "hero") return { x: 0, y: 0 };
  if (b.layout === "end") return { x: 0, y: mobile ? 0.42 : 0.3 };
  if (mobile) return { x: 0, y: 0.44 };
  switch (b.layout) {
    case "card":
      return { x: b.side === "right" ? -0.34 : 0.34, y: -0.05 };
    case "stats":
      return { x: 0, y: -0.2 };
    case "wide":
      return { x: 0, y: 0.28 };
    case "split":
    case "duo":
    default:
      return { x: 0, y: -0.06 };
  }
}

export function angleLerp(a: number, b: number, t: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function rigToCamera(r: Rig): { eye: V3; target: V3; right: V3 } {
  const p = r.pitch * DEG;
  const fx = Math.cos(r.yaw);
  const fz = Math.sin(r.yaw);
  const eye: V3 = [r.pivot[0] - fx * Math.cos(p) * r.dist, r.pivot[1] + Math.sin(p) * r.dist, r.pivot[2] - fz * Math.cos(p) * r.dist];
  return { eye, target: r.pivot, right: [-fz, 0, fx] };
}

export function cameraAt(t: number, route: Route, layout: Layout, dmap: DistanceMap, shop: Shop, mobile: boolean): CameraState {
  const s = dmap.at(t);
  const p = routeAt(route, s);
  const rider = offsetPoint(p, 0, ROAD.lane);

  /* chase rig while riding: wider and lower along the coast */
  const coastW = route.coast.reduce((w, [a, b]) => Math.max(w, smoothstep(a - 30, a + 40, s) * (1 - smoothstep(b - 40, b + 20, s))), 0);
  const chasePitch = lerp(mobile ? 18 : 15, mobile ? 14 : 11, coastW);
  const chaseDist = lerp(mobile ? 8.8 : 7.6, mobile ? 10.5 : 9.6, coastW);
  const chaseFov = lerp(mobile ? 62 : 50, mobile ? 64 : 56, coastW);
  const yawRide = smoothHeading(route, s);
  const ahead = offsetPoint({ x: rider.x, z: rider.z, h: yawRide }, 2.6, 0);
  const chase: Rig = { yaw: yawRide, pitch: chasePitch, dist: chaseDist, pivot: [ahead.x, 1.2, ahead.z], fov: chaseFov };

  let rig: Rig = chase;
  let altitude = 0;

  if (t < INTRO.descentEnd) {
    // dive: straight down onto the rider, slowly rotating into the direction of travel
    const yaw0 = p.h - 0.9;
    let h: number;
    let yaw: number;
    if (t < INTRO.cloudsEnd) {
      const e = easeInOutCubic(t / INTRO.cloudsEnd);
      h = lerp(1100, 150, e);
      yaw = lerp(yaw0, p.h - 0.25, e);
    } else {
      const e = easeInOutCubic((t - INTRO.cloudsEnd) / (INTRO.descentEnd - INTRO.cloudsEnd));
      h = lerp(150, 9.5, e);
      yaw = lerp(p.h - 0.25, p.h, e);
    }
    rig = { yaw, pitch: 89.9, dist: h, pivot: [rider.x, 0.6, rider.z], fov: mobile ? 58 : 48 };
  } else if (t < INTRO.tiltEnd) {
    const e = easeInOutCubic((t - INTRO.descentEnd) / (INTRO.tiltEnd - INTRO.descentEnd));
    rig = {
      yaw: angleLerp(p.h, chase.yaw, e),
      pitch: lerp(89.9, chase.pitch, e),
      dist: lerp(9.5, chase.dist, e),
      pivot: [lerp(rider.x, chase.pivot[0], e), lerp(0.6, chase.pivot[1], e), lerp(rider.z, chase.pivot[2], e)],
      fov: lerp(mobile ? 58 : 48, chase.fov, e),
    };
  }

  /* arrival: orbit round to face the store */
  const last = layout.beats[layout.beats.length - 1];
  if (t > last.start) {
    const e = easeInOutCubic(smoothstep(last.start + 8, last.start + last.len * 0.78, t));
    const front: V3 = [shop.x + shop.nx * (shop.d / 2), 0, shop.z + shop.nz * (shop.d / 2)];
    const pivot: V3 = [lerp(rider.x, front[0], 0.55) + shop.nx * 2, 5.2, lerp(rider.z, front[2], 0.55) + shop.nz * 2];
    const faceYaw = Math.atan2(-shop.nz, -shop.nx);
    const end: Rig = { yaw: faceYaw + 0.32, pitch: mobile ? 12 : 9, dist: mobile ? 44 : 34, pivot, fov: mobile ? 56 : 46 };
    rig = {
      yaw: angleLerp(rig.yaw, end.yaw, e),
      pitch: lerp(rig.pitch, end.pitch, e),
      dist: lerp(rig.dist, end.dist, e),
      pivot: [lerp(rig.pivot[0], end.pivot[0], e), lerp(rig.pivot[1], end.pivot[1], e), lerp(rig.pivot[2], end.pivot[2], e)],
      fov: lerp(rig.fov, end.fov, e),
    };
  }

  const { eye, target, right } = rigToCamera(rig);
  altitude = eye[1];

  /* framing: blend from the previous beat's framing into the current one */
  const i = beatIndexAt(layout, t);
  const cur = layout.beats[i];
  const prev = layout.beats[Math.max(0, i - 1)];
  const k = smoothstep(cur.start - 14, cur.start + 26, t);
  const fa = framingFor(prev, mobile);
  const fb = framingFor(cur, mobile);
  const frameX = lerp(fa.x, fb.x, k);
  const frameY = lerp(fa.y, fb.y, k);

  const high = smoothstep(40, 500, altitude);
  return {
    eye,
    target,
    right,
    fov: rig.fov * DEG,
    frameX,
    frameY,
    near: lerp(0.35, 20, high),
    far: Math.max(900, altitude * 3),
    fogNear: lerp(110, 500, high),
    fogFar: lerp(560, 3400, high),
    altitude,
    fogColor: [lerp(0.93, 0.79, high), lerp(0.87, 0.86, high), lerp(0.79, 0.93, high)],
  };
}
