/**
 * Pure helpers for the About scroll story: scene layout on the master timeline, odometer digit positions,
 * counter formatting and the tiny **bold** markup used in the copy. No DOM, no GSAP: unit-tested in
 * src/test/aboutStory.test.ts.
 */
import { SCENE_ORDER, STORY, type SceneId } from "./aboutStory.config";

export interface SceneSpan {
  id: SceneId;
  /** Start/end on the master timeline, in vh of scroll. */
  start: number;
  end: number;
  length: number;
}

/** Lays the scenes end to end. The master timeline's duration is `total` (vh); 1 timeline second = 1vh of scroll. */
export function layoutScenes(lengths: Record<SceneId, number> = sceneLengths()): { spans: SceneSpan[]; total: number } {
  let cursor = 0;
  const spans = SCENE_ORDER.map((id) => {
    const length = Math.max(1, lengths[id]);
    const span = { id, start: cursor, end: cursor + length, length };
    cursor += length;
    return span;
  });
  return { spans, total: cursor };
}

export function sceneLengths(): Record<SceneId, number> {
  return Object.fromEntries(SCENE_ORDER.map((id) => [id, STORY[id].length])) as Record<SceneId, number>;
}

/** Index of the scene that owns timeline position `t` (clamped to the first/last scene). */
export function sceneIndexAt(t: number, spans: SceneSpan[]): number {
  for (let i = spans.length - 1; i >= 0; i--) if (t >= spans[i].start) return i;
  return 0;
}

/**
 * Mechanical-odometer digit positions for a (possibly fractional) year, most significant digit first.
 * Each digit wheel shows 0-9 followed by a repeated 0, so a position of 10 is the "0" just after 9.
 * The ones wheel turns continuously; a higher wheel only turns while every lower wheel is rolling from 9 to 0,
 * exactly like a car odometer. So 1994 -> 2000 rolls the ones, tens and hundreds over together.
 */
export function odometerPositions(value: number, digits = 4): number[] {
  const v = Math.max(0, value);
  const out: number[] = [];
  for (let k = digits - 1; k >= 0; k--) {
    const place = 10 ** k;
    if (k === 0) {
      out.push(v % 10);
      continue;
    }
    const base = Math.floor(v / place) % 10;
    const rem = v % place;
    const carry = Math.max(0, rem - (place - 1)); // 0..1 while the lower wheels roll 9 -> 0
    out.push(base + carry);
  }
  return out;
}

/** "50,000+" style counter text. */
export function formatCount(n: number, suffix = ""): string {
  return `${Math.round(Math.max(0, n)).toLocaleString("en-US")}${suffix}`;
}

/** Which rail years are lit for a given odometer year. */
export function railLit(year: number, railYears: readonly number[] = STORY.railYears): boolean[] {
  return railYears.map((y) => year >= y - 0.5);
}

/** Splits "a **b** c" into segments; unmatched ** is left as text. */
export function parseBold(text: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false });
  return out;
}

/** Odometer keyframes converted to absolute timeline positions, in order, each starting from the previous year. */
export function odometerTimeline(spans: SceneSpan[], startYear = 1975) {
  const byId = Object.fromEntries(spans.map((s) => [s.id, s])) as Record<SceneId, SceneSpan>;
  let prev = startYear;
  return STORY.odometer.map((k) => {
    const span = byId[k.scene as SceneId];
    const item = { start: span.start + span.length * k.from, end: span.start + span.length * k.to, from: prev, to: k.year };
    prev = k.year;
    return item;
  });
}
