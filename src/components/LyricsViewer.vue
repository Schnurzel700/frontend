<template>
  <div class="lyrics-container" :style="{ '--lyrics-scale': lyricsScale }">
    <div v-if="loading || externalLoading" class="lyrics-loading">
      <Spinner class="size-6" />
      <div>{{ $t("lyrics_loading") }}</div>
    </div>
    <div v-else-if="!displayLines.length" class="lyrics-empty">
      {{ $t("no_lyrics_available") }}
    </div>
    <LyricsStage
      v-else-if="hasTimestamps"
      :lines="displayLines"
      :position="effectivePosition"
      :media-item="mediaItem"
      :text-color="textColor"
      :palette="palette"
      :anticipation="anticipation"
      :transcript="isTranscript"
      :sync-disabled="syncDisabled"
      :highlight-ahead="highlightAhead"
      :scale="lyricsScale"
      @seek="seekFromStage"
    />
    <!-- Non-synced lyrics: simple scrollable list (hidden in karaoke mode) -->
    <ScrollArea
      v-else-if="!props.anticipation"
      class="h-full w-full static-lyrics"
    >
      <div
        ref="plainContentRef"
        class="lyrics-content"
        @wheel.passive="pausePlainScroll"
        @touchstart.passive="pausePlainScroll"
      >
        <LyricsLine
          v-for="(line, index) in displayLines"
          :key="index"
          :ref="(el) => setPlainLineRef(el, index)"
          :line="line"
          :index="index"
          :active-index="index"
          :seekable="false"
          :pressed="false"
          :filled-notes="BREAK_NOTE_COUNT"
          :note-fill-percent="100"
          :karaoke="false"
          :text-color="textColor"
          :prose="isTranscript"
          :unsung-word-color="unsungWordColor"
          :unsung-note-color="unsungNoteColor"
          :accent-color="textColor"
        />
      </div>
    </ScrollArea>
  </div>
</template>

<script setup lang="ts">
import LyricsLine from "@/components/lyrics/LyricsLine.vue";
import LyricsStage from "@/components/lyrics/LyricsStage.vue";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { useUserPreferences } from "@/composables/userPreferences";
import {
  buildDisplayLines,
  findWordDocument,
  hasLrcTimestamps,
  hasWordTimings,
  type DisplayLine,
} from "@/helpers/lyricsDocument";
import { BREAK_NOTE_COUNT, withAlpha } from "@/helpers/lyricsStyle";
import {
  MediaItemLyrics,
  MediaItemPalette,
  MediaType,
  PlayableMediaItemType,
  StreamDetails,
} from "@/plugins/api/interfaces";
import {
  computed,
  onBeforeUnmount,
  ref,
  watch,
  type ComponentPublicInstance,
} from "vue";

interface Props {
  mediaItem?: PlayableMediaItemType | null;
  position?: number;
  streamDetails?: StreamDetails | null;
  textColor?: string;
  lyrics?: string | null;
  lrcLyrics?: string | null;
  wordLyrics?: MediaItemLyrics[] | null;
  accurateTime?: boolean;
  palette?: MediaItemPalette | null;
  mode?: "fullscreen" | "panel";
  anticipation?: number;
  externalLoading?: boolean;
  highlightAhead?: boolean;
  offset?: number;
  syncDisabled?: boolean;
}

const emit = defineEmits<{ seek: [position: number] }>();

const props = withDefaults(defineProps<Props>(), {
  mediaItem: undefined,
  position: undefined,
  streamDetails: undefined,
  textColor: "#FFFFFF",
  lyrics: undefined,
  lrcLyrics: undefined,
  wordLyrics: undefined,
  accurateTime: false,
  palette: null,
  mode: "fullscreen",
  anticipation: 0,
  externalLoading: false,
  highlightAhead: true,
  offset: 0,
  syncDisabled: false,
});

/** How long a reader keeps an unsynchronised list before it follows again. */
const PLAIN_FOLLOW_RESUME_MS = 8000;

const LYRICS_SCALES: Record<string, number> = {
  compact: 1.05,
  normal: 1.2,
  large: 1.4,
};
const DEFAULT_LYRICS_SCALE = LYRICS_SCALES.normal;

// A podcast transcript is prose to read rather than lyrics to sing along to.
const isTranscript = computed(
  () =>
    !!props.mediaItem &&
    "media_type" in props.mediaItem &&
    props.mediaItem.media_type === MediaType.PODCAST_EPISODE,
);

const unsungWordColor = computed(() => withAlpha(props.textColor, 0.45));
const unsungNoteColor = computed(() => withAlpha(props.textColor, 0.35));

const displayLines = ref<DisplayLine[]>([]);
const loading = ref(false);

const effectivePosition = computed(() =>
  props.position === undefined ? undefined : props.position + props.offset,
);

const wordDocument = computed(() => findWordDocument(props.wordLyrics));

// Word highlighting only makes sense when the player reports a precise clock
// and the document actually carries word timings.
const wordMode = computed(
  () => props.accurateTime && hasWordTimings(wordDocument.value),
);

const { getPreference } = useUserPreferences();
const estimatedSweep = getPreference<boolean>("lyrics_estimated_sweep", false);
const karaokeEnabled = getPreference<boolean>("lyrics_karaoke", true);
const scrollPlain = getPreference<boolean>("lyrics_scroll_plain", true);
const sizeSetting = getPreference<string>(
  props.mode === "panel" ? "lyrics_panel_scale" : "lyrics_fullscreen_scale",
  "normal",
);
const lyricsScale = computed(
  () => LYRICS_SCALES[sizeSetting.value] ?? DEFAULT_LYRICS_SCALE,
);

const getPlainLyrics = () =>
  props.lyrics ?? props.mediaItem?.metadata?.lyrics ?? null;
const getSyncedLyrics = () =>
  props.lrcLyrics ?? props.mediaItem?.metadata?.lrc_lyrics ?? null;

const hasTimestamps = computed(() => {
  if (wordMode.value) return true;
  if (displayLines.value.some((line) => line.time > 0)) return true;
  return (
    hasLrcTimestamps(getSyncedLyrics()) || hasLrcTimestamps(getPlainLyrics())
  );
});

// The seek command takes a player position, while the line carries the lyric
// document's time. The user's offset sits between the two.
const seekFromStage = (time: number) => {
  emit("seek", Math.max(0, time - props.offset));
};

// Unsynchronised lyrics have no line clock, so they follow the song by their
// share of its duration. A reader who scrolls takes over for a while.
const plainContentRef = ref<HTMLElement | null>(null);
const plainLineRefs = new Map<number, HTMLElement>();
const plainFollow = ref(true);
let plainResume: ReturnType<typeof setTimeout> | null = null;

const elementOf = (target: unknown): HTMLElement | null => {
  if (target instanceof HTMLElement) return target;
  const root = (target as ComponentPublicInstance | null)?.$el;
  return root instanceof HTMLElement ? root : null;
};

const setPlainLineRef = (target: unknown, index: number) => {
  const element = elementOf(target);
  if (element) {
    plainLineRefs.set(index, element);
  } else {
    plainLineRefs.delete(index);
  }
};

const pausePlainScroll = () => {
  plainFollow.value = false;
  if (plainResume) clearTimeout(plainResume);
  plainResume = setTimeout(() => {
    plainFollow.value = true;
  }, PLAIN_FOLLOW_RESUME_MS);
};

const parseLyrics = () => {
  loading.value = true;
  try {
    displayLines.value = buildDisplayLines({
      plain: getPlainLyrics(),
      lrc: getSyncedLyrics(),
      wordLyrics: props.wordLyrics,
      accurateTime: props.accurateTime,
      transcript: isTranscript.value,
      estimatedSweep: estimatedSweep.value,
      karaoke: karaokeEnabled.value,
    });
  } catch (error) {
    console.error(`[LyricsViewer] Error processing lyrics: ${error}`);
    displayLines.value = [];
  } finally {
    loading.value = false;
  }
};

// The list is rebuilt whenever the lyrics source or the fill settings change.
watch(
  [
    () => props.mediaItem?.item_id,
    () => props.lyrics,
    () => props.lrcLyrics,
    () => props.wordLyrics,
    () => props.accurateTime,
    () => estimatedSweep.value,
    () => karaokeEnabled.value,
  ],
  () => {
    plainFollow.value = true;
    if (plainResume) {
      clearTimeout(plainResume);
      plainResume = null;
    }
    parseLyrics();
  },
  { immediate: true },
);

const plainDuration = computed(() => {
  const stream = props.streamDetails?.duration;
  if (stream && stream > 0) return stream;
  const item = props.mediaItem;
  if (item && "duration" in item) {
    const duration = item.duration;
    if (typeof duration === "number" && duration > 0) return duration;
  }
  return null;
});

const followPlainLyrics = () => {
  if (hasTimestamps.value || !plainFollow.value || !scrollPlain.value) return;
  const position = effectivePosition.value;
  const duration = plainDuration.value;
  const content = plainContentRef.value;
  if (position === undefined || !duration || !content) return;
  const viewport = content.closest(
    '[data-slot="scroll-area-viewport"]',
  ) as HTMLElement | null;
  if (!viewport) return;
  const progress = Math.min(1, Math.max(0, position / duration));
  const index = Math.min(
    displayLines.value.length - 1,
    Math.floor(progress * displayLines.value.length),
  );
  const line = plainLineRefs.get(index);
  if (!line) return;
  viewport.scrollTop = Math.max(
    0,
    line.offsetTop - viewport.clientHeight * 0.35 + line.offsetHeight / 2,
  );
};

watch([effectivePosition, plainDuration, scrollPlain], followPlainLyrics);

onBeforeUnmount(() => {
  if (plainResume) clearTimeout(plainResume);
  plainLineRefs.clear();
});
</script>

<style scoped>
.lyrics-container {
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  isolation: isolate;
  overflow: hidden;
}

.lyrics-loading,
.lyrics-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
  gap: 20px;
}

/* Non-synced static lyrics */
.static-lyrics {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
}

.lyrics-content {
  text-align: left;
  padding: 10px 4%;
}
</style>
