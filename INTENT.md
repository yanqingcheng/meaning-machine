# Meaning Machine: Intent

Living product intent document. Every owner commitment traces to [docs/OWNER-LOG.md](docs/OWNER-LOG.md).

This document keeps three things strictly apart:
1. **Settled decisions (pinned by Qing)** - commitments Qing has already made.
2. **Owner's open ideas & working defaults** - possibilities and starting choices Qing floated without locking.
3. **Team proposals (provisional)** - drafts and design proposals for Qing's review; replaceable until locked.

---

## 1. Philosophical Stance (Pinned by Qing)

> "The goal of the practice is to have a good life, in the most broad and ordinary sense, on your terms, in your words, in your frame, or in no frame."
> Mark Lippmann, *Meditation from Cold Start to Complete Mastery* (`meditationbook.page`)

Meaning Machine asks the hackathon's prompt (*"What does the future you want look like?"*) to people all over the world, grounded in concrete everyday moments rather than abstract slogans.

From Qing's kickoff ([docs/OWNER-LOG.md](docs/OWNER-LOG.md), 2027-01-01 Part B):

- **Stay human, individual, and self-aligned.** At a moment when LLMs blur perspectives into one homogenized average and social algorithms pull attention with the current, Meaning Machine is an egregore defending each person's right to their own good life, goodness, salience, and meaning, in their own frame.
- **Concrete, ordinary detail over grand abstractions.** Inspired by Mark Lippmann's *"normal ideal day"* (concrete, first-person, sensory immersion) and Marie Kondo's visualization of an ideal lifestyle in everyday detail, plus David Chapman's *Meaningness* (holding pattern and nebulosity together without collapsing into rigid dogma or nihilism).
- **Resonance AND difference, never one blurred consensus.** People see both how their good life resonates with others across the world and how it *does not* resonate, showing diversity, uniqueness, and idiosyncrasy while still letting each person meaningfully privilege their own perspective.
- **Awe-inspiring collective feeling, honest about uncertainty.** Carried from *Poems Atlas*: *"make it awe inspiring and magnificent. I want people to feel the collective history of human feeling."* Original languages stay primary, and approximate times or places stay visibly honest rather than smoothed over.

---

## 2. Settled Decisions (Pinned by Qing)

`[Editorial: All items below are drawn from docs/OWNER-LOG.md, 2027-01-01 Parts A and B.]`

### Core product shape
- **Global participatory atlas of the good life**, open to contributors worldwide, built for the Google DeepMind x Cerebral Valley Gemini New Year Hackathon (deadline: Jan 10, 2027, 11:59 PM PT) and capable of living on afterward.
- **Small, accessible interactions.** Each contributor is invited to share two things:
  1. What a good life looks like to them (in concrete, small, everyday detail, e.g. their "normal ideal day").
  2. One real moment from their own life that resonates with that vision (story, photograph, or both).
  They can return to add more memories over time.
- **Personal Meaning Machine alongside the collective atlas.** People can build their own private collection ("Google Photos for the soul"), add memories over time, and discover patterns in what matters to them.
- **Do not quote prose verbatim from the earlier Meaning Machine docs.** Its written copy was early Claude output, not Qing's own voice (`docs/OWNER-LOG.md`, 2027-01-01). Use the earlier prototypes only to understand the underlying concepts and lessons learned.
- **Multilingual from day one.** Support contributions in people's own languages and preserve original text and language.

### Voice, interview, and art direction
- **Interview questions must not sound "too AI".** Questions should be short, grounded, and either written by Qing or quoted verbatim from trusted sources (such as Mark Lippmann or Marie Kondo), with Gemini adapting thoughtfully rather than taking over the voice. Follow-ups must stay simple, open, and high-level (e.g., *"What do you see, hear, and smell?"*, *"Can you tell me more about what was happening in this moment?"*, *"What makes this moment matter to you?"*) and must never ask overly specific questions that impose an unwanted frame (`docs/OWNER-LOG.md`, 2027-01-01).
- **Capable interviewing model.** Use Gemini Helium or Gemini Neon for interviewing; interview quality justifies a capable model.
- **Personalised keepsake card per submission** generated with Nano Banana in Cheng's house style (the 1970s modernist opaque matte gouache aesthetic developed for her *Arcana* tarot deck: quiet poetic gravity, crisp cool neutral-white paper, zero sepia wash, no uniform black outlines, zero AI clichés). Do not invent an unrelated art direction.

### Data, privacy, and delivery principles
- **Preserve raw underlying material.** Fix a clean underlying data format early so real contributions can be collected quickly without baking one interpretation or visualization into the schema. Derived connections and interpretations must be revisitable and additive over time.
- **Meaningful sharing control.** Keep private collections cleanly separated from public contributions; design from day one for privacy (personal memories, locations, other people in stories/photos), safety/moderation (without flattening diverse visions of a good life), spam/abuse, and API cost protection.
- **Interactive app must be self-contained and publicly accessible.** Background analysis may be iterated separately, but the live interactive experience must not depend on any local machine.
- **Delivery order.** Ship a genuinely worthwhile public contribution experience early so real data flows in during the hackathon window, then progressively layer richer collective and personal visualizations on top of real contributions. Sequence for the initial launch (`docs/OWNER-LOG.md`, 2027-01-01): (1) agree interview template and data format, (2) system-level design, (3) initial personal view and initial atlas view, (4) implement and launch to friends and family to start populating the map.
- **Keep Meaning Atlas and Personal Meaning Machine views separate** (`docs/OWNER-LOG.md`, 2027-01-01). Start the initial atlas view basic and universal, built to add more interpretation progressively over time.
- **Review-gate public atlas updates** (`docs/OWNER-LOG.md`, 2027-01-01). Automate screening as much as possible, with an easy way to run final approvals past Qing before contributions appear on the public atlas.
- **Start the personal view simple and beautiful** (`docs/OWNER-LOG.md`, 2027-01-01): a gorgeous page showing the contributor's stories, words, and card, exploring card-derived colour theming (without heavy extra LLM usage).
- **View and edit art/interpretation prompts before painting, plus limited retries** (`docs/OWNER-LOG.md`, 2027-01-01). Let contributors inspect and edit the drafted scene prompt (and any machine-extracted interpretation like time/place or English sense) before generating the card, while keeping Cheng's house-style rendering directive locked underneath. Allow 1 to 2 regeneration retries for genuinely engaged contributors (subject to budget caps).
- **Locked interview template and data format v1** (`docs/OWNER-LOG.md`, 2027-01-01): See [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md) and [docs/DATA-MODEL.md](docs/DATA-MODEL.md). Key settled choices: 1 bespoke card painted for the initial vision+memory pair (with later memories optionally able to request a card), combined public-atlas opt-in toggle with a separate opt-in for uploaded photos (off by default), and a private secret bookmark link for anonymous contributors to return without requiring Google Sign-In.

---

## 3. Owner's Open Ideas & Working Defaults (Not Yet Locked)

`[Editorial: Items Qing floated to explore or marked as working choices open to challenge.]`

- **Bibliography in `README.md`:** Citing Mark Lippmann, Marie Kondo, David Chapman, and other key sources (initial draft added to `README.md` for Qing's review).
- **Exact interview authorship (locked v1):** Both Anchor Prompt 1 and Anchor Prompt 2 are locked in [docs/INTERVIEW-TEMPLATE.md](docs/INTERVIEW-TEMPLATE.md).
- **Optional Ko-fi / credit-support link:** Qing raised concern about running out of API credits and asked whether a Ko-fi link is permitted under hackathon rules (must remain strictly passive / zero paywall; confirm against the official Cerebral Valley Event Waiver / Rules before placing inside the app UI).
- **Collective resonance / non-resonance framing:** Qing wants to think more about how resonance and non-resonance should show up on the atlas; parked for now while starting with a basic, universal initial atlas view.
- **Guest access vs. Google Sign-In:** Many contributors may want to stay anonymous; deciding the balance between guest access controls and optional Google Sign-In.
- **Longer-term personal view features:** Full personal visual lenses (Forest, Tapestry, Cosmos, temporal awareness, themes, significance, Meaning Mirror) are TBD after the simple, beautiful initial personal page.
- **Working technical stack (open to challenge):** TypeScript, React, Next.js on Vercel; Firebase Auth and Firestore; Cloudflare R2 for media/static assets; Gemini Helium or Neon for interviews; Gemini embeddings (`gemini-embedding-2`) and other Gemini models for interpretation; Nano Banana 3 (`gemini-nano-banana-3`) for illustration; Python for offline/background analysis where appropriate.

---

## 4. Team Proposals (Provisional - For Qing's Review)

`[Editorial: Everything in this section is a provisional proposal for Qing to approve, revise, or reject.]`

### 4.1 Essential user journeys
1. **Contribute (3 to 5 minutes, guest/anon-friendly with optional Google sign-in):**
   - Short human-authored opening question on your "normal ideal day" -> at most 1 to 2 brief, concrete sensory follow-ups from Gemini (with instant "Move on / Done" escape hatch).
   - One lived moment that resonates with that vision -> story, photo, or both -> honest approximate time and coarse place.
   - Review your exact verbatim words (never rewritten by AI), choose granular visibility (private vs. public; photo private-only vs. public; anonymous by default or optional display name; coarse location level).
   - Receive your bespoke gouache keepsake card immediately on your personal page; if opted in for the public atlas, it enters the review queue (automated pre-screen + quick one-tap approval by Qing).
2. **Initial Personal Meaning Machine View (separate from the Atlas):**
   - A quiet, gorgeous keepsake page displaying the contributor's own vision, lived moments, photos, and bespoke gouache card, dynamically tinted using **deterministic pixel-extracted palette colours** from their card ($0 extra LLM cost, automatic WCAG contrast pairing).
   - Ability to return and add more memories over time.
3. **Initial Meaning Atlas View (separate from the Personal View, no login required):**
   - Basic, universal space/time world map in the *Poems Atlas* lineage: dark luminous world, one light per approved public contribution, original languages/scripts first (with clearly labelled plain-English reading sense where needed), honest time/place precision, and **Wander** (drawing places evenly).
   - Built so richer interpretive layers (cross-cultural resonance/contrast threads, aspiration-vs-lived-moment lenses, etc.) can be added incrementally once real contributions are flowing.

### 4.2 Anti-homogenization & interview guardrails
- **Human-written anchor questions, bounded AI follow-ups:** Gemini never opens with generic therapy prompts, never praises or psychoanalyzes ("What a beautiful reflection!"), never summarizes the user into generic values ("So you value connection!"), and never nudges solitary or non-normative frames toward normative ones. Max 1 to 2 short sentences per AI turn.
- **No fixed global taxonomy:** Never force public entries into 5 universal categories. Instead, use multimodal embeddings (`gemini-embedding-2`) to surface pairwise **resonances** (specific concrete textures shared across distance) and **contrasts** (distinct, equally vivid frames standing side by side).

### 4.3 Data & sharing model (Raw vs. Public Projection vs. Derived Interpretations)
See [docs/DATA-MODEL.md](docs/DATA-MODEL.md) for the full provisional schema proposal. Key principles:
- Keep **raw user records** (`visions`, `memories`, `media`) untouched by AI rewrites.
- Store **honest time** (`timeOriginalText`, `timeStart`, `timeEnd`, `timePrecision`) and **honest coarse place** (`placeOriginalText`, `publicPlaceLabel`, `lat`, `lng`, `geoPrecision`, `geoPrecisionKm`).
- **Strip EXIF/GPS metadata server-side** on every uploaded photo before saving to R2.
- Separate **`public_entries`** as an explicit review-gated projection containing only approved, consented public fields, so private memories, private photos, and raw transcripts can never leak into public queries.
- Keep **`cards`** (with deterministic extracted colour palettes) and **`interpretations`** (embeddings, plain-language sense, moderation notes, future lenses) in versioned append-only records so new lenses can be added without migrating raw data.

### 4.4 Architecture, cost control, and abuse prevention
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full provisional system-level design (component boundaries, 8 hard invariants, review & card-painting state machines, API contracts, deterministic OKLCH card-palette extraction, phone-friendly `/admin/review` queue, and daily spend circuit breakers).

### 4.5 Smallest worthwhile public launch & 10-day plan (Jan 1 to Jan 10, 2027)
- **Day 1 (Jan 1):** Lock intent, interview anchor prompts, data/sharing schema, and test-render 3 to 5 non-Tarot good-life cards on Nano Banana 3 to validate the Cheng house-style prompt adaptation.
- **Days 2 to 3 (Jan 2 to 3):** Build, verify, and ship **Public Launch v1**: World Map v1 (seeded with initial real entries), multilingual short interview, privacy/sharing review, bespoke gouache keepsake card, instant resonance + contrast pairing, Turnstile + moderation + spend cap. Begin collecting real contributions immediately.
- **Days 4 to 6 (Jan 4 to 6):** Deepen the Collective Atlas on real incoming data (space/time slider, original-script land texture / constellation threads, "View from your frame" resonance & contrast exploration, Aspiration vs. Lived Moment view).
- **Days 7 to 8 (Jan 7 to 8):** Build the Personal Meaning Machine return experience (quick capture, "handle with care", personal threads, temporal filtering, grounded Meaning Mirror, shareable keepsake artifact).
- **Day 9 (Jan 9):** Cross-device QA (mobile + desktop, multilingual/RTL/CJK scripts, moderation & abuse testing, visual craft audit).
- **Day 10 (Jan 10):** Demo video (1 to 2 minutes), 150 to 300 word Gemini API & disclosures write-up, final repo/live-URL checks, submit before 11:59 PM PT.
