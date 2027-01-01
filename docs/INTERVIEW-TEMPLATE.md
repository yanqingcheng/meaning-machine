# Interview Template (Locked v1)

`[Status: Locked v1 by Qing (docs/OWNER-LOG.md, 2027-01-01). All three anchor prompts, systemic anti-frame-imposing rule, up to 4 memories + optional 2027 intention, editable scene/sprite prompts, visual OK per sprite/card, and BYOK repaint are pinned.]`

## Design Goals

1. **Short and lightweight:** 3 to 5 minutes for a first contribution (1 ideal + 1 memory), while letting inspired contributors add up to 4 memories and an optional 2027 intention right up front on the same sprite sheet.
2. **Human voice, not AI voice:** Fixed owner-authored anchor prompts lead each part. Gemini stays quiet, brief, open, and strictly inside the contributor's frame.
3. **Multilingual from turn one:** UI chrome and anchor prompts ship in 5 languages (`en`, `zh-Hans`, `es`, `ja`, `fr`). Contributors may write in *any* language; Gemini continues naturally in that language and preserves original words untouched.
4. **Contributor stays in control:** Always-visible **"Next"** button so nobody is trapped in follow-up turns, plus full editing of words and art prompts before Nano Banana runs.

---

## Step-by-Step Contribution Flow (Flow 1)

### Step 1: Your Vision of a Good Life (Ideal Life Plane)

**Anchor Prompt 1 (Qing, verbatim):**
> "What does a good life mean to you? Tell me about a normal day in your ideal life, in as much sensory detail and moment to moment clarity as you wish. It can be big, or intimate, commonplace or unusual, a full picture or a fragment - a good life in the most broad and ordinary sense, in your own words and from your own perspective."

**Gemini's bounded follow-up behavior (0 to 2 turns max):**
- **If the reply is already concrete and vivid:** Do NOT invent extra questions. Give a brief, plain 1-sentence acknowledgement without gushing, and invite them to move to Step 2.
- **If the reply is brief or abstract:** Ask **1 short, open, high-level follow-up** grounded in *their* words (e.g., *"What do you see, hear, and smell?"*).
- **Optional 2nd follow-up (only if helpful):** One plain question on what makes a detail they named feel right to them, never pushing if they are brief.
- Always show a clear **"Next: share a memory ->"** button after their first reply.

### Step 2: Meaningful Memories (Memories Plane, 1 to 4 Memories)

**Anchor Prompt 2 (Qing, verbatim):**
> "Tell me about a meaningful memory from your life, perhaps one that resonates with your vision of your ideal life. A meaningful memory doesn't have to be of a life defining moment - meaning is a quality, not a thing, and can come from the littlest daily rituals or the most beautiful grand experiences. Give as much detail as you like, in as subjective terms as you wish. Metaphors and analogies are as welcome as vivid descriptions."

**Input modes:**
- Text only, photo only, or text + photo (via a quiet UI attachment control beneath the prompt so Qing's prompt text stays untouched).
- Uploaded photos have EXIF/GPS stripped server-side immediately on upload.

**Gemini's bounded follow-up behavior (0 to 1 turn max per memory):**
- Offer at most 1 brief, open, high-level question (*"Can you tell me more about what was happening in this moment?"* or *"What makes this moment matter to you?"*) only if it genuinely leaves room to say more, or move straight on.
- After Memory #1, show both **"+ Add another memory (up to 4)"** and **"Next ->"**.

### Step 3: Optional 2027 Intention / Hope (2027 Plane, Skippable)

**Anchor Prompt 3 (Qing, verbatim):**
> "Share an intention or vision you have for 2027: a new year's resolution, a goal or just a hope for the world. Be as concrete and everyday or as grand and idealistic as you wish."

- Lightweight single turn (optional 0 to 1 brief open follow-up, plus clear **"Skip this step"** and **"Next ->"** buttons).

### Step 4: Honest Time & Coarse Place (Lightweight Form, Not Chat)

Keep this crisp and obviously optional:
- **Ideal Life:** *"Where does this vision take place?"* (City / Region / Country / Nowhere specific - keep off the map).
- **2027 Intention (if answered):** *"Where does this hope or intention belong?"* (Optional coarse place or Nowhere specific).
- **Each Memory (1 to 4):** Roughly *when* it happened (free text like *"summer 2018"*, *"the 90s"*, or blank) and roughly *where* it happened (City / Region / Country / Keep off the map).

### Step 5: Review Words & Edit Art Prompts BEFORE Painting

1. **Your words (editable, never silently rewritten):**
   - Review/edit your own verbatim text for your ideal, memories, and optional 2027 intention (if answered across multiple turns, your own replies are cleanly joined for you to trim or edit; never replaced by an AI paraphrase).
   - Review/adjust extracted rough time and coarse place labels.
2. **Inspect & edit the art prompts BEFORE calling Nano Banana:**
   - Gemini drafts short, plain-language scene descriptions:
     - **Personal Keepsake Card scene** (bringing your ideal and memories into one unified matte gouache composition).
     - **Sprite descriptions** (1 charm for your Ideal Life, 1 for your 2027 intention if entered, and 1 per Memory: 2 to 6 sprites total, packed cleanly onto one `3x2` 1K sprite sheet).
   - Contributor edits any description in plain words before painting.
   - Cheng's locked **1970s matte gouache house-style directive** is appended server-side and cannot be overridden.
3. **Click "Paint my card & sprites"** (2 clean 1K Nano Banana 3 calls: 1 keepsake card + 1 sprite sheet = ~$0.067 total).

### Step 6: Endorse Art, Privacy & Submit (No Un-Endorsed Public Art!)

1. **Visual inspection & endorsement:**
   - The contributor sees their painted keepsake card and every sliced sprite.
   - **Optional BYOK repaint:** Quiet expandable link (*"Want to tweak a prompt and repaint? Use your own Gemini API key"*) allows repainting card or sprites at $0 project cost without storing or logging the user's key.
2. **Sharing & legal controls:**
   - **18+ confirmation** (before saving/submitting).
   - **Keep private only** vs. **Submit to the public Meaning Atlas** (clearly notes owner review before appearing on the map; personal page is live immediately).
   - **Per-artifact public endorsement toggles:**
     - **OK to publish each sprite** (sprites-only public map rule: only endorsed sprites can appear as public pins; un-endorsed items stay private).
     - **Include my keepsake card on my public pin** (optional toggle).
     - **Include my uploaded photo(s) publicly** (separate opt-in, default off).
     - **Attribution:** Anonymous (default) or optional public display name / initials.
   - **Rights & third-party privacy checkbox** (for public submissions): confirms own story/photo, permission from identifiable people, and revocable non-exclusive licence to display and translate on the atlas.
3. **Land on Personal Page (`/me`)** tinted deterministically from the card's pigments, with a private bookmark return link and optional one-click Google Sign-In.

---

## Strict Anti-AI Voice Rules (System Prompt Contract)

Every Gemini interview turn (`gemini-helium` or `gemini-4-neon`) must obey:

1. **Max 1 to 2 short sentences per turn.** Never write paragraphs.
2. **Zero sycophancy or therapy clichés.** Banned patterns include: *"What a beautiful vision"*, *"Thank you for sharing something so meaningful"*, *"That really resonates"*, *"It sounds like you deeply value..."*, *"Hold space"*, *"Journey"*, *"Tapestry of your soul"*, *"Frequency/vibration"*.
3. **Zero abstraction or value-labelling.** Never summarize concrete details back into generic nouns ("So peace, autonomy, and connection matter most to you").
4. **Never normalize or steer the frame.** Stay strictly inside *their* frame whether solitary, quiet, ambitious, domestic, bittersweet, or unusual.
5. **No overly specific, cute, or frame-imposing questions (pinned by Qing).** Avoid narrow prompts that assume an angle or metaphor. Stick to simple, open, high-level questions such as:
   - *"What do you see, hear, and smell?"*
   - *"Can you tell me more about what was happening in this moment?"*
   - *"What makes this moment matter to you?"*
6. **Respect brevity and boundaries.** Accept fragments warmly without prying.
7. **Match the contributor's language and register.**
8. **Hard server-side session limits:** Max 2 AI follow-ups in Step 1, max 1 per memory in Step 2, max 1 in Step 3, max 3,000 characters per user message.

---

## Model Verification Plan (Before Locking Helium vs. Neon)

Test both `gemini-helium` and `gemini-4-neon` against 5 realistic synthetic transcripts (brief/abstract, already-vivid, solitary/unconventional, non-English, guarded/photo-only) and judge on restraint, openness, absence of AI-isms, and frame fidelity.
