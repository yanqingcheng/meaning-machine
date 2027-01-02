# Meaning Machine

The Meaning Machine is a collaborative project that invites you to share with the world what a good life means for you, what you find meaningful, and your hopes for 2027.

The Meaning Machine will make you an individual piece of artwork based on what you share. You will also join the globe with illustrated map pins inspired by your contributions. As more contributions are added, the Meaning Machine will grow and create new explorable artistic representations of the full complexity and diversity of what is meaningful to the people around the world who have taken part in the project.

The Meaning Machine is a project by [Yanqing Cheng (Qing)](https://yanqingcheng.com), created as part of the [Gemini New Year's Hackathon 2027](https://cerebralvalley.ai/e/gemini-new-year-hackathon) (hosted by Google DeepMind and Cerebral Valley, Dec 31, 2026 to Jan 10, 2027). The theme of the hackathon is *"What does the future you want look like?"* Meaning Machine turns this question to all of you, to visualise what it could all mean together.

We ground our asks in personal meaning: whether it's concrete, mundane detail or grand, sweeping narratives, all perspectives are welcome. People from around the world are invited to share in their own language across three planes:
1. **Ideal Life:** What a normal day in a good life looks like to them, in their own words and from their own perspective.
2. **Memories:** One to four real moments from their own life (stories, photographs, or both) across time and place.
3. **2027:** An optional intention, goal, or hope for the coming year.

Each contributor reviews and edits their drafted art prompts before painting, receives a bespoke matte-gouache keepsake card and a matching sprite sheet of hand-painted charms, and chooses exactly what to keep private vs. share on the global Meaning Atlas.

## Run the local slice

Use Node 22.14 or later. Run `npx --yes npm@11 ci`, copy [.env.example](.env.example) to `.env.local`, then run `npm run dev`. Open the local URL printed by Next.js. `npm run check` runs strict TypeScript, Vitest and repository hygiene. `npm run build` produces the standalone server.

Memory mode is for loopback development only. It starts with three fictional atlas entries and grants the local session review access. Mock questions and geometric sample art exercise the flow without calling Google. Data disappears on server restart. Clear site data if a local session expires.

1. Choose **Add your own**, answer the questions and review your words and scenes.
2. Paint both images. Select the sprites you want to share, confirm rights and submit.
3. Visit `/admin/review` in the same server process. Screen, inspect and approve. Refresh the atlas and open the new sprite. An entry with no place appears in Wander.
4. Visit `/me` to save your card, add another memory, withdraw pins, export or delete.

## Live setup

The live service runs directly on Cloud Run. Use the [release and recovery runbook](docs/OPERATIONS.md). The [App Hosting manifest](apphosting.yaml) is an alternative configuration. Supply the declared runtime secrets through Secret Manager. Use application default credentials scoped to this project, enable Firebase anonymous and Google authentication, deploy [Firestore rules](firestore.rules), and allowlist the owner's Google UID. Set a random token secret of at least 32 bytes. Configure Turnstile for each public application hostname. Set `APP_HOSTNAMES` to those exact hostnames separated by commas, without schemes, ports or paths. Hosted verification fails closed when this list is missing.

Use two separate R2 buckets. Keep the private bucket inaccessible to the public. Set the public HTTPS origin without a trailing slash, allow cross-origin GET from the site, and honor origin revalidation for removals. Initialize `atlas/v1/snapshot.json` with an empty JSON array and no stale caching. Restrict credentials to these buckets. Exclude recovery paths, query strings and request headers from access logs.

Start with a billed Gemini project and verify access to the configured model IDs before inviting people. Set daily allowances and mint the first invite in `/admin`. Switch to open guest access before judging. Cost projections are estimates from application counters. Check provider consoles for actual invoices and infrastructure quotas.

The scheduled review worker uses its own service account. For a manual pass, run `npm run worker` with the required worker credentials. It processes one screening pass. The review queue can also screen on demand. Verify the webhook's `X-MM-Signature` as hex HMAC-SHA256 over the raw body with the shared signing secret. Only a human review action publishes.

Map geography comes from [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth) and [world-countries](https://github.com/mledoze/countries). The place picker uses preset centroids and approximate regional scales.

## Documentation

- [Agent guidelines, priority dimensions, and architecture tripwires](AGENTS.md)
- [Product intent, settled decisions, and open ideas](INTENT.md)
- [Interview template and verbatim anchor prompts (v1)](docs/INTERVIEW-TEMPLATE.md)
- [Data model and sharing format (v1)](docs/DATA-MODEL.md)
- [System-level architecture (v1)](docs/ARCHITECTURE.md)
- [Owner decision log](docs/OWNER-LOG.md)
- [Hackathon rules, dates, and submission guide](docs/hackathon.md)

## Influences and Bibliography

This project stands on a small set of philosophical and craft influences that shape how questions are asked, how meaning is held, and how the atlas is drawn:

- **Mark Lippmann**, *Meditation from Cold Start to Complete Mastery: a Manual of Global Wayfinding Meditation* ([meditationbook.page](https://meditationbook.page/), [protocol_1](https://github.com/meditationstuff/protocol_1)). Specifically his statement of the goal (*"to have a good life, in the most broad and ordinary sense, on your terms, in your words, in your frame, or in no frame"*) and the concrete, first-person *"normal ideal day"* exercise.
- **Marie Kondo**, *The Life-Changing Magic of Tidying Up* and the KonMari Method. Specifically visualizing one's ideal lifestyle in concrete, sensory, everyday detail before acting, and *tokimeku* ("spark joy") as a grounded personal touchstone.
- **David Chapman**, *Meaningness* ([meaningness.com](https://meaningness.com/)). Specifically *"meaning is a quality, not a thing"*, the inseparability of pattern and nebulosity, frames, and fluidity.
- **Earlier projects by Yanqing Cheng** (inspirations for intent and visual craft; all code and assets in this repository are original hackathon work):
  - *Poems Atlas*: global space/time atlas of human feeling, original languages first, honest visual representation of uncertain dates and places.
  - Earlier *Meaning Machine* explorations: personal memory capture, reflection over time, and lessons learned on keeping prompts grounded.
  - *Arcana* ([qingsworkshop.com/tarot](https://qingsworkshop.com/tarot)): the 1970s modernist opaque matte gouache house style informing our bespoke keepsake cards and sprite pins.

## License

[MIT](LICENSE)
