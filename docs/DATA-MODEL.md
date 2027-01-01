# Data Model & Sharing Format (Locked v1)

`[Status: Locked v1 by Qing (docs/OWNER-LOG.md, 2027-01-01). Normalized Firestore collections strictly behind src/server/store/ so future social features or Postgres migration require zero domain/UI rewrite.]`

## Design Principles

1. **Raw human material is sacred.** Original language, full interview transcripts, contributor-confirmed words, and EXIF-stripped media are never overwritten by AI summaries or translations.
2. **Unified extensible entries across planes.** Ideal life visions, memories, and 2027 intentions share one normalized `entries` collection keyed by `kind: 'ideal' | 'memory' | 'wish_2027'` (new planes take zero schema migration).
3. **Social-ready from day one.** Every entry carries `visibility: 'private' | 'friends' | 'public'`, every card carries a stable shareable ID, and `invites` tracks invite trees (`invitedByUid`) so friends' cards and timelines plug in cleanly later.
4. **Hard wall between private collections and the public atlas.** Public views read exclusively from review-gated `public_entries` (compiled to CDN-cached `atlas/v1/snapshot.json` on Cloudflare R2).
5. **Auth identity is decoupled from public attribution.** Anonymous by default publicly, even when linked to Google Sign-In.
6. **Storage port discipline.** All database calls live inside `src/server/store/`. No Firestore SDK calls in React components or API route handlers.

---

## Normalized Collections (Firestore via `src/server/store/`)

### 1. `contributors/{uid}` (Private account / session)

```ts
interface Contributor {
  uid: string;
  authKind: 'anonymous' | 'google' | 'email';
  createdAt: Timestamp;
  lastActiveAt: Timestamp;
  preferredLanguage: SiteLocale;       // 'en' | 'zh-Hans' | 'es' | 'ja' | 'fr'
  defaultPublicAttribution: string | null; // null = Anonymous (default)
  ageConfirmed18Plus: boolean;

  // Invite-tree provenance & personal invites
  invitedByCode: string | null;
  invitedByUid: string | null;
  referrerSource: string | null;       // Coarse referrer / UTM source (no PII)

  // Salted SHA-256 hash for private anonymous bookmark link (/me/recover/[token])
  recoveryTokenHash?: string;

  // Server-managed quota accounting
  stats: {
    entriesCount: number;
    cardsGeneratedCount: number;
    spriteSheetsGeneratedCount: number;
    lastFreePaintAt?: Timestamp;
  };
}

type SiteLocale = 'en' | 'zh-Hans' | 'es' | 'ja' | 'fr';
```

### 2. `contributions/{contributionId}` (A cohesive submission bundle)
Groups a contributor's initial Flow 1 bundle (1 ideal + optional 2027 wish + 1 to 4 memories + 1 keepsake card + 1 sprite sheet) so review, public endorsement, and "flip to this person's other approved memories" stay crisp without requiring a social user profile.

```ts
interface Contribution {
  id: string;
  ownerUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  promptTemplateVersion: string;       // e.g. 'v1'

  entryIds: string[];                  // Ordered IDs in entries/{entryId}
  cardId: string | null;               // Primary keepsake card
  spriteSheetId: string | null;        // Primary 3x2 / 2x2 sprite sheet

  // Contribution-level sharing & review controls
  sharing: {
    visibility: 'private' | 'friends' | 'public'; // 'friends' reserved for social expansion
    shareDisplayName: string | null;   // null = Anonymous
    shareKeepsakeCard: boolean;        // Explicit contributor toggle (optional on public pins!)
    rightsConsentConfirmed: boolean;   // Own story/photo, 3rd-party permission, revocable licence
  };

  review: ReviewState;
}
```

### 3. `entries/{entryId}` (Unified across all planes: Ideal, Memory, 2027 Wish)
1-to-many per contributor. Additional memories added later in Flow 2 simply append new `entries` docs with `kind: 'memory'`.

```ts
type EntryKind = 'ideal' | 'memory' | 'wish_2027';

interface Entry {
  id: string;
  ownerUid: string;
  contributionId: string | null;       // Links initial bundle; null for standalone later memories
  kind: EntryKind;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  // Raw human material (never overwritten by AI)
  originalLanguage: string;            // BCP-47 (any language worldwide)
  interviewTranscript: InterviewTurn[];
  rawText: string | null;              // Contributor's verbatim words (nullable if photo-only memory)
  media: MediaAttachment[];            // EXIF-stripped photos in private R2

  // Honest temporal and coarse spatial context
  time: HonestTime | null;             // Required/encouraged for 'memory'; optional/null for 'ideal'/'wish_2027'
  place: HonestPlace | null;           // 'imagined_here' for ideal, 'happened_here' for memory, 'wished_here' for 2027

  // Endorsed sprite pin (sprites-only public atlas invariant!)
  sprite: {
    spriteSheetId: string | null;
    cellIndex: number | null;          // 0..5 on the sheet
    r2Key: string | null;              // Sliced transparent PNG/WebP sprite
    draftedPrompt: string | null;
    currentPrompt: string | null;
    endorsedForPublic: boolean;        // MUST be true to appear on public atlas (INV-9)
  };

  // Per-entry public photo opt-in (default false)
  sharePhotoPublicly: boolean;

  // Async translations (never overwrite rawText!)
  translations: Partial<Record<SiteLocale, {
    text: string;
    source: 'async_worker' | 'gemini_api' | 'user_edited';
    modelOrWorker: string;
    updatedAt: Timestamp;
  }>>;

  // Personal collection metadata (private to owner)
  personal: {
    userThreads: string[];
    handleWithCare: boolean;
  };
}

interface InterviewTurn {
  role: 'anchor_prompt' | 'assistant' | 'user';
  promptId?: string;
  text: string;
  createdAt: Timestamp;
}

interface MediaAttachment {
  id: string;
  r2Key: string;                       // Private R2 key (signed URL only)
  publicR2Key?: string;                // Copied to public R2 only if sharePhotoPublicly && approved
  mimeType: string;
  width: number;
  height: number;
  exifStripped: true;                  // Enforced server-side via sharp before storage
  uploadedAt: Timestamp;
}
```

### 4. Shared Value Types: Honest Time, Honest Place, Review State

```ts
type TimePrecision = 'day' | 'month' | 'season' | 'year' | 'decade' | 'era' | 'unknown';

interface HonestTime {
  originalText: string | null;         // Verbatim: "summer 2018", "the 90s"
  startYear: number | null;
  endYear: number | null;
  month?: number | null;
  day?: number | null;
  season?: 'spring' | 'summer' | 'autumn' | 'winter' | null;
  precision: TimePrecision;
  basis: 'user_stated' | 'ai_extracted_confirmed';
}

type GeoPrecision = 'city' | 'region' | 'country' | 'unspecified';

interface HonestPlace {
  originalText: string | null;
  publicLabel: string | null;          // Coarsened: "Kyoto, Japan" or "Northern Italy"
  countryCode: string | null;          // ISO 3166-1 alpha-2
  lat: number | null;                  // Coarse centroid only (never street/home GPS)
  lng: number | null;
  precision: GeoPrecision;
  precisionKm: number | null;
  relation: 'imagined_here' | 'happened_here' | 'wished_here' | 'unspecified';
}

interface ReviewState {
  status: 'not_submitted' | 'pending_screening' | 'pending_review' | 'approved' | 'held' | 'rejected';
  submittedAt?: Timestamp;
  autoScreen?: {
    workerOrModel: string;
    checkedAt: Timestamp;
    verdict: 'clean' | 'flag_pii' | 'flag_safety' | 'flag_spam';
    piiWarnings: string[];
    notes: string;
  };
  photoHeldBackByAdmin?: boolean;      // Owner can approve text/sprites while holding back a photo
  decidedByUid?: string;
  decidedAt?: Timestamp;
  decisionNote?: string;
}
```

### 5. `cards/{cardId}` & `sprite_sheets/{sheetId}` (Visual Artifacts + Zero-LLM Palette)

```ts
interface KeepsakeCard {
  id: string;                          // Stable ID (ready for future friend-card sharing/collecting)
  ownerUid: string;
  contributionId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  status: 'prompt_drafted' | 'queued_budget' | 'generating' | 'ready' | 'failed';
  styleVersion: string;                // Locked server-side Cheng house style, e.g. 'cheng-gouache-v1'
  aspectRatio: '7:12' | '3:4';

  draftedScenePrompt: string;
  currentScenePrompt: string;
  scenePromptEditedByUser: boolean;

  // Active painted card (single free paint; optional BYOK repaint appends to versions[])
  selectedVersionIndex: number | null;
  versions: PaintedCardVersion[];
}

interface PaintedCardVersion {
  attemptNumber: number;
  fundingSource: 'project_free' | 'byok';
  idempotencyKey: string;
  scenePromptUsed: string;
  modelId: string;                     // 'gemini-nano-banana-3'
  r2Key: string;
  thumbR2Key: string;
  palette: CardPalette;                // Deterministic OKLCH pixel extraction ($0 LLM cost)
  createdAt: Timestamp;
}

interface CardPalette {
  paperTint: string;
  deepInk: string;                     // Clamped >= 7:1 contrast vs paperTint
  primaryPigment: string;
  accentPigment: string;
  mutedTone: string;                   // Clamped >= 4.5:1 contrast vs paperTint
  isDarkDominant: boolean;
}

interface SpriteSheet {
  id: string;
  ownerUid: string;
  contributionId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  status: 'prompt_drafted' | 'queued_budget' | 'generating' | 'ready' | 'failed';
  grid: '2x1' | '2x2' | '3x2';         // Fits 2 to 6 sprites on one 1K Nano Banana 3 call ($0.0336)
  fundingSource: 'project_free' | 'byok';
  idempotencyKey: string | null;
  sheetR2Key: string | null;           // Full raw sheet (internal)
  cells: Array<{
    cellIndex: number;
    entryId: string;
    entryKind: EntryKind;
    draftedPrompt: string;
    currentPrompt: string;
    slicedR2Key: string | null;        // Transparent PNG/WebP map pin
  }>;
}
```

### 6. `public_entries/{publicEntryId}` (Review-Gated Public Atlas Projection)
Created **only** when (a) contributor endorsed the sprite (`endorsedForPublic === true`), (b) contributor opted into public sharing, AND (c) Qing approved the contribution in `/admin/review`. Compiled into CDN-cached `atlas/v1/snapshot.json` on Cloudflare R2 (`$0` Firestore reads on atlas traffic).

```ts
interface PublicAtlasPin {
  id: string;                          // publicEntryId
  publicGroupId: string;               // Stable opaque group ID so reading sheet can flip to this person's other approved memories without exposing ownerUid!
  kind: EntryKind;                     // 'ideal' | 'memory' | 'wish_2027' (selects the Atlas plane)
  publishedAt: Timestamp;

  displayName: string | null;          // null = Anonymous
  originalLanguage: string;
  originalText: string | null;
  translations: Partial<Record<SiteLocale, string>>;

  spriteUrl: string;                   // Required! Sprites-only public atlas (no non-sprite pins)
  cardImageUrl: string | null;         // Present ONLY if contributor enabled shareKeepsakeCard
  cardThumbUrl: string | null;
  cardPalette: CardPalette | null;
  photoUrl: string | null;             // Present ONLY if sharePhotoPublicly && !photoHeldBackByAdmin

  place: {
    publicLabel: string;
    countryCode: string | null;
    lat: number;
    lng: number;
    precision: GeoPrecision;
    precisionKm: number;
  } | null;                            // Null if "Nowhere specific" (shown in unplaced tray / Wander)

  time: {
    originalText: string | null;
    startYear: number | null;
    endYear: number | null;
    precision: TimePrecision;
  } | null;
}
```

### 7. Supporting Collections (Invites, Telemetry, Reports, Config, Interpretations)
- `invites/{code}`: `{ code, createdByUid, maxUses, usesCount, usedByUids[], revoked, createdAt }` (powers invite-only testing, personal friend invites, and spread attribution).
- `telemetry_daily/{YYYY-MM-DD}`: atomic daily funnel counters, referrer/invite counts, prompt-edit & art-endorse counts, API call/token/image counts, estimated USD spend, error counts (zero PII).
- `abuse_reports/{reportId}`: `{ publicEntryId, reason, createdAt, status }` (powers quiet "Report / request removal" button + bot ping).
- `config/runtime`: live zero-redeploy settings (`launchMode`, `dailyCardBudget`, `dailySpriteSheetBudget`, `dailyInterviewBudget`, `interviewModel`, `invitesPerContributor`).
- `interpretations/{interpId}`: versioned, append-only derived analyses (`gemini-embedding-2` vectors, future resonance/contrast edges, future map-redraw overlays).
- *Future social additions (takes as addition, zero migration of existing tables):* `friendships/{pairId}` and `saved_cards/{uid}/items/{cardId}`.
