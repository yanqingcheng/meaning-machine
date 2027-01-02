# Meaning Machine: Intent

Living product intent document. Every owner commitment traces to [docs/OWNER-LOG.md](docs/OWNER-LOG.md).

This document keeps three things strictly apart:
1. **Settled decisions (pinned by Qing)** - commitments Qing has already made.
2. **Owner's open ideas** - possibilities Qing floated without locking yet.
3. **Team proposals (provisional)** - drafts awaiting Qing's review; replaceable until locked.

For priority tie-breaker order and architecture tripwires, see [AGENTS.md](AGENTS.md).

---

## 1. Philosophical Stance (Pinned by Qing)

> "The goal of the practice is to have a good life, in the most broad and ordinary sense, on your terms, in your words, in your frame, or in no frame."
> Mark Lippmann, *Meditation from Cold Start to Complete Mastery* (`meditationbook.page`)

Meaning Machine asks the hackathon's prompt (*"What does the future you want look like?"*) to people all over the world. We ground our asks in personal meaning: whether it's concrete, mundane detail or grand, sweeping narratives, all perspectives are welcome.

From Qing's kickoff ([docs/OWNER-LOG.md](docs/OWNER-LOG.md), 2027-01-01):

- **Stay human, individual, and self-aligned.** At a moment when LLMs blur perspectives into one homogenized average and social algorithms pull attention with the current, Meaning Machine defends each person's right to their own good life, goodness, salience, and meaning, in their own frame.
- **Grounded in personal meaning across every register.** Inspired by Mark Lippmann's *"normal ideal day"*, Marie Kondo's everyday concrete visualization, and David Chapman's *Meaningness* ("meaning is a quality, not a thing"): whether small, mundane rituals or grand, sweeping narratives, every perspective is welcome.
- **Resonance AND difference, never one blurred consensus.** People see diversity, uniqueness, and idiosyncrasy across the world while meaningfully privileging their own perspective.
- **Awe-inspiring collective feeling, honest about uncertainty.** Carried from *Poems Atlas*: *"make it awe inspiring and magnificent. I want people to feel the collective history of human feeling."* Original languages stay primary, and approximate times or places stay visibly honest.

### Public description (canonical copy, pinned 2027-01-02)

`[Editorial: Lightly cleaned up from Qing's dictation in docs/OWNER-LOG.md (2027-01-02) for use in README, About pages, and public descriptions. Keep Qing's wording intact.]`

> The Meaning Machine is a collaborative project that invites you to share with the world what a good life means for you, what you find meaningful, and your hopes for 2027.
>
> The Meaning Machine will make you an individual piece of artwork based on what you share. You will also join the globe with illustrated map pins inspired by your contributions. As more contributions are added, the Meaning Machine will grow and create new explorable artistic representations of the full complexity and diversity of what is meaningful to the people around the world who have taken part in the project.
>
> The Meaning Machine is a project by [Yanqing Cheng (Qing)](https://yanqingcheng.com), created as part of the [Gemini New Year's Hackathon 2027](https://cerebralvalley.ai/e/gemini-new-year-hackathon). The theme of the hackathon is *"What does the future you want look like?"* Meaning Machine turns this question to all of you, to visualise what it could all mean together.

Suggested closing links for public pages: **"Explore the world"** (`/`) and **"Contribute your own"** (`/contribute`).

---

## 2. Settled Decisions (Pinned by Qing)

`[Editorial: All items below trace to docs/OWNER-LOG.md (2027-01-01).]`

### Product shape & planes
- **Public Meaning Atlas (`/`) is the landing page**, with a clear **"Add your own"** button (or **"Your page"** once you have contributed). Keep the **Meaning Atlas** view and the **Personal Meaning Machine** view separate.
- **Three extensible planes on the Atlas:**
  1. **Memories plane:** lived memories across time and space (with a time slider).
  2. **2027 plane:** New Year intentions, goals, hopes, or wishes for 2027 (shareable New Year globe).
  3. **Ideal Life plane:** visions of a normal ideal day, placed by *"Where does this vision take place?"* (not where the user lives now, since someone might want to move; supports "nowhere specific").
- **First-time contribution supports up to 6 entries on one sprite sheet:** 1 Ideal Life vision + 1 optional 2027 intention/hope + 1 to 4 Memories (story, photo, or both). Adding more memories later is always supported (extensible 1-to-many model).
- **Initial Atlas is basic and universal**, designed to add richer interpretive layers progressively as real contributions arrive.

### Interview, voice & languages
- **Three owner-authored anchor prompts (verbatim, locked in [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md)).**
- **No overly specific, cute, or frame-imposing follow-ups.** Keep Gemini follow-ups short, open, and high-level (e.g., *"What do you see, hear, and smell?"*, *"Can you tell me more about what was happening in this moment?"*, *"What makes this moment matter to you?"*).
- **Do not quote prose verbatim from earlier Meaning Machine docs** (early LLM output, not Qing's voice).
- **Interview model:** Use a capable Gemini model (`gemini-helium` or `gemini-4-neon`).
- **Multilingual:** Contributors write in any language and their original words stay primary. Site UI and async public translations launch in **5 common languages**: English (`en`), Simplified Chinese (`zh-Hans`), Spanish (`es`), Japanese (`ja`), and French (`fr`).

### Art, endorsement & sprites-only map
- **Two visual artifacts in Qing's house style** (1970s modernist opaque matte gouache, crisp cool neutral-white paper, zero sepia, zero AI clichés; Nano Banana 3):
  1. **Personal Keepsake Card:** unified painting incorporating their ideal and memories (also drives deterministic zero-LLM colour theming on their personal page).
  2. **Sprite Sheet (up to 6 sprites on one `3x2` 1K sheet):** separate hand-painted gouache charms for their ideal, optional 2027 wish, and each memory (1 to 4), used as map pins.
- **View and edit drafted art prompts & extracted metadata BEFORE painting** (house-style directive stays locked server-side).
- **Hard endorsement invariant:** Contributors must visually OK every piece of AI art (card and each sprite) before it can go public. No un-endorsed art ever goes public.
- **Sprites-only public atlas:** Do not place non-sprite fallback pins on the public map.
- **Optional public keepsake card:** Contributors choose whether to include their keepsake card on their public pin (separate from uploaded photo opt-in, which defaults off).
- **Clicking a public pin** opens that entry's keepsake reading sheet and lets visitors flip to that person's other approved public memories (no social profile needed for v1).
- **No built-in free retries for v1 ("what you see is what you get"), plus optional BYOK:** First paint uses the project's Gemini API key; contributors who want to repaint or paint sprites for later Memory #5+ can optionally use their own Gemini API key (BYOK, $0 cost, zero paywall).

### Moderation, invites, telemetry, legal & stack
- **Review-gate all public atlas updates:** Async screening + translation prepares each submission; Qing approves/holds/rejects quickly from `/admin/review`, with a signed webhook ping (`REVIEW_WEBHOOK_URL`) wired for her notification bot.
- **Invite-only with personal invite codes during initial testing** (each person gets their own invite(s)), flipping cleanly to `open_guest` (with Turnstile + daily caps) before hackathon judging.
- **Stay on Next.js on Firebase App Hosting (Google Cloud Run) + Firebase Auth + Firestore + Cloudflare R2** (single Google Cloud/Firebase region, zero DB cold-start sleep, generous monthly Cloud Run & Build free allowances on Blaze, zero egress on R2), **strictly behind a thin `src/server/store/` repository seam** with normalized data so migrating to Postgres later is a clean adapter swap if social timelines outgrow Firestore.
- **Live vs. Async split:** Interactive contribution & personal experience runs 100% live on Firebase App Hosting + Gemini API (zero local-machine dependency); async screening, translations, and analysis can run via external worker scripts using existing quotas early on and swap to hosted APIs as needed.
- **Telemetry & spend control:** Owner visibility into uptake, viral spread / invite trees, funnel bounce-offs, craft edit/endorse signals, live daily spend, and projected runway until free tiers or credit caps run out.
- **Legal, privacy & security from day one:** Hard private/public wall, zero direct browser DB access, EXIF stripping, plain-English privacy notice, 18+ age bar, third-party photo consent, revocable content licence, one-click unpublish / JSON export / full account delete, and public report/takedown link.

---

## 3. Owner's Open Ideas (Not Yet Locked)

- **Collective resonance & non-resonance views (Semantic Cartography):** Five code-painted lens families pencilled in ([docs/SEMANTIC-CARTOGRAPHY.md](docs/SEMANTIC-CARTOGRAPHY.md)) to start building once we have a few dozen real contributions: **Archipelago**, **Three shores**, **Your perspective**, **The long walk**, and an **Illustrated Meaning Cloud** (word-cloud-inspired art celebrating shared human anchors alongside individual frames), with embeddings computed over canonical English or a languageless space behind the scenes while original words stay primary on screen.
- **Redrawing the global map based on what's on it:** Post-seed visual experiment (e.g., painting/tinting the world map from the pigments and motifs of real contributions).
- **Social network expansion:** Collecting friends' cards on your page, seeing visions side by side, friends' timelines and `friends`-only visibility if traction resonates during the 10-day window (architecture keeps clean seams ready; see tripwires in `AGENTS.md`).
- **Longer-term personal lenses:** Forest / Tapestry / Cosmos and Meaning Mirror (deferred beyond the simple, gorgeous card-tinted initial personal page).
- **Optional Ko-fi / paid retries:** Pending hackathon organizer Q&A; strictly zero paywall during judging.

---

## 4. Team Proposals (Provisional - Next Step)

- **Next design milestone:** Visual & UX sketches for the **Initial Personal View (`/me`)** and **Initial Meaning Atlas View (`/`)** (3 planes + sprite pins + keepsake reading sheet), plus a quick Nano Banana 3 craft test of 2 to 3 everyday good-life cards & a `3x2` gouache sprite sheet before coding.
- **Target delivery sequence:** (1) Personal & Atlas view designs -> (2) Implement MVP + `/admin/review` + telemetry -> (3) Invite-only launch to friends & family to populate the map -> (4) Iterate on real data & flip to `open_guest` ahead of Jan 10 submission.
