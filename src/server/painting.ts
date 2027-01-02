import { z } from "zod";
import { grid, googleGateAvailable, paintState, transition } from "../domain/policy";
import type { Bundle, CardPalette } from "../domain/model";
import { prompt } from "../domain/prompts";
import { id } from "./contribution";
import { ensure, Failure, load, save, store, config } from "./store";
import { random, recordFailure, requireAccount, type User } from "./auth";
import { reserve, spend } from "./auth/budget";
import { today, track } from "./telemetry";
import { imageModel, paint, screenSubjects } from "./gemini";
import { cardFiles, hasVisiblePixels, put, remove, split, spriteColors } from "./media";
export const paintSchema = z.strictObject({
  id,
  revision: id,
  kind: z.enum(["card", "sheet"]),
  idempotencyKey: id,
});
export async function render(user: User, input: z.infer<typeof paintSchema>, key?: string) {
  const { uid } = user,
    { kind, id, revision, idempotencyKey } = input,
    free = !key,
    day = today();
  const begin = await store.atomic(async (tx) => {
    const b = await load(tx, id, uid),
      c = b.contribution,
      a = b[kind];
    ensure(a && ["prompts_ready", "art_painted", "private_saved", "unpublished"].includes(c.phase));
    if (a.attempt?.key === idempotencyKey) return { b };
    ensure(c.revision === revision && a.status !== "generating", "Reload your artwork first");
    const u = await requireAccount(tx, uid),
      cfg = await config(tx);
    ensure(!cfg.contributionsPaused, "Contributions are paused");
    ensure(!cfg.generationPaused, "Generation is paused");
    const field =
      kind === "card" ? ("cardsGeneratedCount" as const) : ("spriteSheetsGeneratedCount" as const);
    if (free) {
      ensure(
        b.card && u.stats[field] === 0 && a.status !== "ready" && a.status !== "outcome_unknown",
        "Use your own Gemini key to repaint",
        409,
      );
      ensure(
        kind !== "card" ||
          cfg.launchMode !== "google_required_for_card" ||
          !googleGateAvailable() ||
          user.google,
        "Google sign-in required",
        403,
      );
    }
    const subjects =
      kind === "card" ? [b.card!.currentScenePrompt] : b.sheet!.cells.map((x) => x.currentPrompt);
    prompt(subjects, kind === "card");
    const usage = free ? await reserve(tx, kind, day) : null;
    a.status = paintState(a.status, "generating", !free);
    if (usage === false) {
      a.status = paintState(a.status, "queued_budget");
      save(tx, b);
      return { b, queued: true };
    }
    if (free) {
      u.stats[field]++;
      u.stats.lastFreePaintAt = Date.now();
      tx.put("contributors", uid, u);
    }
    a.attempt = { key: idempotencyKey, started: Date.now(), free };
    save(tx, b);
    return { b, usage, subjects, field };
  });
  if (begin.queued) await track(["queued:" + kind]);
  if (!begin.subjects) return begin.b;
  const { subjects, usage, field } = begin,
    paths: string[] = [];
  const dest = () => {
    const path = "private/" + uid + "/" + random() + ".webp";
    paths.push(path);
    return path;
  };
  const fundingSource = free ? ("project_free" as const) : ("byok" as const);
  let called = false,
    complete = false;
  try {
    await screenSubjects(subjects, key);
    called = true;
    const bytes = await paint(subjects, kind === "card", key);
    complete = true;
    let apply: (b: Bundle) => void;
    if (kind === "card") {
      const { full, thumb, palette } = await cardFiles(bytes),
        r2Key = dest(),
        thumbR2Key = dest();
      await put(r2Key, full);
      await put(thumbR2Key, thumb);
      apply = ({ card }) => {
        ensure(card);
        card.selectedVersionIndex = card.versions.length;
        card.versions.push({
          attemptNumber: card.versions.length + 1,
          fundingSource,
          idempotencyKey,
          scenePromptUsed: subjects[0],
          modelId: imageModel,
          r2Key,
          thumbR2Key,
          palette,
          createdAt: Date.now(),
        });
      };
    } else {
      const slices = await split(bytes, subjects.length),
        sheetKey = dest();
      await put(sheetKey, await (await import("sharp")).default(bytes).webp().toBuffer());
      const keys: (string | null)[] = [];
      const palettes: (CardPalette | null)[] = [];
      for (const slice of slices) {
        if (await hasVisiblePixels(slice)) {
          const path = dest();
          await put(path, slice);
          keys.push(path);
          palettes.push(await spriteColors(slice));
        } else {
          keys.push(null);
          palettes.push(null);
        }
      }
      apply = ({ sheet, entries }) => {
        ensure(sheet);
        sheet.grid = grid(entries.length);
        sheet.sheetR2Key = sheetKey;
        sheet.idempotencyKey = idempotencyKey;
        sheet.fundingSource = fundingSource;
        entries.forEach((e, i) => {
          e.sprite.r2Key = sheet.cells[i].slicedR2Key = keys[i];
          e.sprite.palette = palettes[i];
          e.sprite.endorsedForPublic = false;
        });
      };
    }
    const result = await store.atomic(async (tx) => {
      const b = await load(tx, id, uid),
        c = b.contribution,
        a = b[kind];
      ensure(a?.status === "generating" && a.attempt?.key === idempotencyKey);
      apply(b);
      a.status = paintState(a.status, "ready");
      a.updatedAt = Date.now();
      c.cardEndorsed = false;
      if (c.phase === "prompts_ready" && b.card?.status === "ready" && b.sheet?.status === "ready")
        c.phase = transition(c.phase, "art_painted", "contributor");
      save(tx, b);
      return b;
    });
    paths.length = 0;
    if (usage) await spend(kind, usage, 0.0336, day);
    else await track(["byok:" + kind]);
    if (kind === "sheet")
      await track([
        "painted",
        ...(result.card?.scenePromptEditedByUser ||
        result.entries.some((e) => e.sprite.currentPrompt !== e.sprite.draftedPrompt)
          ? ["edited"]
          : []),
      ]);
    return result;
  } catch (err) {
    const status = (err as { status?: number }).status;
    const ambiguous =
      called && (complete || err instanceof Failure || !status || status === 408 || status === 504 || status === 499);
    await store.atomic(async (tx) => {
      const u = await tx.get("contributors", uid);
      if (!u) return;
      const b = await load(tx, id, uid),
        a = b[kind];
      if (a?.status !== "generating" || a.attempt?.key !== idempotencyKey) return;
      // A failed BYOK attempt must not strand a previously successful painting.
      const hasImage = kind === "card" ? !!b.card?.versions.length : !!b.sheet?.sheetR2Key;
      a.status = paintState(a.status, hasImage ? "ready" : ambiguous ? "outcome_unknown" : "failed");
      if (free && !ambiguous) {
        await reserve(tx, kind, day, true);
        u.stats[field]--;
        tx.put("contributors", uid, u);
      }
      save(tx, b);
    });
    await Promise.all(paths.map(remove));
    await recordFailure("paint", free && ambiguous ? 0.0336 : 0);
    throw err instanceof Failure
      ? err
      : new Failure(
          ambiguous ? "Painting outcome unknown. No automatic retry." : "Could not paint. Try again.",
          502,
        );
  }
}
