import { googleGateAvailable } from "../../../domain/policy";
import { z } from "zod";
import { locales, type Bundle } from "../../../domain/model";
import {
  challenge,
  authenticate,
  demoToken,
  issue,
  recover,
  start,
  random,
  sign,
  matches,
  invite,
  notify,
  recordFailure,
  requireAccount,
} from "../../../server/auth";
import { limit } from "../../../server/auth/budget";
import { track, telemetry } from "../../../server/telemetry";
import {
  id,
  ask,
  create,
  draftSchema,
  edit,
  editSchema,
  entryPatchSchema,
  submit,
  submitSchema,
  turnSchema,
  turnRef,
  discardTurn,
  updateEntry,
} from "../../../server/contribution";
import { render, paintSchema } from "../../../server/painting";
import { account, decide, destroy, reviewSchema } from "../../../server/publication";
import { screen, submitted } from "../../../server/screening";
import { store, config, load, Failure, ensure, local } from "../../../server/store";
import {
  read,
  put,
  remove,
  privateUrl,
  publicUrl,
  sanitize,
  maxBytes,
  snapshotKey,
} from "../../../server/media";
import { seed } from "../../../server/media/demo";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const budget = z.number().int().min(0).max(100000);
const pause = z.strictObject({
  control: z.enum(["generationPaused", "contributionsPaused", "publishingPaused"]),
  paused: z.boolean(),
});
const settings = z.strictObject({
  generationPaused: z.boolean().optional(),
  contributionsPaused: z.boolean().optional(),
  publishingPaused: z.boolean().optional(),
  dailyInterviewBudget: budget,
  dailyCardBudget: budget,
  dailySpriteSheetBudget: budget,
  invitesPerContributor: budget.max(25),
  launchMode: z.enum(["open_guest", "invite_only", "google_required_for_card"]),
  interviewModel: z.enum(["gemini-helium", "gemini-4-neon"]),
  creditUsd: z.number().min(0).max(100000),
});
function views(b: Bundle) {
  const links: Record<string, string> = {};
  for (const e of b.entries) {
    if (e.sprite.r2Key) links[e.sprite.r2Key] = privateUrl(e.sprite.r2Key);
    for (const m of e.media) links[m.r2Key] = privateUrl(m.r2Key);
  }
  for (const v of b.card?.versions ?? []) links[v.r2Key] = privateUrl(v.r2Key);
  return { ...b, links };
}
function moderation(b: Bundle) {
  const { entries, card } = submitted(b),
    c = b.contribution;
  return {
    id: c.id,
    revision: c.revision,
    review: c.review,
    name: c.sharing.shareDisplayName,
    card: card ? privateUrl(card.r2Key) : null,
    entries: entries.map((e) => ({
      text: e.rawText,
      translations: e.translations,
      when: e.time?.originalText,
      place: e.place?.publicLabel,
      sprite: privateUrl(e.sprite.r2Key!),
      photo: e.sharePhotoPublicly ? privateUrl(e.media[0].r2Key) : null,
      publicId: e.publicId,
    })),
  };
}
async function bytes(r: Request, max: number) {
  const reader = r.body?.getReader();
  ensure(reader, "Body required", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Failure("Too large", 413);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
async function handle(r: Request) {
  const url = new URL(r.url),
    path = url.pathname.slice(5),
    route = r.method + " " + path;
  if (local) ensure(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "Development only", 403);
  if (route === "GET atlas/snapshot") {
    if (!local) return Response.redirect(publicUrl(snapshotKey), 307);
    await seed();
    return json(JSON.parse((await read(snapshotKey)).toString()));
  }
  if (route.startsWith("GET assets/")) {
    const key = path.slice(7),
      expires = Number(url.searchParams.get("expires"));
    ensure(/^(private|public)\/[a-zA-Z0-9_/-]+\.webp$/.test(key), "Unknown asset", 404);
    ensure(
      (local && key.startsWith("public/")) ||
        (expires > Date.now() && matches(sign(key + ":" + expires), url.searchParams.get("mac") || "")),
      "Link expired",
      403,
    );
    return new Response(new Uint8Array(await read(key)), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" },
    });
  }
  if (route === "GET session") {
    await limit(r);
    const cfg = await config(store);
    return json({
      local,
      mode: cfg.launchMode,
      siteKey: process.env.TURNSTILE_SITE_KEY,
      projectId: process.env.FIREBASE_PROJECT_ID,
      apiKey: process.env.FIREBASE_WEB_API_KEY,
      demo: local ? demoToken() : null,
    });
  }
  const body = async () => JSON.parse((await bytes(r, 256000)).toString());
  if (route === "POST atlas/report" || route === "POST recover" || route === "POST landed") {
    await limit(r);
    if (route === "POST landed") {
      await track(["landed"]);
      return json({ ok: true });
    }
    if (route === "POST recover") {
      const { token } = z
        .strictObject({ token: z.string().regex(/^[\w-]{1,128}\.[a-f0-9]{48}$/) })
        .parse(await body());
      return json({ token: await recover(token) });
    }
    const data = z
        .strictObject({ publicEntryId: id, reason: z.string().trim().min(1).max(600) })
        .parse(await body()),
      key = random();
    await store.atomic(async (tx) => {
      ensure(
        (await tx.get("public_entries", data.publicEntryId)) ||
          (local && /^sample[0-2]$/.test(data.publicEntryId)),
        "Unknown pin",
        404,
      );
      tx.put("abuse_reports", key, { id: key, ...data, createdAt: Date.now(), status: "open" });
    });
    await notify("report", key);
    return json({ ok: true });
  }
  const user = await authenticate(r),
    { uid } = user;
  await limit(r, uid);
  if (
    ["POST session", "POST interview/turn", "POST draft", "POST paint", "POST media/upload"].includes(
      route,
    )
  )
    await challenge(r);
  if (route === "POST session") {
    const x = z
      .strictObject({
        age: z.literal(true),
        lang: z.enum(locales),
        code: z.string(),
        source: z.enum(["direct", "invite", "social", "search", "other"]),
      })
      .parse(await body());
    const created = await start(user, x.code, x.lang, x.source);
    if (created)
      await track([
        "started",
        "ref:" + created.referrerSource,
        ...(created.invitedByUid
          ? ["inviter:" + sign("inviter:" + created.invitedByUid).slice(0, 12)]
          : []),
      ]);
    return json({ ok: true });
  }
  if (path.startsWith("admin/")) {
    ensure(user.admin, "Owner sign-in required", 403);
    if (route === "GET admin/queue") {
      const filter = z
        .enum(["pending", "approved", "held", "rejected"])
        .parse(url.searchParams.get("status") ?? "pending");
      const phases = filter === "pending" ? ["pending_screening", "pending_review"] : [filter];
      const rows = (
        await Promise.all(phases.map((phase) => store.list("contributions", "phase", phase)))
      )
        .flat()
        .filter((c) => c.sharing.visibility === "public")
        .sort((a, b) => a.createdAt - b.createdAt);
      const queue = await Promise.all(
        rows.map(async (c) => {
          const b = await load(store, c.id);
          // A withdrawal during non-transactional reads must not reveal private work.
          if (
            b.contribution.revision !== c.revision ||
            (await store.get("contributions", c.id))?.revision !== c.revision
          )
            return null;
          return moderation(b);
        }),
      );
      return json({
        queue: queue.filter(Boolean),
        reports: await store.list("abuse_reports", "status", "open"),
      });
    }
    if (route === "POST admin/invites") {
      const ticket = invite(uid);
      await store.atomic(async (tx) => tx.put("invites", ticket.code, ticket));
      return json(ticket);
    }
    if (route === "POST admin/reports") {
      const { key } = z.strictObject({ key: id }).parse(await body());
      await store.atomic(async (tx) => {
        const row = await tx.get("abuse_reports", key);
        ensure(row);
        tx.put("abuse_reports", key, { ...row, status: "resolved" });
      });
      return json({ ok: true });
    }
    if (route.startsWith("POST admin/review/")) {
      const cid = id.parse(path.slice(13)),
        x = reviewSchema.parse(await body());
      if (x.action === "screen") await screen(cid);
      else await decide(user, cid, x.action, x.revision, x.holdPhoto);
      return json({ ok: true });
    }
    if (route === "GET admin/config") return json(await config(store));
    if (route === "POST admin/config") {
      const next = settings.parse(await body());
      ensure(
        next.launchMode !== "google_required_for_card" || googleGateAvailable(),
        "Guest painting stays open through judging.",
        409,
      );
      // Saving an old settings form must never undo an emergency stop.
      return json(await store.atomic(async (tx) => {
        const current = await config(tx);
        const updated = {
          ...next,
          generationPaused: current.generationPaused ?? false,
          contributionsPaused: current.contributionsPaused ?? false,
          publishingPaused: current.publishingPaused ?? false,
        };
        tx.put("config", "runtime", updated);
        return updated;
      }));
    }
    if (route === "POST admin/pause") {
      const { control, paused } = pause.parse(await body());
      return json(await store.atomic(async (tx) => {
        const updated = { ...await config(tx), [control]: paused };
        tx.put("config", "runtime", updated);
        return updated;
      }));
    }
    if (route === "GET admin/telemetry") return json(await telemetry());
    throw new Failure("Unknown route", 404);
  }
  if (route === "GET me" || route === "GET me/export") {
    const data = await account(uid);
    if (route === "GET me/export")
      return new Response(JSON.stringify(data, null, 2), {
        headers: {
          "Content-Disposition": "attachment; filename=meaning-machine.json",
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      });
    return json({ user: data.user, bundles: data.bundles.map(views), invites: data.invites });
  }
  if (route === "DELETE me/account") {
    await destroy(uid);
    return json({ ok: true });
  }
  await store.atomic((tx) => requireAccount(tx, uid));
  if (route === "GET invites") return json((await account(uid)).invites);
  if (["POST interview/turn", "POST media/upload", "POST draft", "POST me/memories",
    "PATCH draft", "POST progress"].includes(route))
    ensure(!(await config(store)).contributionsPaused, "Contributions are paused");
  if (route === "POST progress") {
    const { event } = z
      .strictObject({ event: z.enum(["vision", "memories", "wish"]) })
      .parse(await body());
    await track([event]);
    return json({ ok: true });
  }
  if (route === "POST me/recovery") {
    ensure(!user.google);
    return json({ token: await issue(uid) });
  }
  if (route === "DELETE interview/turn") {
    await discardTurn(uid, turnRef.parse(await body()));
    return json({ ok: true });
  }
  if (route === "POST interview/turn") return json(await ask(uid, turnSchema.parse(await body())));
  if (route === "POST media/upload") {
    const buf = await bytes(r, maxBytes);
    const { data, info } = await sanitize(buf).catch(() => {
      throw new Failure("Use a valid JPEG, PNG or WebP photo", 415);
    });
    const key = random(),
      r2Key = "private/" + uid + "/" + key + ".webp";
    await put(r2Key, data);
    try {
      await store.atomic(async (tx) => {
        await requireAccount(tx, uid);
        tx.put("uploads", key, {
          id: key,
          ownerUid: uid,
          r2Key,
          mimeType: "image/webp",
          width: info.width,
          height: info.height,
          uploadedAt: Date.now(),
          exifStripped: true,
        });
      });
    } catch (err) {
      await remove(r2Key);
      throw err;
    }
    return json({ id: key, url: privateUrl(r2Key) });
  }
  if (route === "PATCH me/entry")
    return json({ entry: await updateEntry(uid, entryPatchSchema.parse(await body())) });
  if (route === "POST draft" || route === "POST me/memories")
    return json(views(await create(uid, draftSchema.parse(await body()), path === "me/memories")));
  if (route === "PATCH draft") return json(views(await edit(uid, editSchema.parse(await body()))));
  if (route === "POST paint") {
    const key = r.headers.get("X-User-Gemini-Key") || undefined;
    ensure(!key || key.length <= 256, "Invalid key", 400);
    return json(views(await render(user, paintSchema.parse(await body()), key)));
  }
  if (route === "POST submit" || route === "POST visibility")
    return json(views(await submit(uid, submitSchema.parse(await body()))));
  if (route === "POST unpublish") {
    const x = z.strictObject({ id, revision: id }).parse(await body());
    await decide({ ...user, admin: false }, x.id, "unpublished", x.revision);
    return json({ ok: true });
  }
  throw new Failure("Unknown route", 404);
}
async function api(r: Request) {
  try {
    return await handle(r);
  } catch (e) {
    if (e instanceof Failure && e.status < 500) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return json({ error: "Check the submitted fields" }, 400);
    const path = new URL(r.url).pathname;
    if (path !== "/api/paint") await recordFailure("server");
    if (e instanceof Failure) return json({ error: e.message }, e.status);
    return json({ error: "Request could not be completed. Refresh and try again." }, 500);
  }
}
export { api as GET, api as POST, api as PATCH, api as DELETE };
