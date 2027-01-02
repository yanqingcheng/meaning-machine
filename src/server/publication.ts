import { z } from "zod";
import { project, transition } from "../domain/policy";
import { config, ensure, load, save, store, local, identity, type Tx } from "./store";
import { random, type User } from "./auth";
import { publicUrl, publish, put, read, remove, purge, snapshotKey, spriteColors } from "./media";
import { seed } from "./media/demo";
import type { Bundle, PublicAtlasPin } from "../domain/model";
import { id } from "./contribution";
import { submitted } from "./screening";

async function publishing<T>(fn: () => Promise<T>) {
  const key = random();
  await store.atomic(async (tx) => {
    const lease = await tx.get("locks", "atlas");
    ensure(!lease || lease.expires < Date.now(), "Atlas is updating. Please retry.", 503);
    tx.put("locks", "atlas", { key, expires: Date.now() + 180000 });
  });
  try {
    return await fn();
  } finally {
    await store.atomic(async (tx) => {
      if ((await tx.get("locks", "atlas"))?.key === key) tx.remove("locks", "atlas");
    });
  }
}
const path = (id: string, kind: string) => "public/" + id + "/" + kind + ".webp";
async function rebuild() {
  const pins = await store.list("public_entries");
  if (local) {
    await seed();
    const demo: PublicAtlasPin[] = JSON.parse((await read(snapshotKey)).toString());
    pins.push(...demo.filter((p) => p.id.startsWith("sample")));
  }
  await publish(pins);
}
async function copy(b: Bundle, group: string) {
  const pins: PublicAtlasPin[] = [];
  const pinsByEntryId = new Map<string, PublicAtlasPin>();
  const { entries, card } = submitted(b);
  for (const e of entries) {
    const initial = project(b, e, group, (k) => publicUrl(path(e.publicId, k)));
    ensure(initial);
    const spriteBytes = await read(e.sprite.r2Key!);
    if (!e.sprite.palette) {
      const extracted = await spriteColors(spriteBytes).catch(() => null);
      if (extracted) e.sprite.palette = extracted;
    }
    const pin = e.sprite.palette
      ? project(b, e, group, (k) => publicUrl(path(e.publicId, k)))!
      : initial;
    await put(path(pin.id, "sprite"), spriteBytes);
    const move = async (src: string, name: string) => put(path(pin.id, name), await read(src));
    if (pin.cardImageUrl && card) {
      await move(card.r2Key, "card");
      await move(card.thumbR2Key, "thumb");
    }
    if (pin.photoUrl) await move(e.media[0].r2Key, "photo");
    pins.push(pin);
    pinsByEntryId.set(e.id, pin);
  }
  ensure(pins.length);
  for (const e of b.entries) {
    const pin = pinsByEntryId.get(e.id);
    if (!pin) {
      await Promise.all(["sprite", "card", "thumb", "photo"].map((k) => remove(path(e.publicId, k))));
      continue;
    }
    if (!pin.cardImageUrl) {
      await Promise.all([remove(path(e.publicId, "card")), remove(path(e.publicId, "thumb"))]);
    }
    if (!pin.photoUrl) {
      await remove(path(e.publicId, "photo"));
    }
  }
  return pins;
}
async function eraseImages(b: Bundle) {
  for (const e of b.entries)
    await Promise.all(["sprite", "card", "thumb", "photo"].map((k) => remove(path(e.publicId, k))));
}
export const reviewSchema = z.strictObject({
  action: z.enum(["approved", "held", "rejected", "unpublished", "screen"]),
  revision: id,
  holdPhoto: z.boolean(),
});
export async function decide(
  user: User,
  cid: string,
  action: "approved" | "held" | "rejected" | "unpublished",
  revision: string,
  holdPhoto = false,
) {
  ensure(user.admin || action === "unpublished", "Owner only", 403);
  await publishing(async () => {
    const { b, group } = await store.atomic(async (tx) => {
      if (action === "approved") ensure(!(await config(tx)).publishingPaused, "Publishing is paused");
      const b = await load(tx, cid, user.admin ? undefined : user.uid);
      const u = await tx.get("contributors", b.contribution.ownerUid);
      ensure(u);
      return { b, group: u.publicGroupId };
    });
    const c = b.contribution;
    ensure(c.revision === revision, "Review changed. Reload.");
    c.phase = transition(c.phase, action, user.admin ? "owner" : "contributor");
    const down = action === "unpublished";
    if (down) {
      c.sharing.visibility = "private";
      c.cardEndorsed = false;
      for (const e of b.entries) {
        e.visibility = "private";
        e.sprite.endorsedForPublic = false;
        e.sharePhotoPublicly = false;
      }
      c.review = { status: "not_submitted" };
    } else
      c.review = {
        ...c.review,
        status: action,
        decidedAt: Date.now(),
        decidedByUid: user.uid,
        photoHeldBackByAdmin: holdPhoto,
      };
    if (action === "approved") ensure(c.review.autoScreen);
    const pins =
      action === "approved"
        ? await copy(b, group).catch(async (err) => {
            await eraseImages(b);
            throw err;
          })
        : [];
    // Keep the previous state retryable until both public representations have changed.
    if (action !== "approved") await eraseImages(b);
    await store.atomic(async (tx) => {
      ensure((await tx.get("contributions", cid))?.revision === revision);
      for (const e of b.entries) tx.remove("public_entries", e.publicId);
      for (const pin of pins) tx.put("public_entries", pin.id, pin);
    });
    await rebuild();
    await store.atomic(async (tx) => {
      ensure((await tx.get("contributions", cid))?.revision === revision);
      save(tx, b);
    });
  });
}
async function owned(tx: Tx, uid: string) {
  const contributions = await tx.list("contributions", "ownerUid", uid);
  contributions.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  const bundles = await Promise.all(contributions.map((c) => load(tx, c.id, uid)));
  return {
    bundles,
    invites: await tx.list("invites", "createdByUid", uid),
    uploads: await tx.list("uploads", "ownerUid", uid),
    turns: await tx.list("turns", "ownerUid", uid),
    interpretations: await tx.list("interpretations", "ownerUid", uid),
  };
}
export async function account(uid: string) {
  return store.atomic(async (tx) => {
    const u = await tx.get("contributors", uid);
    ensure(u, "No page yet", 404);
    delete u.recoveryTokenHash;
    const data = await owned(tx, uid);
    return {
      user: u,
      ...data,
      invites: data.invites.map(({ code, usesCount, maxUses, revoked }) => ({
        code,
        usesCount,
        maxUses,
        revoked,
      })),
    };
  });
}
export async function destroy(uid: string) {
  await publishing(async () => {
    const data = await store.atomic((tx) => owned(tx, uid));
    for (const b of data.bundles) await eraseImages(b);
    await store.atomic(async (tx) => {
      for (const b of data.bundles) for (const e of b.entries) tx.remove("public_entries", e.publicId);
    });
    await rebuild();
    await purge(uid);
    await store.atomic(async (tx) => {
      const current = await owned(tx, uid);
      const others = await tx.list("contributors", "invitedByUid", uid);
      const code = (await tx.get("contributors", uid))?.invitedByCode;
      const ticket = code ? await tx.get("invites", code) : null;
      for (const u of others)
        tx.put("contributors", u.uid, { ...u, invitedByUid: null, invitedByCode: null });
      if (ticket && ticket.createdByUid !== uid && ticket.usedByUids.includes(uid))
        tx.put("invites", ticket.code, {
          ...ticket,
          usedByUids: ticket.usedByUids.filter((x) => x !== uid),
        });
      for (const b of current.bundles) {
        tx.remove("contributions", b.contribution.id);
        if (b.card) tx.remove("cards", b.card.id);
        if (b.sheet) tx.remove("sprite_sheets", b.sheet.id);
        for (const e of b.entries) tx.remove("entries", e.id);
      }
      for (const t of current.invites) tx.remove("invites", t.code);
      for (const table of ["uploads", "turns", "interpretations"] as const)
        for (const row of current[table]) tx.remove(table, row.id);
      tx.remove("contributors", uid);
    });
    if (!local) await identity().deleteUser(uid);
  });
}
