export type Timestamp = number;
export interface Contributor {
  publicGroupId: string;
  uid: string;
  authKind: "anonymous" | "google" | "email";
  createdAt: Timestamp;
  lastActiveAt: Timestamp;
  preferredLanguage: SiteLocale;
  defaultPublicAttribution: string | null;
  ageConfirmed18Plus: boolean;

  invitedByCode: string | null;
  invitedByUid: string | null;
  referrerSource: string | null;

  recoveryTokenHash?: string;

  stats: {
    entriesCount: number;
    cardsGeneratedCount: number;
    spriteSheetsGeneratedCount: number;
    lastFreePaintAt?: Timestamp;
  };
}

export type SiteLocale = "en" | "zh-Hans" | "es" | "ja" | "fr";

export interface Contribution {
  phase: Phase;
  revision: string;
  cardEndorsed: boolean;
  id: string;
  ownerUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  promptTemplateVersion: string;

  entryIds: string[];
  cardId: string | null;
  spriteSheetId: string | null;

  sharing: {
    visibility: "private" | "friends" | "public";
    shareDisplayName: string | null;
    shareKeepsakeCard: boolean;
    rightsConsentConfirmed: boolean;
  };

  review: ReviewState;
}

export type EntryKind = "ideal" | "memory" | "wish_2027";

export interface Entry {
  visibility: Visibility;
  publicId: string;
  id: string;
  ownerUid: string;
  contributionId: string | null;
  kind: EntryKind;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  originalLanguage: string;
  interviewTranscript: InterviewTurn[];
  rawText: string | null;
  media: MediaAttachment[];

  time: HonestTime | null;
  place: HonestPlace | null;

  sprite: {
    spriteSheetId: string | null;
    cellIndex: number | null;
    r2Key: string | null;
    palette?: CardPalette | null;
    draftedPrompt: string | null;
    currentPrompt: string | null;
    endorsedForPublic: boolean;
  };

  sharePhotoPublicly: boolean;

  translations: Partial<
    Record<
      SiteLocale,
      {
        text: string;
        source: "async_worker" | "gemini_api" | "user_edited";
        modelOrWorker: string;
        updatedAt: Timestamp;
      }
    >
  >;

  personal: {
    userThreads: string[];
    handleWithCare: boolean;
  };
}

export interface InterviewTurn {
  role: "anchor_prompt" | "assistant" | "user";
  promptId?: string;
  text: string;
  createdAt: Timestamp;
}

export interface MediaAttachment {
  id: string;
  r2Key: string;
  publicR2Key?: string;
  mimeType: string;
  width: number;
  height: number;
  exifStripped: true;
  uploadedAt: Timestamp;
}

export type TimePrecision = "day" | "month" | "season" | "year" | "decade" | "era" | "unknown";

export interface HonestTime {
  originalText: string | null;
  startYear: number | null;
  endYear: number | null;
  month?: number | null;
  day?: number | null;
  season?: "spring" | "summer" | "autumn" | "winter" | null;
  precision: TimePrecision;
  basis: "user_stated" | "ai_extracted_confirmed";
}

export type GeoPrecision = "city" | "region" | "country" | "unspecified";

export interface HonestPlace {
  originalText: string | null;
  publicLabel: string | null;
  countryCode: string | null;
  lat: number | null;
  lng: number | null;
  precision: GeoPrecision;
  precisionKm: number | null;
  relation: "imagined_here" | "happened_here" | "wished_here" | "unspecified";
}

export interface ReviewState {
  status: "not_submitted" | "pending_screening" | "pending_review" | "approved" | "held" | "rejected";
  submittedAt?: Timestamp;
  autoScreen?: {
    workerOrModel: string;
    checkedAt: Timestamp;
    verdict: "clean" | "flag_pii" | "flag_safety" | "flag_spam";
    piiWarnings: string[];
    notes: string;
  };
  photoHeldBackByAdmin?: boolean;
  decidedByUid?: string;
  decidedAt?: Timestamp;
  decisionNote?: string;
}

export interface KeepsakeCard {
  id: string;
  ownerUid: string;
  contributionId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  status: PaintState;
  attempt?: Attempt;
  styleVersion: string;
  aspectRatio: "7:12" | "3:4";

  draftedScenePrompt: string;
  currentScenePrompt: string;
  scenePromptEditedByUser: boolean;

  selectedVersionIndex: number | null;
  versions: PaintedCardVersion[];
}

export interface PaintedCardVersion {
  attemptNumber: number;
  fundingSource: "project_free" | "byok";
  idempotencyKey: string;
  scenePromptUsed: string;
  modelId: string;
  r2Key: string;
  thumbR2Key: string;
  palette: CardPalette;
  createdAt: Timestamp;
}

export interface CardPalette {
  paperTint: string;
  deepInk: string;
  primaryPigment: string;
  accentPigment: string;
  mutedTone: string;
  isDarkDominant: boolean;
}

export interface SpriteSheet {
  id: string;
  ownerUid: string;
  contributionId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  status: PaintState;
  attempt?: Attempt;
  grid: "1x1" | "2x1" | "2x2" | "3x2";
  fundingSource: "project_free" | "byok";
  idempotencyKey: string | null;
  sheetR2Key: string | null;
  cells: Array<{
    cellIndex: number;
    entryId: string;
    entryKind: EntryKind;
    draftedPrompt: string;
    currentPrompt: string;
    slicedR2Key: string | null;
  }>;
}

export interface PublicAtlasPin {
  id: string;
  publicGroupId: string;
  kind: EntryKind;
  publishedAt: Timestamp;

  displayName: string | null;
  originalLanguage: string;
  originalText: string | null;
  translations: Partial<Record<SiteLocale, string>>;

  spriteUrl: string;
  spritePalette?: CardPalette | null;
  cardImageUrl: string | null;
  cardThumbUrl: string | null;
  cardPalette: CardPalette | null;
  photoUrl: string | null;

  place: {
    publicLabel: string;
    countryCode: string | null;
    lat: number;
    lng: number;
    precision: GeoPrecision;
    precisionKm: number;
  } | null;

  time: {
    originalText: string | null;
    startYear: number | null;
    endYear: number | null;
    precision: TimePrecision;
  } | null;
}
export type Visibility = Contribution["sharing"]["visibility"];
export type Phase =
  | "draft"
  | "prompts_ready"
  | "art_painted"
  | "private_saved"
  | "unpublished"
  | "deleted"
  | Exclude<ReviewState["status"], "not_submitted">;
export type PaintState =
  "prompt_drafted" | "queued_budget" | "generating" | "ready" | "failed" | "outcome_unknown";
export type Attempt = { key: string; started: number; free: boolean };
export type Invite = {
  code: string;
  createdByUid: string;
  maxUses: number;
  usesCount: number;
  usedByUids: string[];
  revoked: boolean;
  createdAt: number;
};
export type TelemetryDaily = {
  day: string;
  updatedAt?: number;
  counts: Record<string, number>;
  estimatedUsd: number;
};
export type AdminTelemetry = {
  config: RuntimeConfig;
  googleGateAvailable: boolean;
  day: string;
  days: TelemetryDaily[];
  usage: ({ count: number } | null)[];
  fetchedAt: number;
  webhookReady: boolean;
  queue: { pending_screening: number; pending_review: number; held: number; reports: number };
  monthlyGeminiGbp?: number;
  projectAlertGbp?: number;
  sharedCreditGbp?: number;
  gbpPerUsd?: number;
  sharedCreditAsOf?: string;
};
export type RuntimeConfig = {
  generationPaused?: boolean;
  contributionsPaused?: boolean;
  publishingPaused?: boolean;
  launchMode: "invite_only" | "open_guest" | "google_required_for_card";
  dailyCardBudget: number;
  dailySpriteSheetBudget: number;
  dailyInterviewBudget: number;
  interviewModel: "gemini-helium" | "gemini-4-neon";
  invitesPerContributor: number;
  creditUsd: number;
};
export type AbuseReport = {
  id: string;
  publicEntryId: string;
  reason: string;
  createdAt: number;
  status: "open" | "resolved";
};
export type Interpretation = {
  id: string;
  ownerUid: string;
  entryId: string;
  version: string;
  model: string;
  createdAt: number;
  vector: number[];
};
export type Bundle = {
  contribution: Contribution;
  entries: Entry[];
  card: KeepsakeCard | null;
  sheet: SpriteSheet | null;
};
export const locales = ["en", "zh-Hans", "es", "ja", "fr"] as const;
