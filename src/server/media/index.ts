import sharp from "sharp";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { slices } from "../../domain/policy";
import { palette, spritePalette } from "../../domain/palette";
import { local, ensure } from "../store";
import { sign } from "../auth";
import type { CardPalette, PublicAtlasPin } from "../../domain/model";
const globalMedia = globalThis as typeof globalThis & { mmMedia?: Map<string, Buffer> };
const media = (globalMedia.mmMedia ??= new Map());
export const snapshotKey = "atlas/v1/snapshot.json";
const env = process.env;
let client: S3Client;
function r2() {
  ensure(
    env.R2_PRIVATE_BUCKET &&
      env.R2_PUBLIC_BUCKET &&
      env.R2_PRIVATE_BUCKET !== env.R2_PUBLIC_BUCKET &&
      env.R2_ENDPOINT &&
      env.R2_PUBLIC_URL,
    "Configure separate R2 buckets",
    503,
  );
  return (client ??= new S3Client({
    region: "auto",
    endpoint: env.R2_ENDPOINT,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
  }));
}
const bucket = (key: string) =>
  key.startsWith("private/") ? env.R2_PRIVATE_BUCKET : env.R2_PUBLIC_BUCKET;
export async function put(key: string, body: Buffer) {
  if (local) {
    media.set(key, body);
    return;
  }
  await r2().send(
    new PutObjectCommand({
      Key: key,
      Bucket: bucket(key),
      Body: body,
      ContentType: key === snapshotKey ? "application/json" : "image/webp",
      CacheControl: key.startsWith("private/")
        ? "private, no-store"
        : "public, max-age=0, must-revalidate",
    }),
  );
}
export async function read(key: string) {
  if (local) {
    const b = media.get(key);
    ensure(b, "Missing image", 404);
    return b;
  }
  const obj = await r2().send(new GetObjectCommand({ Key: key, Bucket: bucket(key) }));
  return Buffer.from(await obj.Body!.transformToByteArray());
}
export async function remove(key: string) {
  if (local) {
    media.delete(key);
    return;
  }
  try {
    await r2().send(new DeleteObjectCommand({ Key: key, Bucket: bucket(key) }));
  } catch (err) {
    const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
    if (e?.name === "NoSuchKey" || e?.Code === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return;
    throw err;
  }
}
export async function purge(uid: string) {
  const Prefix = "private/" + uid + "/";
  if (local) {
    for (const key of media.keys()) if (key.startsWith(Prefix)) media.delete(key);
    return;
  }
  let token: string | undefined;
  do {
    const list = await r2().send(
      new ListObjectsV2Command({ Bucket: bucket(Prefix), Prefix, ContinuationToken: token }),
    );
    for (const obj of list.Contents ?? []) if (obj.Key) await remove(obj.Key);
    token = list.NextContinuationToken;
  } while (token);
}
export const publicUrl = (key: string) => (local ? "/api/assets/" + key : env.R2_PUBLIC_URL + "/" + key);
export function privateUrl(key: string) {
  const expires = Date.now() + 3600000;
  return "/api/assets/" + key + "?expires=" + expires + "&mac=" + sign(key + ":" + expires);
}
export function publish(pins: PublicAtlasPin[]) {
  return put(snapshotKey, Buffer.from(JSON.stringify(pins)));
}
export const maxBytes = 8 * 1024 * 1024;
export async function sanitize(input: Buffer) {
  ensure(input.length <= maxBytes, "Photo exceeds 8 MB", 413);
  const magic = input.subarray(0, 12).toString("hex");
  ensure(
    magic.startsWith("ffd8ff") ||
      magic.startsWith("89504e470d0a1a0a") ||
      /^52494646.{8}57454250/.test(magic),
    "Choose JPEG, PNG or WebP",
    415,
  );
  return sharp(input, { limitInputPixels: 40000000, failOn: "error" })
    .rotate()
    .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 88 })
    .toBuffer({ resolveWithObject: true });
}

const BG_DIFF = 20;
const BG_CHROMA = 18;
const MAX_MATTE_BAND = 4;
const SOLID_ALPHA_STOP = 220;
const COLLINEAR_MAX_ERR = 26;
const PAD_RATIO = 0.11;
const MAX_SPRITE_SIZE = 512;

function clampByte(n: number) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function medianChannel(values: number[]) {
  values.sort((a, b) => a - b);
  return values[values.length >> 1];
}

function estimatePaperColor(orig: Uint8Array, w: number, h: number): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const sample = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    if (orig[o + 3] === 0) return;
    const r = orig[o],
      g = orig[o + 1],
      b = orig[o + 2];
    const min = Math.min(r, g, b);
    const max = Math.max(r, g, b);
    if (min >= 220 && max - min <= 24) {
      rs.push(r);
      gs.push(g);
      bs.push(b);
    }
  };
  for (let x = 0; x < w; x++) {
    sample(x, 0);
    if (h > 1) sample(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    sample(0, y);
    if (w > 1) sample(w - 1, y);
  }
  if (rs.length < 4) return [255, 255, 255];
  return [
    Math.max(235, Math.min(255, medianChannel(rs))),
    Math.max(235, Math.min(255, medianChannel(gs))),
    Math.max(235, Math.min(255, medianChannel(bs))),
  ];
}

function findLocalForeground(
  orig: Uint8Array,
  state: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  br: number,
  bg: number,
  bb: number,
  vr: number,
  vg: number,
  vb: number,
  vLen: number,
) {
  let bestErr = Number.POSITIVE_INFINITY;
  let bestT = 1;
  let bestFLen = 0;
  let bestR = 0;
  let bestG = 0;
  let bestB = 0;

  const y0 = Math.max(0, y - 2);
  const y1 = Math.min(h - 1, y + 2);
  const x0 = Math.max(0, x - 2);
  const x1 = Math.min(w - 1, x + 2);
  for (let ny = y0; ny <= y1; ny++) {
    for (let nx = x0; nx <= x1; nx++) {
      if (nx === x && ny === y) continue;
      const np = ny * w + nx;
      if (state[np] !== 0) continue;
      const no = np * 4;
      if (orig[no + 3] < 240) continue;
      const nr = orig[no],
        ng = orig[no + 1],
        nb = orig[no + 2];
      const fr = br - nr,
        fg = bg - ng,
        fb = bb - nb;
      const fLen = Math.hypot(fr, fg, fb);
      if (fLen <= Math.max(vLen * 1.12, 32)) continue;
      const t = (vr * fr + vg * fg + vb * fb) / (fLen * fLen);
      if (t <= 0 || t >= 0.98) continue;
      const err = Math.max(Math.abs(vr - t * fr), Math.abs(vg - t * fg), Math.abs(vb - t * fb));
      if (err > COLLINEAR_MAX_ERR) continue;
      if (fLen > bestFLen + 1 || (Math.abs(fLen - bestFLen) <= 1 && err < bestErr)) {
        bestErr = err;
        bestT = t;
        bestFLen = fLen;
        bestR = nr;
        bestG = ng;
        bestB = nb;
      }
    }
  }

  return bestErr <= COLLINEAR_MAX_ERR
    ? { t: bestT, r: bestR, g: bestG, b: bestB }
    : null;
}

function matteAndCenterSprite(data: Buffer, w: number, h: number) {
  const total = w * h;
  const orig = new Uint8Array(data);
  const [br, bg, bb] = estimatePaperColor(orig, w, h);

  // 0 = unvisited interior/foreground, 1 = exterior transparent background,
  // 2 = feathered semi-transparent boundary, 3 = opaque boundary wall.
  const state = new Uint8Array(total);
  const stack: number[] = [];

  const isExteriorPaper = (p: number) => {
    const o = p * 4;
    if (orig[o + 3] === 0) return true;
    const r = orig[o],
      g = orig[o + 1],
      b = orig[o + 2];
    const diff = Math.max(Math.abs(r - br), Math.abs(g - bg), Math.abs(b - bb));
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return diff <= BG_DIFF && chroma <= BG_CHROMA;
  };

  const visitBg = (p: number) => {
    if (state[p] !== 0 || !isExteriorPaper(p)) return;
    state[p] = 1;
    data[p * 4 + 3] = 0;
    stack.push(p);
  };

  for (let x = 0; x < w; x++) {
    visitBg(x);
    if (h > 1) visitBg((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    visitBg(y * w);
    if (w > 1) visitBg(y * w + (w - 1));
  }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    const y = (p - x) / w;
    if (y > 0) visitBg(p - w);
    if (y + 1 < h) visitBg(p + w);
    if (x > 0) visitBg(p - 1);
    if (x + 1 < w) visitBg(p + 1);
  }

  // Build initial 8-connected frontier bordering the exterior background.
  const enqueued = new Uint8Array(total);
  let frontier: number[] = [];
  for (let p = 0; p < total; p++) {
    if (state[p] !== 0) continue;
    const x = p % w;
    const y = (p - x) / w;
    let touchesBg = false;
    for (let dy = -1; dy <= 1 && !touchesBg; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        if (state[ny * w + nx] === 1) {
          touchesBg = true;
          break;
        }
      }
    }
    if (touchesBg) {
      enqueued[p] = 1;
      frontier.push(p);
    }
  }

  // Smooth anti-aliased boundary feathering and white-paper color decontamination.
  // Stops at the first solid opaque wall so interior whites stay 100% opaque.
  for (let ring = 0; ring < MAX_MATTE_BAND && frontier.length > 0; ring++) {
    const updates: Array<{ p: number; r: number; g: number; b: number; a: number }> = [];
    for (const p of frontier) {
      const x = p % w;
      const y = (p - x) / w;
      const o = p * 4;
      const r = orig[o],
        g = orig[o + 1],
        b = orig[o + 2],
        a0 = orig[o + 3];
      const vr = br - r,
        vg = bg - g,
        vb = bb - b;
      const vLen = Math.hypot(vr, vg, vb);
      const maxDrop = Math.max(0, vr, vg, vb);
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      const fg = findLocalForeground(orig, state, w, h, x, y, br, bg, bb, vr, vg, vb, vLen);
      if (fg) {
        const alphaFrac = Math.min(1, Math.max(0, fg.t));
        const outA = Math.round((a0 / 255) * alphaFrac * 255);
        if (outA <= 6) {
          updates.push({ p, r: fg.r, g: fg.g, b: fg.b, a: 0 });
        } else {
          const dr = clampByte((r - (1 - alphaFrac) * br) / alphaFrac);
          const dg = clampByte((g - (1 - alphaFrac) * bg) / alphaFrac);
          const db = clampByte((b - (1 - alphaFrac) * bb) / alphaFrac);
          const mix = Math.min(1, alphaFrac / 0.5);
          updates.push({
            p,
            r: Math.round(fg.r * (1 - mix) + dr * mix),
            g: Math.round(fg.g * (1 - mix) + dg * mix),
            b: Math.round(fg.b * (1 - mix) + db * mix),
            a: outA,
          });
        }
      } else if (maxDrop <= 42 && chroma <= 28) {
        const u = Math.max(0, Math.min(1, (maxDrop - 12) / 32));
        const alphaFrac = u * u * (3 - 2 * u);
        const outA = Math.round((a0 / 255) * alphaFrac * 255);
        if (outA <= 6) {
          updates.push({ p, r, g, b, a: 0 });
        } else {
          const denom = Math.max(alphaFrac, 0.35);
          updates.push({
            p,
            r: clampByte(br - (br - r) / denom),
            g: clampByte(bg - (bg - g) / denom),
            b: clampByte(bb - (bb - b) / denom),
            a: outA,
          });
        }
      } else {
        updates.push({ p, r, g, b, a: a0 });
      }
    }

    const nextFrontier: number[] = [];
    for (const u of updates) {
      const o = u.p * 4;
      data[o] = u.r;
      data[o + 1] = u.g;
      data[o + 2] = u.b;
      data[o + 3] = u.a;
      if (u.a === 0) state[u.p] = 1;
      else if (u.a < SOLID_ALPHA_STOP) state[u.p] = 2;
      else state[u.p] = 3;

      if (u.a < SOLID_ALPHA_STOP) {
        const x = u.p % w;
        const y = (u.p - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const np = ny * w + nx;
            if (state[np] === 0 && !enqueued[np]) {
              enqueued[np] = 1;
              nextFrontier.push(np);
            }
          }
        }
      }
    }
    frontier = nextFrontier;
  }

  // Trim transparent void and re-center onto a square canvas with consistent breathing padding.
  let minX = w,
    minY = h,
    maxX = -1,
    maxY = -1;
  let anyMinX = w,
    anyMinY = h,
    anyMaxX = -1,
    anyMaxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 0) {
        if (x < anyMinX) anyMinX = x;
        if (y < anyMinY) anyMinY = y;
        if (x > anyMaxX) anyMaxX = x;
        if (y > anyMaxY) anyMaxY = y;
        if (a > 12) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX < minX) {
    minX = anyMinX;
    minY = anyMinY;
    maxX = anyMaxX;
    maxY = anyMaxY;
  }

  if (maxX < minX) {
    const emptySize = Math.min(MAX_SPRITE_SIZE, Math.max(1, Math.min(w, h)));
    return { buffer: Buffer.alloc(emptySize * emptySize * 4), size: emptySize };
  }

  // Clear residual white RGB on transparent pixels so lossy WebP / bilinear scaling never bleeds a halo.
  for (let p = 0; p < total; p++) {
    const o = p * 4;
    if (data[o + 3] === 0) {
      data[o] = 0;
      data[o + 1] = 0;
      data[o + 2] = 0;
    }
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const canvasSize = Math.max(1, Math.ceil(Math.max(bw, bh) / (1 - 2 * PAD_RATIO)));
  const offsetX = Math.floor((canvasSize - bw) / 2);
  const offsetY = Math.floor((canvasSize - bh) / 2);
  const canvas = Buffer.alloc(canvasSize * canvasSize * 4);
  for (let row = 0; row < bh; row++) {
    const srcStart = ((minY + row) * w + minX) * 4;
    const dstStart = ((offsetY + row) * canvasSize + offsetX) * 4;
    data.copy(canvas, dstStart, srcStart, srcStart + bw * 4);
  }
  bleedEdgeRgb(canvas, canvasSize, 2);
  return { buffer: canvas, size: canvasSize };
}

function bleedEdgeRgb(canvas: Buffer, size: number, passes: number) {
  const total = size * size;
  let hasColor = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (canvas[p * 4 + 3] > 0) hasColor[p] = 1;
  }
  for (let pass = 0; pass < passes; pass++) {
    const nextHasColor = new Uint8Array(hasColor);
    const updates: Array<{ o: number; r: number; g: number; b: number }> = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = y * size + x;
        if (hasColor[p]) continue;
        let sumR = 0,
          sumG = 0,
          sumB = 0,
          sumW = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= size) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= size) continue;
            const np = ny * size + nx;
            if (!hasColor[np]) continue;
            const no = np * 4;
            const weight = Math.max(1, canvas[no + 3]);
            sumR += canvas[no] * weight;
            sumG += canvas[no + 1] * weight;
            sumB += canvas[no + 2] * weight;
            sumW += weight;
          }
        }
        if (sumW > 0) {
          updates.push({
            o: p * 4,
            r: Math.round(sumR / sumW),
            g: Math.round(sumG / sumW),
            b: Math.round(sumB / sumW),
          });
          nextHasColor[p] = 1;
        }
      }
    }
    for (const u of updates) {
      canvas[u.o] = u.r;
      canvas[u.o + 1] = u.g;
      canvas[u.o + 2] = u.b;
    }
    hasColor = nextHasColor;
  }
}

export async function split(input: Buffer, count: number) {
  const { width, height } = await sharp(input).metadata();
  ensure(width && height, "Invalid sprite sheet", 502);
  return Promise.all(
    slices(count, width, height).map(async (rect) => {
      const { data, info } = await sharp(input)
        .extract(rect)
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { buffer, size } = matteAndCenterSprite(data, info.width, info.height);
      let image = sharp(buffer, { raw: { width: size, height: size, channels: 4 } });
      if (size > MAX_SPRITE_SIZE) {
        image = image.resize(MAX_SPRITE_SIZE, MAX_SPRITE_SIZE, { fit: "fill" });
      }
      return image.webp({ quality: 92, alphaQuality: 100 }).toBuffer();
    }),
  );
}
const MIN_VISIBLE_ALPHA = 32;
const MIN_VISIBLE_PIXELS = 16;

export async function hasVisiblePixels(spriteWebp: Buffer): Promise<boolean> {
  const { data } = await sharp(spriteWebp)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let visible = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] >= MIN_VISIBLE_ALPHA) {
      visible++;
      if (visible >= MIN_VISIBLE_PIXELS) return true;
    }
  }
  return false;
}
export async function spriteColors(spriteWebp: Buffer): Promise<CardPalette> {
  const data = await sharp(spriteWebp)
    .toColourspace("srgb")
    .ensureAlpha()
    .resize(48, 48)
    .raw()
    .toBuffer();
  return spritePalette(data);
}
export async function cardFiles(input: Buffer) {
  const img = sharp(input).flatten({ background: "#fff" }).toColourspace("srgb");
  return {
    full: await img.clone().webp({ quality: 94 }).toBuffer(),
    thumb: await img.clone().resize(300).webp().toBuffer(),
    palette: palette(await img.clone().resize(48, 48).raw().toBuffer()),
  };
}
