import sharp from "sharp";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { slices } from "../../domain/policy";
import { palette } from "../../domain/palette";
import { local, ensure } from "../store";
import { sign } from "../auth";
import type { PublicAtlasPin } from "../../domain/model";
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
  await r2().send(new DeleteObjectCommand({ Key: key, Bucket: bucket(key) }));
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
export const publish = (pins: PublicAtlasPin[]) => put(snapshotKey, Buffer.from(JSON.stringify(pins)));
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
export async function split(input: Buffer, count: number) {
  const { width, height } = await sharp(input).metadata();
  return Promise.all(
    slices(count, width, height).map(async (rect) => {
      const { data, info } = await sharp(input)
        .extract(rect)
        .toColourspace("srgb")
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      // Remove only near-white background connected to the outside.
      const stack: number[] = [];
      function visit(i: number) {
        if (data[i + 3] && Math.min(data[i], data[i + 1], data[i + 2]) > 238) {
          data[i + 3] = 0;
          stack.push(i);
        }
      }
      const row = info.width * 4;
      for (let i = 0; i < data.length; i += 4)
        if (i < row || i >= data.length - row || i % row === 0 || i % row === row - 4) visit(i);
      while (stack.length) {
        const i = stack.pop()!;
        visit(i - row);
        visit(i + row);
        if (i % row) visit(i - 4);
        if (i % row < row - 4) visit(i + 4);
      }
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
        .webp()
        .toBuffer();
    }),
  );
}
export async function cardFiles(input: Buffer) {
  const img = sharp(input).flatten({ background: "#fff" }).toColourspace("srgb");
  return {
    full: await img.clone().webp({ quality: 94 }).toBuffer(),
    thumb: await img.clone().resize(300).webp().toBuffer(),
    palette: palette(await img.clone().resize(48, 48).raw().toBuffer()),
  };
}
