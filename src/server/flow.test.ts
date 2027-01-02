import { it, expect, vi } from "vitest";
import sharp from "sharp";
import type { Bundle, PublicAtlasPin } from "../domain/model";
import { project } from "../domain/policy";
vi.stubEnv("STORAGE_MODE", "memory");
vi.stubEnv("GEMINI_MODE", "mock");
const { GET } = await import("../app/api/[...path]/route");
const { store, load, config } = await import("./store");
const { demoToken } = await import("./auth");
const { reserve } = await import("./auth/budget");
const { sanitize, read } = await import("./media");
const user = demoToken(),
  other = demoToken();
async function api(
  path: string,
  data?: unknown,
  token = user,
  method = data ? "POST" : "GET",
  key = "",
) {
  const res = await GET(
    new Request("http://" + "localhost/api/" + path, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "X-User-Gemini-Key": key,
        "x-forwarded-for": token.split(".")[0],
      },
      body: data ? JSON.stringify(data) : undefined,
    }),
  );
  const value = await res.json();
  if (!res.ok) throw Error(res.status + " " + value.error);
  return value;
}
it("INV-3 rejects fake uploads and removes EXIF even on rotated input", async () => {
  const photo = await sharp({ create: { width: 2200, height: 600, channels: 3, background: "red" } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  expect((await sharp(photo).metadata()).exif).toBeDefined();
  const { data } = await sanitize(photo);
  const meta = await sharp(data).metadata();
  expect(meta.height).toBe(2048);
  expect(meta.exif).toBeUndefined();
  await expect(sanitize(Buffer.from("<svg/>"))).rejects.toThrow();
  await expect(sanitize(Buffer.alloc(8388609))).rejects.toThrow();
});
it("INV-6 serializes simultaneous reservations and rolls back aborted writes", async () => {
  const cfg = await store.atomic(config);
  await store.atomic(async (tx) => tx.put("config", "runtime", { ...cfg, dailyCardBudget: 1 }));
  const all = await Promise.all(
    Array.from({ length: 8 }, () => store.atomic((tx) => reserve(tx, "card", "test"))),
  );
  expect(all.filter(Boolean)).toHaveLength(1);
  await expect(
    store.atomic(async (tx) => {
      await reserve(tx, "sheet", "rollback");
      throw Error();
    }),
  ).rejects.toThrow();
  expect(await store.atomic((tx) => tx.get("usage_daily", "rollback-sheet"))).toBeNull();
  await store.atomic(async (tx) => tx.put("config", "runtime", cfg));
});
it("INV-1,2,4,6,7,9 follows an anonymous bundle across owner review and removal", async () => {
  const text = "  Daylight at the corner table.  ";
  await api("atlas/snapshot");
  await api("session", { age: true, lang: "en", code: "", source: "direct" });
  const { token } = await api("me/recovery", {});
  expect((await api("recover", { token })).token).toBe(user);
  const first = { slot: "ideal", text, when: "", where: "Kyoto, Japan" };
  const attemptId = crypto.randomUUID();
  const answer = {
    attemptId,
    slot: "memory0",
    text: "A quiet afternoon",
    when: "summer 2018",
    where: "",
  };
  await api("interview/turn", { attemptId, slot: "memory0", text: answer.text, lang: "en" });
  await expect(
    api("interview/turn", { attemptId, slot: "memory0", text: "Again", lang: "en" }),
  ).rejects.toThrow("429");
  let b: Bundle = await api("draft", { items: [first, { ...answer, text: "" }], lang: "en" });
  const id = b.contribution.id;
  const paint = { id, revision: b.contribution.revision, kind: "card", idempotencyKey: "one" };
  b = await api("paint", paint);
  expect((await api("paint", paint)).card.versions).toHaveLength(1);
  await expect(
    api("paint", { ...paint, revision: b.contribution.revision, idempotencyKey: "two" }),
  ).rejects.toThrow("Use your own Gemini key");
  const secret = "temporary";
  b = await api(
    "paint",
    { ...paint, revision: b.contribution.revision, idempotencyKey: "three" },
    user,
    "POST",
    secret,
  );
  expect(b.card?.versions).toHaveLength(2);
  b = await api("paint", {
    ...paint,
    revision: b.contribution.revision,
    idempotencyKey: "sheet",
    kind: "sheet",
  });
  expect(b.entries[0].sprite.palette?.primaryPigment).toMatch(/^#[0-9a-f]{6}$/);
  expect(b.entries[0].sprite.palette?.accentPigment).toMatch(/^#[0-9a-f]{6}$/);
  const sharing = {
    id,
    revision: b.contribution.revision,
    public: true,
    rights: true,
    name: "",
    sprites: [b.entries[0].id],
    photos: [],
    cardOK: false,
    includeCard: false,
  };
  await expect(api("submit", sharing, other)).rejects.toThrow();
  await expect(api("submit", { ...sharing, includeCard: true })).rejects.toThrow();
  b = await api("submit", sharing);
  const review = "admin/review/" + id;
  expect((await api("admin/queue")).queue[0].entries).toHaveLength(1);
  await api(review, { action: "screen", revision: b.contribution.revision, holdPhoto: false });
  const before = await api("atlas/snapshot");
  expect(before).toHaveLength(3);
  const fresh = await store.atomic((tx) => load(tx, id));
  await api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: true });
  expect((await api("admin/queue")).queue).toHaveLength(0);
  expect((await api("admin/queue?status=approved")).queue[0].id).toBe(id);
  const snap: PublicAtlasPin[] = await api("atlas/snapshot");
  expect(snap).toHaveLength(4);
  const pin = snap.find((p) => p.originalText === text)!;
  expect(pin.cardImageUrl).toBeNull();
  expect(pin.cardPalette).toBeNull();
  expect(pin.spritePalette).toEqual(b.entries[0].sprite.palette);
  expect(pin.spritePalette?.primaryPigment).toMatch(/^#[0-9a-f]{6}$/);
  expect(pin.photoUrl).toBeNull();
  for (const field of [
    "ownerUid",
    "interviewTranscript",
    "personal",
    "private/",
    "quiet afternoon",
    user.split(".")[0],
  ])
    expect(JSON.stringify(snap)).not.toContain(field);
  const live = await store.atomic((tx) => load(tx, id)),
    e = live.entries[0];
  expect(e.rawText).toBe(text);
  expect(e.interviewTranscript.at(-1)?.text).toBe(text);
  e.sharePhotoPublicly = true;
  e.media.push({
    id: "a",
    exifStripped: true,
    height: 1,
    width: 1,
    mimeType: "image/webp",
    r2Key: "private/x",
    uploadedAt: 1,
  });
  expect(project(live, e, "g", (k) => k)?.photoUrl).toBeNull();
  live.contribution.review.photoHeldBackByAdmin = false;
  expect(project(live, e, "g", (k) => k)?.photoUrl).toBe("photo");
  e.sprite.endorsedForPublic = false;
  expect(project(live, e, "g", (k) => k)).toBeNull();
  const exp = JSON.stringify(await api("me/export"));
  expect(exp).not.toContain(secret);
  expect(exp).not.toContain("recoveryTokenHash");
  await api("unpublish", { id, revision: live.contribution.revision });
  expect(await api("atlas/snapshot")).toEqual(before);
  await expect(read(pin.spriteUrl.slice(12))).rejects.toThrow();
  await api("me/account", undefined, user, "DELETE");
  await expect(api("me")).rejects.toThrow("404");
  await expect(api("recover", { token })).rejects.toThrow("401");
  await expect(read(e.sprite.r2Key!)).rejects.toThrow();
});
it("INV-8 live mode cannot silently fall back to a mock", async () => {
  const { isMock, paint } = await import("./gemini");
  vi.stubEnv("GEMINI_MODE", "live");
  vi.stubEnv("GEMINI_API_KEY", "");
  expect(isMock()).toBe(false);
  await expect(paint(["garden"], true)).rejects.toThrow("configured");
  vi.stubEnv("GEMINI_MODE", "mock");
});
it("consumes one personal invite exactly once under contention", async () => {
  const cfg = await store.atomic(config);
  const ticket = await api("admin/invites", {});
  await store.atomic(async (tx) => tx.put("config", "runtime", { ...cfg, launchMode: "invite_only" }));
  try {
    const start = { age: true, lang: "fr", source: "invite", code: ticket.code };
    const results = await Promise.allSettled([
      api("session", start, demoToken()),
      api("session", start, demoToken()),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await store.atomic((tx) => tx.get("invites", ticket.code)))?.usesCount).toBe(1);
  } finally {
    await store.atomic(async (tx) => tx.put("config", "runtime", cfg));
  }
});
it("publishes only the approved photo and latest sprite, then cascades deletion", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "ja", code: "", source: "direct" }, token);
  const photo = await sharp({ create: { width: 50, height: 20, channels: 3, background: "blue" } })
    .jpeg()
    .toBuffer();
  const upload = await GET(
    new Request("http://" + "localhost/api/media/upload", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "x-forwarded-for": token.split(".")[0] },
      body: new Uint8Array(photo),
    }),
  );
  expect(upload.status).toBe(200);
  const { id: photoId } = await upload.json();
  const data = {
    lang: "ja",
    items: [
      { slot: "ideal", text: "海辺で暮らす", where: "", when: "" },
      { slot: "memory0", text: "", photo: photoId, where: "Japan", when: "the 90s" },
    ],
  };
  let b: Bundle = await api("draft", data, token);
  const id = b.contribution.id;
  for (const kind of ["card", "sheet"])
    b = await api("paint", { id, revision: b.contribution.revision, kind, idempotencyKey: kind }, token);
  const sharing = {
    id,
    revision: b.contribution.revision,
    public: true,
    rights: true,
    name: "",
    sprites: [b.entries[1].id],
    photos: [b.entries[1].id],
    cardOK: true,
    includeCard: true,
  };
  b = await api(
    "paint",
    { id, revision: b.contribution.revision, kind: "sheet", idempotencyKey: "new" },
    token,
    "POST",
    "temporary",
  );
  await expect(api("submit", sharing, token)).rejects.toThrow("409");
  b = await api("submit", { ...sharing, revision: b.contribution.revision }, token);
  const review = "admin/review/" + id;
  await api(review, { action: "screen", revision: b.contribution.revision, holdPhoto: false });
  const fresh = await store.atomic((tx) => load(tx, id));
  await api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: false });
  const pins: PublicAtlasPin[] = await api("atlas/snapshot");
  const pin = pins.find((p) => p.id === b.entries[1].publicId)!;
  expect(pin.originalText).toBeNull();
  expect(pin.cardImageUrl).toBeTruthy();
  expect(pin.cardPalette?.primaryPigment).toMatch(/^#[0-9a-f]{6}$/);
  expect(pin.spritePalette?.primaryPigment).toMatch(/^#[0-9a-f]{6}$/);
  expect(pin.photoUrl).toBeTruthy();
  const published = pin.photoUrl!.replace("/api/assets/", "");
  expect(await read(published)).toEqual(await read(b.entries[1].media[0].r2Key));
  const later: Bundle = await api(
    "me/memories",
    { lang: "ja", items: [{ slot: "memory0", text: "雨", when: "", where: "" }] },
    token,
  );
  expect(later.entries[0].visibility).toBe("private");
  const more = {
    id: later.contribution.id,
    revision: later.contribution.revision,
    kind: "sheet",
    idempotencyKey: "additional",
  };
  await expect(api("paint", more, token)).rejects.toThrow("Use your own Gemini key");
  const painted: Bundle = await api("paint", more, token, "POST", "temporary");
  expect(painted.sheet?.grid).toBe("1x1");
  const sprite = painted.entries[0].sprite.r2Key!;
  const { width, height } = await sharp(await read(sprite)).metadata();
  expect(width).toBe(height);
  const repainted: Bundle = await api(
    "paint",
    { ...more, revision: painted.contribution.revision, idempotencyKey: "standalone-repaint" },
    token,
    "POST",
    "temporary",
  );
  expect(repainted.entries[0].sprite.r2Key).not.toBe(sprite);
  expect(repainted.entries[0].sprite.endorsedForPublic).toBe(false);
  expect((await api("me", undefined, token)).bundles[0].contribution.id).toBe(later.contribution.id);
  await api("me/account", undefined, token, "DELETE");
  await expect(read(published)).rejects.toThrow();
  expect((await api("atlas/snapshot")).some((p: PublicAtlasPin) => p.id === pin.id)).toBe(false);
});

it("isolates abandoned, removed and concurrent follow-ups while keeping the active answer", async () => {
  const token = demoToken();
  const session = { age: true, lang: "en", source: "direct", code: "" };
  await api("session", session, token);
  const ask = async (text: string) => {
    const attemptId = crypto.randomUUID();
    await api("interview/turn", { slot: "memory0", attemptId, text, lang: "en" }, token);
    return attemptId;
  };
  const old = await ask("Abandoned in another tab");
  await api("session", session, token);
  const removed = await ask("Removed from the draft");
  await api("interview/turn", { slot: "memory0", attemptId: removed }, token, "DELETE");
  const active = await ask("This is mine");
  const draft = (attemptId?: string) =>
    api(
      "draft",
      {
        lang: "en",
        items: [
          { slot: "ideal", text: "Living by the sea", when: "", where: "" },
          { slot: "memory0", attemptId, text: "Beach", when: "", where: "" },
        ],
      },
      token,
    );
  const replacement: Bundle = await draft();
  expect(replacement.entries[1].rawText).toBe("Beach");
  const bundle: Bundle = await draft(active);
  expect(bundle.entries[1].rawText).toBe("This is mine\n\nBeach");
  expect(JSON.stringify(bundle)).not.toMatch(/Abandoned|Removed/);
  expect(JSON.stringify(await api("me/export", undefined, token))).not.toContain(
    "Removed from the draft",
  );
  await expect(draft(removed)).rejects.toThrow("409");
  expect((await draft(old)).entries[1].rawText).toBe("Abandoned in another tab\n\nBeach");
});

it("keeps guest access open for unusable invites and aggregates valid codes by inviter", async () => {
  const owner = demoToken();
  const issue = async () => (await api("admin/invites", {}, owner)).code;
  const used = await issue(),
    valid = await issue(),
    revoked = await issue();
  await store.atomic(async (tx) => {
    const t = await tx.get("invites", revoked);
    tx.put("invites", revoked, { ...t!, revoked: true });
  });
  async function visit(code: string) {
    const guest = demoToken();
    await api("session", { age: true, lang: "en", source: "invite", code }, guest);
    return (await api("me", undefined, guest)).user;
  }
  for (const code of [used, valid])
    expect(await visit(code)).toMatchObject({ invitedByUid: owner.split(".")[0], invitedByCode: code });
  for (const code of [used, revoked, "unknown", "invalid/code", "x".repeat(101)])
    expect(await visit(code)).toMatchObject({
      invitedByUid: null,
      invitedByCode: null,
      referrerSource: "direct",
    });
  const stats = await api("admin/telemetry", undefined, owner);
  const { sign } = await import("./auth");
  expect(
    stats.days.find((d: { day: string }) => d.day === stats.day).counts[
      "inviter:" + sign("inviter:" + owner.split(".")[0]).slice(0, 12)
    ],
  ).toBe(2);
  expect(JSON.stringify(stats)).not.toContain(owner.split(".")[0]);
});

it("bounds moderation queries, rebuilds outside transactions and removes just the consumed invitation", async () => {
  const owner = demoToken(),
    guest = demoToken();
  const issue = async () => (await api("admin/invites", {}, owner)).code;
  const code = await issue(),
    otherCode = await issue();
  await api("session", { age: true, lang: "en", source: "invite", code }, guest);
  const before = await store.get("invites", otherCode);
  expect((await store.get("invites", code))?.usedByUids).toEqual([guest.split(".")[0]]);
  const direct = vi.spyOn(store, "list");
  const transaction = store.atomic.bind(store);
  const inTransaction: string[] = [];
  const atomic = vi.spyOn(store, "atomic").mockImplementation((fn) =>
    transaction(async (tx) => {
      const list = tx.list;
      tx.list = (table, field, value) => {
        if (!field) inTransaction.push(table);
        return list(table, field, value);
      };
      return fn(tx);
    }),
  );
  try {
    await api("admin/queue", undefined, owner);
    expect(direct).toHaveBeenCalledWith("contributions", "phase", "pending_screening");
    expect(direct).toHaveBeenCalledWith("contributions", "phase", "pending_review");
    expect(direct).not.toHaveBeenCalledWith("contributions");
    await api("me/account", undefined, guest, "DELETE");
    expect(direct).toHaveBeenCalledWith("public_entries");
    expect(inTransaction).toEqual([]);
    expect((await store.get("invites", code))?.usedByUids).toEqual([]);
    expect(await store.get("invites", otherCode)).toEqual(before);
  } finally {
    atomic.mockRestore();
    direct.mockRestore();
  }
});

it("preserves the free reservation after a timeout but supports a private save and explicit BYOK recovery", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", source: "direct", code: "" }, token);
  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "A garden", where: "", when: "" },
        { slot: "memory0", text: "Daffodils", where: "", when: "" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  const gemini = await import("./gemini");
  const paint = vi.spyOn(gemini, "paint").mockRejectedValueOnce(new Error("Timeout"));
  const input = { id, kind: "card", idempotencyKey: "first", revision: b.contribution.revision };
  try {
    const { today } = await import("./telemetry");
    const errors = async () => (await store.get("telemetry_daily", today()))?.counts["error:paint"] ?? 0;
    const before = await errors();
    await expect(api("paint", input, token)).rejects.toThrow("outcome unknown");
    expect(await errors()).toBe(before + 1);
    b = await api("paint", input, token);
    expect(b.card?.status).toBe("outcome_unknown");
    expect(paint).toHaveBeenCalledTimes(1);
  } finally {
    paint.mockRestore();
  }
  const sharing = {
    id,
    revision: b.contribution.revision,
    rights: true,
    name: "",
    sprites: [b.entries[0].id],
    photos: [],
    cardOK: false,
    includeCard: false,
  };
  await expect(api("submit", { ...sharing, public: true }, token)).rejects.toThrow("409");
  b = await api("submit", { ...sharing, public: false }, token);
  expect(b.contribution.phase).toBe("private_saved");
  const retry = { ...input, revision: b.contribution.revision, idempotencyKey: "next" };
  await expect(api("paint", retry, token)).rejects.toThrow("Use your own Gemini key");
  b = await api("paint", retry, token, "POST", "temporary");
  expect(b.card?.status).toBe("ready");
  expect(b.card?.versions[0].fundingSource).toBe("byok");
  expect((await api("me", undefined, token)).user.stats.cardsGeneratedCount).toBe(1);
});

it("keeps emergency stops independent of stale forms, budgets, BYOK and withdrawals", async () => {
  const owner = demoToken(), guest = demoToken();
  const pause = (control: string, paused: boolean) =>
    api("admin/pause", { control, paused }, owner);
  const stats = () => api("admin/telemetry", undefined, owner);
  const baseline = await stats();
  const session = { age: true, lang: "en", source: "direct", code: "" };
  await expect(api("admin/pause", { control: "launchMode", paused: true }, owner)).rejects.toThrow("400");
  await expect(api("admin/telemetry", undefined, "invalid")).rejects.toThrow("401");
  try {
    await pause("contributionsPaused", true);
    await pause("generationPaused", true);
    const saved = await api("admin/config", baseline.config, owner);
    expect(saved).toMatchObject({ contributionsPaused: true, generationPaused: true });
    await expect(api("session", session, guest)).rejects.toThrow("Contributions are paused");
    await pause("contributionsPaused", false);
    await api("session", session, guest);
    const draft = {
      lang: "en",
      items: [
        { slot: "ideal", text: "Forest canopy", where: "", when: "" },
        { slot: "memory0", text: "Bluebells", where: "", when: "" },
      ],
    };
    await expect(api("draft", draft, guest)).rejects.toThrow("Generation is paused");
    expect((await stats()).usage).toEqual(baseline.usage);
    await pause("generationPaused", false);
    let b: Bundle = await api("draft", draft, guest);
    const id = b.contribution.id;
    const paint = (kind: string, key = "") => api("paint", {
      id, kind, revision: b.contribution.revision, idempotencyKey: kind,
    }, guest, "POST", key);
    await pause("generationPaused", true);
    await expect(paint("sheet", "transient")).rejects.toThrow("Generation is paused");
    await pause("generationPaused", false);
    b = await paint("card");
    b = await paint("sheet", "transient");
    const sharing = {
      id, revision: b.contribution.revision, public: true, rights: true, name: "",
      sprites: [b.entries[0].id], photos: [], cardOK: false, includeCard: false,
    };
    await pause("contributionsPaused", true);
    await expect(api("visibility", sharing, guest)).rejects.toThrow("Contributions are paused");
    await pause("contributionsPaused", false);
    b = await api("submit", sharing, guest);
    const review = (action: string, revision = b.contribution.revision) =>
      api("admin/review/" + id, { action, revision, holdPhoto: false }, owner);
    await pause("generationPaused", true);
    await expect(review("screen")).rejects.toThrow("Generation is paused");
    expect((await stats()).queue.pending_screening).toBe(baseline.queue.pending_screening + 1);
    await pause("generationPaused", false);
    await review("screen");
    await pause("publishingPaused", true);
    const fresh = await load(store, id);
    await expect(review("approved", fresh.contribution.revision)).rejects.toThrow("Publishing is paused");
    const result = await stats();
    expect(result.queue.pending_review).toBe(baseline.queue.pending_review + 1);
    expect(result.webhookReady).toBe(false);
    expect(JSON.stringify(result)).not.toContain("transient");
    const day = result.days.find((d: { day: string }) => d.day === result.day);
    expect(day.updatedAt).toBeLessThanOrEqual(result.fetchedAt);
    expect(day.counts["byok:sheet"]).toBeGreaterThan(0);
    await pause("publishingPaused", false);
    await review("approved", fresh.contribution.revision);
    await pause("publishingPaused", true);
    const live = await load(store, id);
    await api("unpublish", { id, revision: live.contribution.revision }, guest);
    expect(await store.get("public_entries", live.entries[0].publicId)).toBeNull();
  } finally {
    await store.atomic(async (tx) => tx.put("config", "runtime", baseline.config));
  }
});

it("manages personal threads, handleWithCare, private edits, and additive embeddings without leaking", async () => {
  const token = demoToken(),
    stranger = demoToken();
  const uid = token.split(".")[0];
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, stranger);

  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Warm morning tea on the porch.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Rain on cedar eaves.", where: "Osaka, Japan", when: "2018年夏" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  const idealId = b.entries[0].id;
  const memoryId = b.entries[1].id;

  // Private standalone memory can edit words, coarse place, multilingual time, and personal metadata
  const later: Bundle = await api(
    "me/memories",
    { lang: "en", items: [{ slot: "memory0", text: "First draft note", where: "", when: "" }] },
    token,
  );
  const privateEntryId = later.entries[0].id;
  const updatedPrivate = await api(
    "me/entry",
    {
      entryId: privateEntryId,
      rawText: "Updated cedar rain note",
      where: "Oaxaca, Mexico",
      when: "les années 90",
      userThreads: ["  Mornings  ", "mornings", "Craft"],
      handleWithCare: true,
    },
    token,
    "PATCH",
  );
  expect(updatedPrivate.entry.rawText).toBe("Updated cedar rain note");
  expect(updatedPrivate.entry.place).toMatchObject({
    publicLabel: "Oaxaca, Mexico",
    countryCode: "MX",
    precision: "city",
  });
  expect(updatedPrivate.entry.time).toMatchObject({
    originalText: "les années 90",
    startYear: 1990,
    endYear: 1999,
    precision: "decade",
  });
  expect(updatedPrivate.entry.personal).toEqual({
    userThreads: ["Mornings", "Craft"],
    handleWithCare: true,
  });
  // INV-4: original interview transcript stays untouched
  expect(updatedPrivate.entry.interviewTranscript.at(-1)?.text).toBe("First draft note");

  // Bare street address without a city/region is honestly treated as unplaced (never storing street coords)
  const unmappedPlace = await api(
    "me/entry",
    { entryId: privateEntryId, where: "123 Main St" },
    token,
    "PATCH",
  );
  expect(unmappedPlace.entry.place).toBeNull();

  // Rejects stranger edits, overlong places, empty text without media, and overlong/excess threads
  await expect(
    api("me/entry", { entryId: privateEntryId, handleWithCare: false }, stranger, "PATCH"),
  ).rejects.toThrow("404");
  await expect(
    api("me/entry", { entryId: privateEntryId, where: "x".repeat(101) }, token, "PATCH"),
  ).rejects.toThrow("400");
  await expect(
    api("me/entry", { entryId: privateEntryId, rawText: "   " }, token, "PATCH"),
  ).rejects.toThrow("400");
  await expect(
    api(
      "me/entry",
      { entryId: privateEntryId, userThreads: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] },
      token,
      "PATCH",
    ),
  ).rejects.toThrow("400");
  await expect(
    api("me/entry", { entryId: privateEntryId, userThreads: ["x".repeat(33)] }, token, "PATCH"),
  ).rejects.toThrow("400");

  // Paint, submit, screen (creating additive embeddings), and approve the bundle
  for (const kind of ["card", "sheet"])
    b = await api("paint", { id, revision: b.contribution.revision, kind, idempotencyKey: kind }, token);
  b = await api(
    "submit",
    {
      id,
      revision: b.contribution.revision,
      public: true,
      rights: true,
      name: "",
      sprites: [idealId, memoryId],
      photos: [],
      cardOK: true,
      includeCard: false,
    },
    token,
  );
  // Content edits blocked while pending_screening
  await expect(
    api("me/entry", { entryId: idealId, rawText: "Tampered" }, token, "PATCH"),
  ).rejects.toThrow("409");

  const review = "admin/review/" + id;
  await api(review, { action: "screen", revision: b.contribution.revision, holdPhoto: false });

  // Verify additive embedding docs created in interpretations collection
  const interps = await store.list("interpretations", "ownerUid", uid);
  expect(interps).toHaveLength(2);
  expect(interps.find((x) => x.entryId === idealId)).toMatchObject({
    ownerUid: uid,
    entryId: idealId,
    model: "gemini-embedding-2",
    version: "embedding-v1",
    vector: ["Warm morning tea on the porch.".length],
  });

  // Approve and verify personal metadata works on approved/public entries without leaking
  const fresh = await store.atomic((tx) => load(tx, id));
  await api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: false });
  await expect(
    api("me/entry", { entryId: idealId, rawText: "Edited after publish" }, token, "PATCH"),
  ).rejects.toThrow("409");
  await expect(
    api("me/entry", { entryId: idealId, where: "Tokyo, Japan" }, token, "PATCH"),
  ).rejects.toThrow("409");

  const patchedPublic = await api(
    "me/entry",
    { entryId: idealId, userThreads: ["quiet-ritual"], handleWithCare: true },
    token,
    "PATCH",
  );
  expect(patchedPublic.entry.personal).toEqual({
    userThreads: ["quiet-ritual"],
    handleWithCare: true,
  });

  const pubDoc = await store.get("public_entries", b.entries[0].publicId);
  expect(pubDoc).toBeTruthy();
  const snap: PublicAtlasPin[] = await api("atlas/snapshot");
  for (const leak of ["quiet-ritual", "handleWithCare", "userThreads", "personal", "embedding-v1"]) {
    expect(JSON.stringify(pubDoc)).not.toContain(leak);
    expect(JSON.stringify(snap)).not.toContain(leak);
  }

  // Verify an embed() failure never blocks screening
  const gemini = await import("./gemini");
  const embedSpy = vi.spyOn(gemini, "embed").mockRejectedValueOnce(new Error("Embedding down"));
  try {
    const b2: Bundle = await api(
      "draft",
      {
        lang: "en",
        items: [
          { slot: "ideal", text: "Evening walk.", where: "", when: "" },
          { slot: "memory0", text: "Fireflies.", where: "", when: "" },
        ],
      },
      stranger,
    );
    let s2 = b2;
    for (const kind of ["card", "sheet"])
      s2 = await api(
        "paint",
        { id: s2.contribution.id, revision: s2.contribution.revision, kind, idempotencyKey: kind },
        stranger,
      );
    s2 = await api(
      "submit",
      {
        id: s2.contribution.id,
        revision: s2.contribution.revision,
        public: true,
        rights: true,
        name: "",
        sprites: [s2.entries[0].id],
        photos: [],
        cardOK: false,
        includeCard: false,
      },
      stranger,
    );
    await api("admin/review/" + s2.contribution.id, {
      action: "screen",
      revision: s2.contribution.revision,
      holdPhoto: false,
    });
    const loaded2 = await store.atomic((tx) => load(tx, s2.contribution.id));
    expect(loaded2.contribution.phase).toBe("pending_review");
  } finally {
    embedSpy.mockRestore();
  }

  // Full cascade delete purges interpretations too
  await api("me/account", undefined, token, "DELETE");
  expect(await store.list("interpretations", "ownerUid", uid)).toEqual([]);
});

it("advances contribution revision on private entry content edits so stale submit is rejected", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Tea in a quiet courtyard.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Lantern light after rain.", where: "Osaka, Japan", when: "2019" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  for (const kind of ["card", "sheet"])
    b = await api("paint", { id, revision: b.contribution.revision, kind, idempotencyKey: kind }, token);

  const staleRevision = b.contribution.revision;
  await api(
    "me/entry",
    { entryId: b.entries[0].id, rawText: "Tea in a quiet cedar courtyard." },
    token,
    "PATCH",
  );

  const submitPayload = {
    id,
    revision: staleRevision,
    public: true,
    rights: true,
    name: "",
    sprites: [b.entries[0].id],
    photos: [],
    cardOK: false,
    includeCard: false,
  };
  await expect(api("submit", submitPayload, token)).rejects.toThrow("409");

  const fresh = await store.atomic((tx) => load(tx, id));
  expect(fresh.contribution.revision).not.toBe(staleRevision);
  const submitted = await api("submit", { ...submitPayload, revision: fresh.contribution.revision }, token);
  expect(submitted.contribution.phase).toBe("pending_screening");
  expect(submitted.entries[0].rawText).toBe("Tea in a quiet cedar courtyard.");
});

it("reconciles stale public R2 photo objects when retrying approval with holdPhoto after a publish failure", async () => {
  await api("atlas/snapshot");
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const photo = await sharp({ create: { width: 48, height: 32, channels: 3, background: "teal" } })
    .jpeg()
    .toBuffer();
  const upload = await GET(
    new Request("http://" + "localhost/api/media/upload", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "x-forwarded-for": token.split(".")[0] },
      body: new Uint8Array(photo),
    }),
  );
  expect(upload.status).toBe(200);
  const { id: photoId } = await upload.json();

  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Sunlight on bookshelves.", where: "", when: "" },
        { slot: "memory0", text: "Harbour ferry at dusk.", photo: photoId, where: "Vancouver, Canada", when: "2020" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  for (const kind of ["card", "sheet"])
    b = await api("paint", { id, revision: b.contribution.revision, kind, idempotencyKey: kind }, token);

  b = await api(
    "submit",
    {
      id,
      revision: b.contribution.revision,
      public: true,
      rights: true,
      name: "",
      sprites: [b.entries[1].id],
      photos: [b.entries[1].id],
      cardOK: false,
      includeCard: false,
    },
    token,
  );

  const review = "admin/review/" + id;
  await api(review, { action: "screen", revision: b.contribution.revision, holdPhoto: false });
  const fresh = await store.atomic((tx) => load(tx, id));
  const publicId = b.entries[1].publicId;

  const media = await import("./media");
  const publishSpy = vi.spyOn(media, "publish").mockRejectedValueOnce(new Error("Snapshot write failed"));
  try {
    await expect(
      api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: false }),
    ).rejects.toThrow("500");
  } finally {
    publishSpy.mockRestore();
  }

  // First attempt wrote the public photo before rebuild failed.
  expect(await read("public/" + publicId + "/photo.webp")).toBeInstanceOf(Buffer);

  // Retry approval with holdPhoto: true and verify stale public photo object is removed.
  await api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: true });
  await expect(read("public/" + publicId + "/photo.webp")).rejects.toThrow();
  expect(await read("public/" + publicId + "/sprite.webp")).toBeInstanceOf(Buffer);

  const pins: PublicAtlasPin[] = await api("atlas/snapshot");
  const pin = pins.find((p) => p.id === publicId)!;
  expect(pin).toBeTruthy();
  expect(pin.photoUrl).toBeNull();
});

it("keeps blank sprite cells out of public eligibility while preserving valid sibling sprites", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Warm bread on a wooden table.", where: "", when: "" },
        { slot: "memory0", text: "Blank snowfield.", where: "", when: "" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  b = await api("paint", { id, revision: b.contribution.revision, kind: "card", idempotencyKey: "card" }, token);

  // 2x1 sprite sheet: left cell painted, right cell completely blank white.
  const partialSheet = await sharp(
    Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">
        <rect width="320" height="160" fill="#ffffff"/>
        <circle cx="80" cy="80" r="38" fill="#1d6f6e"/>
      </svg>
    `),
  )
    .png()
    .toBuffer();

  const gemini = await import("./gemini");
  const paintSpy = vi.spyOn(gemini, "paint").mockResolvedValueOnce(partialSheet);
  try {
    b = await api(
      "paint",
      { id, revision: b.contribution.revision, kind: "sheet", idempotencyKey: "sheet" },
      token,
    );
  } finally {
    paintSpy.mockRestore();
  }

  expect(b.entries[0].sprite.r2Key).toBeTruthy();
  expect(b.entries[0].sprite.palette?.primaryPigment).toMatch(/^#[0-9a-f]{6}$/);
  expect(b.entries[1].sprite.r2Key).toBeNull();
  expect(b.sheet?.cells[1].slicedR2Key).toBeNull();
  expect(b.entries[1].sprite.palette).toBeNull();
  expect(b.entries[1].sprite.endorsedForPublic).toBe(false);

  // Cannot submit publicly endorsing only the blank cell.
  await expect(
    api(
      "submit",
      {
        id,
        revision: b.contribution.revision,
        public: true,
        rights: true,
        name: "",
        sprites: [b.entries[1].id],
        photos: [],
        cardOK: false,
        includeCard: false,
      },
      token,
    ),
  ).rejects.toThrow("400");

  // Submitting both endorses only the valid sibling sprite; the blank cell stays private.
  const submitted = await api(
    "submit",
    {
      id,
      revision: b.contribution.revision,
      public: true,
      rights: true,
      name: "",
      sprites: [b.entries[0].id, b.entries[1].id],
      photos: [],
      cardOK: false,
      includeCard: false,
    },
    token,
  );
  expect(submitted.entries[0].sprite.endorsedForPublic).toBe(true);
  expect(submitted.entries[0].visibility).toBe("public");
  expect(submitted.entries[1].sprite.endorsedForPublic).toBe(false);
  expect(submitted.entries[1].visibility).toBe("private");
});

it("resolves freeform places in one batched call, preserves places in edit(), and supports PATCH /api/me/entry", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const gemini = await import("./gemini");
  const resolveSpy = vi.spyOn(gemini, "resolvePlaces");

  try {
    // create() batches all non-gazetteer places into ONE resolvePlaces call and skips exact gazetteer entries
    let b: Bundle = await api(
      "draft",
      {
        lang: "en",
        items: [
          { slot: "ideal", text: "Morning mist over hills.", where: "Barnet, North London", when: "" },
          { slot: "memory0", text: "Rowboat at dusk.", where: "a lake in Vermont", when: "2019" },
          { slot: "memory1", text: "Cedar tea house.", where: "Kyoto, Japan", when: "2020" },
          { slot: "memory2", text: "Floating lantern.", where: "in my dreams", when: "" },
          { slot: "wish_2027", text: "Hot springs in winter.", where: "箱根", when: "" },
        ],
      },
      token,
    );

    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy).toHaveBeenCalledWith([
      "Barnet, North London",
      "a lake in Vermont",
      "in my dreams",
      "箱根",
    ]);

    expect(b.entries[0].place).toEqual({
      originalText: "Barnet, North London",
      publicLabel: "North London, UK",
      countryCode: "GB",
      lat: 51.7,
      lng: -0.2,
      precision: "city",
      precisionKm: 25,
      relation: "imagined_here",
    });
    expect(b.entries[1].place).toEqual({
      originalText: "a lake in Vermont",
      publicLabel: "Vermont, USA",
      countryCode: "US",
      lat: 44.6,
      lng: -72.6,
      precision: "region",
      precisionKm: 160,
      relation: "happened_here",
    });
    expect(b.entries[2].place).toMatchObject({
      publicLabel: "Kyoto, Japan",
      countryCode: "JP",
      precision: "city",
    });
    expect(b.entries[3].place).toBeNull();
    expect(b.entries[4].place).toEqual({
      originalText: "箱根",
      publicLabel: "Hakone, Japan",
      countryCode: "JP",
      lat: 35.2,
      lng: 139.1,
      precision: "city",
      precisionKm: 25,
      relation: "wished_here",
    });

    // edit() preserves existing resolved places (by publicLabel or originalText) at $0 cost
    resolveSpy.mockClear();
    b = await api(
      "draft",
      {
        id: b.contribution.id,
        revision: b.contribution.revision,
        scene: b.card?.currentScenePrompt,
        entries: b.entries.map((e, i) => ({
          text: i === 0 ? "Morning mist over quiet hills." : (e.rawText ?? ""),
          where: i === 1 ? (e.place?.originalText ?? "") : (e.place?.publicLabel ?? ""),
          when: e.time?.originalText ?? "",
          sprite: e.sprite.currentPrompt ?? "A charm",
          language: e.originalLanguage,
        })),
      },
      token,
      "PATCH",
    );
    expect(resolveSpy).not.toHaveBeenCalled();
    expect(b.entries[0].place?.publicLabel).toBe("North London, UK");
    expect(b.entries[1].place?.publicLabel).toBe("Vermont, USA");

    // edit() resolves newly changed freeform places outside store.atomic
    b = await api(
      "draft",
      {
        id: b.contribution.id,
        revision: b.contribution.revision,
        scene: b.card?.currentScenePrompt,
        entries: b.entries.map((e, i) => ({
          text: e.rawText ?? "",
          where: i === 0 ? "my nan's house in Devon" : (e.place?.publicLabel ?? ""),
          when: e.time?.originalText ?? "",
          sprite: e.sprite.currentPrompt ?? "A charm",
          language: e.originalLanguage,
        })),
      },
      token,
      "PATCH",
    );
    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy).toHaveBeenCalledWith(["my nan's house in Devon"]);
    expect(b.entries[0].place).toEqual({
      originalText: "my nan's house in Devon",
      publicLabel: "Devon, UK",
      countryCode: "GB",
      lat: 50.7,
      lng: -3.5,
      precision: "region",
      precisionKm: 120,
      relation: "imagined_here",
    });

    // PATCH /api/me/entry resolves freeform places and bumps contribution revision
    resolveSpy.mockClear();
    const prevRevision = b.contribution.revision;
    const patched = await api(
      "me/entry",
      { entryId: b.entries[3].id, where: "Bath, UK" },
      token,
      "PATCH",
    );
    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy).toHaveBeenCalledWith(["Bath, UK"]);
    expect(patched.entry.place).toEqual({
      originalText: "Bath, UK",
      publicLabel: "Bath, UK",
      countryCode: "GB",
      lat: 51.4,
      lng: -2.4,
      precision: "city",
      precisionKm: 25,
      relation: "happened_here",
    });
    const refreshed = await store.atomic((tx) => load(tx, b.contribution.id));
    expect(refreshed.contribution.revision).not.toBe(prevRevision);

    // Graceful fallback when Gemini resolvePlaces fails: close gazetteer match resolves, unknown becomes null
    resolveSpy.mockRejectedValueOnce(new Error("Gemini timeout"));
    const fallbackBundle: Bundle = await api(
      "draft",
      {
        lang: "en",
        items: [
          { slot: "ideal", text: "Warm street corner.", where: "sao paulo", when: "" },
          { slot: "memory0", text: "Quiet stone cottage.", where: "my nan's house in Devon", when: "" },
        ],
      },
      token,
    );
    expect(fallbackBundle.entries[0].place?.publicLabel).toBe("São Paulo, Brazil");
    expect(fallbackBundle.entries[1].place).toBeNull();
  } finally {
    resolveSpy.mockRestore();
  }
});

it("rejects a stale concurrent PATCH me/entry place edit instead of overwriting Nowhere specific", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Quiet hillside porch.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Evening cicadas.", where: "Osaka, Japan", when: "2019" },
      ],
    },
    token,
  );
  const entryId = b.entries[0].id;

  const gemini = await import("./gemini");
  let releasePlace!: (value: Awaited<ReturnType<typeof gemini.resolvePlaces>>) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const resolveSpy = vi.spyOn(gemini, "resolvePlaces").mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        releasePlace = resolve;
        markStarted();
      }),
  );

  try {
    const slowPlaceEdit = api("me/entry", { entryId, where: "Bath, UK" }, token, "PATCH");
    await started;

    const clearToNowhere = await api("me/entry", { entryId, where: "" }, token, "PATCH");
    expect(clearToNowhere.entry.place).toBeNull();

    releasePlace([
      {
        publicLabel: "Bath, UK",
        countryCode: "GB",
        lat: 51.381,
        lng: -2.359,
        precision: "city",
        precisionKm: 25,
      },
    ]);

    await expect(slowPlaceEdit).rejects.toThrow(
      "409 This entry changed while saving. Please try again.",
    );
    expect((await store.get("entries", entryId))?.place).toBeNull();
  } finally {
    resolveSpy.mockRestore();
  }
});

it("rejects create() with 409 if a captured interview turn is discarded mid-request", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const attemptId = crypto.randomUUID();
  await api(
    "interview/turn",
    { slot: "memory0", attemptId, text: "Draft answer to be discarded", lang: "en" },
    token,
  );

  const gemini = await import("./gemini");
  let releasePlace!: (value: Awaited<ReturnType<typeof gemini.resolvePlaces>>) => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const resolveSpy = vi.spyOn(gemini, "resolvePlaces").mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        releasePlace = resolve;
        markStarted();
      }),
  );

  try {
    const pendingDraft = api(
      "draft",
      {
        lang: "en",
        items: [
          { slot: "ideal", text: "Sunlit studio.", where: "Bath, UK", when: "" },
          { slot: "memory0", attemptId, text: "", where: "", when: "" },
        ],
      },
      token,
    );
    await started;

    await api("interview/turn", { slot: "memory0", attemptId }, token, "DELETE");

    releasePlace([
      {
        publicLabel: "Bath, UK",
        countryCode: "GB",
        lat: 51.381,
        lng: -2.359,
        precision: "city",
        precisionKm: 25,
      },
    ]);

    await expect(pendingDraft).rejects.toThrow(
      "409 This answer is no longer available. Start a new answer.",
    );
    const me = await api("me", undefined, token);
    expect(me.bundles).toHaveLength(0);
    expect(me.user.stats.entriesCount).toBe(0);
  } finally {
    resolveSpy.mockRestore();
  }
});

it("invokes Turnstile challenge on PATCH draft, PATCH me/entry, and POST me/memories", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Warm cedar desk.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Autumn river walk.", where: "", when: "2021" },
      ],
    },
    token,
  );

  const auth = await import("./auth");
  const challengeSpy = vi.spyOn(auth, "challenge");
  try {
    await api(
      "draft",
      {
        id: b.contribution.id,
        revision: b.contribution.revision,
        scene: b.card?.currentScenePrompt,
        entries: b.entries.map((e) => ({
          text: e.rawText ?? "",
          where: e.place?.publicLabel ?? "",
          when: e.time?.originalText ?? "",
          sprite: e.sprite.currentPrompt ?? "A charm",
          language: e.originalLanguage,
        })),
      },
      token,
      "PATCH",
    );
    expect(challengeSpy).toHaveBeenCalledTimes(1);

    await api(
      "me/entry",
      { entryId: b.entries[1].id, where: "Bath, UK" },
      token,
      "PATCH",
    );
    expect(challengeSpy).toHaveBeenCalledTimes(2);

    await api(
      "me/memories",
      {
        lang: "en",
        items: [{ slot: "memory0", text: "Winter rain", where: "Bath, UK", when: "" }],
      },
      token,
    );
    expect(challengeSpy).toHaveBeenCalledTimes(3);
  } finally {
    challengeSpy.mockRestore();
  }
});

it("includes keepsake card URL in admin queue and publishes cardImageUrl and cardThumbUrl when endorsed", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  let b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Morning light over a wooden table.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Tea steam in winter.", where: "Kyoto, Japan", when: "2022" },
      ],
    },
    token,
  );
  const id = b.contribution.id;
  for (const kind of ["card", "sheet"]) {
    b = await api(
      "paint",
      { id, revision: b.contribution.revision, kind, idempotencyKey: `card-e2e-${kind}` },
      token,
    );
  }

  b = await api(
    "submit",
    {
      id,
      revision: b.contribution.revision,
      public: true,
      rights: true,
      name: "K.M.",
      sprites: [b.entries[0].id],
      photos: [],
      cardOK: true,
      includeCard: true,
    },
    token,
  );

  const pending = await api("admin/queue");
  const queued = pending.queue.find((item: { id: string; card: string | null }) => item.id === id);
  expect(queued).toBeTruthy();
  expect(queued.card).toBeTruthy();
  expect(typeof queued.card).toBe("string");

  const review = "admin/review/" + id;
  await api(review, { action: "screen", revision: b.contribution.revision, holdPhoto: false });
  const fresh = await store.atomic((tx) => load(tx, id));
  await api(review, { action: "approved", revision: fresh.contribution.revision, holdPhoto: false });

  const pins: PublicAtlasPin[] = await api("atlas/snapshot");
  const pin = pins.find((p) => p.id === b.entries[0].publicId);
  expect(pin).toBeTruthy();
  expect(pin!.cardImageUrl).toBeTruthy();
  expect(pin!.cardThumbUrl).toBeTruthy();
  expect(await read(pin!.cardImageUrl!.replace("/api/assets/", ""))).toBeInstanceOf(Buffer);
  expect(await read(pin!.cardThumbUrl!.replace("/api/assets/", ""))).toBeInstanceOf(Buffer);
});

it("rejects stale cross-tab PATCH me/entry when expectedUpdatedAt does not match", async () => {
  const token = demoToken();
  await api("session", { age: true, lang: "en", code: "", source: "direct" }, token);
  const b: Bundle = await api(
    "draft",
    {
      lang: "en",
      items: [
        { slot: "ideal", text: "Quiet sunlit garden.", where: "Kyoto, Japan", when: "" },
        { slot: "memory0", text: "Original memory text.", where: "Kyoto, Japan", when: "2020" },
      ],
    },
    token,
  );
  const mem = b.entries[1];
  const initialUpdatedAt = mem.updatedAt;

  // Tab A saves updated words first
  const updated = await api(
    "me/entry",
    {
      entryId: mem.id,
      expectedUpdatedAt: initialUpdatedAt,
      rawText: "Updated words from Tab A.",
      where: "Kyoto, Japan",
      when: "2020",
    },
    token,
    "PATCH",
  );
  expect(updated.entry.rawText).toBe("Updated words from Tab A.");
  expect(updated.entry.updatedAt).toBeGreaterThan(initialUpdatedAt);

  // Tab B still holds initialUpdatedAt and submits old words with a new date -> 409
  await expect(
    api(
      "me/entry",
      {
        entryId: mem.id,
        expectedUpdatedAt: initialUpdatedAt,
        rawText: "Original memory text.",
        where: "Kyoto, Japan",
        when: "2021",
      },
      token,
      "PATCH",
    ),
  ).rejects.toThrow("409");

  const stored = await store.atomic((tx) => tx.get("entries", mem.id));
  expect(stored?.rawText).toBe("Updated words from Tab A.");
  expect(stored?.time?.originalText).toBe("2020");
});
