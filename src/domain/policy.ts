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
export const turnstileRoutes = new Set([
  "POST session",
  "POST interview/turn",
  "POST draft",
  "PATCH draft",
  "POST paint",
  "POST media/upload",
  "POST me/memories",
  "PATCH me/entry",
]);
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
const monthMap: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
  enero: 1,
  ene: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  abr: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  ago: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
  dic: 12,
  janvier: 1,
  janv: 1,
  fevrier: 2,
  fevr: 2,
  mars: 3,
  avril: 4,
  avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  juil: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
};

const seasonMap: Record<string, NonNullable<HonestTime["season"]>> = {
  spring: "spring",
  summer: "summer",
  autumn: "autumn",
  fall: "autumn",
  winter: "winter",
  primavera: "spring",
  verano: "summer",
  otono: "autumn",
  invierno: "winter",
  printemps: "spring",
  ete: "summer",
  automne: "autumn",
  hiver: "winter",
  春: "spring",
  春天: "spring",
  春季: "spring",
  夏: "summer",
  夏天: "summer",
  夏季: "summer",
  秋: "autumn",
  秋天: "autumn",
  秋季: "autumn",
  冬: "winter",
  冬天: "winter",
  冬季: "winter",
};

function normalizeTime(raw: string): string {
  return raw
    .trim()
    .replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\uFF0D\u2212]/g, "-")
    .replace(/\uFF0F/g, "/")
    .replace(/\u3000/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function foldAccents(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function validYear(y: number): boolean {
  return Number.isInteger(y) && y >= 1000 && y <= 2100;
}

function validDate(y: number, m: number, d: number): boolean {
  return validYear(y) && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function decadeStart(digits: string): number | null {
  const n = Number(digits);
  const start = digits.length === 4 ? n : n <= 20 ? 2000 + n : 1900 + n;
  return validYear(start) && start % 10 === 0 ? start : null;
}

export function honestTime(originalText: string): HonestTime | null {
  const text = normalizeTime(originalText);
  if (!text) return null;
  const folded = foldAccents(text);
  const base: HonestTime = {
    originalText,
    precision: "unknown",
    basis: "user_stated",
    startYear: null,
    endYear: null,
  };

  // 1. Exact calendar dates (ISO YYYY-MM-DD, YYYY/MM/DD, CJK YYYY年M月D日)
  const isoDay = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(folded);
  if (isoDay) {
    const y = +isoDay[1],
      m = +isoDay[2],
      d = +isoDay[3];
    if (!validDate(y, m, d)) return base;
    return { ...base, startYear: y, endYear: y, month: m, day: d, season: null, precision: "day" };
  }
  const cjkDay =
    /^(?:大约|大概|约|約)?\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(?:左右|前后|前後|頃|ごろ))?$/.exec(
      text,
    );
  if (cjkDay) {
    const y = +cjkDay[1],
      m = +cjkDay[2],
      d = +cjkDay[3];
    if (!validDate(y, m, d)) return base;
    return { ...base, startYear: y, endYear: y, month: m, day: d, season: null, precision: "day" };
  }

  // 2. Month + Year (ISO YYYY-MM, CJK YYYY年M月, EN/ES/FR month names)
  const isoMonth = /^(\d{4})[-/](\d{1,2})$/.exec(folded);
  if (isoMonth) {
    const y = +isoMonth[1],
      m = +isoMonth[2];
    if (!validYear(y) || m < 1 || m > 12) return base;
    return { ...base, startYear: y, endYear: y, month: m, day: null, season: null, precision: "month" };
  }
  const cjkMonth =
    /^(?:大约|大概|约|約)?\s*(\d{4})\s*年\s*(\d{1,2})\s*月(?:\s*(?:左右|前后|前後|頃|ごろ|くらい|ぐらい))?$/.exec(
      text,
    );
  if (cjkMonth) {
    const y = +cjkMonth[1],
      m = +cjkMonth[2];
    if (!validYear(y) || m < 1 || m > 12) return base;
    return { ...base, startYear: y, endYear: y, month: m, day: null, season: null, precision: "month" };
  }
  const westernMonthFirst =
    /^(?:(?:around|about|circa|ca?\.?|vers|environ|hacia|sobre|in|en)\s+)?([a-z]+)\.?(?:,|\s+(?:de|of|in))?\s+(\d{4})$/.exec(
      folded,
    );
  if (westernMonthFirst && monthMap[westernMonthFirst[1]]) {
    const y = +westernMonthFirst[2];
    if (validYear(y))
      return {
        ...base,
        startYear: y,
        endYear: y,
        month: monthMap[westernMonthFirst[1]],
        day: null,
        season: null,
        precision: "month",
      };
  }
  const westernYearMonth = /^(\d{4})\s+([a-z]+)\.?$/.exec(folded);
  if (westernYearMonth && monthMap[westernYearMonth[2]]) {
    const y = +westernYearMonth[1];
    if (validYear(y))
      return {
        ...base,
        startYear: y,
        endYear: y,
        month: monthMap[westernYearMonth[2]],
        day: null,
        season: null,
        precision: "month",
      };
  }

  // 3. Season + Year (all 5 languages)
  const westernSeasonFirst =
    /^(?:(?:around|about|circa|ca?\.?|vers|environ|hacia|sobre|in|en|au|al)\s+)?(?:(?:le|la|el)\s+|l['’]\s*)?([a-z]+)(?:,|\s+(?:de|du|of|in))?\s+(\d{4})$/.exec(
      folded,
    );
  if (westernSeasonFirst && seasonMap[westernSeasonFirst[1]]) {
    const y = +westernSeasonFirst[2];
    if (validYear(y))
      return {
        ...base,
        startYear: y,
        endYear: y,
        month: null,
        day: null,
        season: seasonMap[westernSeasonFirst[1]],
        precision: "season",
      };
  }
  const westernYearSeason = /^(\d{4})\s+([a-z]+)$/.exec(folded);
  if (westernYearSeason && seasonMap[westernYearSeason[2]]) {
    const y = +westernYearSeason[1];
    if (validYear(y))
      return {
        ...base,
        startYear: y,
        endYear: y,
        month: null,
        day: null,
        season: seasonMap[westernYearSeason[2]],
        precision: "season",
      };
  }
  const cjkSeason =
    /^(?:大约|大概|约|約)?\s*(\d{4})\s*年\s*(?:的|の)?\s*(春天|春季|春|夏天|夏季|夏|秋天|秋季|秋|冬天|冬季|冬)(?:\s*(?:左右|前后|前後|頃|ごろ|くらい|ぐらい))?$/.exec(
      text,
    );
  if (cjkSeason) {
    const y = +cjkSeason[1],
      season = seasonMap[cjkSeason[2]];
    if (validYear(y) && season)
      return { ...base, startYear: y, endYear: y, month: null, day: null, season, precision: "season" };
  }

  // 4. Decades (all 5 languages)
  const decadeMatch =
    /^(?:(?:in|around|circa|ca?\.?)\s+)?(?:(?:early|mid|late)[-\s]+)?(?:the\s+)?(\d{2}|\d{4})['’]?s$/.exec(
      folded,
    ) ??
    /^(?:大约|大概|约|約|上世纪)?\s*(\d{2}|\d{4})\s*年代(?:\s*(?:初|中|末|前半|後半|左右|頃|ごろ))?$/.exec(
      text,
    ) ??
    /^(?:(?:en|hacia)\s+)?(?:los\s+anos|los|anos)\s+(\d{2}|\d{4})s?$/.exec(folded) ??
    /^(?:(?:dans|vers)\s+)?(?:les\s+)?annees\s+(\d{2}|\d{4})$/.exec(folded);
  if (decadeMatch) {
    const startYear = decadeStart(decadeMatch[1]);
    if (startYear !== null)
      return { ...base, startYear, endYear: startYear + 9, precision: "decade" };
  }

  // 5. Year ranges (1995-2002, 2010–2014, 2010 to 2014, CJK/ES/FR ranges)
  const range =
    /^(?:(?:between|from|entre|de|desde|大约|大概|约|約)\s+)?(\d{4})\s*(?:年)?(?:\s*[-~\u2013\uFF5E]\s*|\s*(?:到|至|から)\s*|\s+(?:to|and|a|et|y)\s+)(\d{4})\s*(?:年)?(?:\s*(?:左右|前后|前後|頃|ごろ))?$/.exec(
      folded,
    );
  if (range) {
    const startYear = +range[1],
      endYear = +range[2];
    if (validYear(startYear) && validYear(endYear) && startYear <= endYear)
      return {
        ...base,
        startYear,
        endYear,
        month: null,
        day: null,
        season: null,
        precision: "year",
      };
  }

  // 6. Exact or approximate single year (all 5 languages)
  const year =
    /^(?:(?:around|about|circa|in|en|vers|environ|autour de|hacia|alrededor de|cerca de|sobre|aprox\.?|aproximadamente|ca?)\s+|(?:ca?\.|~|大约|大概|约|約)\s*)?(\d{4})\s*(?:年)?(?:\s*(?:左右|前后|前後|頃|ごろ|くらい|ぐらい))?$/.exec(
      folded,
    );
  if (year) {
    const y = +year[1];
    if (validYear(y))
      return { ...base, startYear: y, endYear: y, month: null, day: null, season: null, precision: "year" };
  }

  return base;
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
    spritePalette: e.sprite.palette ?? v?.palette ?? null,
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
