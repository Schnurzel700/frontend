import {
  KARAOKE_TAIL,
  glowing,
  rising,
  riseSettle,
  splitLetters,
  swellRoom,
  swellable,
  swelling,
  swellingLetter,
  wordReveals,
  type WordReveal,
} from "@/helpers/lyricsKaraoke";
import { lineSungEnd, type DisplayLine } from "@/helpers/lyricsDocument";

/** The motion of one sung word at the current position. */
export interface WordMotion {
  rise: number;
  glow: number;
  /** The whole-word swell, used when a word cannot be split into letters. */
  swell: number;
  /** The letters of a long-held word, drawn one by one. */
  letters: string[] | null;
  /** How much each of those letters grows at the current position. */
  swells: number[] | null;
}

export interface LaneFrame {
  reveals: WordReveal[];
}

export interface LineFrame {
  /** The alpha the sweep fades out with once the line has been left behind. */
  fade: number;
  reveals: WordReveal[];
  motions: WordMotion[];
  lanes: (LaneFrame | null)[];
}

export interface FrameOptions {
  /** The reader asked for karaoke at all. */
  karaoke: boolean;
  /** The reader has not asked for reduced motion. */
  animate: boolean;
}

/** How long a line keeps its karaoke after its own words end, in seconds. */
const KARAOKE_FADE = 0.4;

/**
 * Build the karaoke frame of every line that is visible at `position`.
 *
 * Only the line being sung and the lines still fading out get a frame, so a
 * long sheet does no work for the rows that cannot show motion. Every value is
 * derived from the position, so a seek lands the fill and the motion exactly
 * where they belong.
 */
export function buildLineFrames(
  lines: readonly DisplayLine[],
  position: number,
  options: FrameOptions,
): Map<number, LineFrame> {
  const frames = new Map<number, LineFrame>();
  if (!options.karaoke) return frames;

  lines.forEach((line, index) => {
    if (!line.words?.length || !line.spans || !line.keys) return;
    const end = karaokeEnd(lines, line, index);
    if (position < line.time || position >= end + KARAOKE_FADE) return;

    const settle = riseSettle(lineSungEnd(line), position);
    frames.set(index, {
      fade: position <= end ? 1 : 1 - (position - end) / KARAOKE_FADE,
      reveals: wordReveals(line.words, line.keys, position),
      motions: line.words.map((word, wordIndex) => {
        const span = line.spans![wordIndex];
        if (!options.animate || line.estimated) return stillWord();
        const room = swellRoom(word);
        // Only a syllable held long enough to swell is split into letters, so
        // every other word keeps its kerning. Joining scripts stay whole.
        const letters = swellable(span.end - span.start)
          ? splitLetters(word.text)
          : null;
        return {
          rise: rising(span.start, span.end, position) * settle,
          glow: glowing(span.start, span.end, position),
          swell: letters ? 0 : swelling(span.start, span.end, position) * room,
          letters,
          swells: letters
            ? letters.map(
                (_, letter) =>
                  swellingLetter(
                    span.start,
                    span.end,
                    position,
                    letter,
                    letters.length,
                  ) * room,
              )
            : null,
        };
      }),
      lanes: (line.lanes ?? []).map((lane) =>
        lane.words.length && lane.keys && lane.spans
          ? { reveals: wordReveals(lane.words, lane.keys, position) }
          : null,
      ),
    });
  });
  return frames;
}

function stillWord(): WordMotion {
  return { rise: 0, glow: 0, swell: 0, letters: null, swells: null };
}

// Sonora keeps a line's karaoke alive while it is sung and for a short tail
// after its own words end, so a paced fill and a swollen word can finish. A
// line that is held past its fill stays lit until the next line takes over.
function karaokeEnd(
  lines: readonly DisplayLine[],
  line: DisplayLine,
  index: number,
): number {
  return Math.max(
    lineSungEnd(line) + KARAOKE_TAIL,
    lines[index + 1]?.time ?? 0,
  );
}
