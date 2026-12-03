import { describe, it, expect } from "vitest";
import {
  layoutScenes, sceneIndexAt, odometerPositions, formatCount, railLit, parseBold, odometerTimeline,
} from "@/components/about/story/storyMath";
import { STORY, SCENE_ORDER } from "@/components/about/story/aboutStory.config";

describe("layoutScenes", () => {
  it("lays scenes end to end with the configured default lengths (150/150/300/120/150/200)", () => {
    const { spans, total } = layoutScenes();
    expect(spans.map((s) => s.id)).toEqual(SCENE_ORDER);
    expect(spans.map((s) => s.length)).toEqual([150, 150, 300, 120, 150, 200]);
    expect(spans[1].start).toBe(150);
    expect(spans[5].end).toBe(total);
    expect(total).toBe(1070);
  });

  it("guards against zero/negative lengths", () => {
    const { spans } = layoutScenes({ establish: 0, tracking: -5, race: 10, workshop: 10, explore: 10, beacon: 10 });
    expect(spans[0].length).toBe(1);
    expect(spans[1].start).toBe(1);
  });
});

describe("sceneIndexAt", () => {
  const { spans, total } = layoutScenes();
  it("finds the owning scene and clamps at both ends", () => {
    expect(sceneIndexAt(-10, spans)).toBe(0);
    expect(sceneIndexAt(0, spans)).toBe(0);
    expect(sceneIndexAt(149.9, spans)).toBe(0);
    expect(sceneIndexAt(150, spans)).toBe(1);
    expect(sceneIndexAt(500, spans)).toBe(2);
    expect(sceneIndexAt(total + 100, spans)).toBe(5);
  });
});

describe("odometerPositions", () => {
  it("shows whole years exactly", () => {
    expect(odometerPositions(1975)).toEqual([1, 9, 7, 5]);
    expect(odometerPositions(2012)).toEqual([2, 0, 1, 2]);
  });

  it("rolls only the ones wheel inside a decade", () => {
    expect(odometerPositions(1975.5)).toEqual([1, 9, 7, 5.5]);
  });

  it("carries every wheel together when 1999 rolls to 2000", () => {
    const [th, h, t, o] = odometerPositions(1999.5);
    expect(o).toBeCloseTo(9.5);
    expect(t).toBeCloseTo(9.5);
    expect(h).toBeCloseTo(9.5);
    expect(th).toBeCloseTo(1.5);
    expect(odometerPositions(2000)).toEqual([2, 0, 0, 0]);
  });

  it("never goes negative", () => {
    expect(odometerPositions(-3)).toEqual([0, 0, 0, 0]);
  });
});

describe("formatting and markup", () => {
  it("formatCount adds separators and a suffix", () => {
    expect(formatCount(50000, "+")).toBe("50,000+");
    expect(formatCount(1234.6)).toBe("1,235");
    expect(formatCount(-4, "+")).toBe("0+");
  });

  it("railLit lights years at or before the odometer year", () => {
    expect(railLit(1975)).toEqual([true, false, false, false, false]);
    expect(railLit(2012)).toEqual([true, true, true, true, false]);
    expect(railLit(2025)).toEqual([true, true, true, true, true]);
  });

  it("parseBold splits **bold** segments and leaves stray markers as text", () => {
    expect(parseBold("a **b** c")).toEqual([
      { text: "a ", bold: false },
      { text: "b", bold: true },
      { text: " c", bold: false },
    ]);
    expect(parseBold("no markup")).toEqual([{ text: "no markup", bold: false }]);
    expect(parseBold("odd ** marker")).toEqual([{ text: "odd ** marker", bold: false }]);
  });
});

describe("odometerTimeline", () => {
  it("chains the configured keyframes 1975 -> 1994 -> 2000 -> 2012 -> 2025 inside their scenes", () => {
    const { spans } = layoutScenes();
    const tl = odometerTimeline(spans);
    expect(tl.map((k) => [k.from, k.to])).toEqual([[1975, 1994], [1994, 2000], [2000, 2012], [2012, 2025]]);
    const race = spans.find((s) => s.id === "race")!;
    expect(tl[0].start).toBeCloseTo(race.start + race.length * STORY.odometer[0].from);
    for (const k of tl) expect(k.end).toBeGreaterThan(k.start);
  });
});
