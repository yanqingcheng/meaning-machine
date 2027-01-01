# Interview Template (Locked v1)

`[Status: Locked v1 by Qing (docs/OWNER-LOG.md, 2027-01-01). Both anchor prompts, systemic anti-frame-imposing rule, editable scene prompt preview, and retry support are pinned.]`

## Design Goals

1. **Short and lightweight:** 3 to 5 minutes end to end. Every interaction feels small and unhurried.
2. **Human voice, not AI voice:** Fixed human-authored anchor prompts lead each part. Gemini stays quiet, brief, concrete, and strictly inside the contributor's frame.
3. **Multilingual from turn one:** Contributors can reply in any language; Gemini continues naturally in that language without translating or smoothing their original words.
4. **Contributor stays in control:** Always-visible "Move on" / "That's enough" button so nobody is ever trapped in follow-up turns.

---

## Step-by-Step Flow

### Step 1: Your Vision of a Good Life

**Anchor Prompt 1 (Qing's draft):**
> "What does a good life mean to you? Tell me about a normal day in your ideal life, in as much sensory detail and moment to moment clarity as you wish. It can be big, or intimate, commonplace or unusual, a full picture or a fragment - a good life in the most broad and ordinary sense, in your own words and from your own perspective."

**Gemini's bounded follow-up behavior (0 to 2 turns max):**
- **If the reply is already concrete and vivid:** Do NOT invent extra questions. Give a brief, plain 1-sentence acknowledgement without gushing, and invite them to move to Step 2.
- **If the reply is brief or abstract** (e.g., "peace and spending time with people I love"): Ask **1 short, concrete, sensory follow-up** grounded in *their* words (e.g., *"What is one small moment in a day like that? What do you see, hear, and smell?"*).
- **Optional 2nd follow-up (only if they want to keep going and a single plain question helps deepen clarity):** Ask what makes one detail they named feel right to them (Marie Kondo's simple "why?"), never pushing if they are brief or guarded.
- Always show a clear **"Next: share a moment ->"** button after their first reply.

### Step 2: One Lived Moment That Resonates

**Anchor Prompt 2 (Qing's draft):**
> "Tell me about a meaningful memory from your life, perhaps one that resonates with your vision of your ideal life. A meaningful memory doesn't have to be of a life defining moment - meaning is a quality, not a thing, and can come from the littlest daily rituals or the most beautiful grand experiences. Give as much detail as you like, in as subjective terms as you wish. Metaphors and analogies are as welcome as vivid descriptions."

**Input modes:**
- Text only, photo only, or text + photo (presented via a quiet UI attachment control beneath the prompt so Qing's prompt text stays clean and untouched).
- Uploaded photos have EXIF/GPS stripped server-side immediately on upload.

**Gemini's bounded follow-up behavior (0 to 1 turn max):**
- **If they shared a clear story (with or without photo):** Offer at most 1 brief, open, high-level question (such as *"Can you tell me more about what was happening in this moment?"* or *"What makes this moment matter to you?"*) *only* if it genuinely leaves room for them to say more, or move straight to Step 3.
- **If they uploaded a photo with little or no text:** Look at the photo multimodally and ask 1 short, open, high-level question (such as *"Can you tell me more about what was happening in this moment?"* or *"What makes this moment matter to you?"*), still allowing them to keep it photo-only if they prefer.

### Step 3: Honest Time & Coarse Place (Lightweight Form, Not Chat)

Keep this out of the chat flow so it feels crisp and obviously optional:
- **When was this moment?** Free text (e.g. *"summer 2018"*, *"yesterday morning"*, *"the 90s"*, or leave blank).
- **Where was this moment (or where are you writing from)?** Free text + clear precision picker: **City / Region / Country / Keep off the map**. (Default: coarse enough for privacy, never street-level or GPS.)

### Step 4: Your Words, Editable Card Prompt, Privacy Controls & Keepsake Card

1. **Your words & extracted details (editable, never silently rewritten):**
   - Show the contributor's own verbatim text for their vision and their memory (if they answered across multiple turns, combine their own replies cleanly for them to trim or edit as they wish; never replace with an AI paraphrase).
   - If the entry is non-English, show the drafted plain-English reading sense and let the contributor edit or correct it if anything missed the mark.
   - Show the extracted approximate time and coarse place label so they can adjust them directly.
2. **View & edit the keepsake card scene prompt BEFORE painting:**
   - Gemini drafts a short, plain-language **Scene Description** (2 to 4 concrete sentences describing what will be painted on their card, drawn from their vision + lived moment).
   - The contributor can read and edit that Scene Description before we call Nano Banana, so misunderstandings are fixed upfront (saving API credits and keeping the art faithful to their frame).
   - Cheng's locked **1970s matte gouache house-style directive** is appended server-side and cannot be overridden by the scene text, keeping the collective artwork visually cohesive.
3. **Clear privacy controls:**
   - **Private collection only** vs. **Submit this contribution to the public Meaning Atlas** (one combined toggle for the pair; clearly notes that public submissions are reviewed before appearing on the map, while their personal page and keepsake card are ready right away).
   - **Attribution:** Anonymous (default) or optional public display name / initials.
   - **Photo visibility** (when a photo is uploaded): Separate opt-in toggle to include the original photo on the public atlas (off by default, so personal/family photos stay private while the story and gouache card appear publicly).
   - **Gentle PII check:** If Gemini's pre-screen spots full names of real people, street addresses, or contact details on a public submission, surface a calm one-line heads-up before confirming.
4. **Keepsake Card Generation & Limited Retries:**
   - Paint 1 bespoke matte gouache card via Nano Banana 3, extract its deterministic colour palette, and open their **Personal Meaning Machine page** right away.
   - **Retries (1 to 2 max for genuinely engaged contributors):** If the painting did not capture the moment right, contributors who gave a substantive reflection can tweak the Scene Description and repaint (up to 1 retry for guests, up to 2 retries for signed-in / seriously engaged contributors, subject to the global daily budget cap), then pick which painted version they want to keep.

---

## Strict Anti-AI Voice Rules (System Prompt Contract)

Every Gemini interview turn (`gemini-helium` or `gemini-4-neon`) must obey:

1. **Max 1 to 2 short sentences per turn.** Never write paragraphs.
2. **Zero sycophancy or therapy clichés.** Banned patterns include: *"What a beautiful vision"*, *"Thank you for sharing something so meaningful"*, *"That really resonates"*, *"It sounds like you deeply value..."*, *"Hold space"*, *"Journey"*, *"Tapestry of your soul"*, *"Frequency/vibration"*.
3. **Zero abstraction or value-labelling.** Never summarize concrete details back into generic nouns ("So peace, autonomy, and connection matter most to you"). Stay concrete and specific.
4. **Never normalize or steer the frame.** If a person's good life is solitary, quiet, ambitious, weird, domestic, bittersweet, or ordinary, stay strictly inside *their* frame. Never ask "and who would be with you?" to someone describing solitude, or "how does that help others?" to someone describing simple personal joy.
5. **No overly specific, cute, or frame-imposing questions (pinned by Qing).** Avoid narrow prompts that assume a particular angle or metaphor (no "what are you doing with your hands?", no "what was happening outside the frame?"). Stick to simple, open, high-level questions that leave the contributor's frame completely open, such as:
   - *"What do you see, hear, and smell?"*
   - *"Can you tell me more about what was happening in this moment?"*
   - *"What makes this moment matter to you?"*
6. **Respect brevity and boundaries.** If the contributor gives a short answer and does not open up further, do not pry. Accept fragments warmly and move on.
7. **Match the contributor's language and register.** If they write casually, stay plain and casual. If they write in another language, respond naturally in that language.
8. **Hard server-side session limits:** Max 2 AI follow-up turns in Step 1, max 1 AI follow-up turn in Step 2 (6 total user+AI turns hard cap per session), max 3,000 characters per user message.

---

## Model Verification Plan (Before Locking Helium vs. Neon)

Before public launch, test both `gemini-helium` and `gemini-4-neon` against 5 realistic synthetic transcripts:
1. A brief, abstract answer ("I just want peace and time with family").
2. A vivid, already-concrete answer (should trigger 0 extra questions and move smoothly to Step 2).
3. A solitary or unconventional vision (must NOT nudge toward normative family/social frames).
4. A non-English contribution (e.g., Mandarin Chinese or Spanish).
5. A guarded or photo-only contribution (must respect brevity without prying).

Judge transcripts on restraint, concreteness, absence of AI-isms, and frame fidelity.
