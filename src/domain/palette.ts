import type { CSSProperties } from "react";
import type { CardPalette } from "./model";
type RGB = [number, number, number];
export type PersonalTheme = {
  wall: string;
  stripe: string;
  paper: string;
  ink: string;
  muted: string;
  focus: string;
};
export type ThemeVar =
  | "--wall"
  | "--stripe"
  | "--paper"
  | "--ink"
  | "--muted"
  | "--focus"
  | "--accent"
  | "--pigment";
export type ThemeStyle = CSSProperties & Record<ThemeVar, string>;
const GALLERY_PAPER = "#F4F6F7";
const GALLERY_INK = "#14252E";
const GALLERY_MUTED = "#4A5C66";
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const channel = (v: number) =>
  Math.round(
    255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)),
  );
function parseHex(hex: string): RGB | null {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return null;
}
function luminance(hex: string) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => linear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function lch(rgb: RGB) {
  const [r, g, b] = rgb.map((v) => linear(v / 255));
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b),
    m = Math.cbrt(0.2119035 * r + 0.68069955 * g + 0.10739696 * b),
    s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.6299787 * b);
  const a = 1.9779985 * l - 2.4285922 * m + 0.4505937 * s,
    z = 0.025904 * l + 0.7827718 * m - 0.8086758 * s;
  return {
    light: 0.210454 * l + 0.793618 * m - 0.004072 * s,
    chroma: Math.hypot(a, z),
    hue: Math.atan2(z, a),
  };
}
function ink(L: number, C: number, h: number) {
  const a = C * Math.cos(h),
    b = C * Math.sin(h);
  const l = (L + 0.3963378 * a + 0.2158038 * b) ** 3,
    m = (L - 0.1055613 * a - 0.0638542 * b) ** 3,
    s = (L - 0.0894842 * a - 1.2914855 * b) ** 3;
  return (
    "#" +
    [
      4.076742 * l - 3.307712 * m + 0.23097 * s,
      -1.268438 * l + 2.609757 * m - 0.341319 * s,
      -0.004196 * l - 0.703419 * m + 1.707615 * s,
    ]
      .map((v) => channel(v).toString(16).padStart(2, "0"))
      .join("")
  );
}
export type OklchColor = {
  light: number;
  chroma: number;
  hue: number;
};

export function hexToOklch(hex: string): OklchColor | null {
  const rgb = parseHex(hex);
  return rgb ? lch(rgb) : null;
}

export function oklchToHex(light: number, chroma: number, hue: number): string {
  return ink(light, chroma, hue);
}

// Interleaved sRGB triples from a small, flattened thumbnail.
export function palette(pixels: Uint8Array): CardPalette {
  if (!pixels.length || pixels.length % 3) throw new RangeError();
  const bins = new Map<number, { count: number; rgb: RGB }>();
  let dark = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    if (lch([r, g, b]).light < 0.5) dark++;
    const bin = bins.get(key) ?? { count: 0, rgb: [0, 0, 0] as RGB };
    bin.count++;
    bin.rgb[0] += r;
    bin.rgb[1] += g;
    bin.rgb[2] += b;
    bins.set(key, bin);
  }
  const colors = Array.from(bins.values(), ({ count, rgb }) => ({
    ...lch(rgb.map((v) => v / count) as RGB),
    count,
  }));
  const weight = (c: (typeof colors)[number]) => c.count * (0.015 + c.chroma);
  colors.sort((a, b) => weight(b) - weight(a));
  const main = colors[0],
    accent = colors.find((c) => Math.cos(c.hue - main.hue) < 0.5) ?? main;
  const paperTint = ink(0.97, 0.018, main.hue);
  function readable(min: number) {
    for (let i = 60; i >= 0; i--) {
      const hex = ink(i / 100, 0.043, main.hue);
      if (contrast(hex, paperTint) >= min) return hex;
    }
    return "#000000";
  }
  return {
    paperTint,
    deepInk: readable(7),
    mutedTone: readable(4.5),
    primaryPigment: ink(main.light, main.chroma, main.hue),
    accentPigment: ink(accent.light, accent.chroma, accent.hue),
    isDarkDominant: dark * 6 > pixels.length,
  };
}

// Interleaved sRGBA pixels from a sliced transparent gouache sprite.
// Ignores transparent void (alpha < 128) and near-white paper pixels so the
// extracted pigments reflect the painted subject, falling back cleanly to
// opaque or raw RGB pixels when every pixel is neutral or transparent.
export function spritePalette(rgbaPixels: Uint8Array): CardPalette {
  if (!rgbaPixels.length || rgbaPixels.length % 4) throw new RangeError();
  const painted: number[] = [];
  const opaque: number[] = [];
  for (let i = 0; i < rgbaPixels.length; i += 4) {
    if (rgbaPixels[i + 3] < 128) continue;
    const r = rgbaPixels[i],
      g = rgbaPixels[i + 1],
      b = rgbaPixels[i + 2];
    opaque.push(r, g, b);
    const c = lch([r, g, b]);
    if (!(c.light > 0.91 && c.chroma < 0.03)) painted.push(r, g, b);
  }
  if (painted.length) return palette(new Uint8Array(painted));
  if (opaque.length) return palette(new Uint8Array(opaque));
  const rgb = new Uint8Array((rgbaPixels.length / 4) * 3);
  for (let i = 0, j = 0; i < rgbaPixels.length; i += 4, j += 3) {
    rgb[j] = rgbaPixels[i];
    rgb[j + 1] = rgbaPixels[i + 1];
    rgb[j + 2] = rgbaPixels[i + 2];
  }
  return palette(rgb);
}

function darkenToContrast(
  paper: string,
  chroma: number,
  hue: number,
  minContrast: number,
  startLightness: number,
): string {
  const steps = Math.round(startLightness * 200);
  for (let i = steps; i >= 0; i--) {
    const hex = ink(i / 200, chroma, hue);
    if (contrast(hex, paper) >= minContrast) return hex;
  }
  return "#000000";
}

/**
 * Zero-sepia display-time pigment wall theme derived from a card's palette.
 * Warm hues (20..115 deg) or near-neutral pigments (C < 0.03) clamp paper and
 * text to cool gallery defaults while keeping the raw wall and stripe pigments.
 */
export function personalTheme(p: CardPalette): PersonalTheme {
  const wall = p.primaryPigment;
  const stripe = p.accentPigment;
  const rgb = parseHex(wall);
  if (!rgb) {
    return {
      wall,
      stripe,
      paper: GALLERY_PAPER,
      ink: GALLERY_INK,
      muted: GALLERY_MUTED,
      focus: GALLERY_INK,
    };
  }

  const { chroma, hue } = lch(rgb);
  const hueDeg = ((hue * 180) / Math.PI + 360) % 360;
  const isWarmOrNeutral = chroma < 0.03 || (hueDeg >= 20 && hueDeg <= 115);

  if (isWarmOrNeutral) {
    return {
      wall,
      stripe,
      paper: GALLERY_PAPER,
      ink: GALLERY_INK,
      muted: GALLERY_MUTED,
      focus: GALLERY_INK,
    };
  }

  const paper = ink(0.972, 0.01, hue);
  const textInk = darkenToContrast(paper, 0.04, hue, 11, 0.5);
  const muted = darkenToContrast(paper, 0.035, hue, 5.5, 0.65);

  return {
    wall,
    stripe,
    paper,
    ink: textInk,
    muted,
    focus: textInk,
  };
}

export function themeStyle(p?: CardPalette | null): ThemeStyle | undefined {
  if (!p) return undefined;
  const t = personalTheme(p);
  return {
    "--wall": t.wall,
    "--stripe": t.stripe,
    "--paper": t.paper,
    "--ink": t.ink,
    "--muted": t.muted,
    "--focus": t.focus,
    "--accent": t.stripe,
    "--pigment": t.wall,
  };
}
