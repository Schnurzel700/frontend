import { describe, expect, it } from "vitest";
import { hazeReach, hazeStyle, medianPitch } from "./lyricsHaze";

describe("medianPitch", () => {
  it("ignores the wide gaps around breaks and stanzas", () => {
    expect(medianPitch([0, 10, 20, 100])).toBe(10);
  });

  it("returns zero when there is nothing to measure", () => {
    expect(medianPitch([])).toBe(0);
  });
});

describe("hazeReach", () => {
  it("falls back to the viewport for a single row", () => {
    expect(hazeReach(0, 3, 600)).toBe(100);
  });

  it("uses the row pitch when the sheet has several rows", () => {
    expect(hazeReach(80, 3, 600)).toBe(240);
  });
});

describe("hazeStyle", () => {
  it("keeps the row at the pin sharp", () => {
    const style = hazeStyle(100, 100, 40, true);
    expect(style.opacity).toBe(1);
    expect(style.filter).toBeUndefined();
  });

  it("fades and blurs a row away from the pin", () => {
    const style = hazeStyle(130, 100, 40, true);
    expect(Number(style.opacity)).toBeLessThan(1);
    expect(String(style.filter)).toContain("blur(");
  });

  it("hides the farthest rows without blur when blur is off", () => {
    const style = hazeStyle(300, 100, 40, false);
    expect(style).toEqual({ opacity: 0, filter: "none" });
  });

  it("hides the farthest rows when blur is on", () => {
    const style = hazeStyle(300, 100, 40, true);
    expect(style).toEqual({ opacity: 0, filter: "blur(6px)" });
  });

  it("keeps rows above the pin dimmer than rows below it", () => {
    const above = hazeStyle(80, 100, 40, false);
    const below = hazeStyle(120, 100, 40, false);
    expect(Number(above.opacity)).toBeLessThan(Number(below.opacity));
  });
});
