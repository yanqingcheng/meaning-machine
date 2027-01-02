import { z } from "zod";
import {
  locales,
  type Bundle,
  type Contribution,
  type Entry,
  type EntryKind,
  type HonestPlace,
  type InterviewTurn,
  type SiteLocale,
} from "../domain/model";
import { grid, honestTime, limits, transition } from "../domain/policy";
import { anchors } from "../domain/words";
import {
  coerceHonestPlace,
  matchClosePlace,
  tryExactPlace,
  type ResolvedPlaceInput,
} from "../domain/places";
import { config, ensure, load, save, store } from "./store";
import { random, requireAccount } from "./auth";
import { track } from "./telemetry";
import { draft, follow, resolvePlaces, subject } from "./gemini";
import { read } from "./media";

type PlaceResolveRequest = {
  kind: EntryKind;
  where: string;
  existing?: HonestPlace | null;
};

function matchesExistingPlace(existing: HonestPlace | null | undefined, trimmed: string): boolean {
  if (!existing) return false;
  return (
    (existing.publicLabel !== null && existing.publicLabel === trimmed) ||
    (existing.originalText !== null && existing.originalText === trimmed)
  );
}

async function resolveHonestPlaces(requests: PlaceResolveRequest[]): Promise<(HonestPlace | null)[]> {
  const results: Array<HonestPlace | null | undefined> = new Array(requests.length).fill(undefined);
  const unresolvedIndices: number[] = [];
  const pendingInputs: string[] = [];
  const pendingIndexByText = new Map<string, number>();

  requests.forEach((req, i) => {
    const trimmed = req.where.trim();
    if (!trimmed) {
      results[i] = null;
      return;
    }
    if (matchesExistingPlace(req.existing, trimmed)) {
      results[i] = req.existing!;
      return;
    }
    const exact = tryExactPlace(req.kind, trimmed);
    if (exact) {
      results[i] = exact;
      return;
    }
    unresolvedIndices.push(i);
    if (!pendingIndexByText.has(trimmed)) {
      pendingIndexByText.set(trimmed, pendingInputs.length);
      pendingInputs.push(trimmed);
    }
  });

  if (pendingInputs.length > 0) {
    let resolvedBatch: Array<ResolvedPlaceInput | null>;
    try {
      resolvedBatch = await resolvePlaces(pendingInputs);
    } catch {
      resolvedBatch = pendingInputs.map((raw) => matchClosePlace(raw));
    }
    for (const idx of unresolvedIndices) {
      const req = requests[idx];
      const trimmed = req.where.trim();
      const batchIndex = pendingIndexByText.get(trimmed);
      const candidate = batchIndex !== undefined ? (resolvedBatch[batchIndex] ?? null) : null;
      results[idx] = coerceHonestPlace(req.kind, trimmed, candidate);
    }
  }

  return results.map((r) => r ?? null);
}
export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const slot = z.enum(["ideal", "memory0", "memory1", "memory2", "memory3", "wish_2027"]);
// A slot can be reused across tabs, page reloads or removing and adding a memory.
export const turnRef = z.strictObject({ slot, attemptId: z.uuid() });
const turnKey = (uid: string, ref: z.infer<typeof turnRef>) => [uid, ref.slot, ref.attemptId].join(":");
export const turnSchema = turnRef.extend({
  text: z.string().min(1).max(3000),
  lang: z.enum(locales),
});
const kindOf = (s: z.infer<typeof slot>): Entry["kind"] =>
  s === "ideal" || s === "wish_2027" ? s : "memory";
const anchor = (s: z.infer<typeof slot>, lang: SiteLocale): InterviewTurn => ({
  role: "anchor_prompt",
  text: anchors[lang][kindOf(s)],
  promptId: s,
  createdAt: Date.now(),
});
export async function ask(uid: string, input: z.infer<typeof turnSchema>) {
  const { slot: s, lang, text } = input,
    kind = kindOf(s),
    key = turnKey(uid, input);
  const { messages, n, model } = await store.atomic(async (tx) => {
    await requireAccount(tx, uid);
    const model = (await config(tx)).interviewModel;
    const messages = (await tx.get("turns", key))?.messages ?? [anchor(s, lang)];
    const n = messages.filter((m) => m.role === "user").length + 1;
    ensure(n <= limits[kind], "Follow-up limit reached", 429);
    messages.push({ role: "user", text, createdAt: Date.now() });
    tx.put("turns", key, { id: key, ownerUid: uid, messages });
    return { messages, n, model };
  });
  const textOut = await follow(kind, n, messages, model).catch(async (err) => {
    // A failed question should not become an invisible answer or consume a follow-up.
    await store.atomic(async (tx) => {
      const row = await tx.get("turns", key);
      if (row?.messages.length !== messages.length) return;
      if (n === 1) tx.remove("turns", key);
      else tx.put("turns", key, { ...row, messages: messages.slice(0, -1) });
    });
    throw err;
  });
  if (textOut)
    await store.atomic(async (tx) => {
      const row = await tx.get("turns", key);
      if (row && row.messages.length === messages.length)
        tx.put("turns", key, {
          ...row,
          messages: [...messages, { role: "assistant", text: textOut, createdAt: Date.now() }],
        });
    });
  return { reply: textOut };
}
export async function discardTurn(uid: string, ref: z.infer<typeof turnRef>) {
  await store.atomic(async (tx) => tx.remove("turns", turnKey(uid, ref)));
}
const item = z.strictObject({
  slot,
  attemptId: z.uuid().optional(),
  text: z.string().max(3000),
  when: z.string().max(80),
  where: z.string().max(100),
  photo: id.optional(),
});
export const draftSchema = z.strictObject({ lang: z.enum(locales), items: z.array(item).min(1).max(6) });
export async function create(uid: string, { items, lang }: z.infer<typeof draftSchema>, later = false) {
  const n = items.filter((i) => kindOf(i.slot) === "memory").length;
  ensure(
    new Set(items.map((i) => i.slot)).size === items.length &&
      n >= 1 &&
      (later ? items.length === 1 : items[0].slot === "ideal"),
    "Include a vision and a memory",
    400,
  );
  const cid = random(),
    now = Date.now(),
    base = { ownerUid: uid, createdAt: now, updatedAt: now },
    cardId = later ? null : random(),
    sheetId = random();
  const data = await store.atomic(async (tx) => {
    const u = await requireAccount(tx, uid);
    ensure(!later || u.stats.entriesCount > 0);
    return Promise.all(
      items.map(async (i) => {
        const media = i.photo ? await tx.get("uploads", i.photo) : null;
        ensure(
          !i.photo || (media?.ownerUid === uid && kindOf(i.slot) === "memory"),
          "Invalid attachment",
          400,
        );
        const history =
          !later && i.attemptId
            ? await tx.get("turns", turnKey(uid, { slot: i.slot, attemptId: i.attemptId }))
            : null;
        if (!later && i.attemptId)
          ensure(history?.ownerUid === uid, "This answer is no longer available. Start a new answer.");
        const messages = history?.messages ?? [anchor(i.slot, lang)];
        if (i.text.trim()) messages.push({ role: "user", text: i.text, createdAt: now });
        const text = messages
          .filter((m) => m.role === "user")
          .map((m) => m.text)
          .join("\n\n");
        ensure(text.trim() || media, "Add words or a photo", 400);
        return { media, messages, text, kind: kindOf(i.slot), when: i.when, where: i.where };
      }),
    );
  });
  const [result, resolvedPlaces] = await Promise.all([
    later
      ? Promise.resolve({
          scene: "",
          sprites: [data[0].text.slice(0, 400) || "A photograph"],
          languages: [lang],
        })
      : draft(
          data.map(({ text, kind, when, where }) => ({ text, kind, when, where })),
          await Promise.all(data.flatMap((i) => (i.media ? [read(i.media.r2Key)] : []))),
        ),
    resolveHonestPlaces(data.map(({ kind, where }) => ({ kind, where }))),
  ]);
  const entries: Entry[] = data.map(({ media, messages, text, kind, when }, i) => ({
    ...base,
    id: random(),
    publicId: random(),
    visibility: "private",
    contributionId: later ? null : cid,
    kind,
    originalLanguage: result.languages[i] === "und" ? lang : result.languages[i],
    rawText: text || null,
    interviewTranscript: messages,
    media: media ? [media] : [],
    place: resolvedPlaces[i],
    time: kind === "memory" ? honestTime(when) : null,
    sprite: {
      spriteSheetId: sheetId,
      cellIndex: i,
      r2Key: null,
      draftedPrompt: result.sprites[i],
      currentPrompt: result.sprites[i],
      endorsedForPublic: false,
    },
    sharePhotoPublicly: false,
    translations: {},
    personal: { userThreads: [], handleWithCare: false },
  }));
  const bundle: Bundle = {
    contribution: {
      ...base,
      id: cid,
      revision: "",
      promptTemplateVersion: "v1",
      phase: transition("draft", later ? "private_saved" : "prompts_ready", "contributor"),
      cardEndorsed: false,
      entryIds: entries.map((e) => e.id),
      cardId,
      spriteSheetId: sheetId,
      sharing: {
        visibility: "private",
        shareDisplayName: null,
        shareKeepsakeCard: false,
        rightsConsentConfirmed: false,
      },
      review: { status: "not_submitted" },
    },
    entries,
    card: cardId
      ? {
          ...base,
          id: cardId,
          contributionId: cid,
          status: "prompt_drafted",
          styleVersion: "qing-gouache-v1",
          aspectRatio: "3:4",
          draftedScenePrompt: result.scene,
          currentScenePrompt: result.scene,
          scenePromptEditedByUser: false,
          selectedVersionIndex: null,
          versions: [],
        }
      : null,
    sheet: {
      ...base,
      id: sheetId,
      contributionId: cid,
      status: "prompt_drafted",
      grid: grid(entries.length),
      fundingSource: later ? "byok" : "project_free",
      idempotencyKey: null,
      sheetR2Key: null,
      cells: entries.map((e, i) => ({
        cellIndex: i,
        entryId: e.id,
        entryKind: e.kind,
        draftedPrompt: result.sprites[i],
        currentPrompt: result.sprites[i],
        slicedR2Key: null,
      })),
    },
  };
  await store.atomic(async (tx) => {
    const u = await requireAccount(tx, uid);
    if (!later) {
      for (const i of items) {
        if (!i.attemptId) continue;
        const turn = await tx.get("turns", turnKey(uid, { slot: i.slot, attemptId: i.attemptId }));
        ensure(
          turn?.ownerUid === uid,
          "This answer is no longer available. Start a new answer.",
          409,
        );
      }
    }
    u.stats.entriesCount += entries.length;
    if (!later)
      for (const i of items)
        if (i.attemptId) tx.remove("turns", turnKey(uid, { slot: i.slot, attemptId: i.attemptId }));
    tx.put("contributors", uid, u);
    save(tx, bundle);
  });
  await track(later ? ["later"] : ["drafted", "memories:" + n]);
  return bundle;
}
export const editSchema = z.strictObject({
  id,
  revision: id,
  scene: subject.optional(),
  version: z.number().int().nonnegative().optional(),
  entries: z
    .array(
      z.strictObject({
        text: z.string().max(9010),
        where: z.string().max(100),
        when: z.string().max(80),
        sprite: subject,
        language: z.string().regex(/^[a-zA-Z0-9-]{2,35}$/),
      }),
    )
    .min(1)
    .max(6),
});
export async function edit(uid: string, input: z.infer<typeof editSchema>) {
  const snapshot = await load(store, input.id, uid);
  ensure(
    snapshot.sheet &&
      snapshot.contribution.revision === input.revision &&
      ["prompts_ready", "art_painted", "private_saved", "unpublished"].includes(
        snapshot.contribution.phase,
      ) &&
      snapshot.entries.length === input.entries.length &&
      snapshot.sheet.status !== "generating" &&
      snapshot.card?.status !== "generating",
  );
  const snapshotStarted = !!(snapshot.sheet.sheetR2Key || snapshot.card?.versions.length);
  const resolvedPlaces = snapshotStarted
    ? null
    : await resolveHonestPlaces(
        snapshot.entries.map((e, i) => ({
          kind: e.kind,
          where: input.entries[i].where,
          existing: e.place,
        })),
      );
  return store.atomic(async (tx) => {
    const b = await load(tx, input.id, uid),
      { contribution: c, entries, card, sheet } = b;
    ensure(
      sheet &&
        c.revision === input.revision &&
        ["prompts_ready", "art_painted", "private_saved", "unpublished"].includes(c.phase) &&
        entries.length === input.entries.length &&
        sheet.status !== "generating" &&
        card?.status !== "generating",
    );
    const started = !!(sheet.sheetR2Key || card?.versions.length);
    if (card && input.scene) {
      card.currentScenePrompt = input.scene;
      card.scenePromptEditedByUser = input.scene !== card.draftedScenePrompt;
      if (input.version !== undefined) {
        ensure(card.versions[input.version]);
        card.selectedVersionIndex = input.version;
      }
    }
    entries.forEach((e, i) => {
      const x = input.entries[i];
      if (!started) {
        ensure(x.text.trim() || e.media.length, "Missing entry", 400);
        if (e.rawText !== (x.text || null)) e.translations = {};
        e.rawText = x.text || null;
        e.place = resolvedPlaces ? resolvedPlaces[i] : e.place;
        e.time = e.kind === "memory" ? honestTime(x.when) : null;
        e.originalLanguage = x.language;
      }
      e.sprite.currentPrompt = sheet.cells[i].currentPrompt = x.sprite;
    });
    save(tx, b);
    return b;
  });
}
export const submitSchema = z.strictObject({
  id,
  revision: id,
  public: z.boolean(),
  rights: z.boolean(),
  name: z.string().trim().max(50),
  sprites: z.array(id).max(6),
  photos: z.array(id).max(4),
  cardOK: z.boolean(),
  includeCard: z.boolean(),
});
export async function submit(uid: string, input: z.infer<typeof submitSchema>) {
  const b = await store.atomic(async (tx) => {
    await requireAccount(tx, uid);
    const b = await load(tx, input.id, uid),
      { contribution: c, entries, card, sheet } = b;
    if (input.public) ensure(!(await config(tx)).contributionsPaused, "Contributions are paused");
    const uncertain = sheet?.status === "outcome_unknown" || card?.status === "outcome_unknown";
    const complete = sheet?.status === "ready" && (!card || card.status === "ready");
    ensure(
      c.revision === input.revision &&
        (complete ||
          (!input.public &&
            uncertain &&
            sheet?.status !== "generating" &&
            card?.status !== "generating")),
      "Review the latest artwork first",
    );
    ensure(
      !input.public || (input.rights && (!input.includeCard || (card && input.cardOK))),
      "Confirm rights and artwork",
      400,
    );
    for (const e of entries) {
      e.sprite.endorsedForPublic = input.public && !!e.sprite.r2Key && input.sprites.includes(e.id);
      e.visibility = e.sprite.endorsedForPublic ? "public" : "private";
      e.sharePhotoPublicly =
        e.sprite.endorsedForPublic && !!e.media.length && input.photos.includes(e.id);
    }
    ensure(
      !input.public || entries.some((e) => e.sprite.endorsedForPublic),
      "Choose at least one sprite",
      400,
    );
    c.cardEndorsed = !!card && input.public && input.cardOK;
    c.sharing = {
      visibility: input.public ? "public" : "private",
      shareDisplayName: input.name || null,
      shareKeepsakeCard: c.cardEndorsed && input.includeCard,
      rightsConsentConfirmed: input.rights,
    };
    c.phase = transition(c.phase, input.public ? "pending_screening" : "private_saved", "contributor");
    c.review = input.public
      ? { status: "pending_screening", submittedAt: Date.now() }
      : { status: "not_submitted" };
    save(tx, b);
    return b;
  });
  await track([input.public ? "submitted" : "private", ...(input.public ? ["endorsed"] : [])]);
  return b;
}
const threadLabel = z.string().trim().min(1).max(32);
export const entryPatchSchema = z
  .strictObject({
    entryId: id,
    expectedUpdatedAt: z.number().int().nonnegative().optional(),
    userThreads: z.array(threadLabel).max(8).optional(),
    handleWithCare: z.boolean().optional(),
    rawText: z.string().max(9010).nullable().optional(),
    where: z.string().max(100).optional(),
    when: z.string().max(80).optional(),
  })
  .refine(
    (x) =>
      x.userThreads !== undefined ||
      x.handleWithCare !== undefined ||
      x.rawText !== undefined ||
      x.where !== undefined ||
      x.when !== undefined,
    { message: "Provide at least one field to update" },
  );
const lockedContributionStates = new Set(["pending_screening", "pending_review", "approved"]);
export async function updateEntry(uid: string, input: z.infer<typeof entryPatchSchema>) {
  let resolvedPlace: HonestPlace | null | undefined;
  let capturedUpdatedAt: number | undefined;
  let capturedContributionId: string | null = null;
  let capturedRevision: string | null = null;
  if (input.where !== undefined) {
    const account = await store.get("contributors", uid);
    ensure(account?.ageConfirmed18Plus, "Start your contribution first", 403);
    const existing = await store.get("entries", input.entryId);
    ensure(existing && existing.ownerUid === uid, "Not found", 404);
    if (input.expectedUpdatedAt !== undefined) {
      ensure(
        existing.updatedAt === input.expectedUpdatedAt,
        "This entry changed in another tab. Reload to see the latest version.",
        409,
      );
    }
    const existingContribution = existing.contributionId
      ? await store.get("contributions", existing.contributionId)
      : (await store.list("contributions", "ownerUid", uid)).find((c) =>
          c.entryIds.includes(existing.id),
        ) ?? null;
    const existingLocked =
      existing.visibility !== "private" ||
      (existingContribution !== null &&
        (lockedContributionStates.has(existingContribution.phase) ||
          lockedContributionStates.has(existingContribution.review.status)));
    ensure(!existingLocked, "Only private entries can be edited", 409);
    capturedUpdatedAt = existing.updatedAt;
    capturedContributionId = existingContribution?.id ?? null;
    capturedRevision = existingContribution?.revision ?? null;
    [resolvedPlace] = await resolveHonestPlaces([
      { kind: existing.kind, where: input.where, existing: existing.place },
    ]);
  }
  return store.atomic(async (tx) => {
    await requireAccount(tx, uid);
    const entry = await tx.get("entries", input.entryId);
    ensure(entry && entry.ownerUid === uid, "Not found", 404);
    if (input.expectedUpdatedAt !== undefined) {
      ensure(
        entry.updatedAt === input.expectedUpdatedAt,
        "This entry changed in another tab. Reload to see the latest version.",
        409,
      );
    }
    const editingContent =
      input.rawText !== undefined || input.where !== undefined || input.when !== undefined;
    let editedContribution: Contribution | null = null;
    if (editingContent) {
      const contribution = entry.contributionId
        ? await tx.get("contributions", entry.contributionId)
        : (await tx.list("contributions", "ownerUid", uid)).find((c) =>
            c.entryIds.includes(entry.id),
          ) ?? null;
      const locked =
        entry.visibility !== "private" ||
        (contribution !== null &&
          (lockedContributionStates.has(contribution.phase) ||
            lockedContributionStates.has(contribution.review.status)));
      ensure(!locked, "Only private entries can be edited", 409);
      if (input.where !== undefined) {
        ensure(
          entry.updatedAt === capturedUpdatedAt &&
            (contribution?.id ?? null) === capturedContributionId &&
            (capturedContributionId === null || contribution?.revision === capturedRevision),
          "This entry changed while saving. Please try again.",
          409,
        );
      }
      if (input.rawText !== undefined) {
        const nextText = input.rawText && input.rawText.trim() ? input.rawText : null;
        ensure(nextText || entry.media.length, "Add words or a photo", 400);
        if (entry.rawText !== nextText) entry.translations = {};
        entry.rawText = nextText;
      }
      if (input.where !== undefined) {
        entry.place = resolvedPlace ?? null;
      }
      if (input.when !== undefined) {
        entry.time = entry.kind === "memory" ? honestTime(input.when) : null;
      }
      editedContribution = contribution;
    }
    if (input.userThreads !== undefined) {
      const seen = new Set<string>();
      entry.personal.userThreads = input.userThreads.filter((label) => {
        const key = label.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (input.handleWithCare !== undefined) {
      entry.personal.handleWithCare = input.handleWithCare;
    }
    const now = Math.max(Date.now(), entry.updatedAt + 1);
    entry.updatedAt = now;
    tx.put("entries", entry.id, entry);
    if (editedContribution) {
      editedContribution.revision = crypto.randomUUID();
      editedContribution.updatedAt = now;
      tx.put("contributions", editedContribution.id, editedContribution);
    }
    return entry;
  });
}
