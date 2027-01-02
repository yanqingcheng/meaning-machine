# AGENTS.md

## Hard boundaries (every session)

1. **Public repository:** Never commit secrets, `.env` files, personal data, private URLs, local machine paths, private bot/tool names, or internal scratch files.
2. **Hackathon eligibility ([docs/hackathon.md](docs/hackathon.md)):** Original work built Dec 31, 2026 to Jan 10, 2027 only (never copy code or assets from earlier projects); must call the Gemini API live at runtime; no paywall or forced login wall during judging (Jan 10 to 15, 2027).
3. **No em dashes (U+2014)** in publishable copy, UI strings, or documentation.

## Priority order when tradeoffs collide

1. **Safety, privacy, security, and hackathon eligibility** (hard red lines above, private/public wall, owner review gate, contributor visual OK of every public artwork, EXIF stripping, daily spend caps).
2. **Philosophical integrity and voice** (preserve each contributor's own frame and verbatim words; open, non-AI follow-ups; server-locked matte gouache house style).
3. **Visual craft and smoothness** (quiet, awe-inspiring atlas; fast edge CDN reads; card-tinted personal page).
4. **Velocity without cruft** (vertical slices; no speculative abstractions or public-repo bloat).
5. **Clean extensibility** (keep all DB access behind `src/server/store/` so Firestore can swap to Postgres cleanly; keep entry `kind` and `visibility` generic).
6. **Spend control and owner visibility** (live spend caps, BYOK escape hatch, funnel and budget-runway telemetry in `/admin`).

## Open only what your task touches

- If you are about to make a product, scope, or priority decision, read [INTENT.md](INTENT.md).
- If you are about to touch the interview, prompts, voice rules, or contribution flow, read [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md).
- If you are about to touch schemas, planes, sharing controls, or `src/server/store/`, read [docs/DATA-MODEL.md](docs/DATA-MODEL.md).
- If you are about to touch API routes, auth, security, telemetry, R2/Firestore, or async workers, read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- If you are about to touch text analysis, embeddings, semantic maps, or collective lenses, read [docs/SEMANTIC-CARTOGRAPHY.md](docs/SEMANTIC-CARTOGRAPHY.md).
- If you are about to check or record what Qing actually decided, read [docs/OWNER-LOG.md](docs/OWNER-LOG.md) (append-only; never rewrite earlier entries).

## Architecture tripwires (flag to Qing before coding)

| If a request asks for... | Assumption crossed | What to propose |
| --- | --- | --- |
| Friends' timelines over >30 friends, social joins, or ad-hoc SQL analytics | Firestore has no joins and caps `IN` queries at 30 items | Swap `src/server/store/` adapter from Firestore to serverless Postgres (e.g. Neon or Cloud SQL) + migration script |
| Paygating retries, paid tiers, or login-gating core features before Jan 16, 2027 | Hackathon judging forbids paywalls and login walls | Keep BYOK / free core flow during judging or confirm organizer Q&A approval |
| Auto-publishing public entries or publishing un-previewed AI art | Violates owner review gate or contributor visual endorsement | Confirm explicitly before relaxing either invariant |
| Any live interactive feature depending on a local machine | Violates hackathon runtime verification | Keep interactive paths on Firebase App Hosting (Cloud Run) + Gemini API; only async workers run externally |

## Code boundaries

- Put all database calls inside `src/server/store/` (never import Firestore in routes or UI) because migrating to Postgres later depends on this seam.
- Enforce product invariants with TypeScript types and unit tests in `src/domain/` rather than adding prose cautions here.
