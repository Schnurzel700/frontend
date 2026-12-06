<template>
  <div
    ref="container"
    class="synced-container"
    :class="{ 'synced-container--locked': !canScroll }"
    @scroll.passive="handleScroll"
    @wheel.passive="pauseFollow"
    @touchstart.passive="pauseFollow"
    @pointerdown="pauseFollow"
    @pointerup="cancelPress"
    @pointercancel="cancelPress"
  >
    <Transition name="intro-fade">
      <div v-if="beforeFirstLyric" class="lyrics-intro">
        <div class="song-title" :style="{ color: textColor }">
          {{ mediaItem?.name }}
        </div>
        <div class="artist-name">{{ artistName }}</div>
        <div class="lyrics-coming-soon">
          {{ $t("lyrics_will_appear_soon") }}
        </div>
      </div>
    </Transition>
    <div
      :class="[
        'synced-content',
        { 'synced-content--hidden': beforeFirstLyric },
      ]"
      :style="contentSlack"
    >
      <LyricsLine
        v-for="(line, index) in lines"
        :key="index"
        :ref="(el) => setLineRef(el, index)"
        :line="line"
        :index="index"
        :active-index="activeLyricIndex"
        :seekable="isSeekable(line)"
        :pressed="pressedIndex === index"
        :prose="!!props.transcript"
        :filled-notes="filledNoteCount"
        :note-fill-percent="currentNoteFillPercent"
        :frame="wordFrames.get(index)"
        :haze="hazeByLine[index]"
        :karaoke="karaokeEnabled"
        :text-color="textColor"
        :unsung-word-color="unsungWordColor"
        :unsung-note-color="unsungNoteColor"
        :accent-color="accentColor"
        @pointerdown="pressLine(index, line, $event)"
        @pointermove="moveLine($event)"
        @pointerup="releaseLine(index, line)"
        @pointercancel="cancelPress"
        @keydown.enter.prevent="seekLine(index, line)"
        @keydown.space.prevent="seekLine(index, line)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import LyricsLine from "@/components/lyrics/LyricsLine.vue";
import { useLyricsSheet } from "@/composables/useLyricsSheet";
import { useUserPreferences } from "@/composables/userPreferences";
import type { DisplayLine } from "@/helpers/lyricsDocument";
import { buildLineFrames, type LineFrame } from "@/helpers/lyricsFrames";
import {
  BREAK_NOTE_COUNT,
  LINE_TRANSITION_SECONDS,
  withAlpha,
} from "@/helpers/lyricsStyle";
import type {
  MediaItemPalette,
  PlayableMediaItemType,
  Track,
} from "@/plugins/api/interfaces";
import { useMediaQuery } from "@vueuse/core";
import Color from "color";
import {
  computed,
  nextTick,
  ref,
  watch,
  type ComponentPublicInstance,
} from "vue";

interface Props {
  lines: DisplayLine[];
  position?: number;
  mediaItem?: PlayableMediaItemType | null;
  textColor?: string;
  palette?: MediaItemPalette | null;
  anticipation?: number;
  transcript?: boolean;
  syncDisabled?: boolean;
  highlightAhead?: boolean;
  /** The rendered lyric size, watched so a size change re-measures the rows. */
  scale?: number;
}

const props = withDefaults(defineProps<Props>(), {
  position: undefined,
  mediaItem: undefined,
  textColor: "#FFFFFF",
  palette: null,
  anticipation: 0,
  transcript: false,
  syncDisabled: false,
  highlightAhead: true,
  scale: 1,
});

const emit = defineEmits<{ seek: [position: number] }>();

/** How far a pointer may move before a press becomes a scroll, in pixels. */
const PRESS_MOVE_THRESHOLD = 8;

const DEFAULT_CONTEXT_LINES = 3;

const { getPreference } = useUserPreferences();

const activeLyricIndex = ref(-1);
const contentTransitionEnabled = ref(false);

const karaokeEnabled = getPreference<boolean>("lyrics_karaoke", true);
const blurEnabled = getPreference<boolean>("lyrics_blur", true);
const contextSetting = getPreference<string>("lyrics_context_lines", "3");
const contextLines = computed(
  () => Number(contextSetting.value) || DEFAULT_CONTEXT_LINES,
);
const canScroll = getPreference<boolean>("lyrics_scroll", true);

// A line with word timings must switch exactly at its timestamp, without the
// lead the line transition normally uses. An estimated fill counts too: it is
// spread over the line's real start and end.
const exactHighlight = computed(() =>
  props.lines.some((line) => line.words?.length),
);
const highlightLeadTime = computed(() =>
  props.highlightAhead ? LINE_TRANSITION_SECONDS : 0,
);

const unsungWordColor = computed(() => withAlpha(props.textColor, 0.45));
const unsungNoteColor = computed(() => withAlpha(props.textColor, 0.35));

const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
const motionAllowed = computed(() => !reducedMotion.value);

const {
  container,
  following,
  contentSlack,
  setLineElement,
  measure,
  scrollTo,
  scrollToStart,
  handleScroll,
  pauseFollow,
  resumeFollow,
  hazeFor,
  reset: resetSheet,
} = useLyricsSheet({
  activeIndex: () => activeLyricIndex.value,
  anchorFraction: () => (props.anticipation > 0 ? 0.5 : 0.35),
  contextLines: () => contextLines.value,
  blurEnabled: () => blurEnabled.value,
  scrollEnabled: () => canScroll.value,
  animate: () => contentTransitionEnabled.value && motionAllowed.value,
});

const elementOf = (target: unknown): HTMLElement | null => {
  if (target instanceof HTMLElement) return target;
  const root = (target as ComponentPublicInstance | null)?.$el;
  return root instanceof HTMLElement ? root : null;
};

const setLineRef = (target: unknown, index: number) =>
  setLineElement(elementOf(target), index);

const isSeekable = (line: DisplayLine) => !line.isBreak && line.time > 0;

const seekLine = (index: number, line: DisplayLine) => {
  if (!isSeekable(line)) return;
  resumeFollow();
  emit("seek", line.time);
  // Move to the line that was chosen, not to the line still playing while the
  // player has not acted on the seek yet.
  nextTick(() => scrollTo(index));
};

// A press holds the line still under the finger; moving cancels the seek, and
// letting go on the same line jumps there.
const pressedIndex = ref<number | null>(null);
const pressOrigin = ref<{ x: number; y: number } | null>(null);
const pressMoved = ref(false);

const pressLine = (index: number, line: DisplayLine, event: PointerEvent) => {
  if (!isSeekable(line)) return;
  pressedIndex.value = index;
  pressOrigin.value = { x: event.clientX, y: event.clientY };
  pressMoved.value = false;
  // A captured touch would swallow the scroll gesture that starts on a line.
  if (event.pointerType === "mouse") {
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(
      event.pointerId,
    );
  }
};

const moveLine = (event: PointerEvent) => {
  if (pressedIndex.value === null || !pressOrigin.value) return;
  pressMoved.value =
    Math.abs(event.clientX - pressOrigin.value.x) > PRESS_MOVE_THRESHOLD ||
    Math.abs(event.clientY - pressOrigin.value.y) > PRESS_MOVE_THRESHOLD;
};

const releaseLine = (index: number, line: DisplayLine) => {
  if (pressedIndex.value === index && !pressMoved.value) {
    seekLine(index, line);
  }
  cancelPress();
};

const cancelPress = () => {
  pressedIndex.value = null;
  pressOrigin.value = null;
  pressMoved.value = false;
};

const beforeFirstLyric = computed(() => {
  // The intro card announces a song about to start, which a transcript is not.
  if (props.transcript || !props.lines.length) return false;
  const firstTime = props.lines[0].time;
  if (firstTime < 2) return false;
  return (props.position || 0) < firstTime - props.anticipation;
});

const artistName = computed(() => {
  if (!props.mediaItem) return "";
  if (
    "media_type" in props.mediaItem &&
    props.mediaItem.media_type === "track"
  ) {
    const track = props.mediaItem as Track;
    if (track.artists.length) {
      return track.artists.map((artist) => artist.name).join(", ");
    }
  }
  if (
    "media_type" in props.mediaItem &&
    props.mediaItem.media_type === "artist"
  ) {
    return props.mediaItem.name;
  }
  return "";
});

// Sonora fills its three break notes towards the cover's accent colour rather
// than plain text, which ties the instrumental passage to the artwork.
const accentColor = computed(() => {
  const rgb = props.palette?.primary ?? props.palette?.accent;
  if (!rgb) return props.textColor;
  try {
    const color = Color.rgb(...rgb);
    if (!color.isDark()) return color.string();
    // A dark cover colour would make the filled notes vanish on the stage.
    const onDark = props.palette?.on_dark;
    return onDark ? Color.rgb(...onDark).string() : props.textColor;
  } catch {
    return props.textColor;
  }
});

// Note fill progress: derived from the active line's break timing. An exact
// line has no transition lead, so its notes must not finish early.
const noteProgressState = computed(() => {
  const index = activeLyricIndex.value;
  if (index < 0) return { filled: BREAK_NOTE_COUNT, percent: 100 };
  const line = props.lines[index];
  if (!line?.isBreak || !line.breakEnd) {
    return { filled: BREAK_NOTE_COUNT, percent: 100 };
  }
  const position = props.position || 0;
  const lead = exactHighlight.value ? 0 : highlightLeadTime.value;
  const duration = line.breakEnd - lead - line.time;
  if (duration <= 0) return { filled: BREAK_NOTE_COUNT, percent: 100 };
  const progress = ((position - line.time) / duration) * BREAK_NOTE_COUNT;
  return {
    filled: Math.min(BREAK_NOTE_COUNT, Math.floor(progress)),
    percent: Math.round((progress - Math.floor(progress)) * 100),
  };
});
const filledNoteCount = computed(() => noteProgressState.value.filled);
const currentNoteFillPercent = computed(() => noteProgressState.value.percent);

// Only the line being sung and the lines still fading out get a frame, so the
// motion math runs for a handful of rows rather than the whole sheet.
const wordFrames = computed(() => {
  if (props.position === undefined) return new Map<number, LineFrame>();
  return buildLineFrames(props.lines, props.position, {
    karaoke: karaokeEnabled.value,
    animate: motionAllowed.value,
  });
});

// The haze only changes while the sheet scrolls or is re-measured, not on
// every position tick. Keeping the styles stable here stops every row from
// re-rendering sixty times a second while the song plays.
const hazeByLine = computed(() =>
  props.lines.map((_, index) => hazeFor(index)),
);

const findActiveLineIndex = (positionMs: number): number => {
  let index = -1;
  for (let i = 0; i < props.lines.length; i++) {
    if (Math.round(props.lines[i].time * 1000) <= positionMs) {
      index = i;
    } else {
      break;
    }
  }
  return index;
};

// Main sync: find the active line and move the sheet to it.
const syncActiveLine = (position: number | undefined) => {
  if (position === undefined || !props.lines.length || props.syncDisabled) {
    return;
  }
  // Shift position forward by the lead time so the CSS transition is fully
  // complete exactly when the line's timestamp arrives.
  const highlightPositionMs = Math.round(
    (position + (exactHighlight.value ? 0 : highlightLeadTime.value)) * 1000,
  );
  const newActiveIndex = findActiveLineIndex(highlightPositionMs);

  if (newActiveIndex === activeLyricIndex.value) return;
  if (newActiveIndex >= 0) {
    contentTransitionEnabled.value = true;
    activeLyricIndex.value = newActiveIndex;
    if (following.value) nextTick(() => scrollTo(newActiveIndex));
    return;
  }
  // Rewound before the first lyric.
  activeLyricIndex.value = -1;
  contentTransitionEnabled.value = true;
  scrollToStart();
};

// The sheet is rebuilt whenever the lyrics source changes. The position may
// not change at all while the player is paused, so the lines are synced here
// as well and the sheet opens on the line being sung.
watch(
  () => props.lines,
  () => {
    activeLyricIndex.value = -1;
    contentTransitionEnabled.value = false;
    resetSheet();
    nextTick(() => {
      measure();
      syncActiveLine(props.position);
      if (activeLyricIndex.value >= 0) {
        scrollTo(activeLyricIndex.value);
      } else {
        scrollToStart();
      }
    });
  },
  { immediate: true },
);

watch(() => props.position, syncActiveLine, { immediate: true });

// When the intro screen dismisses, slide content to the active line. A seek
// may already have moved past the first line, and a reader who scrolled away
// keeps the sheet where it is.
watch(beforeFirstLyric, (isBefore) => {
  if (isBefore || !props.lines.length) return;
  contentTransitionEnabled.value = true;
  nextTick(() => {
    if (!following.value) return;
    const index = activeLyricIndex.value;
    if (index >= 0) scrollTo(index);
    else scrollTo(0);
  });
});

// Turning scrolling off hands the sheet back to the song at once.
watch(canScroll, (enabled) => {
  if (enabled) return;
  resumeFollow();
  if (activeLyricIndex.value >= 0) {
    nextTick(() => scrollTo(activeLyricIndex.value));
  }
});

// A size change moves every row, so the pin and the haze are measured again.
watch(
  () => props.scale,
  () => {
    nextTick(() => {
      measure();
      if (following.value && activeLyricIndex.value >= 0) {
        scrollTo(activeLyricIndex.value);
      }
    });
  },
);
</script>

<style scoped>
.lyrics-intro {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}

.song-title {
  font-size: clamp(1.8rem, 3.5vw, 3.5rem);
  font-weight: bold;
  margin-bottom: 10px;
}

.artist-name {
  font-size: clamp(1.4rem, 2.5vw, 2.5rem);
  margin-bottom: 40px;
  opacity: 0.8;
}

.lyrics-coming-soon {
  font-size: clamp(1rem, 1.8vw, 1.8rem);
  opacity: 0.6;
  font-style: italic;
}

/* Synced lyrics: the sheet scrolls natively and fades into the stage. */
.synced-container {
  height: 100%;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  position: relative;
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    #000 14%,
    #000 78%,
    transparent 100%
  );
  mask-image: linear-gradient(
    to bottom,
    transparent 0%,
    #000 14%,
    #000 78%,
    transparent 100%
  );
}

.synced-container::-webkit-scrollbar {
  display: none;
}

.synced-container--locked {
  overflow: hidden;
}

/* the intro covers the sheet until the first line arrives */
.synced-content--hidden {
  visibility: hidden;
}

.synced-content {
  /* Sonora reads the sheet from the left, so the sweep and the backing lanes
     share one edge instead of re-centring every line. */
  text-align: left;
  padding: 0 4%;
}

.intro-fade-leave-active {
  transition: opacity 0.5s ease;
}
.intro-fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .intro-fade-leave-active {
    transition: none;
  }
}
</style>
