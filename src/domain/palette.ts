import type { CardPalette } from "./model";
type RGB = [number, number, number];
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const channel = (v: number) =>
  Math.round(
    255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)),
  );
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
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
