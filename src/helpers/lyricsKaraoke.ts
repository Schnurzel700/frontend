/**
 * Word-level karaoke timing, ported from Sonora's lyrics sheet
 * (`crates/views/src/chrome/aside.rs`).
 *
 * The sheet follows one smooth curve through every word of a line, so the fill
 * gathers speed with the singing instead of restarting at each word, limits
 * itself to a pace a reader can follow, and moves each sung word on its own: it
 * rises by a hair, glows while a long syllable is held, and swells on the
 * longest ones.
 *
 * Every value depends only on the playback position, so a seek lands the fill
 * and the motion exactly where they belong. Times are seconds; offsets are
 * characters, which keeps the math independent of the rendered font size.
 */

export interface KaraokeWord {
  text: string;
  start: number;
  end: number;
}

export interface KaraokeSpan {
  start: number;
  end: number;
}

export interface RevealKey {
  time: number;
  offset: number;
}

/** The filled part of one word, as percentages of its width, or none at all. */
export type WordReveal = { from: number; to: number } | "solid" | null;

/** How far a fully sung word stands above its line, in em. */
export const WORD_RISE = 0.07;
/** The opacity of the glow over a syllable held long enough. */
export const WORD_GLOW = 0.25;
/** How soft that glow is, in em. */
export const WORD_GLOW_BLUR = 0.14;
/** How much larger a fully swollen word grows. */
export const WORD_SWELL = 0.1;

/** How long a word keeps its karaoke after its own singing ends, in seconds. */
export const KARAOKE_TAIL = 1.25;

// A syllable held this long starts to glow, and one held GLOW_LONG glows fully.
const GLOW_SHORT = 0.9;
const GLOW_LONG = 1.8;
// A syllable held this long brightens up to GLOW_MOST over its first half.
const GLOW_LONGEST = 2.6;
const GLOW_MOST = 0.35;
// How long a glow takes to gather and to fade before its syllable ends.
const GLOW_FADE = 0.7;
// A syllable held this long starts to swell, and one held SWELL_LONG swells fully.
const SWELL_SHORT = 1.5;
const SWELL_LONG = 2.5;
// How long a swollen word takes to settle back once its syllable ends.
const SWELL_SETTLE = 0.7;
// How much of its syllable a swollen word takes to grow.
const SWELL_GROW = 0.5;
// How far into its syllable the last letter starts to grow, after the first.
// The letters' growth overlaps so much that neighbours only ever differ a
// little in size.
const SWELL_SPREAD = 0.35;
// How long the last letter of a swollen syllable waits after the first before
// it settles back.
const SWELL_WAVE = 0.15;
// How far past either end of a word it may swell, in verse sizes.
const SWELL_ROOM = 0.1;
// The shortest time a word takes to rise, so a quick word still lands softly.
const RISE_LEAST = 1.1;
// How long a line's risen words take to settle after it has been sung.
const RISE_SETTLE = 0.4;
// How fast the fill may run, in multiples of the song's median pace and
// letters a second at the slowest.
const PACE_HEADROOM = 2;
const PACE_LEAST = 10;
// How far the fill may fall behind the singing while it keeps to the pace.
const PACE_LAG = 0.4;
// How wide the soft leading edge of the fill is, in characters. Sonora sets it
// to 1.2 verse sizes, about two and a half characters in a lyric face.
const EDGE_CHARS = 2.4;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Smoothstep, matching the ease in and out Sonora draws its motion with. */
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

const characters = (text: string) => [...text].length;

/** The letters of a word, leaving out the spaces around it. */
const lettersIn = (word: KaraokeWord) =>
  Math.max(1, characters(word.text.trim()));

const progress = (start: number, end: number, at: number) => {
  if (at <= start) return 0;
  if (at >= end) return 1;
  return (at - start) / (end - start);
};

/**
 * When each word is sung, from the line's start to the last word's end.
 *
 * A word's fill ends at its own end, or at the next word's start when one
 * follows, so a rest between words is not dragged into the sweep.
 */
export function karaokeSpans(
  lineStart: number,
  words: readonly KaraokeWord[],
): KaraokeSpan[] {
  return words.map((word, index) => {
    const start = index === 0 ? Math.min(lineStart, word.start) : word.start;
    const sung = Math.max(word.end, start);
    const next = words[index + 1];
    const end = next
      ? sung > start
        ? Math.min(Math.max(next.start, start), sung)
        : Math.max(next.start, start)
      : sung;
    return { start, end };
  });
}

/**
 * The fastest the fill may run through a song, in letters a second: twice the
 * pace of its median word, and never below ten. Lyrics without word timings set
 * no limit.
 */
export function paceLimit(
  lines: readonly { start: number; words: readonly KaraokeWord[] }[],
): number {
  const paces: number[] = [];
  for (const line of lines) {
    const spans = karaokeSpans(line.start, line.words);
    line.words.forEach((word, index) => {
      const span = spans[index];
      if (!span) return;
      paces.push(lettersIn(word) / Math.max(0.01, span.end - span.start));
    });
  }
  if (!paces.length) return Number.POSITIVE_INFINITY;
  paces.sort((left, right) => left - right);
  const median = paces[Math.floor(paces.length / 2)];
  return Math.max(median * PACE_HEADROOM, PACE_LEAST);
}

/**
 * The spans of a line's words, retimed so the fill never runs faster than
 * `pace` letters a second. A word too quick for that pace ends later, pushing
 * the words after it along until a rest lets the fill catch up, and the fill
 * never falls more than `PACE_LAG` behind the singing.
 */
export function paceSpans(
  spans: readonly KaraokeSpan[],
  words: readonly KaraokeWord[],
  pace: number,
): KaraokeSpan[] {
  if (!Number.isFinite(pace)) return [...spans];
  let free = 0;
  return spans.map((span, index) => {
    const word = words[index];
    if (!word) return span;
    const begin = Math.min(Math.max(span.start, free), span.start + PACE_LAG);
    const least = lettersIn(word) / pace;
    const finish = Math.max(
      Math.min(begin + least, span.end + PACE_LAG),
      span.end,
      begin,
    );
    free = finish;
    return { start: begin, end: finish };
  });
}

/**
 * The times and places the fill passes through one line, as (time, character
 * offset) pairs. A word contributes its start and its end, so the curve holds
 * still over a rest and runs through the word while it is sung.
 */
export function revealKeys(
  spans: readonly KaraokeSpan[],
  words: readonly KaraokeWord[],
): RevealKey[] {
  const keys: RevealKey[] = [];
  const push = (time: number, offset: number) => {
    const last = keys[keys.length - 1];
    if (last && time <= last.time) {
      last.offset = Math.max(last.offset, offset);
      return;
    }
    keys.push({ time, offset: Math.max(offset, last?.offset ?? 0) });
  };
  let offset = 0;
  words.forEach((word, index) => {
    const span = spans[index];
    if (!span) return;
    const from = offset;
    offset += Math.max(1, characters(word.text));
    push(span.start, from);
    push(span.end, offset);
  });
  return keys;
}

/**
 * How far the fill has reached across a line at `at`, in character offsets.
 *
 * A monotone cubic through the keys (PCHIP, as Sonora takes it): it never
 * overshoots a key, eases in from the first and out to the last, and holds
 * still along a rest.
 */
export function revealFront(keys: readonly RevealKey[], at: number): number {
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (!first || !last) return 0;
  if (at <= first.time) return 0;
  if (at >= last.time) return last.offset;
  if (keys.length < 2) return 0;

  let segment = 0;
  while (segment < keys.length - 2 && at >= keys[segment + 1].time) segment++;

  const slope = (index: number) => {
    const left = keys[index];
    const right = keys[index + 1];
    return (
      (right.offset - left.offset) /
      Math.max(Number.EPSILON, right.time - left.time)
    );
  };
  const span = (index: number) => keys[index + 1].time - keys[index].time;
  const tangent = (index: number) => {
    if (index === 0 || index + 1 >= keys.length) return 0;
    const before = slope(index - 1);
    const after = slope(index);
    if (before <= 0 || after <= 0) return 0;
    const left = span(index - 1);
    const right = span(index);
    const w1 = 2 * right + left;
    const w2 = right + 2 * left;
    return (w1 + w2) / (w1 / before + w2 / after);
  };

  const start = keys[segment];
  const end = keys[segment + 1];
  const height = Math.max(Number.EPSILON, span(segment));
  const s = clamp01((at - start.time) / height);
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * start.offset +
    (s3 - 2 * s2 + s) * height * tangent(segment) +
    (-2 * s3 + 3 * s2) * end.offset +
    (s3 - s2) * height * tangent(segment + 1)
  );
}

/**
 * The filled part of every word of a line at `position`. The soft edge is
 * centred on the front and keeps one width the whole way across the line, so
 * neighbouring words hand the sweep over without a seam.
 */
export function wordReveals(
  words: readonly KaraokeWord[],
  keys: readonly RevealKey[],
  position: number,
): WordReveal[] {
  const reach = revealFront(keys, position);
  if (reach <= 0) return words.map(() => null);
  // The soft edge keeps one width the whole way across the line, centred on the
  // front. The front is stretched so the edge starts wholly before the first
  // letter and ends wholly past the last, which leaves an untouched word dark
  // and a finished line fully lit.
  const widths = words.map((word) => Math.max(1, characters(word.text)));
  const total = widths.reduce((sum, width) => sum + width, 0);
  const front = reach * ((total + EDGE_CHARS) / total);
  let offset = 0;
  return words.map((word, index) => {
    const width = widths[index];
    const from = offset;
    offset += width;
    const start = ((front - EDGE_CHARS / 2 - from) / width) * 100;
    const end = ((front + EDGE_CHARS / 2 - from) / width) * 100;
    if (end <= 0) return null;
    if (start >= 100) return "solid";
    return { from: start, to: end };
  });
}

/**
 * How far a word sung from `start` to `end` has risen at `position`, from 0 to
 * 1. A word starts rising when the sweep reaches it, in a slow ease-out that
 * stretches to the word's own length when that is longer than `RISE_LEAST`.
 */
export function rising(start: number, end: number, position: number): number {
  const held = Math.max(0, end - start);
  const span = Math.max(held, RISE_LEAST);
  const done = progress(start, start + span, position);
  return 1 - (1 - done) * (1 - done);
}

/**
 * How far a line's risen words have settled back after its own singing ends,
 * from 1 while it is being sung to 0 once it has been left behind.
 */
export function riseSettle(sungEnd: number, position: number): number {
  if (position <= sungEnd) return 1;
  return clamp01(1 - (position - sungEnd) / RISE_SETTLE);
}

/**
 * The opacity of the glow over a syllable sung from `start` to `end`. Only a
 * syllable held past `GLOW_SHORT` glows. The glow gathers over the start of the
 * hold, keeps brightening through the first half of a hold past `GLOW_LONG`,
 * and is gone by the time the syllable ends.
 */
export function glowing(start: number, end: number, position: number): number {
  const held = Math.max(0, end - start);
  const weight = smooth((held - GLOW_SHORT) / (GLOW_LONG - GLOW_SHORT));
  if (weight <= 0) return 0;
  const fade = Math.min(held / 2, GLOW_FADE);
  const gather = smooth(progress(start, start + fade, position));
  const gone = smooth(progress(end - fade, end, position));
  const longer = smooth((held - GLOW_LONG) / (GLOW_LONGEST - GLOW_LONG));
  const swell = smooth(progress(start + fade, start + held / 2, position));
  return (
    (WORD_GLOW * weight + (GLOW_MOST - WORD_GLOW) * longer * swell) *
    gather *
    (1 - gone)
  );
}

/**
 * How much larger a word sung from `start` to `end` is drawn at `position`, 0
 * at its own size. Only a syllable held past `SWELL_SHORT` swells. It grows
 * over the first part of the hold and settles back once the hold has ended.
 */
/** Whether a syllable is held long enough to swell at all. */
export function swellable(held: number): boolean {
  return held > SWELL_SHORT;
}

export function swelling(start: number, end: number, position: number): number {
  return swellingLetter(start, end, position, 0, 1);
}

/**
 * How much larger the `letter`th of a syllable's `letters` is drawn at
 * `position`. The letters start to grow one after another over the first part
 * of the syllable and are full grown well before it ends, then settle back one
 * after another once it has. A syllable that cannot be split into letters asks
 * for the whole word with letter 0 of 1.
 */
export function swellingLetter(
  start: number,
  end: number,
  position: number,
  letter: number,
  letters: number,
): number {
  const held = Math.max(0, end - start);
  const weight = smooth((held - SWELL_SHORT) / (SWELL_LONG - SWELL_SHORT));
  if (weight <= 0) return 0;
  const along = letter / Math.max(1, letters);
  const from = start + held * SWELL_SPREAD * along;
  const grow = smooth(progress(from, from + held * SWELL_GROW, position));
  const settleFrom = end + SWELL_WAVE * along;
  const settle = smooth(
    progress(settleFrom, settleFrom + SWELL_SETTLE, position),
  );
  return WORD_SWELL * weight * grow * (1 - settle);
}

// Only scripts whose letters stand on their own may be drawn one by one.
// Arabic, Indic and the other joining scripts break into their base glyphs if
// they are split, so those keep the word-level swell.
const SPLITTABLE_SCRIPT =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{M}\p{Zs}\p{P}\p{N}]+$/u;

type Segmenter = {
  segment(input: string): Iterable<{ segment: string }>;
};
type SegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity: "grapheme" },
) => Segmenter;

const SegmenterClass = (Intl as unknown as { Segmenter?: SegmenterConstructor })
  .Segmenter;
const segmenter = SegmenterClass
  ? new SegmenterClass(undefined, { granularity: "grapheme" })
  : null;
const letterCache = new Map<string, string[] | null>();
/** A long party session should not keep every word it ever sang. */
const LETTER_CACHE_LIMIT = 512;

/**
 * A word split into the letters it is drawn with, or null when it must stay
 * whole. Grapheme clusters keep combining marks and flag emoji together, and
 * joining scripts, punctuation-only words and single letters are left alone.
 */
export function splitLetters(text: string): string[] | null {
  const cached = letterCache.get(text);
  if (cached !== undefined) return cached;
  let letters: string[] | null = null;
  if (segmenter && SPLITTABLE_SCRIPT.test(text)) {
    const parts = [...segmenter.segment(text)].map((part) => part.segment);
    if (parts.length > 1) letters = parts;
  }
  if (letterCache.size >= LETTER_CACHE_LIMIT) letterCache.clear();
  letterCache.set(text, letters);
  return letters;
}

/**
 * How much of its full swell a word may use before it would reach into its
 * neighbours. A word may grow `SWELL_ROOM` past either end, so the longer it
 * is the less it may grow.
 */
export function swellRoom(word: KaraokeWord): number {
  const letters = Math.max(1, characters(word.text.trim()));
  return Math.min(1, (2 * SWELL_ROOM) / (letters * 0.05));
}

// Scripts written without spaces between words, where each glyph is a sung
// unit of its own. Sonora splits these into per-character units even when the
// source times them as one word.
const WIDE =
  /[\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]/;

const isWide = (letter: string) => WIDE.test(letter);

/**
 * Split a word written without spaces, such as a Japanese or Chinese word, into
 * one unit per character, sharing its time evenly. A word with any letter from
 * a spaced script, or a single character, is left as it is.
 */
export function splitWideWord(word: KaraokeWord): KaraokeWord[] {
  const trailing = /\s*$/.exec(word.text)?.[0] ?? "";
  const core = word.text.slice(0, word.text.length - trailing.length);
  if (!core || ![...core].every(isWide)) return [word];
  const parts = splitLetters(core) ?? [...core];
  if (parts.length <= 1) return [word];
  const span = (word.end - word.start) / parts.length;
  return parts.map((text, index) => ({
    text: index === parts.length - 1 ? text + trailing : text,
    start: word.start + span * index,
    end: word.start + span * (index + 1),
  }));
}

/** How fast a line without word timings is assumed to be sung, in characters a second. */
const ESTIMATED_CHARS_PER_SECOND = 12;
/** The least time a line takes to fill, so a short line still reads as a sweep. */
const ESTIMATED_LEAST = 1;

/**
 * Split a line without word timings into word tokens that keep their spacing,
 * and spread the line's time over them by length. This drives the same sweep as
 * real word timings, but the fill is an estimate: it follows the line's length
 * rather than what is actually sung.
 */
export function estimateWords(
  text: string,
  start: number,
  end: number,
): KaraokeWord[] {
  const tokens = text.match(/\S+\s*/g);
  if (!tokens?.length) return [];
  const total = tokens.reduce((sum, token) => sum + characters(token), 0);
  const duration = Math.max(0, end - start);
  let used = 0;
  return tokens.flatMap((token, index) => {
    const from = start + (duration * used) / total;
    used += characters(token);
    const to =
      index === tokens.length - 1 ? end : start + (duration * used) / total;
    return splitWideWord({ text: token, start: from, end: to });
  });
}

/**
 * How long a line without word timings should take to fill: its length at a
 * reading pace, capped by the room before the next line. A held line finishes
 * its fill early and stays lit instead of crawling through the whole gap.
 */
export function estimatedSweepLength(text: string, gap: number): number {
  const estimate = characters(text.trim()) / ESTIMATED_CHARS_PER_SECOND;
  if (gap > 0) return Math.min(gap, Math.max(estimate, ESTIMATED_LEAST));
  return Math.max(estimate, ESTIMATED_LEAST);
}

/** When a line's own words end, leaving out timings beyond the line itself. */
export function sungEnd(
  lineEnd: number | null,
  words: readonly KaraokeWord[],
): number {
  let end = lineEnd ?? 0;
  for (const word of words) {
    if (word.text.trim()) end = Math.max(end, word.end);
  }
  return end;
}
