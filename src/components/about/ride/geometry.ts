/**
 * Small math + mesh-building helpers for the ride renderer. Meshes are flat-shaded, non-indexed triangle lists
 * with an interleaved layout: position (3), normal (3), colour rgb + material id (4) = 10 floats per vertex.
 */

export type V3 = [number, number, number];
export type RGB = [number, number, number];

export const FLOATS_PER_VERTEX = 10;

/** Material ids, read by the lit shader from the colour's 4th component. */
export const MAT = {
  plain: 0,
  /** Building walls: procedural windows by floor. */
  wall: 1,
  /** Glass: sky-tinted, glossy. */
  glass: 2,
  /** Foliage: slight per-face tint variation. */
  leaf: 3,
  /** Emissive (lamps, signs): not lit. */
  glow: 4,
} as const;

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const hex = (h: string): RGB => {
  const n = parseInt(h.replace("#", ""), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Growable interleaved vertex buffer. `reset()` reuses the memory (the rider is rebuilt every frame). */
export class MeshBuilder {
  data: Float32Array;
  count = 0; // floats written
  constructor(initialVertices = 4096) {
    this.data = new Float32Array(initialVertices * FLOATS_PER_VERTEX);
  }
  reset() {
    this.count = 0;
  }
  get vertices() {
    return this.count / FLOATS_PER_VERTEX;
  }
  private ensure(n: number) {
    if (this.count + n <= this.data.length) return;
    let size = this.data.length * 2;
    while (size < this.count + n) size *= 2;
    const next = new Float32Array(size);
    next.set(this.data.subarray(0, this.count));
    this.data = next;
  }
  private v(p: V3, n: V3, c: RGB, m: number) {
    const d = this.data;
    const i = this.count;
    d[i] = p[0];
    d[i + 1] = p[1];
    d[i + 2] = p[2];
    d[i + 3] = n[0];
    d[i + 4] = n[1];
    d[i + 5] = n[2];
    d[i + 6] = c[0];
    d[i + 7] = c[1];
    d[i + 8] = c[2];
    d[i + 9] = m;
    this.count = i + 10;
  }
  /** Triangle with a flat face normal; optional per-vertex colours (for baked ambient occlusion). */
  tri(a: V3, b: V3, c: V3, col: RGB, m = 0, cb?: RGB, cc?: RGB) {
    this.ensure(30);
    const n = norm(cross(sub(b, a), sub(c, a)));
    this.v(a, n, col, m);
    this.v(b, n, cb ?? col, m);
    this.v(c, n, cc ?? col, m);
  }
  /** Quad a-b-c-d (counter-clockwise seen from the front). */
  quad(a: V3, b: V3, c: V3, d: V3, col: RGB, m = 0, colTop?: RGB) {
    // a, b are the bottom edge when colTop is given (vertical gradient)
    this.tri(a, b, c, col, m, col, colTop ?? col);
    this.tri(a, c, d, col, m, colTop ?? col, colTop ?? col);
  }
  /**
   * Axis box on the ground rotated by `yaw` around its centre. Top colour, wall colour (darkened towards the
   * ground for contact shadow), optional material for walls. No bottom face.
   */
  box(cx: number, cz: number, y0: number, w: number, d: number, h: number, yaw: number, wall: RGB, top: RGB, wallMat = 0, topMat = 0) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const corner = (u: number, v: number, y: number): V3 => [cx + u * c - v * s, y, cz + u * s + v * c];
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    const b = [corner(-hw, -hd, y0), corner(hw, -hd, y0), corner(hw, hd, y0), corner(-hw, hd, y0)];
    const t = [corner(-hw, -hd, y1), corner(hw, -hd, y1), corner(hw, hd, y1), corner(-hw, hd, y1)];
    const low = shade(wall, 0.78);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      // outward winding: b[j], b[i], t[i], t[j]
      this.quad(b[j], b[i], t[i], t[j], low, wallMat, wall);
    }
    this.quad(t[0], t[3], t[2], t[1], top, topMat);
  }
  /** Cylinder between two points (open ends unless caps). */
  tube(a: V3, b: V3, r: number, col: RGB, sides = 6, m = 0, rb = r, caps = false) {
    const axis = sub(b, a);
    const dir = norm(axis);
    const ref: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(dir, ref));
    const v = cross(dir, u);
    const ringA: V3[] = [];
    const ringB: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const ang = (i / sides) * Math.PI * 2;
      const ox = Math.cos(ang);
      const oy = Math.sin(ang);
      const off: V3 = [u[0] * ox + v[0] * oy, u[1] * ox + v[1] * oy, u[2] * ox + v[2] * oy];
      ringA.push(add(a, scale(off, r)));
      ringB.push(add(b, scale(off, rb)));
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(ringA[i], ringA[j], ringB[j], ringB[i], col, m);
    }
    if (caps) {
      for (let i = 1; i < sides - 1; i++) {
        this.tri(b, ringB[i], ringB[i + 1], col, m);
        this.tri(a, ringA[i + 1], ringA[i], col, m);
      }
    }
  }
  /** Low-poly sphere (lat/long). */
  sphere(c: V3, r: number, col: RGB, lat = 4, lon = 7, m = 0, sy = 1) {
    const pt = (i: number, j: number): V3 => {
      const th = (i / lat) * Math.PI;
      const ph = (j / lon) * Math.PI * 2;
      return [c[0] + r * Math.sin(th) * Math.cos(ph), c[1] + r * sy * Math.cos(th), c[2] + r * Math.sin(th) * Math.sin(ph)];
    };
    for (let i = 0; i < lat; i++)
      for (let j = 0; j < lon; j++) {
        const a = pt(i, j);
        const b = pt(i + 1, j);
        const cc = pt(i + 1, j + 1);
        const d = pt(i, j + 1);
        if (i > 0) this.tri(a, d, b, col, m);
        if (i < lat - 1) this.tri(b, d, cc, col, m);
      }
  }
  /** Cone (open base) from base centre to apex. */
  cone(base: V3, apex: V3, r: number, col: RGB, sides = 7, m = 0) {
    this.tube(base, apex, r, col, sides, m, 0.0001);
  }
}

/* ── matrices (column-major, WebGL convention) ─────────────────────────────── */

export type M4 = Float32Array;

export function perspective(fovY: number, aspect: number, near: number, far: number, shiftX = 0, shiftY = 0): M4 {
  const f = 1 / Math.tan(fovY / 2);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  // lens shift: moves the image in NDC without changing the view direction
  m[8] = shiftX;
  m[9] = shiftY;
  m[10] = (far + near) / (near - far);
  m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}

/** View matrix from an eye, a target and an explicit right vector (stable when looking straight down). */
export function viewFromBasis(eye: V3, target: V3, rightHint: V3): M4 {
  const f = norm(sub(target, eye));
  let r = sub(rightHint, scale(f, dot(rightHint, f)));
  if (len(r) < 1e-5) r = [1, 0, 0];
  r = norm(r);
  const u = cross(r, f);
  const m = new Float32Array(16);
  m[0] = r[0];
  m[4] = r[1];
  m[8] = r[2];
  m[1] = u[0];
  m[5] = u[1];
  m[9] = u[2];
  m[2] = -f[0];
  m[6] = -f[1];
  m[10] = -f[2];
  m[12] = -dot(r, eye);
  m[13] = -dot(u, eye);
  m[14] = dot(f, eye);
  m[15] = 1;
  return m;
}

export function multiply(a: M4, b: M4): M4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  return out;
}

/** Project a world point with a view-projection matrix to NDC (x, y) and w (w <= 0 means behind the camera). */
export function project(vp: M4, p: V3): { x: number; y: number; w: number } {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return { x: x / w, y: y / w, w };
}

/** Two-bone IK in a plane: the joint (knee/elbow) between root and end, bending towards `bendDir`. */
export function solveTwoBone(root: V3, end: V3, l1: number, l2: number, bendDir: V3): V3 {
  const toEnd = sub(end, root);
  let d = len(toEnd);
  const dir = scale(toEnd, 1 / (d || 1));
  d = Math.min(d, l1 + l2 - 1e-4);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // bend direction made perpendicular to the root→end line
  const perp = norm(sub(bendDir, scale(dir, dot(bendDir, dir))));
  return add(add(root, scale(dir, a)), scale(perp, h));
}
