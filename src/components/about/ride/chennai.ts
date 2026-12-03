/**
 * Chennai, for the About ride: the real route from Anna Salai (Mount Road) to the Pro-Bikers store on OMR
 * (No. 4/360, Rajiv Gandhi Salai, Nehru Nagar, Perungudi), plus the coastline, the Cooum and Adyar rivers and
 * the landmarks along the way, from approximate real coordinates (WGS84 lat/lon).
 *
 * The map is projected to metres and scaled down 1:7 (16 km of real road become a 2.3 km ride), so every
 * turn, bridge and stretch of beach is where it is in the city, just closer together.
 *
 * Axes: +x = east, +z = south, y = up.
 */
import { buildRoute, polylineToCmds, type District, type Route } from "./route";

export const MAP_SCALE = 7;
const LAT0 = 13.03;
const LON0 = 80.265;
const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);

export type LatLon = [number, number];

/** Geographic coordinate → ride metres. */
export function project([lat, lon]: LatLon): { x: number; z: number } {
  return { x: ((lon - LON0) * M_PER_DEG_LON) / MAP_SCALE, z: (-(lat - LAT0) * M_PER_DEG_LAT) / MAP_SCALE };
}

interface Waypoint {
  at: LatLon;
  /** Name of the road from this waypoint to the next. */
  name: string;
  district: District;
  coast?: boolean;
  /** Corner radius (ride metres) at this waypoint. */
  radius?: number;
}

/** The ride, in order. Road names are for the stretch that starts at each waypoint. */
export const WAYPOINTS: Waypoint[] = [
  { at: [13.0612, 80.2614], name: "Anna Salai · Mount Road", district: "old" },
  { at: [13.0672, 80.2718], name: "Wallajah Road · Chepauk", district: "old", radius: 16 },
  { at: [13.065, 80.279], name: "Wallajah Road · Chepauk", district: "old", radius: 22 },
  { at: [13.0655, 80.2825], name: "Kamarajar Salai · Marina Beach", district: "coast", coast: true, radius: 14 },
  { at: [13.049, 80.2806], name: "Kamarajar Salai · Marina Beach", district: "coast", coast: true, radius: 40 },
  { at: [13.0397, 80.2793], name: "Kamarajar Salai · Lighthouse", district: "coast", coast: true, radius: 40 },
  { at: [13.0335, 80.2778], name: "Santhome High Road · Mylapore", district: "city", radius: 24 },
  { at: [13.03, 80.2735], name: "R.K. Mutt Road · Mandaveli", district: "city", radius: 22 },
  { at: [13.0265, 80.265], name: "R.K. Mutt Road · Mandaveli", district: "city", radius: 24 },
  { at: [13.0205, 80.2598], name: "Thiru Vi Ka Bridge · Adyar River", district: "city", radius: 18 },
  { at: [13.0065, 80.2572], name: "L.B. Road · Adyar", district: "city", radius: 20 },
  { at: [12.995, 80.2572], name: "L.B. Road · Thiruvanmiyur", district: "city", radius: 24 },
  { at: [12.9832, 80.26], name: "Thiruvanmiyur · Tidel Park Road", district: "city", radius: 9 },
  { at: [12.9892, 80.2487], name: "Rajiv Gandhi Salai (OMR) · Perungudi", district: "modern", radius: 9 },
  // the store: No. 4/360, OMR, Nehru Nagar, Perungudi
  { at: [12.969, 80.2462], name: "Rajiv Gandhi Salai (OMR) · Perungudi", district: "modern" },
];

/** Shoreline from Chennai Port down past Besant Nagar and Thiruvanmiyur (north → south). */
export const COASTLINE: LatLon[] = [
  [13.12, 80.3035],
  [13.1, 80.298],
  [13.085, 80.2935],
  [13.07, 80.2885],
  [13.055, 80.2858],
  [13.04, 80.2845],
  [13.025, 80.2815],
  [13.0125, 80.2795],
  [13.0, 80.2748],
  [12.985, 80.269],
  [12.965, 80.2635],
  [12.945, 80.2592],
  [12.92, 80.2545],
  [12.9, 80.251],
];

/** Width of the beach (ride metres, measured inland from the shoreline). Marina's sand is famously wide. */
export const BEACH = 58;

/** Rivers: centre line (west → mouth) with a width (ride metres) per point. */
export const RIVERS: { name: string; path: { at: LatLon; w: number }[] }[] = [
  {
    name: "Cooum",
    path: [
      { at: [13.081, 80.24], w: 9 },
      { at: [13.079, 80.2555], w: 9 },
      { at: [13.0755, 80.2635], w: 10 },
      { at: [13.0735, 80.2695], w: 10 },
      { at: [13.0718, 80.2752], w: 11 },
      { at: [13.0698, 80.2815], w: 14 },
      { at: [13.0685, 80.2875], w: 20 },
      { at: [13.0682, 80.2935], w: 24 },
    ],
  },
  {
    name: "Adyar",
    path: [
      { at: [13.021, 80.229], w: 18 },
      { at: [13.019, 80.239], w: 20 },
      { at: [13.0172, 80.2475], w: 22 },
      { at: [13.0158, 80.254], w: 24 },
      { at: [13.0148, 80.2595], w: 26 },
      { at: [13.0148, 80.2655], w: 30 },
      { at: [13.0136, 80.2718], w: 38 },
      { at: [13.0122, 80.2775], w: 48 },
      { at: [13.0115, 80.2835], w: 56 },
    ],
  },
];

/** Landmarks the rider passes (original low-poly models, placed at their real spots). */
export const LANDMARKS = {
  lighthouse: [13.0397, 80.2822] as LatLon,
  santhome: [13.0336, 80.2806] as LatLon,
  chepauk: [13.0627, 80.2795] as LatLon,
  tidel: [12.9894, 80.2462] as LatLon,
};

export function buildChennaiRoute(): Route {
  const pts = WAYPOINTS.map((w) => project(w.at));
  const meta = WAYPOINTS.map((w, i) => ({ name: w.name, district: w.district, coast: w.coast, radius: WAYPOINTS[i].radius }));
  const { cmds, start } = polylineToCmds(pts, meta);
  return buildRoute(cmds, undefined, start);
}

/** Closed polygon of a river (both banks). */
export function riverPolygon(path: { at: LatLon; w: number }[]): { x: number; z: number }[] {
  const pts = path.map((p) => ({ ...project(p.at), w: p.w }));
  const left: { x: number; z: number }[] = [];
  const right: { x: number; z: number }[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    left.push({ x: p.x + (nx * p.w) / 2, z: p.z + (nz * p.w) / 2 });
    right.push({ x: p.x - (nx * p.w) / 2, z: p.z - (nz * p.w) / 2 });
  });
  return [...left, ...right.reverse()];
}

/** Sea (east of the shoreline) and the beach band. */
export function seaAndSand(): { sea: { x: number; z: number }[]; sand: { x: number; z: number }[] } {
  const shore = COASTLINE.map(project);
  const far = shore.map((p) => ({ x: p.x + 6000, z: p.z }));
  // extend north and south so the sea never ends in view
  const n = shore[0];
  const s = shore[shore.length - 1];
  const sea = [{ x: n.x + 150, z: n.z - 3000 }, ...shore, { x: s.x - 150, z: s.z + 3000 }, { x: s.x + 6000, z: s.z + 3000 }, ...far.reverse(), { x: n.x + 6000, z: n.z - 3000 }];
  const inland = shore.map((p) => ({ x: p.x - BEACH, z: p.z }));
  const sand = [{ x: n.x + 150 - BEACH, z: n.z - 3000 }, ...inland, { x: s.x - 150 - BEACH, z: s.z + 3000 }, { x: s.x - 150, z: s.z + 3000 }, ...shore.slice().reverse(), { x: n.x + 150, z: n.z - 3000 }];
  return { sea, sand };
}
