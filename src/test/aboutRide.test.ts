import { describe, expect, it } from "vitest";
import { curvatureAt, routeAt, routePoints, RouteIndex, smoothHeading, zoneAt } from "@/components/about/ride/route";
import { WAYPOINTS, buildChennaiRoute, project as geo, LANDMARKS } from "@/components/about/ride/chennai";
import {
  BEATS,
  CHAPTERS,
  DistanceMap,
  INTRO,
  MILESTONE_YEARS,
  beatHoldTime,
  beatIndexAt,
  beatPhase,
  chapterIndexAt,
  chapterStart,
  layoutBeats,
  yearAt,
} from "@/components/about/ride/timeline";
import { ROAD, buildWorld, convexHull, inPoly } from "@/components/about/ride/world";
import { cameraAt, framingFor, angleLerp } from "@/components/about/ride/camera";
import { MeshBuilder, solveTwoBone, perspective, viewFromBasis, multiply, project, len, sub } from "@/components/about/ride/geometry";
import { buildBike } from "@/components/about/ride/rider";
import { ATLAS_H, ATLAS_W, SLOTS, gantrySlot, yearSlot } from "@/components/about/ride/atlas";

const route = buildChennaiRoute();
const layout = layoutBeats(BEATS);
const dmap = new DistanceMap(layout, route.length);
const markers = {
  years: layout.beats.filter((b) => b.roadText).map((b, i) => ({ s: dmap.at(b.start + b.len * 0.55) + ROAD.half, slot: i })),
  gantries: layout.beats.filter((b) => b.gantry).map((b, i) => ({ s: dmap.at(b.start) + 34, slot: i })),
};
const world = buildWorld(route, markers);

describe("about ride: route", () => {
  it("is a continuous ~2.3 km road with a coastal stretch", () => {
    expect(route.length).toBeGreaterThan(2000);
    expect(route.length).toBeLessThan(2600);
    expect(route.coast.length).toBeGreaterThan(0);
    for (let s = 0; s < route.length; s += 0.5) {
      const a = routeAt(route, s);
      const b = routeAt(route, s + 0.5);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThanOrEqual(0.51);
    }
  });

  it("never crosses itself (the road keeps clear of its other parts)", () => {
    const pts = routePoints(route, 4);
    for (let i = 0; i < pts.length; i++)
      for (let j = i + 12; j < pts.length; j++) {
        // points more than 48 m apart along the road stay at least two road widths apart
        expect(Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z)).toBeGreaterThan(2 * (ROAD.half + ROAD.sidewalk));
      }
  });

  it("has turns (curvature) and straights, and a smoothed camera heading", () => {
    const k = Array.from({ length: 200 }, (_, i) => Math.abs(curvatureAt(route, (i / 200) * route.length)));
    expect(Math.max(...k)).toBeGreaterThan(0.03);
    expect(k.filter((v) => v < 1e-4).length).toBeGreaterThan(60);
    const s = 160; // inside the first 90° turn
    const h = smoothHeading(route, s);
    expect(h).toBeGreaterThan(routeAt(route, s - 12).h - 1e-6);
    expect(h).toBeLessThan(routeAt(route, s + 4).h + 1e-6);
  });

  it("RouteIndex finds the nearest centre-line point", () => {
    const idx = new RouteIndex(routePoints(route, 2));
    const p = routeAt(route, 500);
    expect(idx.distance(p.x, p.z)).toBeLessThan(1.1);
  });
});

describe("about ride: timeline", () => {
  it("covers every About section, in order, with the header anchors", () => {
    const ids = layout.beats.map((b) => b.id);
    expect(ids[0]).toBe("intro");
    expect(ids[ids.length - 1]).toBe("arrival");
    for (const y of MILESTONE_YEARS) expect(ids).toContain(`m-${y}`);
    for (const a of ["journey", "stats", "timeline", "owner", "achievements", "customers", "team"]) expect(layout.beats.some((b) => b.anchor === a)).toBe(true);
    for (const c of CHAPTERS) expect(layout.beats.some((b) => b.chapter === c.id)).toBe(true);
  });

  it("lays beats end to end", () => {
    layout.beats.forEach((b, i) => {
      expect(b.end - b.start).toBe(b.len);
      if (i) expect(b.start).toBe(layout.beats[i - 1].end);
    });
    expect(layout.total).toBe(layout.beats[layout.beats.length - 1].end);
    expect(beatIndexAt(layout, 0)).toBe(0);
    expect(beatIndexAt(layout, layout.total + 50)).toBe(layout.beats.length - 1);
    const b = layout.beats[5];
    expect(beatIndexAt(layout, (b.start + b.end) / 2)).toBe(5);
  });

  it("beat phases: hidden before, fully in at the hold time, gone after", () => {
    const b = layout.beats[3];
    expect(beatPhase(b, b.start - 1, false, false).visible).toBe(false);
    const hold = beatPhase(b, beatHoldTime(b), false, false);
    expect(hold.enter).toBe(1);
    expect(hold.exit).toBe(0);
    expect(beatPhase(b, b.end, false, false).visible).toBe(false);
    // first beat starts fully shown, last never exits
    expect(beatPhase(layout.beats[0], 0, true, false).enter).toBe(1);
    const last = layout.beats[layout.beats.length - 1];
    expect(beatPhase(last, last.end + 10, false, true).exit).toBe(0);
  });

  it("the rider stands still during the descent, rides monotonically, stops at the shop", () => {
    expect(dmap.at(0)).toBe(0);
    expect(dmap.at(INTRO.descentEnd)).toBeLessThan(0.01);
    let prev = 0;
    for (let t = 0; t <= layout.total; t += 3) {
      const s = dmap.at(t);
      expect(s).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = s;
    }
    expect(dmap.at(layout.total)).toBeCloseTo(route.length - 9, 1);
    const last = layout.beats[layout.beats.length - 1];
    expect(dmap.speed(layout.total - 5)).toBeLessThan(0.01);
    expect(dmap.speed((INTRO.tiltEnd + last.start) / 2)).toBeGreaterThan(0.3);
  });

  it("odometer years follow the milestones and end in 2025", () => {
    expect(yearAt(layout, 0)).toBe(1975);
    const m1994 = layout.beats.find((b) => b.id === "m-1994")!;
    expect(yearAt(layout, m1994.start + 10)).toBe(1994);
    const leaders = layout.beats.find((b) => b.id === "leaders-story")!;
    expect(yearAt(layout, leaders.start + 10)).toBe(2025);
  });

  it("chapter navigation lands inside its chapter", () => {
    for (const c of CHAPTERS) {
      const t = chapterStart(layout, c.id);
      expect(CHAPTERS[chapterIndexAt(layout, t)].id).toBe(c.id);
    }
  });
});

describe("about ride: world", () => {
  it("keeps buildings off the road and the road out of the sea", () => {
    const idx = new RouteIndex(routePoints(route, 2));
    for (const f of world.footprints) {
      const c = Math.cos(f.yaw);
      const s = Math.sin(f.yaw);
      for (const [u, v] of [
        [-f.w / 2, -f.d / 2],
        [f.w / 2, -f.d / 2],
        [f.w / 2, f.d / 2],
        [-f.w / 2, f.d / 2],
      ]) {
        const x = f.x + u * c - v * s;
        const z = f.z + u * s + v * c;
        expect(idx.distance(x, z, 3)).toBeGreaterThan(ROAD.half + ROAD.sidewalk);
      }
    }
    for (const p of routePoints(route, 5)) {
      expect(inPoly(world.sea, p.x, p.z)).toBe(false);
      expect(inPoly(world.sand, p.x, p.z)).toBe(false);
    }
    expect(world.footprints.length).toBeGreaterThan(300);
  });

  it("puts the Pro-Bikers store at the end of the road, facing it, on the rider's side", () => {
    const end = routeAt(route, route.length - 14);
    const d = Math.hypot(world.shop.x - end.x, world.shop.z - end.z);
    expect(d).toBeGreaterThan(15);
    expect(d).toBeLessThan(30);
    // facade normal points back towards the road
    const toRoad = { x: end.x - world.shop.x, z: end.z - world.shop.z };
    expect(toRoad.x * world.shop.nx + toRoad.z * world.shop.nz).toBeGreaterThan(0);
    // left side of the road (the rider keeps left)
    const right = { x: -Math.sin(end.h), z: Math.cos(end.h) };
    expect((world.shop.x - end.x) * right.x + (world.shop.z - end.z) * right.z).toBeLessThan(0);
  });

  it("produces geometry for every layer", () => {
    expect(world.lit.vertices).toBeGreaterThan(10000);
    expect(world.roads.length % 7).toBe(0);
    expect(world.decals.length / 5).toBe((MILESTONE_YEARS.length + markers.gantries.length + 4) * 6);
    expect(world.clouds.length % 6).toBe(0);
    expect(world.shadows.length % 9).toBe(0);
  });

  it("is deterministic", () => {
    const again = buildWorld(route, markers);
    expect(again.footprints.length).toBe(world.footprints.length);
    expect(again.lit.count).toBe(world.lit.count);
  });

  it("geometry helpers", () => {
    const hull = convexHull([
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 1, z: 1 },
      { x: 0, z: 1 },
      { x: 0.5, z: 0.5 },
    ]);
    expect(hull.length).toBe(4);
    expect(inPoly(hull, 0.5, 0.5)).toBe(true);
    expect(inPoly(hull, 2, 0.5)).toBe(false);
  });
});

describe("about ride: rider + camera", () => {
  it("two-bone IK keeps limb lengths", () => {
    const knee = solveTwoBone([0, 1, 0], [0.1, 0.2, 0], 0.47, 0.46, [1, 0, 0]);
    expect(len(sub(knee, [0, 1, 0]))).toBeCloseTo(0.47, 3);
    expect(len(sub([0.1, 0.2, 0], knee))).toBeCloseTo(0.46, 3);
    expect(knee[0]).toBeGreaterThan(0); // bends forward
  });

  it("builds a bike + rider of bounded size every frame", () => {
    const mb = new MeshBuilder(100);
    buildBike(mb, { x: 0, z: 0, h: 0, lean: 0.2, dist: 12.3, rider: true });
    expect(mb.vertices).toBeGreaterThan(1500);
    expect(mb.vertices).toBeLessThan(9000);
    let maxY = 0;
    for (let i = 0; i < mb.count; i += 10) maxY = Math.max(maxY, mb.data[i + 1]);
    expect(maxY).toBeGreaterThan(1.4);
    expect(maxY).toBeLessThan(1.9);
  });

  it("starts straight above the rider, ends looking at the store", () => {
    const top = cameraAt(0, route, layout, dmap, world.shop, false);
    expect(top.altitude).toBeGreaterThan(900);
    expect(Math.hypot(top.eye[0] - top.target[0], top.eye[2] - top.target[2])).toBeLessThan(5);
    const chase = cameraAt(INTRO.tiltEnd + 40, route, layout, dmap, world.shop, false);
    expect(chase.altitude).toBeLessThan(5);
    expect(chase.altitude).toBeGreaterThan(1.5);
    const end = cameraAt(layout.total, route, layout, dmap, world.shop, false);
    const look = { x: end.target[0] - end.eye[0], z: end.target[2] - end.eye[2] };
    // looking towards the facade (against its normal)
    expect(look.x * world.shop.nx + look.z * world.shop.nz).toBeLessThan(0);
    // and the store front projects on screen
    const proj = perspective(end.fov, 16 / 9, end.near, end.far, -end.frameX, -end.frameY);
    const vp = multiply(proj, viewFromBasis(end.eye, end.target, end.right));
    const q = project(vp, [world.shop.x + world.shop.nx * 8, 5, world.shop.z + world.shop.nz * 8]);
    expect(q.w).toBeGreaterThan(0);
    expect(Math.abs(q.x)).toBeLessThan(1);
    expect(Math.abs(q.y)).toBeLessThan(1);
  });

  it("frames the rider away from the content", () => {
    const card = layout.beats.find((b) => b.layout === "card" && b.side === "right")!;
    expect(framingFor(card, false).x).toBeLessThan(0);
    expect(framingFor(card, true).y).toBeGreaterThan(0);
    expect(angleLerp(3, -3, 0.5)).toBeCloseTo(Math.PI, 1);
  });

  it("atlas slots stay inside the atlas and do not overlap", () => {
    const slots = [...MILESTONE_YEARS.map((_, i) => yearSlot(i)), ...Array.from({ length: 8 }, (_, i) => gantrySlot(i)), ...Object.values(SLOTS)];
    for (const s of slots) {
      expect(s.x + s.w).toBeLessThanOrEqual(ATLAS_W);
      expect(s.y + s.h).toBeLessThanOrEqual(ATLAS_H);
    }
    for (let i = 0; i < slots.length; i++)
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap).toBe(false);
      }
  });
});

describe("about ride: Chennai", () => {
  it("starts on Anna Salai and ends at the store on OMR, Perungudi", () => {
    const a = routeAt(route, 0);
    const start = geo(WAYPOINTS[0].at);
    expect(Math.hypot(a.x - start.x, a.z - start.z)).toBeLessThan(0.5);
    const b = routeAt(route, route.length);
    const store = geo([12.969, 80.2462]);
    expect(Math.hypot(b.x - store.x, b.z - store.z)).toBeLessThan(0.5);
    expect(zoneAt(route, 0).name).toMatch(/Anna Salai/);
    expect(zoneAt(route, route.length).name).toMatch(/OMR/);
    expect(world.shop.x).toBeCloseTo(store.x, -2);
  });

  it("follows every waypoint (within the corner fillet)", () => {
    const pts = routePoints(route, 1);
    for (const w of WAYPOINTS) {
      const p = geo(w.at);
      const d = Math.min(...pts.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
      expect(d).toBeLessThan(20);
    }
  });

  it("goes Mount Road → Marina → Santhome → Adyar → Thiruvanmiyur → OMR, in that order", () => {
    const names = route.zones.map((z) => z.name).join(" | ");
    const order = ["Anna Salai", "Wallajah", "Marina", "Lighthouse", "Santhome", "Mandaveli", "Adyar River", "L.B. Road", "Tidel Park", "OMR"];
    let at = -1;
    for (const o of order) {
      const i = names.indexOf(o);
      expect(i, o).toBeGreaterThan(at);
      at = i;
    }
  });

  it("has the sea to the east of the Marina and keeps it off the road", () => {
    const [a, b] = route.coast[0];
    for (let s = a; s < b; s += 25) {
      const p = routeAt(route, s);
      expect(inPoly(world.sea, p.x + 200, p.z)).toBe(true);
      expect(inPoly(world.sea, p.x - 40, p.z)).toBe(false);
    }
  });

  it("crosses water only on the Thiru Vi Ka Bridge over the Adyar", () => {
    expect(world.bridges.length).toBe(1);
    const [a, b] = world.bridges[0];
    expect(zoneAt(route, (a + b) / 2).name).toMatch(/Thiru Vi Ka Bridge/);
    for (let s = 0; s < route.length; s += 2) {
      const p = routeAt(route, s);
      const inRiver = world.rivers.some((r) => inPoly(r, p.x, p.z));
      if (inRiver) {
        expect(s).toBeGreaterThanOrEqual(a - 1);
        expect(s).toBeLessThanOrEqual(b + 1);
      }
    }
  });

  it("places the landmarks clear of the road", () => {
    const idx = new RouteIndex(routePoints(route, 2));
    for (const k of Object.keys(LANDMARKS) as (keyof typeof LANDMARKS)[]) {
      const p = geo(LANDMARKS[k]);
      expect(idx.distance(p.x, p.z, 3), k).toBeGreaterThan(ROAD.half + ROAD.sidewalk + 4);
    }
  });
});
