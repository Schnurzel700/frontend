<template>
  <div
    class="lyrics-line"
    :class="classes"
    :style="haze"
    :role="seekable ? 'button' : undefined"
    :tabindex="seekable ? 0 : undefined"
    :aria-current="active ? 'true' : undefined"
  >
    <!-- Lyric text -->
    <template v-if="!line.isBreak">
      <template v-if="line.words?.length && karaoke">
        <template v-for="(word, wordIndex) in line.words" :key="wordIndex">
          <span class="lyric-word" :style="wordStyle(wordIndex)">
            <span class="lyric-word-base">
              <template v-if="letters(wordIndex).length">
                <span
                  v-for="(letter, letterIndex) in letters(wordIndex)"
                  :key="letterIndex"
                  class="lyric-letter"
                  :style="letterStyle(wordIndex, letterIndex)"
                  >{{ letter }}</span
                >
              </template>
              <template v-else>{{ word.text }}</template>
            </span>
            <span
              class="lyric-word-highlight"
              aria-hidden="true"
              :style="[
                glowStyle(wordIndex),
                letters(wordIndex).length ? null : fillStyle(wordIndex),
              ]"
            >
              <template v-if="letters(wordIndex).length">
                <span
                  v-for="(letter, letterIndex) in letters(wordIndex)"
                  :key="letterIndex"
                  class="lyric-letter"
                  :style="[
                    letterStyle(wordIndex, letterIndex),
                    letterFillStyle(wordIndex, letterIndex),
                  ]"
                  >{{ letter }}</span
                >
              </template>
              <template v-else>{{ word.text }}</template>
            </span>
          </span>
          <wbr v-if="wordIndex < line.words.length - 1" />
        </template>
      </template>
      <template v-else>{{ lineText }}</template>
      <span v-if="line.lanes?.length" class="lyric-lanes">
        <span
          v-for="(lane, laneIndex) in line.lanes"
          :key="laneIndex"
          class="lyric-lane"
        >
          <template v-if="lane.words.length && karaoke">
            <template v-for="(word, wordIndex) in lane.words" :key="wordIndex">
              <span class="lyric-word">
                <span class="lyric-word-base">{{ word.text }}</span>
                <span
                  class="lyric-word-highlight"
                  aria-hidden="true"
                  :style="laneFillStyle(laneIndex, wordIndex)"
                  >{{ word.text }}</span
                >
              </span>
              <wbr v-if="wordIndex < lane.words.length - 1" />
            </template>
          </template>
          <template v-else>{{ laneText(lane) }}</template>
        </span>
      </span>
    </template>
    <!-- Musical break notes -->
    <template v-else>
      <span
        v-for="note in BREAK_NOTE_COUNT"
        :key="note"
        class="break-note"
        :class="{
          'break-note--filled': active && note <= filledNotes,
          'break-note--filling': active && note === filledNotes + 1,
        }"
        :style="noteStyle(note)"
        >&#9835;</span
      >
    </template>
  </div>
</template>

<script setup lang="ts">
import type { DisplayLine } from "@/helpers/lyricsDocument";
import type { LineFrame } from "@/helpers/lyricsFrames";
import type { HazeStyle } from "@/helpers/lyricsHaze";
import { WORD_GLOW_BLUR, WORD_RISE } from "@/helpers/lyricsKaraoke";
import {
  BREAK_NOTE_COUNT,
  LINE_TRANSITION_SECONDS,
  revealStyle,
  withAlpha,
} from "@/helpers/lyricsStyle";
import { computed } from "vue";

interface Props {
  line: DisplayLine;
  index: number;
  activeIndex: number;
  seekable: boolean;
  pressed: boolean;
  /** How many notes of a break are filled, and how far the next one is. */
  filledNotes: number;
  noteFillPercent: number;
  /** The reader asked for the word-by-word fill. */
  karaoke: boolean;
  frame?: LineFrame;
  haze?: HazeStyle;
  textColor: string;
  /** A podcast transcript is read as prose, not sung along to. */
  prose: boolean;
  unsungWordColor: string;
  unsungNoteColor: string;
  accentColor: string;
}

const props = defineProps<Props>();

const transitionDuration = `${LINE_TRANSITION_SECONDS}s`;

const active = computed(() => props.index === props.activeIndex);

// With karaoke off the line is plain text; the agent fallback text can include
// a backing voice that is already its own lane, so the words are the safe
// source when they exist.
const lineText = computed(() =>
  props.line.words?.length
    ? props.line.words.map((word) => word.text).join("")
    : props.line.text,
);

const laneText = (lane: NonNullable<DisplayLine["lanes"]>[number]) =>
  lane.words.length ? lane.words.map((word) => word.text).join("") : lane.text;

const classes = computed(() => {
  const current = props.activeIndex;
  return {
    active: active.value,
    "read-as-prose": props.prose,
    "lyrics-line--seekable": props.seekable,
    "lyrics-line--pressed": props.pressed,
    "lyrics-line--past": current >= 0 && props.index < current,
    "lyrics-line--rtl": !!props.line.rtl,
    "lyrics-line--next": current >= 0 && props.index === current + 1,
    "lyrics-line--far":
      current >= 0 &&
      (props.index === current - 2 ||
        props.index === current - 3 ||
        props.index === current + 2),
    "lyrics-line--hidden":
      current >= 0
        ? props.index < current - 3 || props.index > current + 2
        : props.index > 3,
  };
});

// A word not yet sung keeps the line's quieter tone; the sung overlay is the
// full text colour.
const tint = computed(() => {
  const fade = props.frame?.fade ?? 1;
  return fade >= 1
    ? props.textColor
    : withAlpha(props.textColor, Math.max(0, fade));
});

const motion = (wordIndex: number) =>
  props.frame?.motions[wordIndex] ?? undefined;

const letters = (wordIndex: number): string[] =>
  motion(wordIndex)?.letters ?? [];

const wordStyle = (wordIndex: number): Record<string, string> | undefined => {
  const current = motion(wordIndex);
  if (!current) return undefined;
  const transforms: string[] = [];
  if (current.rise > 0.001) {
    transforms.push(`translateY(${(-WORD_RISE * current.rise).toFixed(4)}em)`);
  }
  if (current.swell > 0.0005) {
    transforms.push(`scale(${(1 + current.swell).toFixed(4)})`);
  }
  if (!transforms.length) return undefined;
  return { transform: transforms.join(" "), transformOrigin: "50% 100%" };
};

// A split word grows letter by letter, so each letter stands a little larger
// than the one before it while the syllable is held and settles a little later.
const letterStyle = (
  wordIndex: number,
  letterIndex: number,
): Record<string, string> | undefined => {
  const swell = motion(wordIndex)?.swells?.[letterIndex] ?? 0;
  if (swell <= 0.0005) return undefined;
  return {
    transform: `scale(${(1 + swell).toFixed(4)})`,
    transformOrigin: "50% 100%",
  };
};

const fillStyle = (wordIndex: number): Record<string, string> | undefined => {
  const reveal = props.frame?.reveals[wordIndex];
  if (!reveal) return undefined;
  return revealStyle(reveal, tint.value, !!props.line.rtl);
};

// The glow lives on the highlight layer so it covers a word drawn as one run
// or as separate letters.
const glowStyle = (wordIndex: number): Record<string, string> | undefined => {
  const glow = (motion(wordIndex)?.glow ?? 0) * (props.frame?.fade ?? 1);
  if (glow <= 0.002) return undefined;
  return {
    textShadow: `0 0 ${WORD_GLOW_BLUR}em ${withAlpha(props.textColor, glow)}`,
  };
};

// A split word fills letter by letter, so the sweep is written into each
// letter's own gradient instead of one clipped run.
const letterFillStyle = (
  wordIndex: number,
  letterIndex: number,
): Record<string, string> | undefined => {
  const reveal = props.frame?.reveals[wordIndex];
  const count = letters(wordIndex).length;
  if (!reveal || !count) return undefined;
  if (reveal === "solid")
    return { color: tint.value, WebkitTextFillColor: tint.value };
  const from = ((reveal.from / 100) * count - letterIndex) * 100;
  const to = ((reveal.to / 100) * count - letterIndex) * 100;
  if (to <= 0) return undefined;
  if (from >= 100)
    return { color: tint.value, WebkitTextFillColor: tint.value };
  return revealStyle({ from, to }, tint.value, !!props.line.rtl);
};

// A lane holds still while its line rises and swells, so it takes only the
// sweep, never the glow.
const laneFillStyle = (
  laneIndex: number,
  wordIndex: number,
): Record<string, string> | undefined => {
  const reveal = props.frame?.lanes[laneIndex]?.reveals[wordIndex];
  if (!reveal) return undefined;
  return revealStyle(reveal, tint.value, !!props.line.rtl);
};

// Sonora fills its three break notes towards the cover's accent colour rather
// than plain text, which ties the instrumental passage to the artwork.
const noteStyle = (note: number): Record<string, string> | undefined => {
  if (!active.value) return undefined;
  if (note <= props.filledNotes) return { color: props.accentColor };
  if (note !== props.filledNotes + 1) return undefined;
  const percent = props.noteFillPercent;
  return {
    backgroundImage: `linear-gradient(to right, ${props.accentColor} ${percent}%, ${props.unsungNoteColor} ${percent}%)`,
    backgroundClip: "text",
    "-webkit-background-clip": "text",
    "-webkit-text-fill-color": "transparent",
  };
};
</script>

<style scoped>
.lyrics-line {
  unicode-bidi: plaintext;
  padding: 10px 4px;
  font-size: calc(clamp(2rem, 4vw, 4rem) * var(--lyrics-scale, 1));
  font-weight: 600;
  opacity: 0.6;
  margin: 8px 0;
  transform: scale(0.98);
  will-change: opacity;
  transition:
    opacity v-bind(transitionDuration) cubic-bezier(0.16, 1, 0.3, 1),
    filter v-bind(transitionDuration) ease,
    transform v-bind(transitionDuration) cubic-bezier(0.16, 1, 0.3, 1);
}

/* Rows drift out of focus with their distance from the one being sung, the way
   Sonora hazes the rest of its sheet. */
.lyrics-line.lyrics-line--next {
  opacity: 0.55;
  filter: blur(1.3px);
}

.lyrics-line.lyrics-line--past {
  opacity: 0.35;
  filter: blur(2.2px);
}

.lyrics-line.lyrics-line--far {
  opacity: 0.16;
  filter: blur(4px);
}

.lyrics-line.lyrics-line--hidden {
  opacity: 0;
  filter: blur(5px);
}

.lyrics-line.lyrics-line--seekable {
  cursor: pointer;
  border-radius: 10px;
  touch-action: pan-y;
}

.lyrics-line.lyrics-line--seekable:hover {
  background: color-mix(in srgb, v-bind(textColor) 7%, transparent);
}

.lyrics-line.lyrics-line--seekable:focus-visible {
  outline: 2px solid v-bind(textColor);
  outline-offset: 2px;
}

.lyrics-line.lyrics-line--rtl {
  direction: rtl;
  text-align: right;
}

.lyrics-line.active {
  opacity: 1;
  color: v-bind(textColor);
  transform: scale(1);
  filter: none;
  will-change: opacity, transform;
}

/* Transcript text: prose alignment and spacing instead of sing-along styling */
.read-as-prose {
  font-weight: 500;
  line-height: 1.5;
  padding: 4px;
  margin: 2px 0;
}

/* a press sinks the line under the finger, active or not */
.lyrics-line.lyrics-line--pressed {
  transform: scale(0.975);
}

.lyric-word {
  display: inline-grid;
  vertical-align: baseline;
  white-space: pre-wrap;
  max-width: 100%;
  overflow-wrap: break-word;
}

/* only the line being sung changes every frame, so only it takes layers */
.lyrics-line.active .lyric-word {
  will-change: transform;
}

.lyric-word-base,
.lyric-word-highlight {
  grid-area: 1 / 1;
  white-space: pre-wrap;
}

.lyric-word-base {
  color: v-bind(unsungWordColor);
}

/* A split word grows letter by letter. The letter keeps its own box so a
   transform never reaches into its neighbours; only long-held words are
   split, so ordinary words keep their kerning. */
.lyric-letter {
  display: inline-block;
  white-space: pre;
  transform-origin: 50% 100%;
}

.lyrics-line.active .lyric-letter {
  will-change: transform;
}

.lyric-word-highlight {
  color: transparent;
  -webkit-text-fill-color: transparent;
  pointer-events: none;
  user-select: none;
}

/* The backing vocal under its line: much smaller, quieter, and left on the
   same edge as the lead. It rises in with the line rather than appearing. */
.lyric-lanes {
  display: flex;
  flex-direction: column;
  gap: 0.06em;
  margin-top: 0.14em;
}

.lyric-lane {
  display: block;
  font-size: 0.42em;
  font-weight: 600;
  line-height: 1.35;
  color: v-bind(textColor);
  opacity: 0.45;
  transform: translateY(0.12em);
  transition:
    opacity 0.3s ease,
    transform 0.3s ease;
}

.lyrics-line.active .lyric-lane {
  opacity: 0.92;
  transform: none;
}

.lyrics-line--past .lyric-lane {
  opacity: 0.3;
}

.lyrics-line--far .lyric-lane {
  opacity: 0.18;
}

.break-note {
  display: inline-block;
  font-size: calc(clamp(2rem, 4vw, 4rem) * var(--lyrics-scale, 1));
  margin: 0 0.15em;
  color: v-bind(textColor);
  opacity: 0.35;
  background-image: none;
  -webkit-text-fill-color: initial;
}

.break-note--filled,
.break-note--filling {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .lyrics-line {
    transition: none;
  }
}
</style>
