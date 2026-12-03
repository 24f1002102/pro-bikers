/**
 * The scroll timeline of the About ride. Units are "u": 1u = 1% of the stage height of scrolling (so 100u is
 * one screen). Every beat is a block of content shown while the rider rides; the rider's distance along the
 * route is a smooth function of scroll (speed ramps up after the descent, eases to a stop at the shop).
 * Pure and deterministic: the same scroll position always gives the same frame, forwards or backwards.
 */

export type BeatLayout =
  /** Centred title over the sky/clouds. */
  | "hero"
  /** Photo on one side, text on the other, the rider between them. */
  | "split"
  /** A text card on one side; the camera frames the rider on the other side. */
  | "card"
  /** Big centred numbers across the top, the rider below. */
  | "stats"
  /** Two photos, one each side of the rider. */
  | "duo"
  /** A wide photo along the bottom, text above. */
  | "wide"
  /** The arrival end card in front of the shop. */
  | "end";

export interface BeatDef {
  id: string;
  chapter: ChapterId;
  layout: BeatLayout;
  /** Which side the text (or photo, for "split") sits on, on desktop. */
  side: "left" | "right" | "center";
  /** Scroll length in u. */
  len: number;
  /** Header deep-link anchor that lands on this beat. */
  anchor?: string;
  /** Odometer year shown while this beat is on screen (carried forward otherwise). */
  year?: number;
  /** Painted on the road under the rider during this beat. */
  roadText?: string;
  /** Overhead gantry sign the rider passes under as this beat starts. */
  gantry?: string;
}

export type ChapterId = "journey" | "1975" | "timeline" | "today" | "leaders" | "achievements" | "customers" | "team" | "arrival";

export const CHAPTERS: { id: ChapterId; label: string }[] = [
  { id: "journey", label: "Our Journey" },
  { id: "1975", label: "1975" },
  { id: "timeline", label: "Milestones" },
  { id: "today", label: "Today" },
  { id: "leaders", label: "Leaders" },
  { id: "achievements", label: "Achievements" },
  { id: "customers", label: "Customers" },
  { id: "team", label: "Our Team" },
  { id: "arrival", label: "Pro-Bikers" },
];

export const MILESTONE_YEARS = [1975, 1980, 1994, 2000, 2005, 2010, 2012, 2015, 2019, 2022] as const;

export const BEATS: BeatDef[] = [
  { id: "intro", chapter: "journey", layout: "hero", side: "center", len: 118, anchor: "journey", year: 1975 },
  { id: "origin", chapter: "1975", layout: "split", side: "left", len: 190, year: 1975 },
  { id: "timeline-intro", chapter: "timeline", layout: "split", side: "right", len: 120, anchor: "timeline", gantry: "HERITAGE  ·  1975 → 2022" },
  ...MILESTONE_YEARS.map(
    (y, i): BeatDef => ({
      id: `m-${y}`,
      chapter: "timeline",
      layout: "card",
      side: i % 2 === 0 ? "right" : "left",
      len: 66,
      year: y,
      roadText: String(y),
    }),
  ),
  { id: "today", chapter: "today", layout: "card", side: "right", len: 100, year: 2025, gantry: "TODAY  ·  PRO-BIKERS" },
  { id: "stats", chapter: "today", layout: "stats", side: "center", len: 120, anchor: "stats", year: 2025 },
  { id: "winner", chapter: "today", layout: "split", side: "left", len: 120, year: 2025 },
  { id: "leaders-intro", chapter: "leaders", layout: "split", side: "right", len: 110, anchor: "owner", gantry: "MEET OUR LEADERS" },
  { id: "leaders-story", chapter: "leaders", layout: "card", side: "left", len: 100 },
  { id: "leaders-club", chapter: "leaders", layout: "card", side: "right", len: 110 },
  { id: "achievements-intro", chapter: "achievements", layout: "card", side: "left", len: 95, anchor: "achievements", gantry: "ACHIEVEMENTS" },
  { id: "award-scott", chapter: "achievements", layout: "split", side: "right", len: 95 },
  { id: "award-suncross", chapter: "achievements", layout: "split", side: "left", len: 95 },
  { id: "award-cannondale", chapter: "achievements", layout: "split", side: "right", len: 95 },
  { id: "recognition", chapter: "achievements", layout: "split", side: "left", len: 120 },
  { id: "customers-intro", chapter: "customers", layout: "card", side: "right", len: 95, anchor: "customers", gantry: "MEET OUR CUSTOMERS" },
  { id: "story-ramesh", chapter: "customers", layout: "card", side: "left", len: 85 },
  { id: "story-arvind", chapter: "customers", layout: "card", side: "right", len: 85 },
  { id: "story-priya", chapter: "customers", layout: "card", side: "left", len: 85 },
  { id: "celebs-1", chapter: "customers", layout: "duo", side: "center", len: 105 },
  { id: "celebs-2", chapter: "customers", layout: "duo", side: "center", len: 105 },
  { id: "team-intro", chapter: "team", layout: "wide", side: "center", len: 125, anchor: "team", gantry: "MEET OUR TEAM" },
  { id: "team-skills", chapter: "team", layout: "card", side: "right", len: 110, gantry: "PRO-BIKERS  ·  STRAIGHT AHEAD" },
  { id: "arrival", chapter: "arrival", layout: "end", side: "center", len: 190 },
];

/** Where the intro hands over to the ride: cloud dive, top-down descent, tilt into the chase camera. */
export const INTRO = {
  /** Cloud dive ends (camera reaches 150 m). */
  cloudsEnd: 105,
  /** Top-down descent ends (camera ~14 m above the rider). */
  descentEnd: 175,
  /** Tilt into the chase camera ends; the rider starts pedalling at descentEnd. */
  tiltEnd: 265,
};

export interface BeatSpan extends BeatDef {
  start: number;
  end: number;
  index: number;
}

export interface Layout {
  beats: BeatSpan[];
  total: number;
}

export function layoutBeats(beats: BeatDef[] = BEATS): Layout {
  let t = 0;
  const spans = beats.map((b, index) => {
    const span = { ...b, start: t, end: t + b.len, index };
    t += b.len;
    return span;
  });
  return { beats: spans, total: t };
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Index of the beat at time t (u). */
export function beatIndexAt(layout: Layout, t: number): number {
  const { beats } = layout;
  if (t <= 0) return 0;
  for (let i = 0; i < beats.length; i++) if (t < beats[i].end) return i;
  return beats.length - 1;
}

/**
 * Visibility of a beat's content at time t: 0 → hidden, rising through `enter`, 1 while held, back to 0 through
 * `exit`. Returns the separate in/out phases so content can animate differently on the way in and out.
 * The first beat starts fully shown; the last never exits.
 */
export function beatPhase(b: BeatSpan, t: number, isFirst: boolean, isLast: boolean) {
  const len = b.end - b.start;
  const enterLen = Math.min(30, len * 0.26);
  const exitLen = Math.min(24, len * 0.2);
  const enter = isFirst ? 1 : clamp01((t - b.start) / enterLen);
  const exit = isLast ? 0 : clamp01((t - (b.end - exitLen)) / exitLen);
  return { enter, exit, visible: enter > 1e-4 && exit < 1 - 1e-4 };
}

/**
 * Rider speed profile: 0 until the descent ends, ramps up over the tilt, constant while riding, eases to a halt in
 * the arrival beat. Integrated into a lookup table so s(t) is smooth and monotonic.
 */
export class DistanceMap {
  private table: Float32Array;
  private res = 0.5;
  readonly total: number;
  constructor(layout: Layout, routeLength: number, stopMargin = 9) {
    this.total = layout.total;
    const arrival = layout.beats[layout.beats.length - 1];
    const rampStart = INTRO.descentEnd;
    const rampEnd = INTRO.tiltEnd;
    const brakeStart = arrival.start + 10;
    const brakeEnd = arrival.start + arrival.len * 0.62;
    const n = Math.ceil(layout.total / this.res) + 1;
    const raw = new Float32Array(n);
    let acc = 0;
    for (let i = 1; i < n; i++) {
      const t = i * this.res;
      const v = smoothstep(rampStart, rampEnd, t) * (1 - smoothstep(brakeStart, brakeEnd, t));
      acc += v * this.res;
      raw[i] = acc;
    }
    const scale = (routeLength - stopMargin) / acc;
    for (let i = 0; i < n; i++) raw[i] *= scale;
    this.table = raw;
  }
  /** Rider distance (m) at time t (u). */
  at(t: number): number {
    const f = Math.min(Math.max(t, 0), this.total) / this.res;
    const i = Math.min(Math.floor(f), this.table.length - 2);
    const k = f - i;
    return this.table[i] + (this.table[i + 1] - this.table[i]) * k;
  }
  /** Speed (m per u) at time t: drives pedal cadence feel and lean. */
  speed(t: number): number {
    return (this.at(t + 1) - this.at(t - 1)) / 2;
  }
}

/** Odometer year at time t: the latest beat year at or before the current beat. */
export function yearAt(layout: Layout, t: number): number {
  const idx = beatIndexAt(layout, t);
  for (let i = idx; i >= 0; i--) {
    const y = layout.beats[i].year;
    if (y) return y;
  }
  return 1975;
}

/** Scroll time at which a beat's content is fully in (used for anchors and chapter navigation). */
export function beatHoldTime(b: BeatSpan): number {
  const len = b.end - b.start;
  return b.start + Math.min(30, len * 0.26) + 2;
}

export function chapterStart(layout: Layout, id: ChapterId): number {
  const b = layout.beats.find((x) => x.chapter === id);
  if (!b) return 0;
  return b.index === 0 ? 0 : beatHoldTime(b);
}

export function chapterIndexAt(layout: Layout, t: number): number {
  const b = layout.beats[beatIndexAt(layout, t)];
  return CHAPTERS.findIndex((c) => c.id === b.chapter);
}
