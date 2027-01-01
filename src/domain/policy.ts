import type {
  Bundle,
  Entry,
  EntryKind,
  HonestTime,
  PaintState,
  Phase,
  PublicAtlasPin,
  SiteLocale,
  SpriteSheet,
} from "./model";
import { locales } from "./model";

const transitions: Record<Phase, Phase[]> = {
  draft: ["prompts_ready", "private_saved"],
  prompts_ready: ["art_painted", "private_saved"],
  art_painted: ["private_saved", "pending_screening"],
  private_saved: ["pending_screening"],
  pending_screening: ["pending_review", "unpublished"],
  pending_review: ["approved", "held", "rejected", "unpublished"],
  held: ["approved", "rejected", "unpublished"],
  approved: ["unpublished"],
  rejected: ["unpublished"],
  unpublished: ["pending_screening"],
  deleted: [],
};
const paints: Record<PaintState, PaintState[]> = {
  prompt_drafted: ["generating"],
  generating: ["failed", "outcome_unknown", "queued_budget", "ready"],
  queued_budget: ["generating"],
  failed: ["generating"],
  ready: ["generating"],
  outcome_unknown: ["generating"],
};
export function transition(from: Phase, to: Phase, actor: "owner" | "contributor" | "worker") {
  const allowed = to === "deleted" ? from !== "deleted" : transitions[from].includes(to);
  const role =
    to === "pending_review"
      ? "worker"
      : ["approved", "held", "rejected"].includes(to)
        ? "owner"
        : "contributor";
  if (!allowed || !(actor === role || (to === "unpublished" && actor === "owner")))
    throw new Error("Invalid transition");
  return to;
}
export function paintState(from: PaintState, to: PaintState, byok = false) {
  if (!paints[from].includes(to) || ((from === "ready" || from === "outcome_unknown") && !byok))
    throw new Error("Invalid paint transition");
  return to;
}
export function grid(n: number): SpriteSheet["grid"] {
  if (!Number.isInteger(n) || n < 1 || n > 6) throw new RangeError();
  return n === 1 ? "1x1" : n === 2 ? "2x1" : n <= 4 ? "2x2" : "3x2";
}
export function sheetRatio(n: number) {
  return ({ "1x1": "1:1", "2x1": "16:9", "2x2": "1:1", "3x2": "3:2" } as const)[grid(n)];
}
// Keep guest access through the entire final judging day in Pacific time.
export function googleGateAvailable(now = Date.now()) {
  return now >= Date.parse("2027-01-16T00:00:00-08:00");
}
export function slices(count: number, width: number, height: number) {
  const [cols, rows] = grid(count).split("x").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const x = i % cols,
      y = Math.floor(i / cols),
      left = Math.round((x * width) / cols),
      top = Math.round((y * height) / rows);
    return {
      left,
      top,
      width: Math.round(((x + 1) * width) / cols) - left,
      height: Math.round(((y + 1) * height) / rows) - top,
    };
  });
}
export function honestTime(originalText: string): HonestTime | null {
  const text = originalText.trim().toLowerCase();
  if (!text) return null;
  const base: HonestTime = {
    originalText,
    precision: "unknown",
    basis: "user_stated",
    startYear: null,
    endYear: null,
  };
  const decade = /^(?:the )?(\d{2}|\d{4})['’]?s$/.exec(text);
  if (decade) {
    const n = Number(decade[1]),
      startYear = decade[1].length === 4 ? n : n <= 20 ? 2000 + n : 1900 + n;
    if (startYear % 10 === 0) return { ...base, startYear, endYear: startYear + 9, precision: "decade" };
  }
  const parts = /^(?:(spring|summer|autumn|winter) )?(\d{4})(?:-(\d\d)(?:-(\d\d))?)?$/.exec(text);
  if (!parts) return base;
  const [, season, year, m, d] = parts;
  if (
    m &&
    (season ||
      +m < 1 ||
      +m > 12 ||
      (d && (+d < 1 || +d > new Date(Date.UTC(+year, +m, 0)).getUTCDate())))
  )
    return base;
  return {
    ...base,
    startYear: +year,
    endYear: +year,
    month: m ? +m : null,
    day: d ? +d : null,
    season: (season || null) as HonestTime["season"],
    precision: season ? "season" : d ? "day" : m ? "month" : "year",
  };
}
export const limits: Record<EntryKind, number> = { ideal: 2, memory: 1, wish_2027: 1 };
export function project(
  { contribution: c, card, sheet }: Bundle,
  e: Entry,
  group: string,
  url: (name: string) => string,
): PublicAtlasPin | null {
  if (
    c.phase !== "approved" ||
    c.review.status !== "approved" ||
    !c.review.decidedByUid ||
    c.sharing.visibility !== "public" ||
    !c.sharing.rightsConsentConfirmed ||
    e.visibility !== "public" ||
    e.ownerUid !== c.ownerUid ||
    !c.entryIds.includes(e.id) ||
    !e.sprite.r2Key ||
    e.sprite.endorsedForPublic !== true ||
    sheet?.status !== "ready" ||
    sheet.ownerUid !== c.ownerUid ||
    sheet.id !== e.sprite.spriteSheetId ||
    sheet.id !== c.spriteSheetId ||
    !sheet.cells.some((cell) => cell.entryId === e.id && cell.slicedR2Key === e.sprite.r2Key)
  )
    return null;
  const v =
    c.sharing.shareKeepsakeCard &&
    c.cardEndorsed === true &&
    card?.status === "ready" &&
    card.id === c.cardId &&
    card.ownerUid === c.ownerUid &&
    card.selectedVersionIndex !== null
      ? card.versions[card.selectedVersionIndex]
      : null;
  const p = e.place,
    t = e.time;
  const translations: Partial<Record<SiteLocale, string>> = {};
  for (const l of locales) if (e.translations[l]) translations[l] = e.translations[l].text;
  return {
    id: e.publicId,
    publicGroupId: group,
    kind: e.kind,
    publishedAt: c.review.decidedAt!,
    displayName: c.sharing.shareDisplayName,
    originalLanguage: e.originalLanguage,
    originalText: e.rawText,
    translations,
    spriteUrl: url("sprite"),
    cardImageUrl: v ? url("card") : null,
    cardThumbUrl: v ? url("thumb") : null,
    cardPalette: v?.palette ?? null,
    photoUrl:
      e.sharePhotoPublicly && e.media[0]?.exifStripped && !c.review.photoHeldBackByAdmin
        ? url("photo")
        : null,
    place:
      p?.publicLabel &&
      p.lat !== null &&
      p.lng !== null &&
      p.precisionKm &&
      p.precision !== "unspecified"
        ? {
            publicLabel: p.publicLabel,
            countryCode: p.countryCode,
            lat: p.lat,
            lng: p.lng,
            precision: p.precision,
            precisionKm: p.precisionKm,
          }
        : null,
    time: t
      ? {
          originalText: t.originalText,
          startYear: t.startYear,
          endYear: t.endYear,
          precision: t.precision,
        }
      : null,
  };
}
