import { describe, expect, it } from "vitest";
import { karaokeSpans, revealKeys, type KaraokeWord } from "./lyricsKaraoke";
import { buildLineFrames } from "./lyricsFrames";
import type { DisplayLine } from "./lyricsDocument";

const words: KaraokeWord[] = [
  { text: "hold ", start: 0, end: 1.5 },
  { text: "on", start: 1.5, end: 2 },
];

const line = (end: number | null = 2): DisplayLine => {
  const spans = karaokeSpans(0, words);
  return {
    time: 0,
    text: "hold on",
    isBreak: false,
    end,
    words,
    spans,
    keys: revealKeys(spans, words),
    lanes: [],
  };
};

const options = { karaoke: true, animate: true };

describe("buildLineFrames", () => {
  it("builds a frame for a line that is being sung", () => {
    const frames = buildLineFrames([line()], 0.5, options);
    const frame = frames.get(0);
    expect(frame).toBeDefined();
    expect(frame?.reveals[0]).not.toBeNull();
    expect(frame?.motions[0].rise).toBeGreaterThan(0);
  });

  it("fades a line out after its karaoke tail", () => {
    const frames = buildLineFrames([line()], 10, options);
    expect(frames.size).toBe(0);
  });

  it("keeps the fill but drops the motion when motion is reduced", () => {
    const frames = buildLineFrames([line()], 0.5, {
      karaoke: true,
      animate: false,
    });
    const motion = frames.get(0)?.motions[0];
    expect(motion).toMatchObject({ rise: 0, glow: 0, swell: 0 });
    expect(frames.get(0)?.reveals[0]).not.toBeNull();
  });

  it("does no work when karaoke is turned off", () => {
    const frames = buildLineFrames([line()], 0.5, {
      karaoke: false,
      animate: true,
    });
    expect(frames.size).toBe(0);
  });

  it("skips the motion of an estimated fill", () => {
    const estimated = { ...line(), estimated: true };
    const frames = buildLineFrames([estimated], 0.5, options);
    expect(frames.get(0)?.motions[0]).toMatchObject({ rise: 0, swell: 0 });
  });

  it("gives a backing lane its own sweep", () => {
    const laneWords: KaraokeWord[] = [{ text: "answer", start: 0, end: 2 }];
    const laneSpans = karaokeSpans(0, laneWords);
    const withLane: DisplayLine = {
      ...line(),
      lanes: [
        {
          text: "answer",
          words: laneWords,
          start: 0,
          end: 2,
          position: 0,
          length: 6,
          spans: laneSpans,
          keys: revealKeys(laneSpans, laneWords),
        },
      ],
    };
    const frame = buildLineFrames([withLane], 0.5, options).get(0);
    expect(frame?.lanes[0]?.reveals[0]).not.toBeNull();
  });
});
