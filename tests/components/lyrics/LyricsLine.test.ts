import LyricsLine from "@/components/lyrics/LyricsLine.vue";
import type { DisplayLine } from "@/helpers/lyricsDocument";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

const line: DisplayLine = {
  time: 1,
  text: "hello",
  isBreak: false,
  words: [{ text: "hello", start: 1, end: 2 }],
  lanes: [],
};

const props = {
  line,
  index: 0,
  activeIndex: 0,
  seekable: true,
  pressed: false,
  filledNotes: 3,
  noteFillPercent: 100,
  textColor: "#ffffff",
  prose: false,
  unsungWordColor: "#999999",
  unsungNoteColor: "#666666",
  accentColor: "#ffffff",
};

describe("LyricsLine", () => {
  it("renders the plain text when karaoke is turned off", () => {
    const wrapper = mount(LyricsLine, { props: { ...props, karaoke: false } });
    expect(wrapper.find(".lyric-word").exists()).toBe(false);
    expect(wrapper.text()).toBe("hello");
    expect(wrapper.classes()).toContain("active");
  });

  it("renders word spans for the karaoke fill", () => {
    const wrapper = mount(LyricsLine, { props: { ...props, karaoke: true } });
    expect(wrapper.findAll(".lyric-word")).toHaveLength(1);
  });
});
