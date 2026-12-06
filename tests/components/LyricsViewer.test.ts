import LyricsLine from "@/components/lyrics/LyricsLine.vue";
import LyricsViewer from "@/components/LyricsViewer.vue";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";

const LRC = "[00:01.00]first line\n[00:03.00]second line";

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
});
