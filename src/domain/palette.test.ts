import { describe, expect, it } from "vitest";
import type { CardPalette } from "./model";
import { contrast, hexToOklch, palette, personalTheme, spritePalette, themeStyle } from "./palette";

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

function buildRgba(pixels: Array<[number, number, number, number]>): Uint8Array {
  const buf = new Uint8Array(pixels.length * 4);
  for (let i = 0; i < pixels.length; i++) {
    buf[i * 4] = pixels[i][0];
    buf[i * 4 + 1] = pixels[i][1];
    buf[i * 4 + 2] = pixels[i][2];
    buf[i * 4 + 3] = pixels[i][3];
  }
  return buf;
}

describe("spritePalette deterministic RGBA gouache pigment extraction", () => {
  it("extracts cobalt and vermilion from a painted object surrounded by 80% transparent void", () => {
    const pixels: Array<[number, number, number, number]> = [];
    // 80% transparent black void + semi-transparent fringe (alpha < 128)
    for (let i = 0; i < 70; i++) pixels.push([0, 0, 0, 0]);
    for (let i = 0; i < 10; i++) pixels.push([250, 250, 250, 90]);
    // 13% cobalt gouache (#2a4a9a)
    for (let i = 0; i < 13; i++) pixels.push([42, 74, 154, 255]);
    // 7% vermilion gouache (#d94f30)
    for (let i = 0; i < 7; i++) pixels.push([217, 79, 48, 255]);

    const rgba = buildRgba(pixels);
    const result = spritePalette(rgba);

    // Deterministic output and readable ink contrasts
    expect(result).toEqual(spritePalette(rgba));
    expect(contrast(result.deepInk, result.paperTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(result.mutedTone, result.paperTint)).toBeGreaterThanOrEqual(4.5);

    const primary = hexToOklch(result.primaryPigment)!;
    const accent = hexToOklch(result.accentPigment)!;
    const cobalt = hexToOklch("#2a4a9a")!;
    const vermilion = hexToOklch("#d94f30")!;

    // Must extract vivid cobalt + vermilion (never black void or white fringe)
    expect(primary.chroma).toBeGreaterThan(0.1);
    expect(accent.chroma).toBeGreaterThan(0.1);
    const primaryMatchesCobalt = Math.cos(primary.hue - cobalt.hue) > 0.95;
    const primaryMatchesVermilion = Math.cos(primary.hue - vermilion.hue) > 0.95;
    expect(primaryMatchesCobalt || primaryMatchesVermilion).toBe(true);
    if (primaryMatchesCobalt) {
      expect(Math.cos(accent.hue - vermilion.hue)).toBeGreaterThan(0.95);
    } else {
      expect(Math.cos(accent.hue - cobalt.hue)).toBeGreaterThan(0.95);
    }
  });

  it("ignores near-white interior paper pixels so painted trim determines the pigment", () => {
    const pixels: Array<[number, number, number, number]> = [];
    // 60% transparent void
    for (let i = 0; i < 60; i++) pixels.push([0, 0, 0, 0]);
    // 30% opaque near-white porcelain/paper interior (#f7f8f9)
    for (let i = 0; i < 30; i++) pixels.push([247, 248, 249, 255]);
    // 6% persimmon orange (#e68b58) + 4% sage teal (#3c8d7a)
    for (let i = 0; i < 6; i++) pixels.push([230, 139, 88, 255]);
    for (let i = 0; i < 4; i++) pixels.push([60, 141, 122, 255]);

    const result = spritePalette(buildRgba(pixels));
    const primary = hexToOklch(result.primaryPigment)!;
    const accent = hexToOklch(result.accentPigment)!;

    expect(primary.light).toBeLessThan(0.85);
    expect(primary.chroma).toBeGreaterThan(0.06);
    expect(accent.chroma).toBeGreaterThan(0.06);
    expect(Math.cos(primary.hue - accent.hue)).toBeLessThan(0.5);
  });

  it("falls back cleanly to opaque RGB palette when all opaque pixels are near-white paper", () => {
    const pixels: Array<[number, number, number, number]> = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [246, 247, 248, 255],
      [252, 252, 252, 255],
    ];
    const result = spritePalette(buildRgba(pixels));
    const expected = palette(new Uint8Array([246, 247, 248, 252, 252, 252]));
    expect(result).toEqual(expected);
    expect(contrast(result.deepInk, result.paperTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(result.mutedTone, result.paperTint)).toBeGreaterThanOrEqual(4.5);
  });

  it("falls back cleanly to raw RGB palette when every pixel is transparent", () => {
    const rgba = buildRgba([
      [42, 74, 154, 0],
      [42, 74, 154, 0],
    ]);
    const result = spritePalette(rgba);
    expect(result).toEqual(palette(new Uint8Array([42, 74, 154, 42, 74, 154])));
  });

  it("throws RangeError on empty or non-RGBA-aligned buffers", () => {
    expect(() => spritePalette(new Uint8Array([]))).toThrow(RangeError);
    expect(() => spritePalette(new Uint8Array([1, 2, 3]))).toThrow(RangeError);
  });
});
