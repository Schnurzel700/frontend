import { describe, expect, it } from "vitest";
import { buildDisplayLines, type LyricsSource } from "./lyricsDocument";
import type { MediaItemLyrics } from "@/plugins/api/interfaces";

const source = (patch: Partial<LyricsSource> = {}): LyricsSource => ({
  accurateTime: true,
  transcript: false,
  estimatedSweep: false,
  karaoke: true,
  ...patch,
});

const word = (text: string, start: number, end?: number) => ({
  text,
  start,
  end,
});

const document = (lines: MediaItemLyrics["lines"]): MediaItemLyrics => ({
  lines,
});

describe("buildDisplayLines", () => {
  it("splits plain lyrics into untimed rows", () => {
    const lines = buildDisplayLines(source({ plain: "one\ntwo\n\nthree" }));
    expect(lines.map((line) => line.text)).toEqual(["one", "two", "three"]);
    expect(lines.every((line) => line.time === 0)).toBe(true);
  });

  it("parses line-synced lyrics in time order", () => {
    const lines = buildDisplayLines(
      source({ lrc: "[00:05.00]second\n[00:01.00]first" }),
    );
    expect(lines.map((line) => line.text)).toEqual(["first", "second"]);
  });

  it("drops LRC metadata tags and applies the file offset", () => {
    const lines = buildDisplayLines(
      source({
        lrc: "[ar:Some Artist]\n[offset:+500]\n[00:01.00]one\n[00:03.00]two",
      }),
    );
    expect(lines.map((line) => line.text)).toEqual(["one", "two"]);
    expect(lines.map((line) => line.time)).toEqual([1.5, 3.5]);
  });

  it("applies an offset written after the lines it corrects", () => {
    const lines = buildDisplayLines(
      source({ lrc: "[00:01.00]one\n[offset:-250]\n[00:03.00]two" }),
    );
    expect(lines.map((line) => line.time)).toEqual([0.75, 2.75]);
  });

  it("applies the offset to a timestamp at exactly zero", () => {
    const lines = buildDisplayLines(
      source({ lrc: "[offset:+500]\n[00:00.00]one" }),
    );
    expect(lines[0].time).toBe(0.5);
  });

  it("mirrors an unsynchronised right-to-left line", () => {
    const lines = buildDisplayLines(source({ plain: "שלום" }));
    expect(lines[0].rtl).toBe(true);
  });

  it("shows a word document line by line when there is nothing else", () => {
    const lines = buildDisplayLines(
      source({
        accurateTime: false,
        wordLyrics: [
          document([
            { text: "first", start: 1, words: [word("first", 1, 2)] },
            { text: "second", start: 3, words: [word("second", 3, 4)] },
          ]),
        ],
      }),
    );
    expect(lines.map((line) => [line.time, line.text])).toEqual([
      [1, "first"],
      [3, "second"],
    ]);
    expect(lines[0].words).toBeNull();
  });

  it("prefers timed word document rows over untimed plain text", () => {
    const lines = buildDisplayLines(
      source({
        accurateTime: false,
        plain: "plain first\nplain second",
        wordLyrics: [
          document([
            { text: "timed first", start: 1 },
            { text: "timed second", start: 3 },
          ]),
        ],
      }),
    );
    expect(lines.map((line) => [line.time, line.text])).toEqual([
      [1, "timed first"],
      [3, "timed second"],
    ]);
    expect(lines[0].words).toBeNull();
  });

  it("does not invent a gap break when the last word has no end", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          document([
            { text: "hello", start: 1, words: [word("hello", 1)] },
            { text: "next", start: 10 },
          ]),
        ],
      }),
    );
    expect(lines.map((line) => line.isBreak)).toEqual([false, false]);
  });

  it("keeps an authored break marker at its own time", () => {
    const lines = buildDisplayLines(
      source({
        lrc: "[00:01.00]first\n[00:03.00]\n[00:12.00]second",
      }),
    );
    expect(lines.map((line) => [line.time, line.text])).toEqual([
      [1, "first"],
      [3, ""],
      [12, "second"],
    ]);
    expect(lines[1].isBreak).toBe(true);
    expect(lines[1].breakEnd).toBe(12);
  });

  it("adds an intro break when the first line starts late", () => {
    const lines = buildDisplayLines(source({ lrc: "[00:20.00]late" }));
    // The card owns the first five seconds, not the last five before the line.
    expect(lines[0]).toMatchObject({ time: 5, isBreak: true, breakEnd: 20 });
  });

  it("keeps the last five seconds for the countdown when the line is close", () => {
    const lines = buildDisplayLines(source({ lrc: "[00:06.32]early" }));
    expect(lines[0]).toMatchObject({ isBreak: true, breakEnd: 6.32 });
    expect(lines[0].time).toBeCloseTo(1.32);
  });

  it("adds the same intro countdown to a word-level document", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          document([
            { text: "late", start: 20, words: [word("late", 20, 21)] },
          ]),
        ],
      }),
    );
    expect(lines.map((line) => [line.time, line.isBreak])).toEqual([
      [5, true],
      [20, false],
    ]);
    expect(lines[0].breakEnd).toBe(20);
  });

  it("skips the countdown when a word-level song starts at once", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          document([{ text: "now", start: 3, words: [word("now", 3, 4)] }]),
        ],
      }),
    );
    expect(lines[0]).toMatchObject({ time: 3, isBreak: false, text: "now" });
  });

  it("does not add an intro countdown to a transcript", () => {
    const lines = buildDisplayLines(
      source({
        transcript: true,
        wordLyrics: [
          document([
            { text: "hello", start: 20, words: [word("hello", 20, 21)] },
          ]),
        ],
      }),
    );
    expect(lines.some((line) => line.isBreak)).toBe(false);
  });

  it("takes a word-level gap from the last sung word, not the line start", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          document([
            {
              text: "hold on",
              start: 0,
              words: [word("hold ", 0, 1), word("on", 1, 2)],
            },
            { text: "next", start: 10 },
          ]),
        ],
      }),
    );
    expect(lines.map((line) => [line.time, line.isBreak])).toEqual([
      [0, false],
      [2, true],
      [10, false],
    ]);
  });

  it("does not invent an instrumental gap from line timings alone", () => {
    const lines = buildDisplayLines(
      source({ lrc: "[00:00.00]first\n[00:20.00]second" }),
    );
    expect(lines.some((line) => line.isBreak)).toBe(false);
  });

  it("lifts a parenthetical backing vocal into a lane", () => {
    const lines = buildDisplayLines(
      source({ lrc: "[00:01.00]I need (and I) you" }),
    );
    expect(lines[0].text).toBe("I need you");
    expect(lines[0].lanes?.map((lane) => lane.text)).toEqual(["(and I)"]);
  });

  it("aligns a real LRCLIB backing vocal with its word cues", () => {
    const text =
      "I don't want a lot for Christmas, there is just one thing I need (and I)";
    const words = [
      ["I ", 57.62],
      ["don't ", 57.762],
      ["want ", 58.164],
      ["a ", 58.458],
      ["lot ", 58.581],
      ["for ", 58.948],
      ["Christmas, ", 59.409],
      ["there ", 60.489],
      ["is ", 60.879],
      ["just ", 61.034],
      ["one ", 61.386],
      ["thing ", 61.707],
      ["I ", 61.988],
      ["need ", 62.151],
      ["(and ", 62.563],
      ["I)", 62.771],
    ] as const;

    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          {
            lines: [
              {
                text,
                start: 57.62,
                end: 63.047,
                words: words.map(([value, start]) => word(value, start)),
              },
            ],
          },
        ],
      }),
    );

    expect(lines[0]).toMatchObject({ isBreak: true, breakEnd: 57.62 });
    expect(lines[0].time).toBeCloseTo(5);
    expect(lines[1].text).toBe(
      "I don't want a lot for Christmas, there is just one thing I need",
    );
    expect(lines[1].lanes?.map((lane) => lane.text)).toEqual(["(and I)"]);
    expect(lines[1].lanes?.[0].words.map((item) => item.text)).toEqual([
      "(and ",
      "I)",
    ]);
    expect(lines[1].lanes?.[0].words[0].start).toBe(62.563);
  });

  it("puts a second agent under the lead line it answers", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          {
            lines: [
              {
                text: "lead",
                start: 0,
                agent_id: "a",
                words: [word("lead", 0, 1)],
              },
              { text: "answer", start: 0.5, agent_id: "b" },
            ],
            agents: [
              { id: "a", role: "main" },
              { id: "b", role: "bg" },
            ],
          },
        ],
      }),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe("lead");
    expect(lines[0].lanes?.[0]).toMatchObject({
      text: "answer",
      start: 0.5,
    });
  });

  it("does not split an agent line's fallback text into extra lanes", () => {
    const lines = buildDisplayLines(
      source({
        wordLyrics: [
          {
            lines: [
              {
                text: "Hello (echo)",
                start: 1,
                agent_id: "lead",
                words: [word("Hello", 1, 2)],
              },
              {
                text: "echo",
                start: 1,
                agent_id: "back",
                words: [word("echo", 1, 2)],
              },
            ],
            agents: [
              { id: "lead", role: "main" },
              { id: "back", role: "bg" },
            ],
          },
        ],
      }),
    );
    expect(lines[0].lanes?.map((lane) => lane.text)).toEqual(["echo"]);
  });

  it("ignores word timings without a precise player clock", () => {
    const lines = buildDisplayLines(
      source({
        accurateTime: false,
        lrc: "[00:01.00]line",
        wordLyrics: [
          document([{ text: "word", start: 1, words: [word("word", 1, 2)] }]),
        ],
      }),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].words).toBeUndefined();
  });

  it("estimates a fill only when the reader asks for it", () => {
    const lrc = "[00:01.00]hello there\n[00:09.00]next";
    const off = buildDisplayLines(source({ lrc }));
    expect(off[0].words).toBeUndefined();
    expect(off[0].estimated).toBeUndefined();

    const on = buildDisplayLines(source({ lrc, estimatedSweep: true }));
    expect(on[0].words?.length).toBeGreaterThan(0);
    expect(on[0].estimated).toBe(true);
    expect(on[0].end).toBeGreaterThan(on[0].time);
  });

  it("mirrors a right-to-left line", () => {
    const lines = buildDisplayLines(source({ lrc: "[00:01.00]שלום" }));
    expect(lines[0].rtl).toBe(true);
  });
});
