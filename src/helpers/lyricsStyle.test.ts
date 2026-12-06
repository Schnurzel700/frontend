import { describe, expect, it } from "vitest";
import { revealStyle, withAlpha } from "./lyricsStyle";

describe("withAlpha", () => {
  it("tints a colour", () => {
    expect(withAlpha("#ffffff", 0.5)).toContain("0.5");
  });

  it("falls back to color-mix for a keyword it cannot parse", () => {
    expect(withAlpha("currentColor", 0.4)).toBe(
      "color-mix(in srgb, currentColor 40%, transparent)",
    );
  });
});

describe("revealStyle", () => {
  it("draws a finished word as a plain tint", () => {
    expect(revealStyle("solid", "#fff", false)).toEqual({
      color: "#fff",
      WebkitTextFillColor: "#fff",
    });
  });

  it("clips a partly sung word to its sweep", () => {
    const style = revealStyle({ from: 10, to: 40 }, "#fff", false);
    expect(style.backgroundImage).toBe(
      "linear-gradient(90deg, #fff 10.00%, transparent 40.00%)",
    );
    expect(style.backgroundClip).toBe("text");
  });

  it("fills a right-to-left line from its right edge", () => {
    const style = revealStyle({ from: 0, to: 50 }, "#fff", true);
    expect(style.backgroundImage).toContain("linear-gradient(270deg");
  });
});
