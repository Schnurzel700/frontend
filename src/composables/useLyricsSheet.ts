import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  hazeReach,
  hazeStyle,
  medianPitch,
  type HazeStyle,
} from "@/helpers/lyricsHaze";
import { useResizeObserver } from "@vueuse/core";

/** How long a reader keeps the sheet before the song takes it back. */
const FOLLOW_RESUME_MS = 8000;
/** Sonora's lyrics spring, as stiffness and damping. */
const SPRING_STIFFNESS = 170;
const SPRING_DAMPING = 23;
/** The spring is done once it is this close to its target and this slow. */
const SETTLE_DISTANCE = 0.3;
const SETTLE_SPEED = 3;
/** Frame deltas are clamped, so a background tab cannot fling the sheet. */
const MAX_FRAME_SECONDS = 0.032;
const MIN_FRAME_SECONDS = 0.001;

export interface LyricsSheetOptions {
  /** The line the song is on, or -1 before it starts. */
  activeIndex: () => number;
  /** Where the current line is pinned, as a fraction of the viewport. */
  anchorFraction: () => number;
  /** How many rows around the pin stay legible. */
  contextLines: () => number;
  blurEnabled: () => boolean;
  /** The reader allowed the sheet to be scrolled by hand. */
  scrollEnabled: () => boolean;
  /** The sheet may animate; reduced motion turns this off. */
  animate: () => boolean;
}

/**
 * The scrolling behaviour of the synced lyrics sheet.
 *
 * The sheet follows the song on Sonora's spring, but scrolls natively so the
 * reader can take over at any time. Following resumes after a pause, or at once
 * when a line is clicked. The sheet also owns the layout measurements the haze
 * needs, and the slack above and below the rows that lets the first and last
 * line reach the pin.
 */
export function useLyricsSheet(options: LyricsSheetOptions) {
  const container = ref<HTMLElement | null>(null);
  const lineElements = new Map<number, HTMLElement>();
  const scrollPosition = ref(0);
  const following = ref(true);
  const viewportHeight = ref(0);
  const lineCenters = ref<number[]>([]);
  const linePitch = ref(0);

  let targetScroll = 0;
  let springVelocity = 0;
  let springFrame: number | null = null;
  let springAt = 0;
  let followTimer: ReturnType<typeof setTimeout> | null = null;

  const contentSlack = computed(() => {
    const anchor = options.anchorFraction();
    return {
      paddingTop: `${Math.round(viewportHeight.value * anchor)}px`,
      paddingBottom: `${Math.round(viewportHeight.value * (1 - anchor))}px`,
    };
  });

  const setLineElement = (element: HTMLElement | null, index: number) => {
    if (element) {
      lineElements.set(index, element);
    } else {
      lineElements.delete(index);
    }
  };

  const stopSpring = () => {
    if (springFrame !== null) cancelAnimationFrame(springFrame);
    springFrame = null;
  };

  const setScroll = (value: number) => {
    const area = container.value;
    if (!area) return;
    area.scrollTop = value;
    scrollPosition.value = area.scrollTop;
  };

  const stepSpring = (now: number) => {
    springFrame = null;
    const dt = Math.min(
      MAX_FRAME_SECONDS,
      Math.max(MIN_FRAME_SECONDS, (now - springAt) / 1000),
    );
    springAt = now;
    const displacement = scrollPosition.value - targetScroll;
    springVelocity +=
      (-SPRING_STIFFNESS * displacement - SPRING_DAMPING * springVelocity) * dt;
    setScroll(scrollPosition.value + springVelocity * dt);
    if (
      Math.abs(targetScroll - scrollPosition.value) < SETTLE_DISTANCE &&
      Math.abs(springVelocity) < SETTLE_SPEED
    ) {
      setScroll(targetScroll);
      springVelocity = 0;
      return;
    }
    springFrame = requestAnimationFrame(stepSpring);
  };

  const moveScroll = (value: number, immediate: boolean) => {
    targetScroll = value;
    if (immediate || !options.animate()) {
      stopSpring();
      springVelocity = 0;
      setScroll(value);
      return;
    }
    if (springFrame !== null) return;
    springAt = performance.now();
    springFrame = requestAnimationFrame(stepSpring);
  };

  const measure = () => {
    const centers: number[] = [];
    lineElements.forEach((element, index) => {
      centers[index] = element.offsetTop + element.offsetHeight / 2;
    });
    lineCenters.value = centers;
    linePitch.value = medianPitch(centers);
    viewportHeight.value = container.value?.clientHeight ?? 0;
  };

  const scrollTo = (index: number) => {
    const area = container.value;
    if (!area) return;
    let center = lineCenters.value[index];
    if (center === undefined) {
      // The first line can be requested before the first measurement.
      measure();
      center = lineCenters.value[index];
    }
    if (center === undefined) return;
    const anchor = area.clientHeight * options.anchorFraction();
    const max = Math.max(0, area.scrollHeight - area.clientHeight);
    moveScroll(Math.min(max, Math.max(0, center - anchor)), !options.animate());
  };

  const scrollToStart = () => moveScroll(0, true);

  const handleScroll = () => {
    const area = container.value;
    if (area) scrollPosition.value = area.scrollTop;
  };

  const pauseFollow = () => {
    if (!options.scrollEnabled()) return;
    following.value = false;
    stopSpring();
    springVelocity = 0;
    if (followTimer) clearTimeout(followTimer);
    followTimer = setTimeout(() => {
      following.value = true;
      const index = options.activeIndex();
      if (index >= 0) scrollTo(index);
    }, FOLLOW_RESUME_MS);
  };

  const resumeFollow = () => {
    following.value = true;
    if (followTimer) {
      clearTimeout(followTimer);
      followTimer = null;
    }
  };

  const hazeFor = (index: number): HazeStyle | undefined => {
    const center = lineCenters.value[index];
    if (!viewportHeight.value || center === undefined) return undefined;
    const focus =
      scrollPosition.value + viewportHeight.value * options.anchorFraction();
    const reach = hazeReach(
      linePitch.value,
      options.contextLines(),
      viewportHeight.value,
    );
    return hazeStyle(center, focus, reach, options.blurEnabled());
  };

  /** Drop all follow state and put the sheet back at its first row. */
  const reset = () => {
    resumeFollow();
    stopSpring();
    springVelocity = 0;
    targetScroll = 0;
    scrollPosition.value = 0;
    lineCenters.value = [];
    linePitch.value = 0;
    setScroll(0);
  };

  useResizeObserver(container, () => {
    measure();
    const index = options.activeIndex();
    if (following.value && index >= 0) scrollTo(index);
  });

  // The first measure learns the viewport height, which adds the slack above
  // and below the rows. Measure once more after that slack has been laid out.
  watch(viewportHeight, () => {
    nextTick(() => {
      measure();
      const index = options.activeIndex();
      if (following.value && index >= 0) scrollTo(index);
    });
  });

  onBeforeUnmount(() => {
    stopSpring();
    if (followTimer) clearTimeout(followTimer);
  });

  return {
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
    reset,
  };
}
