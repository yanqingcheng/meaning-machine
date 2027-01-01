# System-Level Design (Architecture v1)

`[Status: Synced v1 reflecting all 7 locked flows, 3 planes, sprites-only public atlas, live vs. async worker split, security pillars, telemetry/runway, and legal/privacy requirements.]`

## 1. Context & Component Boundaries

Meaning Machine runs on **Next.js App Router on Firebase App Hosting (Google Cloud Run)** + **Firebase Auth** + **Firestore (strictly behind `src/server/store/`)** + **Cloudflare R2 CDN** + **Cloudflare Turnstile** + **Google Gemini API (runtime)**. Interactive user flows never depend on any local machine.

```mermaid
flowchart LR
  subgraph Client["Browser (Mobile & Desktop)"]
    AtlasUI["Public Atlas Landing (/) - 3 Planes"]
    ContributeUI["Interview, Prompt Editor & Endorsement (/contribute)"]
    PersonalUI["Personal Page (/me, /me/recover/[token])"]
    AdminUI["Owner Review & Telemetry (/admin)"]
  end

  subgraph EdgeCDN["Cloudflare R2 + Global CDN"]
    PublicBucket["Public CDN (cards, sliced sprites, approved photos, atlas/v1/snapshot.json)"]
    PrivateBucket["Private Bucket (EXIF-stripped user photos, signed URLs)"]
  end

  subgraph AppServer["Next.js App Router API (Firebase App Hosting / Cloud Run)"]
    Gateway["Auth, Turnstile, Invite & Budget Gateway"]
    Core["Pure Domain Core (src/domain/)"]
    StorePort["Storage Port (src/server/store/)"]
    Publisher["Atlas Snapshot Publisher"]
  end

  subgraph Stores["Firebase (Zero Direct Client DB Access)"]
    Auth["Firebase Auth (Anonymous + Google)"]
    FS["Firestore (normalized collections + config/runtime)"]
  end

  subgraph Gemini["Google Gemini API (Live Runtime)"]
    ChatModel["Gemini Helium / 4 Neon (interview, scene/sprite prompt draft)"]
    ImageModel["Nano Banana 3 (keepsake card + 3x2 sprite sheet)"]
    EmbedModel["Gemini Embedding 2 (multimodal vectors)"]
  end

  subgraph AsyncOps["Optional Async Worker & Bot"]
    Worker["Async Worker CLI (screening, 5-lang translations, analysis)"]
    BotHook["Signed Webhook Ping (REVIEW_WEBHOOK_URL)"]
  end

  AtlasUI -->|"GET static JSON & WebP ($0 DB reads, global edge)"| PublicBucket
  ContributeUI -->|"Turnstile + Auth token"| Gateway
  PersonalUI -->|"Auth token / recovery link"| Gateway
  AdminUI -->|"Owner allowlisted Google UID"| Gateway

  Gateway --> Core
  Gateway --> StorePort
  Gateway --> Auth
  Gateway --> PrivateBucket
  Gateway --> PublicBucket
  Gateway --> ChatModel
  Gateway --> ImageModel
  Gateway --> BotHook

  StorePort --> FS
  Publisher --> StorePort
  Publisher --> PublicBucket

  Worker -->|"Service account (runs on quotas or API)"| StorePort
  Worker --> EmbedModel
  Worker --> BotHook
```

### Component Roles
- **Browser Views:**
  - **Public Atlas (`/`):** Landing page, read-only CDN client, zero login required. Switches between **Memories** (with time slider), **2027**, and **Ideal Life** planes; clear **"Add your own"** (or **"Your page"**) action.
  - **Contribution Flow (`/contribute`):** Runs the 6-step flow ([docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md)): 3 anchor prompts (up to 4 memories + optional 2027 intention), time/place form, editable words & art prompts, card + sprite sheet painting, visual endorsement toggles, BYOK repaint, and legal/privacy confirmation.
  - **Personal Page (`/me`):** Card-tinted keepsake page showing card, sprites, entries, "+ Add a memory" (free text/photo; optional BYOK sprite), private return link, optional Google Sign-In link, unpublish, JSON data export, and full account delete.
  - **Owner Control Surface (`/admin`):** Phone-friendly **Review Queue** tab + **Health, Funnel & Spend Runway** tab, gated strictly to Qing's allowlisted Google UID.
- **Pure Domain Core (`src/domain/`):** Zero-network TypeScript modules with fast unit tests: state transitions, anchor-prompt constants, Cheng house-style prompt assembly, deterministic OKLCH pixel palette extraction (WCAG contrast clamped), sprite-sheet grid slicing coordinates, honest time/place normalization, and public-projection sanitizer.
- **Storage Port (`src/server/store/`):** Single typed repository interface hiding Firestore (`contributorsStore`, `contributionsStore`, `entriesStore`, `cardsStore`, `invitesStore`, `telemetryStore`, `publicAtlasStore`). **Never import Firebase Admin / Firestore SDK outside `src/server/store/`.**
- **Async Worker CLI (`scripts/worker/`):** Decoupled script that polls `pending_screening` contributions, runs safety/spam/PII screening + 5-language translations (`en`, `zh-Hans`, `es`, `ja`, `fr`) using either configured subscription/local runner or Gemini API, moves items to `pending_review`, and fires `REVIEW_WEBHOOK_URL`. Interactive UX stays 100% independent of worker availability; if worker is paused, `/admin/review` can trigger on-demand Gemini API screening/translation with one tap.

---

## 2. Hard Invariants (Enforced in Code, Types & Tests)

1. **INV-1 (Hard Private/Public Wall):** Public atlas pages never touch `contributors`, `contributions`, `entries`, or private R2 objects. They read only `atlas/v1/snapshot.json` and public R2 URLs derived from `public_entries`.
2. **INV-2 (Owner Review Gate):** `public_entries` documents are created only by an allowlisted owner action in `/admin/review`. Automated screening only annotates `review.autoScreen`.
3. **INV-3 (EXIF Stripping & Coarse Geography):** Every uploaded photo is decoded via `sharp`, magic-byte verified, resized <= 2048 px, and re-encoded stripped of EXIF/GPS/XMP before saving to private R2. Public pins expose only coarse centroids + `precisionKm`.
4. **INV-4 (Sacred Raw Material):** AI pipelines never overwrite `rawText` or `interviewTranscript`. Translations live in `entries.translations` clearly labelled.
5. **INV-5 (Locked House Style):** Contributors edit only plain-language scene/sprite prompts (max 800 chars, screened before painting). Cheng's 1970s matte gouache directive is appended server-side and cannot be overridden.
6. **INV-6 (Bounded Spend, Idempotent Painting & Zero-Storage BYOK):** Every interview enforces turn/char caps. Every project-funded Nano Banana call checks `idempotencyKey`, single-free-paint guard, per-guest quota, and atomic `usage_daily` transaction *before* calling the API (degrading cleanly to `queued_budget` when capped). Optional BYOK keys arrive only via `X-User-Gemini-Key` header for a single request and are **never logged or persisted**.
7. **INV-7 (Immediate Unpublish, Export & Delete):** Unpublishing or deleting from `/me` immediately removes `public_entries` docs, deletes public R2 photo copies, and rebuilds `atlas/v1/snapshot.json`. Full account deletion purges private Firestore docs and R2 media.
8. **INV-8 (Live Runtime Gemini Compliance):** All interactive Gemini calls (interview, prompt drafting, card + sprite sheet painting) execute live against the Gemini API from Firebase App Hosting (Cloud Run) with zero local-machine dependency.
9. **INV-9 (Explicit Contributor Art Endorsement & Sprites-Only Atlas):** No AI-painted card or sprite ever goes public without the contributor visually seeing and explicitly endorsing it. Public atlas pins require an endorsed sprite (`endorsedForPublic === true`); un-sprited entries never appear on the public map.

---

## 3. Live vs. Async Work Split

| Task | Runs Where | Model / Engine | Why |
| --- | --- | --- | --- |
| Multilingual interview (Steps 1 to 3) | Live (App Hosting / Cloud Run) | `gemini-helium` or `gemini-4-neon` | Instant interactive quality; satisfies runtime Gemini rule |
| Scene & sprite prompt draft + time/place parse | Live (App Hosting / Cloud Run) | `gemini-helium` | User edits prompts before painting |
| Keepsake card + `3x2` sprite sheet painting | Live (App Hosting / Cloud Run) | `gemini-nano-banana-3` (1K) | Immediate visual endorsement before sharing |
| Deterministic card palette & sprite slicing | Live (App Hosting / Cloud Run, `sharp`) | Pure code ($0) | <20 ms, zero LLM cost, WCAG contrast guaranteed |
| Pre-publish safety / spam / PII screening | Async Worker (or on-demand API) | Subscription worker -> Gemini API fallback | Offloads async tokens; feeds `/admin/review` |
| 5-language public translations (`en/zh-Hans/es/ja/fr`) | Async Worker (or on-demand API) | Subscription worker -> Gemini API fallback | High-quality translations without bloating live API spend |
| Multimodal embeddings & future atlas interpretations | Async Worker / Publish hook | `gemini-embedding-2` + Python/TS | Additive `interpretations` layer |

---

## 4. State Machines (Consequential Lifecycles)

### 4.1 Contribution & Review Lifecycle
`draft` -> `prompts_ready` -> `art_painted` -> (`private_saved` | `pending_screening` -> `pending_review` -> `approved` | `held` | `rejected`) -> `unpublished` / `deleted`.
- Contributors can switch `private_saved` -> `pending_screening` anytime once at least one sprite is endorsed.
- Only owner action in `/admin/review` transitions `pending_review` / `held` -> `approved` (publishing endorsed sprites + optional card + optional photo to `public_entries` and rebuilding `atlas/v1/snapshot.json`).
- Contributor unpublish/delete or admin takedown from `approved` immediately removes `public_entries` and rebuilds `atlas/v1/snapshot.json` (INV-7).

### 4.2 Painting Lifecycle (Card & Sprite Sheet)
`prompt_drafted` -> `generating` -> (`ready` | `queued_budget` | `failed`).
- Free project-funded paint runs once per contribution (`fundingSource: 'project_free'`). Transient API failure/503 refunds the atomic budget counter and allows retrying the failed paint without burning allowance; timeout (>45s) marks `outcome_unknown` and guards via `idempotencyKey`.
- Optional BYOK repaint (`fundingSource: 'byok'`) appends a new version and lets the contributor pick `selectedVersionIndex` before endorsing for public sharing.

---

## 5. Security Architecture (3 Pillars)

1. **Account & Dependency Protection:**
   - Strictly scoped credentials: R2 token restricted to project buckets only; Gemini API key server-side only (never `NEXT_PUBLIC_`); Firebase Admin service account scoped to this project; `apphosting.yaml` sets explicit `maxInstances` cap + Cloud Billing alerts; MFA enabled on Firebase, Cloudflare, and Google Cloud.
   - Signed webhooks (`X-MM-Signature` HMAC-SHA256) on `REVIEW_WEBHOOK_URL`.
2. **Public Repo Hygiene:**
   - Automated check (`npm run check`) + CI check blocking `.env` files, API key patterns, private URLs/paths, internal bot names, and em dashes before push.
3. **Hardening Against Active Attackers (Hack / DDoS / Bad Content):**
   - **Firestore Rules = Deny All Direct Client Access:** Every read/write goes through Next.js API routes verified by Firebase Admin SDK and parsed with strict Zod schemas (no raw client queries, no field injection).
   - **DDoS & Wallet-Drain Defense:** Public atlas & media served from Cloudflare R2 CDN ($0 egress, absorbed at edge); Cloudflare Turnstile on session start & cost-bearing routes; hashed-IP + UID rate limits; atomic daily spend caps in Firestore; live `config/runtime.launchMode` toggle (`invite_only` | `open_guest` | `google_required_for_card`).
   - **Bad Content & XSS/Upload Defense:** Strict CSP headers; React auto-escaping (zero `dangerouslySetInnerHTML`); magic-byte MIME check + `sharp` full re-encode on uploads (neutralizes polyglots, SVGs, EXIF payloads); locked server-side house-style prompt wrapper; automated screening + mandatory human review gate; quiet **"Report / request removal"** button on every public pin.

---

## 6. Telemetry, Spend Runway & Legal/Privacy Flows

### Owner Control Panel (`/admin`, Phone-Friendly)
1. **Review Queue Tab:** Pending submissions with screening badges, verbatim text + 5-lang translations, sprites, optional card, optional photo (with checkbox to hold back just the photo), and one-tap **Approve & Publish / Hold / Reject** + **Unpublish** for live items + **Abuse Reports** queue.
2. **Health, Spread & Runway Tab (Zero-PII Aggregate Telemetry):**
   - **Uptake & spread:** Daily contributions, referrer/UTM breakdown, and invite-tree leaderboard (which invite codes / shared card links brought in new contributors).
   - **Bounce funnel:** Landed -> started -> vision -> memories (1 to 4) -> 2027 wish -> edited prompt -> painted -> endorsed -> submitted public vs kept private.
   - **Craft signals:** Prompt-edit rate and art-endorsement rate.
   - **Spend & runway projections:** Live daily Gemini/Nano Banana spend + simple projection curves showing estimated days remaining against configured free tiers and credit budgets (Gemini credits, Firestore reads/writes, R2 storage, Firebase App Hosting / Cloud Run monthly free allowances), with automated webhook alerts at 50%, 80%, and 100%.

### Legal & Privacy Endpoints & Pages
- `/privacy` and `/terms`: plain-English privacy notice, Gemini API paid-tier data handling disclosure, async processor disclosure, revocable non-exclusive licence terms, contact/takedown instructions.
- `GET /api/me/export`: one-click JSON export of all contributor data (GDPR/CCPA portability).
- `DELETE /api/me/account`: full cascade delete across Firestore, private/public R2 objects, and immediate public atlas snapshot rebuild.
- `POST /api/atlas/report`: public report/takedown request on any reading sheet -> logs to `abuse_reports` + fires `REVIEW_WEBHOOK_URL`.

---

## 7. Cost Model (Per Contribution, 2027 Rates)

| Component | Model / Service | Est. Cost |
| --- | --- | --- |
| Interview (4 to 6 short turns) | `gemini-helium` / `gemini-4-neon` | $0.005 / $0.010 |
| Prompt draft + time/place parse | `gemini-helium` | ~$0.003 |
| Keepsake card (1K) | `gemini-nano-banana-3` | ~$0.0336 |
| `3x2` sprite sheet (up to 6 sprites, 1K) | `gemini-nano-banana-3` | ~$0.0336 |
| Async screening & 5-lang translation | Local/subscription worker (or ~$0.004 API) | $0.00 (or ~$0.004) |
| Atlas browsing (100,000+ visitors) | Cloudflare R2 CDN | **$0.00** |
| **Total per full contribution** | | **~$0.075 to $0.080** (~$7.50 / 100 users; ~$75 / 1,000 users) |

---

## 8. Architecture Assumptions & Upgrade Seams

| Assumption in v1 | Where it holds | Upgrade seam if exceeded |
| --- | --- | --- |
| Firestore as primary DB (co-located with Firebase App Hosting / Cloud Run, always warm, zero cold-start) | Up to thousands of users, public atlas on R2 CDN, small friend circles (<= 30 friends) | Swap `src/server/store/` adapter to serverless Postgres (e.g. Neon or Cloud SQL) + 1 migration script; zero domain/UI rewrite |
| Compiled `atlas/v1/snapshot.json` on R2 | Up to ~5,000 to 10,000 public pins (~2 to 4 MB gzipped) | Split into per-plane / geographic tile chunks (`atlas/v1/{plane}/{tile}.json`) on R2 |
| Invite-only personal codes during testing | Initial friends & family population wave | Flip `config/runtime.launchMode` to `'open_guest'` (zero redeploy) before hackathon judging |
| BYOK for repaints & Memory #5+ art | Hackathon window (no paywall allowed) | Swap or pair with optional payment/tip checkout post-judging (or if organizer Q&A approves) |
