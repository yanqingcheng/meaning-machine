// Run manually with an operator identity that can clean up its GCS test object.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand,
} from "@aws-sdk/client-s3";
import { backup, restore } from "./r2-backup.mjs";

export async function drill(r2, bucket, token) {
  const id = randomUUID();
  const prefix = "private/probe-" + id + "/";
  const Key = prefix + "fixture.webp";
  const info = { Bucket: r2.Bucket, Key };
  const name = "probe/" + id;
  const fixture = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
  const send = command => r2.client.send(command);
  const remove = () => send(new DeleteObjectCommand(info));
  const empty = async () => {
    const list = await send(new ListObjectsV2Command({ Bucket: r2.Bucket, Prefix: prefix }));
    assert.equal(list.Contents?.length ?? 0, 0);
  };
  const url = `https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(name)}`;
  const headers = { Authorization: "Bearer " + token };
  await empty();
  assert.equal((await fetch(url, { headers })).status, 404);
  await send(new PutObjectCommand({
    ...info, Body: fixture, ContentType: "image/webp", CacheControl: "private, no-store", IfNoneMatch: "*",
  }));
  try {
    assert.deepEqual(await backup(r2, bucket, name, token, prefix), { files: 1, bytes: fixture.length });
    await remove();
    await empty();
    await assert.rejects(restore(r2, bucket, name, token, [Key, prefix + "missing.webp"]), /Missing or ambiguous/);
    await empty();
    assert.deepEqual(await restore(r2, bucket, name, token, [Key]), { restored: 1, unchanged: 0 });
    assert.deepEqual(await restore(r2, bucket, name, token, [Key]), { restored: 0, unchanged: 1 });
    const got = await send(new GetObjectCommand(info));
    assert.equal(got.ContentType, "image/webp");
    assert.equal(got.CacheControl, "private, no-store");
    assert.deepEqual(Buffer.from(await got.Body.transformToByteArray()), fixture);
  } finally {
    await Promise.all([
      remove().then(empty),
      fetch(url, { method: "DELETE", headers }).then(async response => {
        assert.ok(response.ok || response.status === 404);
        assert.equal((await fetch(url, { headers })).status, 404);
      }),
    ]);
  }
  return { restored: 1, bytes: fixture.length, cleaned: true };
}
