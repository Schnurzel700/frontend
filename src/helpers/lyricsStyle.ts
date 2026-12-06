import Color from "color";
import type { WordReveal } from "@/helpers/lyricsKaraoke";

/** How long a line takes to settle into its new place, in seconds. */
export const LINE_TRANSITION_SECONDS = 0.5;

/** The three notes that mark an instrumental break. */
export const BREAK_NOTE_COUNT = 3;

/** A text tint at a given alpha, falling back to color-mix() for CSS keywords. */
export function withAlpha(color: string, alpha: number): string {
  try {
    return Color(color).alpha(alpha).string();
  } catch {
    return `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;
  }
}

/**
 * The style of a word or syllable highlight.
 *
 * A partly sung word is a clipped gradient whose soft edge is centred on the
 * sweep, so neighbouring words hand the highlight over without a seam. A
 * finished word is a plain tint. A right-to-left line fills from its right
 * edge.
 */
export function revealStyle(
  reveal: Exclude<WordReveal, null>,
  tint: string,
  rtl: boolean,
): Record<string, string> {
  if (reveal === "solid") {
    return { color: tint, WebkitTextFillColor: tint };
  }
  return {
    backgroundImage: `linear-gradient(${rtl ? 270 : 90}deg, ${tint} ${reveal.from.toFixed(2)}%, transparent ${reveal.to.toFixed(2)}%)`,
    backgroundClip: "text",
    WebkitBackgroundClip: "text",
    color: "transparent",
    WebkitTextFillColor: "transparent",
  };
}
