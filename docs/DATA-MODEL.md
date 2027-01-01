# Data Model & Sharing Format (Locked v1)

`[Status: Locked v1 by Qing (docs/OWNER-LOG.md, 2027-01-01). Includes editable card scene prompt, bounded retry versions, combined public-atlas sharing toggle with separate photo opt-in, and anonymous bookmark recovery.]`

## Design Principles

1. **Raw human material is sacred.** Original language, full interview transcripts, contributor-confirmed statements, and uploaded media are preserved intact and never overwritten by AI summaries or later interpretations.
2. **Honest time and coarse place.** Approximate times ("childhood summers in the 90s") and coarse places ("Northern Italy", "Kyoto", "somewhere by the coast") are stored with explicit precision metadata rather than forced into fake exact dates or GPS points.
3. **Hard wall between private collections and the public atlas.** Public atlas views read exclusively from a review-gated `public_entries` projection (and CDN-cached JSON snapshot on Cloudflare R2) containing only approved, consented public fields. Private memories, private photos, raw transcripts, and identity metadata never enter that collection.
4. **Auth identity is decoupled from public attribution.** Signing in (e.g. Google Sign-In) is strictly for account recovery, multi-device access, and anti-abuse. Public attribution is anonymous by default unless the contributor explicitly enters a public display name.
5. **Interpretations are versioned and additive.** Embeddings, plain-English reading senses, future resonance/contrast edges, and future personal insights live in separate versioned records so we can keep inventing new lenses without migrating raw contributions.

---

## Core Collections (Firestore + Cloudflare R2)

### 1. `contributors/{uid}` (Private account / session)
Supports both **Firebase Anonymous Auth** (zero-friction guest/anon sessions that can later link to Google Sign-In without losing entries) and **Google Sign-In / Email Link**.

```ts
interface Contributor {
  uid: string;
  authKind: 'anonymous' | 'google' | 'email';
  createdAt: Timestamp;
  lastActiveAt: Timestamp;
  preferredLanguage: string;           // BCP-47, e.g. 'en', 'zh-Hans', 'es'
  defaultPublicAttribution: string | null; // null = Anonymous (default)
  // Optional private recovery token hash for anonymous users who want a return link
  recoveryTokenHash?: string;
  // Abuse/quota accounting (server-managed only)
  stats: {
    visionsCount: number;
    memoriesCount: number;
    cardsGeneratedCount: number;
    lastCardGeneratedAt?: Timestamp;
  };
}
```

### 2. `visions/{visionId}` (A person's vision of a good life)
Multiple visions per person are allowed over time (what a good life looks like can evolve; earlier visions stay preserved).

```ts
interface Vision {
  id: string;
  ownerUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  // Raw human material (never overwritten by AI)
  originalLanguage: string;            // BCP-47 detected + user-editable
  promptTemplateVersion: string;       // e.g. 'v1' (which anchor questions were shown)
  interviewTranscript: InterviewTurn[]; // Verbatim Q&A turns (may be empty if direct entry)
  rawStatement: string;                // User's own words (confirmed/edited by user)

  // Optional coarse context (where the contributor is speaking from, if they want)
  place?: HonestPlace;

  // Sharing & review state
  sharing: {
    visibility: 'private' | 'public';
    shareDisplayName: string | null;   // null = Anonymous on the public atlas
    publicPlacePrecision: GeoPrecision; // User chooses 'city' | 'region' | 'country' | 'unspecified'
  };
  review: ReviewState;                 // 'not_submitted' | 'pending_review' | 'approved' | 'held' | 'rejected'
  publicEntryId?: string;              // Link to public_entries doc when approved
}

interface InterviewTurn {
  role: 'anchor_prompt' | 'assistant' | 'user';
  promptId?: string;                   // ID of fixed human-authored prompt when role === 'anchor_prompt'
  text: string;
  createdAt: Timestamp;
}
```

### 3. `memories/{memoryId}` (Individual lived moments)
Can be linked to a `visionId` (the initial contribution pair) or added later as standalone moments in the contributor's personal Meaning Machine. Supports story-only, photo-only, or story + photo.

```ts
interface Memory {
  id: string;
  ownerUid: string;
  visionId: string | null;             // Links this memory to the vision it resonated with (if any)
  createdAt: Timestamp;
  updatedAt: Timestamp;

  // Raw human material (at least one of storyText or media[] must be present)
  originalLanguage: string;
  interviewTranscript?: InterviewTurn[];
  storyText: string | null;            // User's own verbatim words
  media: MediaAttachment[];            // Uploaded photos/artifacts (EXIF stripped on ingest)

  // Honest temporal and spatial context
  time: HonestTime;
  place?: HonestPlace;

  // Personal collection metadata (private to owner, never AI-imposed)
  personal: {
    userThreads: string[];             // Owner-named threads/tags (optional, empty by default)
    handleWithCare: boolean;           // Optional flag to keep tender memories out of random resurfacing
  };

  // Granular sharing controls (combined contribution visibility + separate photo opt-in)
  sharing: {
    visibility: 'private' | 'public';
    sharePhoto: boolean;               // Default false: keep family photos private while sharing story + card
    shareDisplayName: string | null;   // null = Anonymous
    publicPlacePrecision: GeoPrecision;
  };
  // Optional user-edited plain-English sense (for non-English entries, editable before publish)
  plainEnglishSense?: {
    visionEn?: string;
    memoryEn?: string;
    source: 'ai_drafted' | 'user_edited';
    modelId?: string;
  };
  review: ReviewState;
  publicEntryId?: string;
}

interface MediaAttachment {
  id: string;
  r2Key: string;                       // Private/signed R2 key for raw uploaded photo
  publicR2Key?: string;                // Only copied to public bucket/prefix if sharePhoto && approved
  mimeType: string;
  width: number;
  height: number;
  altText?: string;
  exifStripped: true;                  // Enforced server-side before storage
  uploadedAt: Timestamp;
}
```

### 4. Shared Value Types: Honest Time, Honest Place, Review State

```ts
type TimePrecision = 'day' | 'month' | 'season' | 'year' | 'decade' | 'era' | 'unknown';

interface HonestTime {
  originalText: string | null;         // Verbatim: "summer 2018", "when I was 7", "last Tuesday"
  startYear: number | null;            // Signed integer year, e.g. 1995 (nullable if unknown)
  endYear: number | null;              // Equal to startYear for single year, range for "90s"
  month?: number | null;               // 1..12 if known
  day?: number | null;                 // 1..31 if known
  season?: 'spring' | 'summer' | 'autumn' | 'winter' | null;
  timeOfDay?: 'dawn' | 'morning' | 'afternoon' | 'evening' | 'night' | null;
  precision: TimePrecision;
  basis: 'user_stated' | 'ai_extracted_confirmed' | 'capture_date_fallback';
}

type GeoPrecision = 'city' | 'region' | 'country' | 'unspecified';

interface HonestPlace {
  originalText: string | null;         // Verbatim: "my grandmother's kitchen near Bologna"
  publicLabel: string | null;          // Coarsened: "Emilia-Romagna, Italy" or "Italy"
  countryCode: string | null;          // ISO 3166-1 alpha-2, e.g. "IT"
  lat: number | null;                  // Representative centroid at chosen precision (never home GPS)
  lng: number | null;
  precision: GeoPrecision;
  precisionKm: number | null;          // Honest uncertainty radius (e.g. 25 for city, 300 for region, 1000+ for country)
  relation: 'lived_here' | 'happened_here' | 'imagined_here' | 'unspecified';
}

interface ReviewState {
  status: 'not_submitted' | 'pending_review' | 'approved' | 'held' | 'rejected';
  submittedAt?: Timestamp;
  autoScreen?: {
    modelId: string;
    checkedAt: Timestamp;
    verdict: 'clean' | 'flag_pii' | 'flag_safety' | 'flag_spam';
    piiWarnings: string[];             // Shown to user before submission too
    notes: string;                     // Plain-language note for Qing's review queue
  };
  decidedBy?: 'owner_review';
  decidedAt?: Timestamp;
  decisionNote?: string;
}
```

### 5. `cards/{cardId}` (Generated Keepsake Cards, Editable Scene Prompt, Retries & Palette)
Separated from raw `visions` and `memories` so cards can be previewed, edited, retried (up to `maxAttempts`), or rendered for additional memories without altering raw records.

```ts
interface KeepsakeCard {
  id: string;
  ownerUid: string;
  targetType: 'contribution_pair' | 'memory' | 'vision';
  visionId: string | null;
  memoryId: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;

  status: 'prompt_drafted' | 'queued_budget' | 'generating' | 'ready' | 'failed';
  styleVersion: string;                // Locked server-side Cheng house style, e.g. 'cheng-gouache-v1'
  aspectRatio: '7:12' | '3:4' | '1:1';

  // Editable plain-language scene prompt (contributor inspects/edits before painting!)
  draftedScenePrompt: string;          // Original AI-drafted scene description
  currentScenePrompt: string;          // User-confirmed or edited scene description
  scenePromptEditedByUser: boolean;

  // Bounded retry accounting (e.g. maxAttempts = 2 for standard, 3 for seriously engaged)
  maxAttempts: number;
  selectedVersionIndex: number | null; // Which painted attempt is active on personal page & atlas
  versions: CardVersion[];
}

interface CardVersion {
  attemptNumber: number;               // 1-indexed
  idempotencyKey: string;              // Prevents double-billing on double-click/network retry
  scenePromptUsed: string;             // Exact user-approved scene prompt for this attempt
  modelId: string;                     // e.g. 'gemini-nano-banana-3'
  status: 'generating' | 'ready' | 'failed';
  createdAt: Timestamp;
  r2Key: string | null;                // Full card image on Cloudflare R2
  thumbR2Key: string | null;           // WebP/JPEG thumbnail for fast atlas rendering
  // Extracted deterministically from card pixels in code ($0 LLM cost!)
  palette?: CardPalette;
}

interface CardPalette {
  paperTint: string;                   // Light background wash (hex)
  deepInk: string;                     // High-contrast readable text colour (WCAG AA checked)
  primaryPigment: string;              // Dominant gouache colour
  accentPigment: string;               // Secondary warm/cool accent
  mutedTone: string;                   // Subtle borders/captions
  isDarkDominant: boolean;
}
```

### 6. `public_entries/{publicEntryId}` (The Review-Gated Public Atlas Projection)
Created/updated **only** when a contributor opts into public sharing AND Qing approves it in the review queue (and deleted immediately if the contributor unpublishes or deletes their source entry!).

```ts
interface PublicAtlasEntry {
  id: string;
  sourceVisionId: string | null;       // Internal ref (omitted from exported public JSON)
  sourceMemoryId: string | null;       // Internal ref (omitted from exported public JSON)
  publishedAt: Timestamp;

  displayName: string | null;          // null = Anonymous
  originalLanguage: string;

  // Consented verbatim fields only
  visionStatement: string | null;
  memoryStory: string | null;
  plainEnglishSense?: {                // Only for non-English entries; clearly labelled as machine-rendered
    visionEn?: string;
    memoryEn?: string;
    modelId: string;
  };

  // Consented visuals
  cardImageUrl: string | null;
  cardThumbUrl: string | null;
  cardPalette: KeepsakeCard['palette'] | null;
  photoUrl: string | null;             // Only present if user explicitly set sharePhoto = true AND approved

  // Honest coarse space & time
  place: {
    publicLabel: string | null;
    countryCode: string | null;
    lat: number | null;
    lng: number | null;
    precision: GeoPrecision;
    precisionKm: number | null;
  } | null;
  time: {
    originalText: string | null;
    startYear: number | null;
    endYear: number | null;
    precision: TimePrecision;
  } | null;
}
```

When approved or unpublished, a small publisher job recompiles `public_entries` into a CDN-cached static JSON bundle on Cloudflare R2 (`atlas/v1/snapshot.json`), so public browsing scales to arbitrary traffic at **$0 Firestore read cost**.

### 7. `interpretations/{interpId}` (Versioned, Append-Only Derived Layers)
Keeps the raw schema completely clean of any single visualization or taxonomy. Any future analysis (embeddings, similarity graphs, contrast pairings, clustering experiments, personal Meaning Mirror observations) appends new versioned records here.

```ts
interface Interpretation {
  id: string;
  scope: 'public_entry' | 'personal_collection' | 'global_atlas';
  targetId: string;                    // publicEntryId, ownerUid, or 'global'
  kind:
    | 'multimodal_embedding'
    | 'plain_english_sense'
    | 'resonance_edges'
    | 'contrast_edges'
    | 'personal_mirror'
    | 'custom_experiment';
  pipelineVersion: string;             // e.g. 'embed-v1', 'mirror-v1'
  modelId: string;                     // e.g. 'gemini-embedding-2', 'gemini-helium'
  createdAt: Timestamp;
  payload: Record<string, unknown>;    // Typed per kind in application code
}
```

---

## Settled Decisions Incorporated in v1

1. **First card granularity:** Initial submission paints 1 keepsake card for the **pair** (`targetType: 'contribution_pair'`), while additional memories added later can optionally request their own card.
2. **Sharing toggle:** One combined "Submit this contribution to the public atlas" toggle for the pair, plus a separate opt-in toggle for any uploaded photo (default off).
3. **Anonymous return path:** Guest/anonymous contributors receive a private secret bookmark link (`recoveryTokenHash` stored hashed on `contributors/{uid}`) plus an optional "Sign in with Google to save across devices" button.
4. **Editable art prompt & retries:** Contributors review and edit `currentScenePrompt` (and any plain-English sense / time / place extraction) *before* Nano Banana is invoked, and seriously engaged contributors can retry up to 1 to 2 times (`versions[]`, `maxAttempts`).
