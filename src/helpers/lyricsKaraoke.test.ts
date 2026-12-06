import { describe, expect, it } from "vitest";
import {
  WORD_GLOW,
  WORD_SWELL,
  estimateWords,
  estimatedSweepLength,
  glowing,
  karaokeSpans,
  paceLimit,
  paceSpans,
  revealFront,
  revealKeys,
  riseSettle,
  rising,
  splitLetters,
  splitWideWord,
  swellingLetter,
  sungEnd,
  swellRoom,
  swelling,
  wordReveals,
  type KaraokeWord,
} from "./lyricsKaraoke";

const word = (text: string, start: number, end: number): KaraokeWord => ({
  text,
  start,
  end,
});

describe("karaokeSpans", () => {
  it("uses the line's start as the lead-in of its first word", () => {
    const spans = karaokeSpans(8, [word("Hello ", 10, 10.5)]);
    expect(spans).toEqual([{ start: 8, end: 10.5 }]);
  });

  it("stops a word's sweep at the next word rather than dragging a rest", () => {
    const spans = karaokeSpans(0, [word("Hold ", 0, 0.4), word("on", 2, 3)]);
    expect(spans).toEqual([
      { start: 0, end: 0.4 },
      { start: 2, end: 3 },
    ]);
  });

  it("never runs a word past its own end", () => {
    const spans = karaokeSpans(0, [word("long ", 0, 4), word("word", 2, 3)]);
    expect(spans[0]).toEqual({ start: 0, end: 2 });
  });
});

describe("paceLimit", () => {
  it("allows twice the pace of the song's median word", () => {
    // five letters in half a second is ten letters a second
    const lines = [{ start: 0, words: [word("abcde", 0, 0.5)] }];
    expect(paceLimit(lines)).toBe(20);
  });

  it("never drops below ten letters a second", () => {
    const lines = [{ start: 0, words: [word("ab", 0, 10)] }];
    expect(paceLimit(lines)).toBe(10);
  });

  it("leaves plain lyrics unlimited", () => {
    expect(paceLimit([])).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("paceSpans", () => {
  it("spreads a word too quick for the pace into the words after it", () => {
    const words = [word("abcdefghij", 0, 0.2), word("klmno", 0.2, 0.4)];
    const spans = paceSpans(karaokeSpans(0, words), words, 10);
    // ten letters at ten a second needs a whole second, capped at the lag
    expect(spans[0].end).toBeCloseTo(0.6);
    expect(spans[1].start).toBeCloseTo(0.6);
  });

  it("lets a rest bring the fill back in step", () => {
    const words = [word("ab", 0, 0.1), word("cd", 2, 2.1)];
    const spans = paceSpans(karaokeSpans(0, words), words, 10);
    expect(spans[1]).toEqual({ start: 2, end: 2.2 });
  });

  it("steps aside when the song sets no pace", () => {
    const words = [word("ab", 0, 1)];
    const spans = karaokeSpans(0, words);
    expect(paceSpans(spans, words, Number.POSITIVE_INFINITY)).toEqual(spans);
  });
});

describe("revealFront", () => {
  const words = [word("ab ", 0, 1), word("cd", 3, 4)];
  const keys = revealKeys(karaokeSpans(0, words), words);

  it("starts empty and ends filled", () => {
    expect(revealFront(keys, 0)).toBe(0);
    expect(revealFront(keys, 4)).toBe(5);
  });

  it("holds still along a rest between words", () => {
    expect(revealFront(keys, 2)).toBeCloseTo(3);
  });

  it("moves through a word while it is sung", () => {
    const front = revealFront(keys, 3.5);
    expect(front).toBeGreaterThan(3);
    expect(front).toBeLessThan(5);
  });
});

describe("wordReveals", () => {
  const words = [word("one ", 0, 1), word("two", 2, 3)];
  const keys = revealKeys(karaokeSpans(0, words), words);

  it("fills a word whole once the sweep has passed it", () => {
    expect(wordReveals(words, keys, 3)).toEqual(["solid", "solid"]);
  });

  it("keeps the soft edge on the word the sweep is crossing", () => {
    const reveal = wordReveals(words, keys, 0.5)[0];
    expect(reveal).not.toBeNull();
    expect(reveal).not.toBe("solid");
    if (reveal && reveal !== "solid") {
      expect(reveal.from).toBeLessThan(reveal.to);
      expect(reveal.to).toBeLessThan(100);
    }
  });

  it("leaves a word the sweep has not reached alone", () => {
    const reveals = wordReveals(words, keys, 0.2);
    expect(reveals[1]).toBeNull();
  });
});

describe("rising", () => {
  it("lands a quick word softly over the least rise time", () => {
    expect(rising(0, 0.5, 0.55)).toBeCloseTo(0.75);
    expect(rising(0, 0.5, 1.1)).toBe(1);
  });

  it("stretches the rise to a word held longer", () => {
    expect(rising(0, 2, 1)).toBeCloseTo(0.75);
  });

  it("settles a line's risen words after it has been sung", () => {
    expect(riseSettle(10, 10)).toBe(1);
    expect(riseSettle(10, 10.4)).toBeCloseTo(0);
  });
});

describe("glowing", () => {
  it("leaves a quick word unlit", () => {
    expect(glowing(0, 0.5, 0.25)).toBe(0);
  });

  it("glows over a word held long enough", () => {
    expect(glowing(0, 1.8, 0.9)).toBeCloseTo(WORD_GLOW);
  });

  it("brightens further for the longest holds", () => {
    expect(glowing(0, 2.6, 1.5)).toBeCloseTo(0.35);
  });

  it("fades before the word ends", () => {
    expect(glowing(0, 2.6, 2.6)).toBe(0);
  });
});

describe("swelling", () => {
  it("leaves a short word at its own size", () => {
    expect(swelling(0, 1, 0.5)).toBe(0);
  });

  it("grows a long word and settles it afterwards", () => {
    expect(swelling(0, 3, 1.6)).toBeCloseTo(WORD_SWELL);
    expect(swelling(0, 3, 3.7)).toBe(0);
  });

  it("lets a long word grow less so it stays clear of its neighbours", () => {
    expect(swellRoom(word("word", 0, 1))).toBe(1);
    expect(swellRoom(word("neighbour", 0, 1))).toBeLessThan(1);
  });
});

describe("estimateWords", () => {
  it("keeps the line's spacing while splitting it into words", () => {
    const text = "We're no strangers to love";
    const words = estimateWords(text, 10, 13);
    expect(words.map((word) => word.text).join("")).toBe(text);
    expect(words.map((word) => word.text.trim())).toEqual([
      "We're",
      "no",
      "strangers",
      "to",
      "love",
    ]);
  });

  it("runs from the line's start to its end", () => {
    const words = estimateWords("hold on", 10, 14);
    expect(words[0].start).toBe(10);
    expect(words[words.length - 1].end).toBe(14);
  });

  it("shares the time between words by their length", () => {
    const words = estimateWords("ab cdef ", 0, 3);
    expect(words[0].end).toBeCloseTo(1.125);
    expect(words[1].end).toBe(3);
  });

  it("leaves a blank line with no words", () => {
    expect(estimateWords("   ", 0, 5)).toEqual([]);
  });
});

describe("estimatedSweepLength", () => {
  it("fills a line at a reading pace", () => {
    // 36 characters at 12 a second
    expect(estimatedSweepLength("a".repeat(36), 10)).toBe(3);
  });

  it("never runs past the room before the next line", () => {
    expect(estimatedSweepLength("a".repeat(36), 2)).toBe(2);
    expect(estimatedSweepLength("a".repeat(36), 0.5)).toBe(0.5);
  });

  it("still gives a short line a moment to fill", () => {
    expect(estimatedSweepLength("hi", 10)).toBe(1);
  });
});

describe("swellingLetter", () => {
  it("starts the first letter before the last and settles it sooner", () => {
    // growing: the first letter is ahead of the last
    expect(swellingLetter(0, 3, 1.6, 0, 4)).toBeGreaterThan(
      swellingLetter(0, 3, 1.6, 3, 4),
    );
    // settling: the last letter is still swollen when the first is back
    expect(swellingLetter(0, 3, 3.2, 0, 4)).toBeLessThan(
      swellingLetter(0, 3, 3.2, 3, 4),
    );
  });

  it("matches the whole-word swell for the first letter", () => {
    expect(swellingLetter(0, 3, 1.6, 0, 1)).toBeCloseTo(swelling(0, 3, 1.6));
  });
});

describe("splitLetters", () => {
  it("splits a Latin word into its letters", () => {
    expect(splitLetters("love")).toEqual(["l", "o", "v", "e"]);
  });

  it("keeps a combining mark with its letter", () => {
    expect(splitLetters("e\u0301t")).toEqual(["e\u0301", "t"]);
  });

  it("leaves joining scripts, emoji and single letters whole", () => {
    expect(splitLetters("مرحبا")).toBeNull();
    expect(splitLetters("🇩🇪")).toBeNull();
    expect(splitLetters("a")).toBeNull();
  });
});

describe("splitWideWord", () => {
  it("splits a word written without spaces into its characters", () => {
    const parts = splitWideWord(word("こんにちは", 0, 2.5));
    expect(parts.map((part) => part.text)).toEqual([
      "こ",
      "ん",
      "に",
      "ち",
      "は",
    ]);
    expect(parts[0].start).toBe(0);
    expect(parts[parts.length - 1].end).toBe(2.5);
  });

  it("leaves spaced scripts and single characters alone", () => {
    expect(splitWideWord(word("hello", 0, 1))).toEqual([word("hello", 0, 1)]);
    expect(splitWideWord(word("日", 0, 1))).toEqual([word("日", 0, 1)]);
  });

  it("keeps a trailing space on the last character", () => {
    const parts = splitWideWord(word("日本 ", 0, 2));
    expect(parts.map((part) => part.text)).toEqual(["日", "本 "]);
  });
});

describe("sungEnd", () => {
  it("keeps the later of the line end and its last word", () => {
    expect(sungEnd(20, [word("late", 0, 12)])).toBe(20);
    expect(sungEnd(20, [word("later", 0, 24)])).toBe(24);
    expect(sungEnd(null, [word("only", 0, 12)])).toBe(12);
  });
});
