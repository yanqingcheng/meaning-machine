import { describe, expect, it } from "vitest";
import type { CardPalette } from "./model";
import { contrast, personalTheme, themeStyle } from "./palette";

function makePalette(primaryPigment: string, accentPigment = "#b23a22"): CardPalette {
  return {
    paperTint: "#fcf4e8",
    deepInk: "#605037",
    mutedTone: "#7a6a50",
    primaryPigment,
    accentPigment,
    isDarkDominant: false,
  };
}

function rgbOf(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

describe("personalTheme zero-sepia pigment wall theme", () => {
  const galleryClamped = [
    { name: "ochre-led", hex: "#d49b38" },
    { name: "near-black", hex: "#111214" },
    { name: "near-white", hex: "#f6f7f8" },
    { name: "neutral grey", hex: "#888888" },
  ];

  for (const { name, hex } of galleryClamped) {
    it(`clamps ${name} (${hex}) paper and text to cool gallery defaults while preserving wall pigment`, () => {
      const p = makePalette(hex, "#1d6f6e");
      const theme = personalTheme(p);
      expect(theme.wall).toBe(hex);
      expect(theme.stripe).toBe("#1d6f6e");
      expect(theme.paper).toBe("#F4F6F7");
      expect(theme.ink).toBe("#14252E");
      expect(theme.muted).toBe("#4A5C66");
      expect(theme.focus).toBe(theme.ink);
      expect(contrast(theme.ink, theme.paper)).toBeGreaterThanOrEqual(11);
      expect(contrast(theme.muted, theme.paper)).toBeGreaterThanOrEqual(5.5);
    });
  }

  const coolPigments = [
    { name: "cobalt", hex: "#2a4a9a" },
    { name: "teal", hex: "#1d6f6e" },
  ];

  for (const { name, hex } of coolPigments) {
    it(`derives a cool zero-sepia tinted paper with high contrast for ${name} (${hex})`, () => {
      const p = makePalette(hex, "#dca23c");
      const theme = personalTheme(p);
      expect(theme.wall).toBe(hex);
      expect(theme.stripe).toBe("#dca23c");
      expect(theme.paper).not.toBe("#F4F6F7");
      expect(theme.focus).toBe(theme.ink);

      // Zero sepia: blue channel must stay at least as strong as red on cool papers
      const [r, , b] = rgbOf(theme.paper);
      expect(b).toBeGreaterThanOrEqual(r);

      expect(contrast(theme.ink, theme.paper)).toBeGreaterThanOrEqual(11);
      expect(contrast(theme.muted, theme.paper)).toBeGreaterThanOrEqual(5.5);
    });
  }

  it("returns undefined from themeStyle when no palette is given and exposes all CSS variables when present", () => {
    expect(themeStyle(null)).toBeUndefined();
    expect(themeStyle(undefined)).toBeUndefined();

    const p = makePalette("#2a4a9a", "#dca23c");
    const vars = themeStyle(p);
    expect(vars).toBeDefined();
    expect(vars?.["--wall"]).toBe("#2a4a9a");
    expect(vars?.["--stripe"]).toBe("#dca23c");
    expect(vars?.["--accent"]).toBe("#dca23c");
    expect(vars?.["--pigment"]).toBe("#2a4a9a");
    expect(vars?.["--focus"]).toBe(vars?.["--ink"]);
    expect(contrast(vars!["--ink"], vars!["--paper"])).toBeGreaterThanOrEqual(11);
    expect(contrast(vars!["--muted"], vars!["--paper"])).toBeGreaterThanOrEqual(5.5);
  });
});
