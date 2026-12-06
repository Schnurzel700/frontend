import type { DisplayLine } from "@/helpers/lyricsDocument";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import LyricsLine from "./LyricsLine.vue";

const line = (overrides: Partial<DisplayLine> = {}): DisplayLine => ({
  time: 1,
  text: "I don't want a lot for Christmas",
  isBreak: false,
  ...overrides,
});

function mountLine(
  overrides: {
    line?: DisplayLine;
    index?: number;
    activeIndex?: number;
  } = {},
) {
  return mount(LyricsLine, {
    props: {
      line: line(),
      index: 0,
      activeIndex: 0,
      seekable: false,
      pressed: false,
      filledNotes: 0,
      noteFillPercent: 0,
      karaoke: false,
      textColor: "#ffffff",
      prose: false,
      unsungWordColor: "rgba(255, 255, 255, 0.45)",
      unsungNoteColor: "rgba(255, 255, 255, 0.35)",
      accentColor: "#ffffff",
      ...overrides,
    },
  });
}

describe("LyricsLine", () => {
  it("keeps the base class on lyric and break rows", () => {
    // The stylesheet sizes and spaces every row through .lyrics-line; the
    // modifiers alone match nothing.
    expect(mountLine().classes()).toContain("lyrics-line");
    expect(
      mountLine({ line: line({ isBreak: true, text: "" }) }).classes(),
    ).toContain("lyrics-line");
  });

  it("draws the countdown notes for a break row", () => {
    const wrapper = mountLine({
      line: line({ isBreak: true, text: "" }),
    });
    expect(wrapper.findAll(".break-note")).toHaveLength(3);
  });

  it("tags rows so the sheet can follow playback", () => {
    expect(mountLine({ index: 2, activeIndex: 2 }).classes()).toContain(
      "active",
    );
    expect(mountLine({ index: 3, activeIndex: 2 }).classes()).toContain(
      "lyrics-line--next",
    );
    expect(mountLine({ index: 0, activeIndex: 2 }).classes()).toContain(
      "lyrics-line--past",
    );
    expect(mountLine({ index: 4, activeIndex: 2 }).classes()).toContain(
      "lyrics-line--far",
    );
    expect(mountLine({ index: 6, activeIndex: 2 }).classes()).toContain(
      "lyrics-line--hidden",
    );
  });
});
