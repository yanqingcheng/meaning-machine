# System-Level Design (Architecture v1)

`[Status: Provisional team proposal for Qing's review before UI mockups and implementation. Grounded in locked INTENT.md, docs/INTERVIEW-TEMPLATE.md, and docs/DATA-MODEL.md.]`

## 1. Context & Component Boundaries

Meaning Machine runs as a self-contained web application on Vercel (Next.js App Router) backed by Firebase Auth, Firestore, Cloudflare R2, Cloudflare Turnstile, and the Gemini API at runtime. No interactive user path depends on any local machine.

```mermaid
flowchart LR
  subgraph Client["Browser (Mobile & Desktop)"]
    AtlasUI["Public Atlas View (/atlas)"]
    ContributeUI["Interview & Prompt Editor (/contribute)"]
    PersonalUI["Personal Page (/me)"]
    AdminUI["Owner Review Queue (/admin/review)"]
  end

  subgraph EdgeCDN["Cloudflare R2 + CDN"]
    PublicBucket["Public Assets (cards, approved photos, atlas-snapshot.json)"]
    PrivateBucket["Private Media (EXIF-stripped user photos)"]
  end

  subgraph AppServer["Next.js App Router API (Vercel)"]
    Gateway["Auth, Turnstile & Quota Gateway"]
    Core["Pure Domain Core (state machines, prompt assembly, palette extraction, geo/time rules)"]
    Publisher["Atlas Snapshot Publisher"]
  end

  subgraph Stores["Firebase"]
    Auth["Firebase Auth (Anonymous + Google)"]
    FS["Firestore (raw data, review queue, public_entries, config/runtime)"]
  end

  subgraph Gemini["Google Gemini API (Runtime)"]
    ChatModel["Gemini Helium / 4 Neon (interview, scene draft, safety/PII)"]
    ImageModel["Nano Banana 3 (keepsake card painting)"]
    EmbedModel["Gemini Embedding 2 (multimodal vectors)"]
  end

  AtlasUI -->|"GET static JSON & WebP ($0 FS reads)"| PublicBucket
  ContributeUI -->|"Turnstile + Auth token"| Gateway
  PersonalUI -->|"Auth token / recovery link"| Gateway
  AdminUI -->|"Owner allowlisted UID"| Gateway

  Gateway --> Core
  Gateway --> Auth
  Gateway --> FS
  Gateway --> PrivateBucket
  Gateway --> PublicBucket
  Gateway --> ChatModel
  Gateway --> ImageModel
  Gateway --> EmbedModel

  Publisher -->|"Read approved public_entries"| FS
  Publisher -->|"Write atomic atlas-snapshot.json"| PublicBucket
```

### Component Roles & Seams
- **Browser Views (strictly separate):**
  - **Public Atlas (`/atlas`):** Read-only static/CDN client. Never requires login and never queries Firestore directly.
  - **Contribution Flow (`/contribute`):** Runs the 4-step interview, photo upload, editable scene/interpretation preview, privacy toggles, and card generation.
  - **Personal Meaning Machine (`/me` and `/me/recover/[token]`):** Authenticated (anonymous UID or Google-linked) view showing the contributor's vision, memories, card versions, dynamic card-derived palette, add-memory form, and unpublish/delete controls.
  - **Owner Review Queue (`/admin/review`):** Phone-friendly approval surface gated strictly to Qing's Firebase UID/email allowlist.
- **Auth, Turnstile & Quota Gateway (`src/server/gateway/`):** Verifies Firebase ID token (or recovery token exchange), validates Cloudflare Turnstile tokens on cost-bearing actions, enforces live `config/runtime` launch mode and atomic daily spend/rate caps. Contains zero domain prose or prompt logic.
- **Pure Domain Core (`src/domain/`):** Framework-free TypeScript functions tested in milliseconds without network calls: state machine transitions, interview turn caps, locked house-style prompt composition, honest time/place normalization, retry eligibility rules, deterministic OKLCH pixel palette extraction with WCAG AA contrast checking.
- **Stores (Custody only):**
  - **Firestore:** Single source of truth for `contributors`, `visions`, `memories`, `cards`, `public_entries`, `interpretations`, `config/runtime`, and `usage_daily/{YYYY-MM-DD}`.
  - **Cloudflare R2:** Two logical prefixes/buckets with separate access policies: private prefix (signed short-lived URLs only, strictly for owner-only photos) and public CDN prefix (approved cards, explicitly consented + approved photos, and compiled `atlas/v1/snapshot.json`).
- **Offline / Background Analysis (Optional, Additive):** Python scripts or scheduled jobs may read approved entries and append new `interpretations` (clusters, resonance/contrast edges, essays) and publish optional overlay JSON files to R2 without ever modifying raw data or blocking the live app.

---

## 2. Hard Invariants (Checked in Code & Security Rules)

1. **INV-1 (Hard Private/Public Wall):** Public atlas pages never read `visions`, `memories`, `contributors`, or private R2 objects. They read only `atlas/v1/snapshot.json` and public R2 card/photo URLs derived from `public_entries`.
2. **INV-2 (Owner Review Gate):** A `public_entries/{id}` document is created only by an authenticated owner action in `/admin/review` transitioning `review.status` to `'approved'`. Automated Gemini screening only annotates `review.autoScreen` and never publishes directly.
3. **INV-3 (EXIF Stripping & Coarse Geography):** Every uploaded photo is decoded, resized (max 2048 px), re-encoded without metadata (EXIF/GPS/XMP stripped), and verified before saving to private R2. Public entries never expose fine-grained coordinates or street addresses; only coarsened centroids (`city` / `region` / `country`) with explicit `precisionKm`.
4. **INV-4 (Sacred Raw Material):** AI models never overwrite `rawStatement`, `storyText`, or `interviewTranscript`. Any machine-generated English sense or scene description is stored separately and labelled by origin (`ai_drafted` vs. `user_edited`).
5. **INV-5 (Locked House Style):** Contributors edit only `currentScenePrompt` (plain-language scene description, max 800 chars, screened before painting). Cheng's 1970s matte gouache house-style directive is appended server-side inside the prompt assembler and cannot be overridden.
6. **INV-6 (Bounded Spend & Idempotent Painting):** Every interview session enforces hard turn/length limits server-side. Every Nano Banana request requires a client-generated `idempotencyKey`, checks per-card `maxAttempts`, and atomically increments `usage_daily/{YYYY-MM-DD}` in a Firestore transaction *before* calling Nano Banana. If daily budget is exhausted, the card transitions to `'queued_budget'` cleanly instead of spending over cap.
7. **INV-7 (Immediate Unpublish & Delete Propagation):** If a contributor unpublishes or deletes an entry from `/me`, the server atomically deletes its `public_entries/{id}` doc, deletes any public photo copy in R2, and triggers an immediate `atlas-snapshot.json` rebuild.
8. **INV-8 (Runtime Gemini Compliance):** Interview turns, scene-prompt drafting, safety/PII screening, multimodal embeddings, and Nano Banana card painting all execute against the live Gemini API at runtime.

---

## 3. Consequential State Machines

### 3.1 Contribution & Public Review Lifecycle

| Current State | Event / Action | Authority | Guard / Precondition | Next State | Side Effect |
| --- | --- | --- | --- | --- | --- |
| `draft` | Complete interview + save words/time/place | Owner (`ownerUid`) | Non-empty vision or memory; within session limits | `prompt_ready` | Draft `scenePrompt`, `autoScreen` (PII/safety), extract time/place |
| `prompt_ready` | Confirm/edit prompt & privacy = `private` | Owner | Valid scene prompt | `private_saved` | Trigger card paint (or queue); never touches review queue |
| `prompt_ready` | Confirm/edit prompt & privacy = `public` | Owner | Valid scene prompt; user acknowledged any PII warnings | `pending_review` | Trigger card paint (or queue); enter `/admin/review` queue |
| `private_saved` | Toggle "Submit to public atlas" later | Owner | Card ready or skipped; PII check shown | `pending_review` | Enters `/admin/review` queue |
| `pending_review` | Owner taps **Approve** | Qing (Admin) | Admin allowlist UID verified | `approved` | Write `public_entries/{id}`; copy public photo only if `sharePhoto`; embed (`gemini-embedding-2`); rebuild `atlas-snapshot.json` |
| `pending_review` | Owner taps **Hold** | Qing (Admin) | Admin allowlist UID verified | `held` | Stays off public atlas; private page unaffected |
| `pending_review` | Owner taps **Reject** | Qing (Admin) | Admin allowlist UID verified | `rejected` | Stays off public atlas; private page unaffected (owner never shamed) |
| `held` | Owner taps **Approve** or **Reject** | Qing (Admin) | Admin allowlist UID verified | `approved` / `rejected` | Same as above |
| `approved` | Contributor toggles back to Private or Deletes | Owner | Matches `ownerUid` | `unpublished` / `deleted` | Delete `public_entries/{id}` + public R2 photo; rebuild `atlas-snapshot.json` immediately |
| `approved` | Owner taps **Unpublish** (takedown) | Qing (Admin) | Admin allowlist UID verified | `held` | Delete `public_entries/{id}` + public R2 photo; rebuild `atlas-snapshot.json` immediately |

*Every non-terminal state has an explicit exit; no user action can jump directly to `approved`.*

### 3.2 Keepsake Card Painting & Retry Lifecycle

| Current State | Event | Guard | Next State | Failure / Timeout Handling |
| --- | --- | --- | --- | --- |
| `prompt_drafted` | User edits & clicks **Paint Card** | Safety screen passes on `currentScenePrompt`; `attempts < maxAttempts`; daily budget available | `generating` | If budget cap hit -> `queued_budget` (user sees clear calm message; personal page still works without card!) |
| `generating` | Nano Banana 3 returns PNG | Valid image bytes | `ready` | Upload card + WebP thumb to R2; extract deterministic 5-colour OKLCH palette; set `selectedVersionIndex` |
| `generating` | API error / 503 | Attempt failed cleanly | `failed` | Refund daily budget counter atomically; do NOT consume user's retry allowance; allow clean Retry button |
| `generating` | Request timeout (>45s) | Outcome unknown | `failed` (marked `outcome_unknown`) | Same `idempotencyKey` prevents duplicate paint if background write completes late |
| `ready` | User edits `currentScenePrompt` & clicks **Repaint** | `attempts < maxAttempts` (engagement check + daily budget) | `generating` | Appends new `CardVersion`; previous painted versions remain selectable! |
| `ready` | User picks an earlier painted version | Valid index in `versions[]` | `ready` | Updates `selectedVersionIndex` (and updates `public_entries` + snapshot if already approved) |
| `queued_budget` | Daily budget resets or admin drains queue (optional Batch API at 50% cost) | Budget available | `generating` -> `ready` | Personal page displays card as soon as ready |

### Retry Eligibility Rule (Simple, Transparent, Anti-Abuse)
- **Standard valid contribution (guest or signed-in):** `maxAttempts = 2` (1 initial paint + 1 retry if the art missed the mark).
- **Seriously engaged contribution:** `maxAttempts = 3` (1 initial paint + 2 retries) when the contributor has written a substantive reflection (e.g., combined vision + memory >= 250 characters across non-repetitive text, passed clean safety/spam screen) AND either signed in with Google or holds a valid invite code.
- Because the contributor inspects and edits `currentScenePrompt` *before* Attempt 1, most people will nail the card on Attempt 1!

---

## 4. API Boundary Contracts (Next.js App Router)

| Endpoint | Caller & Authority | Purpose & Effects | Abuse / Cost Guard |
| --- | --- | --- | --- |
| `POST /api/auth/session` | Public browser | Ensures Firebase Anonymous UID (or verifies Google ID token); optionally exchanges invite code if `launchMode === 'invite_only'` | Turnstile check on new anonymous sessions |
| `POST /api/auth/recovery-link` | Authenticated owner | Issues one-time/rotatable high-entropy recovery token (stored SHA-256 hashed on `contributors/{uid}`) so anonymous contributors can bookmark `/me/recover/[token]` | Rate-limited per UID |
| `POST /api/interview/turn` | Authenticated owner | Runs 1 bounded Gemini interview turn (`gemini-helium` or `gemini-4-neon`) in contributor's language following [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md) | Turnstile token; max 6 turns/session; max 3,000 chars/turn; daily interview cap |
| `POST /api/media/upload` | Authenticated owner | Accepts 1 photo (<= 8 MB, JPEG/PNG/WebP/HEIC), strips EXIF/GPS server-side via `sharp`, resizes <= 2048 px, writes to private R2 | Per-UID upload quota; MIME + magic-byte validation |
| `POST /api/contributions/draft-review` | Authenticated owner | Persists raw `vision` + `memory`; runs 1 structured Gemini call to draft `scenePrompt`, extract honest `HonestTime`/`HonestPlace`, draft `plainEnglishSense` (if non-English), and run `autoScreen` (safety + PII warnings) | Strict JSON schema output; never mutates raw text |
| `POST /api/cards/paint` | Authenticated owner | Validates edited `currentScenePrompt`, appends locked Cheng house-style block server-side, paints via `gemini-nano-banana-3` (1K), extracts deterministic OKLCH palette, uploads to R2 | `idempotencyKey`; `maxAttempts`; hashed-IP + UID daily cap; atomic `usage_daily` transaction |
| `POST /api/contributions/[id]/submit` | Authenticated owner | Saves final user edits to words/time/place/English sense, sets privacy & `sharePhoto`, submits to `pending_review` if `public` | PII warning acknowledgement required if flagged |
| `PATCH /api/contributions/[id]/visibility` | Authenticated owner | Switches public <-> private, updates selected card version, or deletes entry (enforces INV-7 immediate unpublish) | Strictly checks `ownerUid === auth.uid` |
| `GET /api/me` | Authenticated owner | Loads contributor's private visions, memories, cards, and signed private photo URLs | Strictly scoped to `auth.uid` |
| `GET /api/admin/queue` | Qing (Admin UID allowlist) | Lists `pending_review` & `held` entries with `autoScreen` badges, verbatim words, English sense, card preview, and private photo preview (if `sharePhoto` requested) | Server verifies UID + email against env allowlist |
| `POST /api/admin/review/[id]` | Qing (Admin UID allowlist) | Executes `approve` / `hold` / `reject` / `unpublish`; on `approve`, writes `public_entries`, computes `gemini-embedding-2` vector in `interpretations`, and atomically rebuilds `atlas/v1/snapshot.json` on R2 | Atomic publish; rollback-safe |

---

## 5. Auth, Guest Access & Anonymous Control

- **Default zero-friction flow:** Visitors start via **Firebase Anonymous Auth** automatically in the background (no login wall, stays 100% anonymous, compliant with hackathon no-login-wall judging rules!).
- **Decoupled public identity:** Even if a contributor links **Google Sign-In** (one click via `linkWithPopup` so all anonymous entries seamlessly transfer to their Google account!), their public atlas attribution remains **Anonymous** unless they explicitly enter a public display name.
- **Anonymous return path:** Contributors who stay anonymous get a clearly explained **"Save your private return link"** button (`/me/recover/[token]`) stored as a salted SHA-256 hash on `contributors/{uid}`. Opening that link on another browser verifies the token and signs them into a fresh session bound to that UID (via Firebase Admin custom token).
- **Live Launch-Mode Control (`config/runtime` in Firestore, zero-redeploy toggle):**
  - `invite_only`: Requires a short shared friends-and-family passphrase/link param (`?invite=...`) to start an interview (ideal for the very first quiet population pass if desired).
  - `open_guest` **(Recommended for public launch & hackathon judging):** Open to anyone with invisible Cloudflare Turnstile + hashed-IP/UID limit (1 contribution / 2 card paints per guest per 24h) + global daily spend cap.
  - `google_required_for_card`: Emergency switch if a bot wave hits Turnstile; interviews and text remain open to guests, while Nano Banana card painting requires one-click Google Sign-In (public attribution still stays Anonymous).

---

## 6. Deterministic Card-Palette Extraction ($0 LLM Cost)

Right after Nano Banana 3 returns the card PNG on the server (`src/domain/palette.ts`):
1. Downsample image to `64x64` RGBA with `sharp` (~3 ms).
2. Convert pixels to **OKLCH** (perceptual lightness, chroma, hue) and run deterministic weighted k-means (k = 6, fixed seed, weighting mid-lightness saturated pigments slightly above near-white/near-black extremes).
3. Derive 5 UI CSS tokens deterministically:
   - `primaryPigment`: highest-weight chromatic gouache colour.
   - `accentPigment`: strongest distinct-hue secondary pigment (hue distance >= 40 deg from primary, else lighter/warmer sibling).
   - `paperTint`: crisp very light wash tinted 4% to 6% toward `primaryPigment` in OKLCH (preserving the clean cool cotton-paper feel, never muddy sepia!).
   - `deepInk`: very dark ink tinted subtly toward the card's shadow pigment, mathematically clamped until contrast ratio against `paperTint` is **>= 7.0:1 (WCAG AAA)**!
   - `mutedTone`: secondary caption/border tone clamped to **>= 4.5:1 (WCAG AA)** against `paperTint`.
4. Persist `palette` on `CardVersion`. Both `/me` and the card's reading sheet consume these CSS variables directly with zero extra LLM calls.

---

## 7. Cheng House-Style Prompt Composition (Protected Seam)

Before calling `gemini-nano-banana-3` (`aspect_ratio: "9:16"` cropped deterministically to `7:12`, or native `3:4` keepsake card; we will test `7:12` vs `3:4` on 3 sample prompts before locking), `src/domain/cardPrompt.ts` assembles:
1. **Subject Layer (User-Editable `currentScenePrompt`):** Plain, grounded everyday imagery from the contributor's vision + memory (no Tarot borders, no forced symbolism, no text banners).
2. **Locked House-Style Layer (Server-Appended, Immutable):** Adapted freshly for everyday life scenes from the matte gouache principles of Cheng's house style: thick opaque matte gouache on crisp cool neutral-white lightly toothed cotton paper (never sepia, never tea-stained), 1970s modernist book-and-poster illustration with quiet poetic gravity, forms carved cleanly by overlapping loaded opaque flat-bristle brush planes and dry-brush skips (no uniform black comic outlines, no glossy 3D/CGI sheen, no melodramatic god-rays or hype effects), natural un-idealized human presence (bare-faced, calm in-world gaze, zero text or borders).

*Note on hackathon disclosures:* All prompt code in this repository is written fresh for Meaning Machine; the hackathon write-up will transparently credit stylistic inspiration from Yanqing Cheng's public *Arcana* deck (`qingsworkshop.com/tarot`).

---

## 8. Owner Review Queue (Fast & Phone-Friendly)

`/admin/review` is built for <10-second mobile triage:
- Shows queue count + automated Gemini pre-screen badge (`Clean` / `PII Flag` / `Safety Flag` / `Spam Flag`) + 1-line screen note.
- Displays verbatim vision & memory (plus plain-English sense if non-English), coarse place + time, painted card, and uploaded photo (only if contributor opted `sharePhoto: true`).
- Three big thumb-friendly buttons: **Approve & Publish** | **Hold** | **Reject**.
- Optional lightweight webhook notification (e.g., private webhook URL via env var, never in repo) pings Qing when a new public submission enters the queue so she never has to poll.

---

## 9. Cost Model, Credit Protection & Ko-fi Considerations

### Marginal Cost per Complete Contribution (2027 Gemini API Rates)

| Step | Model | Est. Cost |
| --- | --- | --- |
| Interview (4 short turns) | `gemini-helium` / `gemini-4-neon` | $0.005 / $0.010 |
| Scene prompt + time/place + English sense + safety/PII screen (1 structured call) | `gemini-helium` | ~$0.003 |
| Multimodal embedding (on approve) | `gemini-embedding-2` | ~$0.0005 |
| Keepsake card Attempt 1 (1K) | `gemini-nano-banana-3` | ~$0.0336 |
| **Total (1st card, no retry)** | | **~$0.042 (Helium) to ~$0.048 (Neon)** |
| Optional Retry (per retry, 1K) | `gemini-nano-banana-3` | +$0.0336 |
| Atlas browsing (100,000 visitors) | R2 CDN static JSON + WebP | **$0.00** |

### Budget Scenarios & Circuit Breakers
- **100 contributions (friends & family + early wave, assuming 25% retry rate):** **~$5.30**
- **500 contributions:** **~$26.50**
- **1,000 contributions:** **~$53.00**
- **Hard Spend Protection:** `config/runtime.dailyCardBudget` (e.g. default `150` cards/day = ~$5/day during early testing, adjustable live in Firestore!). If hit, browsing and interviews stay 100% live and cards queue gracefully (`queued_budget`, drainable via Nano Banana Batch API at 50% discount = $0.017/card if desired!).

### Ko-fi Link & Hackathon Rules
- Hackathon rules strictly forbid **paywalls** or gating any feature behind payment or login during judging.
- A purely passive, voluntary support link (e.g. "Help keep the community API credits topped up" on Ko-fi) **never gating any feature** is low-risk in the GitHub `README.md` or social posts; to stay 100% zero-risk during the Jan 10 to Jan 15 judging window, keep it out of the core contribution flow (or in `README.md` / quiet About footer only after checking the Cerebral Valley waiver wording).

---

## 10. Change Cases Tested on Paper

| Future Change | Impact on Architecture |
| --- | --- |
| Add resonance/contrast web & "View from your frame" on Atlas | **Takes as addition:** offline or runtime job reads `interpretations` (`gemini-embedding-2` vectors) and writes `atlas/v1/relations.json` to R2; Atlas UI adds optional layer. Zero schema migration. |
| Add Forest / Tapestry / Cosmos personal lenses | **Takes as addition:** `/me` reads existing `visions`, `memories`, `cards`; purely new client views. |
| Switch interview model (`gemini-helium` <-> `gemini-4-neon`) | **Config change:** 1 field in `config/runtime` or env var. |
| Tighten guest spam control if viral | **Config change:** flip `config/runtime.launchMode` to `google_required_for_card` and lower `dailyCardBudget` live with zero redeploy. |
| Run Python clustering/analysis offline | **Takes as addition:** Python script reads Firestore `public_entries` + `interpretations`, writes derived overlay JSON to R2. Live interactive app remains 100% independent. |
