/**
 * Layout of the text/sign atlas (pure, so the world builder can use UVs without a canvas).
 * The drawing itself lives in textures.ts. Slot aspect ratios match the quads they are mapped on.
 */

export const ATLAS_W = 2048;
export const ATLAS_H = 2432;
/** @deprecated kept for callers that only need the width. */
export const ATLAS_SIZE = ATLAS_W;

export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Painted road years: 3.2 m × 5.2 m quads (deliberately elongated, like real road paint). */
export const yearSlot = (i: number): Slot => ({ x: (i % 5) * 400, y: Math.floor(i / 5) * 200, w: 400, h: 200 });
/** Gantry sign panels: 10.4 m × 2.46 m. */
export const gantrySlot = (i: number): Slot => ({ x: (i % 2) * 1024, y: 400 + Math.floor(i / 2) * 240, w: 1024, h: 240 });
export const SLOTS = {
  /** 27 m × 6.3 m storefront. */
  shopFacade: { x: 0, y: 1360, w: 2048, h: 480 },
  /** 22 m × 2.8 m sign board. */
  shopSign: { x: 0, y: 1840, w: 2048, h: 260 },
  /** 13 m × 3.9 m old shop front. */
  balajiFront: { x: 0, y: 2100, w: 1024, h: 308 },
  /** 14 m × 1.85 m painted sign. */
  balajiSign: { x: 1024, y: 2100, w: 1024, h: 135 },
} satisfies Record<string, Slot>;

/** UV rect [u0, v0, u1, v1]; v grows downwards (canvas rows), textures are uploaded without FLIP_Y. */
export function uv(s: Slot): [number, number, number, number] {
  return [s.x / ATLAS_W, s.y / ATLAS_H, (s.x + s.w) / ATLAS_W, (s.y + s.h) / ATLAS_H];
}
