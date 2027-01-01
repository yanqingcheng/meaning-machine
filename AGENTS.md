# AGENTS.md

Read this file first before planning, coding, or reviewing anything in this repository.

## 1. Read Order (3-Minute Orientation)

1. [INTENT.md](INTENT.md) - Pinned owner decisions vs. open ideas vs. provisional proposals.
2. [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md) - Exact owner-written anchor prompts, anti-AI voice rules, and contribution flow.
3. [docs/DATA-MODEL.md](docs/DATA-MODEL.md) - Normalized Firestore collections, 3 planes, privacy wall, and storage port boundary.
4. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) - System boundaries, hard invariants, security, telemetry, and live vs. async split.
5. [docs/OWNER-LOG.md](docs/OWNER-LOG.md) - Append-only verbatim log of Yanqing Cheng's (Qing's) words. Check it before attributing any decision to the owner; never rewrite or delete earlier entries.

## 2. Priority Dimensions (Tie-Breaker Order)

When tradeoffs collide, resolve them in this order:

1. **P1 - Safety, Privacy, Security & Hackathon Eligibility (Hard Red Lines):**
   - **Public repo:** Never commit API keys, secrets, `.env` files, PII, private URLs, local machine paths, private bot/tool names, or internal scratch notes.
   - **Hackathon rules ([docs/hackathon.md](docs/hackathon.md)):** 100% original work built Dec 31, 2026 to Jan 10, 2027 (never copy code or assets from earlier projects); must call the Gemini API live at runtime; zero paywall or forced login wall during judging (Jan 10 to 15, 2027).
   - **Hard privacy & moderation invariants:** Zero direct browser access to Firestore; EXIF stripped server-side on all uploads; hard wall between private data and `public_entries`; owner review gate before publishing; contributor must visually OK every piece of AI art before it goes public; hard daily API spend circuit breakers.
2. **P2 - Philosophical Integrity & Voice (The Soul):**
   - Defend each contributor's own frame. Never homogenize people into generic AI categories or therapy-speak.
   - Never overwrite raw contributor words. Keep Qing's anchor prompts verbatim.
   - Keep Gemini follow-ups short, open, and high-level; **never** ask overly specific or clever questions that impose an unwanted frame.
   - Keep Cheng's 1970s matte gouache house-style directive locked server-side so the collective artwork stays cohesive.
3. **P3 - Visual Craft, Smoothness & Delight:**
   - Public Atlas (`/`) is awe-inspiring and quiet (*Poems Atlas* lineage), not a dashboard. Sprites-only pins on 3 planes (Memories, 2027, Ideal Life).
   - Personal page (`/me`) is simple, tactile, and tinted deterministically from the contributor's painted card ($0 extra LLM cost).
   - Fast worldwide via Cloudflare R2 CDN for public reads; always-warm co-located Firestore for interactive routes.
4. **P4 - High Velocity Without Bloat or Repo Cruft:**
   - Ship vertically in clean increments. Do not invent process gates, speculative abstractions, or extra docs.
   - Keep scratch files, logs, and agent diaries outside this public repository.
5. **P5 - Clean Extensibility (No Dead Ends):**
   - Keep **all** database access behind `src/server/store/` (never scatter Firestore calls in routes/UI).
   - Keep entry `kind` (`ideal | memory | wish_2027`) and `visibility` (`private | friends | public`) generic and normalized so new planes and social features (friends' cards, friends' timelines) plug in cleanly.
6. **P6 - Spend Control & Owner Visibility:**
   - Offload async screening/translation cleanly via worker scripts while keeping the interactive app 100% independent of any local machine.
   - Maintain accurate funnel, spread/invite-tree, and spend-runway telemetry in `/admin`.

## 3. Architecture Tripwires (STOP & Flag to Qing Before Coding!)

If a requested feature crosses any boundary below, **stop and tell Qing plainly before implementing**:

| If Qing asks for... | Assumption crossed | What to flag / propose |
| --- | --- | --- |
| Friends' timelines across >30 friends, complex social joins, or rich ad-hoc SQL analytics | Firestore has no joins and caps `IN` queries at 30 items | Propose swapping the `src/server/store/` adapter from Firestore to serverless Postgres (Neon via Vercel Marketplace) + 1 migration script |
| Paygating retries, paid tiers, or login-gating core features before Jan 16, 2027 | Hackathon rules forbid paywalls / login walls during judging | Flag the judging-window conflict; keep BYOK / free core flow during judging or confirm organizer Q&A approval first |
| Auto-publishing public entries or painting map sprites after submission without user preview | Violates owner review gate (INV-2) or contributor art endorsement (INV-9) | Confirm explicitly whether Qing wants to relax that invariant |
| Any interactive user feature that depends on a local machine being online | Violates hackathon runtime verification and INV-8 | Keep interactive features 100% hosted on Vercel + Gemini API; only async background workers may run externally |
| Copying code, prompts verbatim, or art assets from earlier projects | Violates hackathon "New Work Only" disqualifier | Write fresh original code and prompts; credit prior public stylistic inspirations only in disclosures |
| Adding a third-party analytics tracker or non-essential cookies | Violates privacy-first / zero-tracker design | Use first-party aggregate telemetry in `/admin` or flag cookie-consent requirements |

## 4. Engineering & Verification Habits

- **Enforce invariants in code & tests, not prose:** Put pure rules (state transitions, prompt assembly, palette extraction, geo/time normalization, public-projection stripping) in `src/domain/` with fast unit tests.
- **No em dashes (U+2014)** in publishable copy, UI strings, or documentation.
- **Keep `README.md` accurate** as the project evolves.
- **Owner-decision discipline:** Never silently edit pinned decisions in `INTENT.md` or rewrite `docs/OWNER-LOG.md`. Append new owner decisions verbatim to `docs/OWNER-LOG.md` (redacting private details) and mark new agent ideas explicitly as provisional proposals.
- **Right-sized verification:** Run typecheck + unit tests + secret/hygiene scan before committing; visually inspect desktop + mobile UI for UI work; get fresh-eyes review on security, auth, spend caps, privacy wall, and prompt/art pipelines.
