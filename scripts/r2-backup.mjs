import { createHash } from "node:crypto";
import { text } from "node:stream/consumers";
import { pathToFileURL } from "node:url";
import {
  GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from "@aws-sdk/client-s3";

const maxBytes = 256 * 1024 * 1024;
const privateKey = /^private\/[\w-]+\/[\w-]+\.webp$/;
const digest = (data) => createHash("sha256").update(data).digest("hex");

class BackupError extends Error {}

function check(condition, message) {
  if (!condition) throw new BackupError(message);
}

export function connect(env) {
  const {
    R2_ENDPOINT: endpoint, R2_PRIVATE_BUCKET: Bucket, R2_PUBLIC_BUCKET: publicBucket,
    R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = env;
  check(Bucket && publicBucket && Bucket !== publicBucket && accessKeyId && secretAccessKey &&
    /^https:\/\/[a-f0-9]+(?:\.\w+)?\.r2\.cloudflarestorage\.com\/?$/.test(endpoint),
    "Invalid R2 configuration");
  const client = new S3Client({ endpoint, region: "auto", credentials: { accessKeyId, secretAccessKey } });
  return { Bucket, client };
}

async function read({ client, Bucket }, Key, IfMatch) {
  const result = await client.send(new GetObjectCommand({ Bucket, Key, IfMatch }));
  return Buffer.from(await result.Body.transformToByteArray());
}

// A single create-only object makes interrupted uploads invisible. Keep the JSON
// index at the end so individual media files needn't be base64 encoded.
export async function backup(r2, bucket, name, token, Prefix = "private/") {
  const { client, Bucket } = r2;
  const objects = [];
  let ContinuationToken, size = 0;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket, Prefix, ContinuationToken }));
    for (const item of page.Contents ?? []) {
      check(privateKey.test(item.Key) && item.Key.startsWith(Prefix) && item.Size > 0 && item.ETag,
        "Unexpected private object");
      objects.push(item);
      size += item.Size;
      check(size <= maxBytes && objects.length <= 50000, "R2 backup budget exceeded");
    }
    ContinuationToken = page.NextContinuationToken;
    check(!page.IsTruncated || ContinuationToken, "Incomplete R2 listing");
  } while (ContinuationToken);

  const data = Buffer.alloc(size);
  const files = [];
  let offset = 0;
  for (const { Key, ETag, Size } of objects) {
    const bytes = await read(r2, Key, ETag);
    check(bytes.length === Size, "R2 length mismatch");
    bytes.copy(data, offset);
    files.push({ key: Key, offset, size: Size, sha256: digest(bytes) });
    offset += Size;
  }
  const index = Buffer.from(JSON.stringify({ version: 1, source: Bucket, files }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(index.length);
  const body = new Blob([data, index, length]);
  check(body.size <= maxBytes, "R2 backup budget exceeded");
  const md5 = createHash("md5").update(data).update(index).update(length).digest("base64");
  const url = new URL(`https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o`);
  url.search = new URLSearchParams({ uploadType: "media", name, ifGenerationMatch: "0" });
  const response = await fetch(url, {
    method: "POST", body,
    headers: { Authorization: "Bearer " + token, "Content-MD5": md5, "Content-Type": "application/octet-stream" },
  });
  check(response.ok, "Backup upload failed " + response.status);
  const saved = await response.json();
  check(saved.md5Hash === md5 && Number(saved.size) === body.size, "Backup checksum mismatch");
  return { files: files.length, bytes: size };
}

export async function restore(r2, bucket, name, token, keys) {
  check(Array.isArray(keys) && keys.length && keys.every(k => typeof k === "string" && privateKey.test(k)),
    "Expected private media keys");
  const url = `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}?alt=media`;
  const response = await fetch(url, { headers: { Authorization: "Bearer " + token } });
  check(response.ok && Number(response.headers.get("content-length")) <= maxBytes, "Backup download failed");
  const data = Buffer.from(await response.arrayBuffer());
  const start = data.length - 4 - data.readUInt32BE(data.length - 4);
  check(start >= 0, "Invalid index");
  const index = JSON.parse(data.toString("utf8", start, data.length - 4));
  check(index.version === 1 && index.source === r2.Bucket, "Wrong backup source");
  const wanted = new Set(keys);
  const selected = index.files.filter(f => wanted.has(f.key));
  check(selected.length === wanted.size && new Set(selected.map(f => f.key)).size === wanted.size,
    "Missing or ambiguous key");
  const bytes = f => data.subarray(f.offset, f.offset + f.size);
  for (const file of selected) {
    check(file.offset >= 0 && file.size > 0 && file.offset + file.size <= start &&
      digest(bytes(file)) === file.sha256, "Damaged media");
  }
  let restored = 0;
  for (const file of selected) {
    try {
      await r2.client.send(new PutObjectCommand({
        Bucket: r2.Bucket, Key: file.key, Body: bytes(file), IfNoneMatch: "*",
        ContentType: "image/webp", CacheControl: "private, no-store",
      }));
      restored++;
    } catch (error) {
      if (error.$metadata?.httpStatusCode !== 412) throw error;
    }
    check(digest(await read(r2, file.key)) === file.sha256, "Existing or restored bytes differ");
  }
  return { restored, unchanged: selected.length - restored };
}

async function main() {
  const [command, date = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
  const bucket = process.env.BACKUP_BUCKET;
  check(bucket && /^\d{4}-\d{2}-\d{2}$/.test(date), "Missing bucket or date");
  const name = "r2/" + date;
  const r2 = connect(process.env);
  const token = process.env.GOOGLE_OAUTH_ACCESS_TOKEN || (await (await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" } },
  )).json()).access_token;
  check(token, "Missing credentials");
  if (command === "drill") return (await import("./r2-drill.mjs")).drill(r2, bucket, token);
  if (command === "backup" && !process.argv[3]) return backup(r2, bucket, name, token);
  if (command === "restore" && process.argv[3])
    return restore(r2, bucket, name, token, JSON.parse(await text(process.stdin)));
  throw new Error("Invalid command");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(console.log).catch(error => {
    console.error("R2 operation failed", error instanceof BackupError ? error.message : error.$metadata?.httpStatusCode ?? error.name);
    process.exitCode = 1;
  });
}
