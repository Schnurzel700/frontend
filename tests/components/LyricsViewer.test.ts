import LyricsLine from "@/components/lyrics/LyricsLine.vue";
import LyricsViewer from "@/components/LyricsViewer.vue";
import type { MediaItemLyrics } from "@/plugins/api/interfaces";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";

const LRC = "[00:01.00]first line\n[00:03.00]second line";
const word = (text: string, start: number, end?: number) => ({
  text,
  start,
  end,
});
const wordDocument = (lines: MediaItemLyrics["lines"]): MediaItemLyrics[] => [
  { lines },
];

describe("LyricsViewer", () => {
  it("marks the line at the playback position", async () => {
    const wrapper = mount(LyricsViewer, {
      props: { lyrics: LRC, position: 1.5 },
    });
    await nextTick();

    const lines = wrapper.findAllComponents(LyricsLine);
    expect(lines).toHaveLength(2);
    expect(lines[0].classes()).toContain("active");
    expect(lines[1].classes()).not.toContain("active");
  });

  it("seeks when a line is activated with the keyboard", async () => {
    const wrapper = mount(LyricsViewer, {
      props: { lyrics: LRC, position: 1.5 },
    });
    await nextTick();

    await wrapper
      .findAllComponents(LyricsLine)[1]
      .trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("seek")).toEqual([[3]]);
  });

  it("compensates for the lyrics offset when seeking", async () => {
    const wrapper = mount(LyricsViewer, {
      props: { lyrics: LRC, position: 3.5, offset: 2 },
    });
    await nextTick();

    await wrapper
      .findAllComponents(LyricsLine)[1]
      .trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("seek")).toEqual([[1]]);
  });

  it("keeps bracket text in the plain list when it is not a timestamp", async () => {
    const wrapper = mount(LyricsViewer, {
      props: { lyrics: "hello [not a time]" },
    });
    await nextTick();

    expect(wrapper.find(".synced-container").exists()).toBe(false);
    expect(wrapper.findAllComponents(LyricsLine)).toHaveLength(1);
  });

  it("renders plain lyrics without the synced stage", async () => {
    const wrapper = mount(LyricsViewer, {
      props: { lyrics: "one\ntwo" },
    });
    await nextTick();

    expect(wrapper.find(".synced-container").exists()).toBe(false);
    expect(wrapper.findAllComponents(LyricsLine)).toHaveLength(2);
  });

  it("keeps lines without word timings and break rows in word mode", async () => {
    const wrapper = mount(LyricsViewer, {
      props: {
        accurateTime: true,
        position: 15,
        wordLyrics: wordDocument([
          {
            text: "first line",
            start: 20,
            end: 21,
            words: [word("first ", 20, 20.5), word("line", 20.5, 21)],
          },
          { text: "plain line", start: 30 },
        ]),
      },
    });
    await nextTick();

    const lines = wrapper.findAllComponents(LyricsLine);
    expect(lines).toHaveLength(4);
    expect(lines[1].props("line").words).toHaveLength(2);
    expect(lines[3].props("line").text).toBe("plain line");
    expect(lines[3].props("line").words).toBeNull();
    expect(wrapper.findAll(".break-note").length).toBeGreaterThan(0);
  });

  it("prefers timed word rows over untimed plain text without a clock", async () => {
    const wrapper = mount(LyricsViewer, {
      props: {
        accurateTime: false,
        position: 2,
        lyrics: "plain first\nplain second",
        wordLyrics: wordDocument([
          { text: "timed first", start: 1 },
          { text: "timed second", start: 3 },
        ]),
      },
    });
    await nextTick();

    const lines = wrapper.findAllComponents(LyricsLine);
    expect(lines.map((line) => line.props("line").text)).toEqual([
      "timed first",
      "timed second",
    ]);
    expect(lines[0].classes()).toContain("active");
  });

  it("renders word-only lyrics line by line without a precise clock", async () => {
    const wrapper = mount(LyricsViewer, {
      props: {
        accurateTime: false,
        position: 2,
        wordLyrics: wordDocument([
          { text: "first", start: 1, words: [word("first", 1, 2)] },
          { text: "second", start: 3, words: [word("second", 3, 4)] },
        ]),
      },
    });
    await nextTick();

    const lines = wrapper.findAllComponents(LyricsLine);
    expect(lines).toHaveLength(2);
    expect(lines[0].props("line").words).toBeNull();
    expect(lines[1].props("line").words).toBeNull();
    expect(lines[0].props("line").text).toBe("first");
    expect(lines[1].props("line").text).toBe("second");
    expect(lines[0].classes()).toContain("active");
  });
});
