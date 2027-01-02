import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { grid } from "../../domain/policy";
import { contrast, hexToOklch } from "../../domain/palette";
import { hasVisiblePixels, split, spriteColors } from "./index";

async function decodeRaw(buffer: Buffer) {
  return sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

function alphaAt(data: Buffer, width: number, x: number, y: number) {
  return data[(y * width + x) * 4 + 3];
}

function rgbAt(data: Buffer, width: number, x: number, y: number): [number, number, number] {
  const o = (y * width + x) * 4;
  return [data[o], data[o + 1], data[o + 2]];
}

describe("gouache sprite slicing and alpha matting", () => {
  it("removes exterior white, preserves interior white, feathers edges without halos, and centers onto a square", async () => {
    // Draw a painted teal ring enclosing a pure-white interior, sitting off-center on pure white.
    // SVG rendering produces realistic anti-aliased transition pixels along the outer edge.
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
        <rect width="240" height="240" fill="#ffffff"/>
        <circle cx="96" cy="108" r="46" fill="#ffffff" stroke="#1d6070" stroke-width="18"/>
      </svg>
    `;
    const sheet = await sharp(Buffer.from(svg)).png().toBuffer();
    const [sprite] = await split(sheet, 1);

    const { data, info } = await decodeRaw(sprite);
    expect(info.width).toBe(info.height);

    // Corners (exterior background) must be completely transparent.
    expect(alphaAt(data, info.width, 0, 0)).toBe(0);
    expect(alphaAt(data, info.width, info.width - 1, 0)).toBe(0);
    expect(alphaAt(data, info.width, 0, info.height - 1)).toBe(0);
    expect(alphaAt(data, info.width, info.width - 1, info.height - 1)).toBe(0);

    // Center of the re-centered ring is pure interior white and must remain 100% opaque.
    const cx = Math.floor(info.width / 2);
    const cy = Math.floor(info.height / 2);
    expect(alphaAt(data, info.width, cx, cy)).toBe(255);
    const [ir, ig, ib] = rgbAt(data, info.width, cx, cy);
    expect(Math.min(ir, ig, ib)).toBeGreaterThanOrEqual(245);

    // Anti-aliased outer edge must include smooth intermediate alpha pixels without bright white halos.
    let intermediateEdgePixels = 0;
    let brightHaloPixels = 0;
    let minX = info.width,
      maxX = -1,
      minY = info.height,
      maxY = -1;

    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const a = alphaAt(data, info.width, x, y);
        if (a > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (a > 10 && a < 245) {
          intermediateEdgePixels++;
          const [r, g, b] = rgbAt(data, info.width, x, y);
          // Decontaminated teal edge should stay dark/saturated, never glowing pale white.
          if (Math.min(r, g, b) > 190) brightHaloPixels++;
        }
      }
    }

    expect(intermediateEdgePixels).toBeGreaterThan(20);
    expect(brightHaloPixels).toBe(0);

    // Charm should be centered with roughly 10 to 12% breathing padding on each side.
    const leftMargin = minX / info.width;
    const rightMargin = (info.width - 1 - maxX) / info.width;
    const topMargin = minY / info.height;
    const bottomMargin = (info.height - 1 - maxY) / info.height;

    expect(leftMargin).toBeGreaterThanOrEqual(0.08);
    expect(leftMargin).toBeLessThanOrEqual(0.14);
    expect(rightMargin).toBeGreaterThanOrEqual(0.08);
    expect(rightMargin).toBeLessThanOrEqual(0.14);
    expect(Math.abs(leftMargin - rightMargin)).toBeLessThan(0.03);
    expect(Math.abs(topMargin - bottomMargin)).toBeLessThan(0.03);
  });

  it("slices 1, 2, 4, and 6 cell sprite sheets into clean centered squares", async () => {
    const colors = ["#d95b38", "#2b6e78", "#e5a63a", "#5f4b7a", "#3f7a58", "#b3445a"];

    for (const count of [1, 2, 4, 6]) {
      const [cols, rows] = grid(count).split("x").map(Number);
      const cellW = 160;
      const cellH = 140;
      const width = cols * cellW;
      const height = rows * cellH;
      const shapes = Array.from({ length: count }, (_, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = col * cellW + 70 + (i % 2) * 14;
        const cy = row * cellH + 64 + ((i + 1) % 2) * 10;
        return `<ellipse cx="${cx}" cy="${cy}" rx="34" ry="24" fill="${colors[i]}"/>`;
      }).join("");

      const sheet = await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#fcfcfa"/>${shapes}</svg>`,
        ),
      )
        .png()
        .toBuffer();

      const sprites = await split(sheet, count);
      expect(sprites).toHaveLength(count);

      for (const sprite of sprites) {
        const { data, info } = await decodeRaw(sprite);
        expect(info.width).toBe(info.height);
        expect(info.width).toBeGreaterThan(40);
        // Exterior corners transparent; center of re-centered ellipse opaque.
        expect(alphaAt(data, info.width, 0, 0)).toBe(0);
        expect(alphaAt(data, info.width, Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(
          255,
        );
      }
    }
  });

  it("handles a completely blank white cell safely without crashing", async () => {
    const blank = await sharp({
      create: { width: 120, height: 100, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .png()
      .toBuffer();

    const [sprite] = await split(blank, 1);
    const { data, info } = await decodeRaw(sprite);
    expect(info.width).toBe(info.height);
    expect(info.width).toBeGreaterThan(0);
    expect(alphaAt(data, info.width, 0, 0)).toBe(0);
    expect(alphaAt(data, info.width, Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(0);
    expect(await hasVisiblePixels(sprite)).toBe(false);

    const blankPalette = await spriteColors(sprite);
    expect(contrast(blankPalette.deepInk, blankPalette.paperTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(blankPalette.mutedTone, blankPalette.paperTint)).toBeGreaterThanOrEqual(4.5);
  });

  it("distinguishes painted charms from blank or transparent sprite cells via hasVisiblePixels", async () => {
    const transparent = await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .webp()
      .toBuffer();
    expect(await hasVisiblePixels(transparent)).toBe(false);

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">
        <rect width="160" height="160" fill="#ffffff"/>
        <circle cx="80" cy="80" r="34" fill="#d95b38"/>
      </svg>
    `;
    const sheet = await sharp(Buffer.from(svg)).png().toBuffer();
    const [painted] = await split(sheet, 1);
    expect(await hasVisiblePixels(painted)).toBe(true);
  });

  it("extracts the painted gouache pigments from a sliced transparent sprite via spriteColors", async () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
        <rect width="240" height="240" fill="#ffffff"/>
        <circle cx="120" cy="120" r="54" fill="#ffffff" stroke="#1d6070" stroke-width="24"/>
        <circle cx="120" cy="120" r="20" fill="#d94f30"/>
      </svg>
    `;
    const sheet = await sharp(Buffer.from(svg)).png().toBuffer();
    const [sprite] = await split(sheet, 1);

    const extracted = await spriteColors(sprite);
    expect(contrast(extracted.deepInk, extracted.paperTint)).toBeGreaterThanOrEqual(7);
    expect(contrast(extracted.mutedTone, extracted.paperTint)).toBeGreaterThanOrEqual(4.5);

    const primary = hexToOklch(extracted.primaryPigment)!;
    const accent = hexToOklch(extracted.accentPigment)!;
    expect(primary.chroma).toBeGreaterThan(0.05);
    expect(accent.chroma).toBeGreaterThan(0.05);
    expect(Math.cos(primary.hue - accent.hue)).toBeLessThan(0.5);
  });
});
