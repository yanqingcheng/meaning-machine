"use client";
import { controls } from "../domain/words";
import { useState, type ReactNode } from "react";
import { places } from "../domain/places";
import type { EntryKind, SiteLocale } from "../domain/model";
import { words } from "../domain/words";
import { api, useTask, type View } from "./client";
export function Check({
  children,
  checked,
  disabled,
  set,
}: {
  children: ReactNode;
  checked: boolean;
  disabled?: boolean;
  set: (value: boolean) => void;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => set(e.target.checked)}
      />
      {children}
    </label>
  );
}
export type Meta = { where: string; when: string };
export function Place({
  kind,
  value,
  change,
  lang,
}: {
  kind: EntryKind;
  value: Meta;
  change: (m: Meta) => void;
  lang: SiteLocale;
}) {
  const w = words[lang];
  return (
    <div className="places">
      {kind === "memory" && (
        <label>
          {w.time}
          <input
            value={value.when}
            maxLength={80}
            placeholder="summer 2018"
            onChange={(e) => change({ ...value, when: e.target.value })}
          />
        </label>
      )}
      <label>
        {kind === "ideal" ? w.where : kind === "wish_2027" ? w.hope : w.place}
        <select value={value.where} onChange={(e) => change({ ...value, where: e.target.value })}>
          <option value="">{w.none}</option>
          {places.map((p) => (
            <option key={p.label}>{p.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}
export function Artwork({
  view,
  lang,
  onChange,
  done,
}: {
  view: View;
  lang: SiteLocale;
  onChange: (v: View) => void;
  done: () => void;
}) {
  const w = words[lang],
    { contribution: c, entries, card, sheet, links } = view;
  const [scene, setScene] = useState(card?.currentScenePrompt),
    [version, choose] = useState(card?.selectedVersionIndex ?? undefined);
  const [items, set] = useState(() =>
    entries.map((e) => ({
      text: e.rawText ?? "",
      language: e.originalLanguage,
      where: e.place?.publicLabel ?? "",
      when: e.time?.originalText ?? "",
      sprite: e.sprite.currentPrompt ?? "",
    })),
  );
  const [share, toggle] = useState(false),
    [sprites, endorse] = useState<string[]>([]),
    [photos, include] = useState<string[]>([]),
    [cardOK, ok] = useState(false),
    [includeCard, attach] = useState(false),
    [rights, agree] = useState(false),
    [name, attribute] = useState("");
  const { busy, run, notice } = useTask(),
    [message, say] = useState("");
  const [loaded, markLoaded] = useState<Record<string, boolean>>({});
  const preview = (key: string) => ({
    src: links[key],
    onLoad: () => markLoaded((prev) => ({ ...prev, [key]: true })),
    onError: () => say("This preview could not load. Refresh to view it before sharing."),
  });
  const uncertain = card?.status === "outcome_unknown" || sheet?.status === "outcome_unknown";
  const currentCard = card?.versions[version ?? 0]?.r2Key;
  const ready = sheet?.status === "ready" && (!card || card.status === "ready"),
    started = !!(card?.versions.length || sheet?.sheetR2Key);
  const modify = (i: number, p: Partial<(typeof items)[number]>) =>
    set(items.map((x, j) => (i === j ? { ...x, ...p } : x)));
  const edit = async () => {
    const v = await api<View>(
      "draft",
      { id: c.id, revision: c.revision, scene, entries: items, version },
      "PATCH",
    );
    onChange(v);
    return v;
  };
  async function paint(key?: string, only?: "card" | "sheet") {
    say("");
    endorse([]);
    ok(false);
    attach(false);
    include([]);
    let v = await edit();
    for (const kind of ["card", "sheet"] as const) {
      if (!v[kind] || (only && kind !== only) || (!only && v[kind]?.status === "ready")) continue;
      try {
        v = await api<View>(
          "paint",
          { id: c.id, revision: v.contribution.revision, kind, idempotencyKey: crypto.randomUUID() },
          "POST",
          key,
        );
        onChange(v);
        choose(v.card?.selectedVersionIndex ?? undefined);
        if (v[kind]?.status === "queued_budget") {
          say("Today’s painting budget is full. Your draft is saved. Return tomorrow.");
          break;
        }
      } catch (e) {
        const data = await api<{ bundles: View[] }>("me");
        const fresh = data.bundles.find((b) => b.contribution.id === c.id);
        if (fresh) onChange(fresh);
        throw e;
      }
    }
  }
  const prompts = (
    <>
      {card && (
        <label>
          {w.card}
          <textarea maxLength={800} value={scene} onChange={(e) => setScene(e.target.value)} />
        </label>
      )}
      {items.map((x, i) => (
        <article key={i}>
          <h3>{w[entries[i].kind]}</h3>
          {!started && (
            <>
              <label>
                {w.edit}
                <textarea
                  value={x.text}
                  maxLength={9010}
                  onChange={(e) => modify(i, { text: e.target.value })}
                />
              </label>
              <label>
                {controls[lang].language}
                <input value={x.language} onChange={(e) => modify(i, { language: e.target.value })} />
              </label>
              <Place lang={lang} kind={entries[i].kind} value={x} change={(m) => modify(i, m)} />
            </>
          )}
          <label>
            {w.sprite}
            <textarea
              value={x.sprite}
              maxLength={800}
              onChange={(e) => modify(i, { sprite: e.target.value })}
            />
          </label>
        </article>
      ))}
    </>
  );
  const repaint = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget,
          key = String(new FormData(form).get("key") || "").trim(),
          action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        form.reset();
        if (key) void run(() => paint(key, action === "card" ? "card" : "sheet"));
      }}
    >
      {(!card || ready) && prompts}
      <label>
        Your Gemini API key for this request
        <input name="key" type="password" required autoComplete="off" />
      </label>
      {card && <button value="card">Repaint card</button>}{" "}
      <button value="sheet">
        {card ? "Repaint sprites" : ready ? "Repaint sprite" : "Paint sprite"}
      </button>
    </form>
  );
  return (
    <fieldset disabled={busy}>
      {uncertain && (
        <>
          <p>
            The previous paint could not be confirmed. Keep your words privately or use your own key to
            try again.
          </p>
          <button
            onClick={() =>
              run(async () => {
                const updated = await edit();
                if (c.phase === "prompts_ready")
                  await api("submit", {
                    id: c.id,
                    revision: updated.contribution.revision,
                    public: false,
                    rights: false,
                    name: "",
                    sprites: [],
                    photos: [],
                    cardOK: false,
                    includeCard: false,
                  });
                done();
              })
            }
          >
            {w.private}
          </button>
        </>
      )}
      {!ready && card && (
        <>
          {prompts}
          {!uncertain && <button onClick={() => run(() => paint())}>{w.paint}</button>}
          <details>
            <summary>Already painted once? Use your own Gemini key</summary>
            <p>Paint each image separately. Your key is cleared after each request.</p>
            {repaint}
          </details>
        </>
      )}
      {!ready && !card && repaint}
      {ready && (
        <>
          {card && (
            <>
              <h2>{w.card}</h2>
              <img className="art" alt={w.card} {...preview(currentCard!)} />
              {card.versions.length > 1 && (
                <select
                  aria-label="Card version"
                  value={version}
                  onChange={(e) => {
                    choose(+e.target.value);
                    ok(false);
                    attach(false);
                  }}
                >
                  {card.versions.map((v, i) => (
                    <option key={i} value={i}>
                      Version {i + 1}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          <details>
            <summary>Want to tweak a prompt and repaint? Use your own Gemini API key</summary>
            {repaint}
          </details>
          <div className="row">
            <button aria-pressed={!share} onClick={() => toggle(false)}>
              {w.private}
            </button>
            <button aria-pressed={share} onClick={() => toggle(true)}>
              {w.share}
            </button>
          </div>
          {share && (
            <>
              <p>{controls[lang].review}</p>
              {card && (
                <>
                  <Check
                    disabled={!loaded[currentCard!]}
                    checked={cardOK}
                    set={(v) => {
                      ok(v);
                      if (!v) attach(false);
                    }}
                  >
                    {w.approve} · {w.card}
                  </Check>
                  {cardOK && (
                    <Check checked={includeCard} set={attach}>
                      {controls[lang].picture}
                    </Check>
                  )}
                </>
              )}
            </>
          )}
          {entries.map((e) => (
            <article className="review" key={e.id}>
              <img className="charm" {...preview(e.sprite.r2Key!)} alt={w.sprite} />
              <div>
                <h3>{w[e.kind]}</h3>
                <p dir="auto" className="verbatim">
                  {e.rawText}
                </p>
                <small>
                  {e.time?.originalText} {e.place?.publicLabel}
                </small>
                {share && (
                  <Check
                    disabled={!loaded[e.sprite.r2Key!]}
                    checked={sprites.includes(e.id)}
                    set={(v) => endorse(v ? [...sprites, e.id] : sprites.filter((k) => k !== e.id))}
                  >
                    {w.approve} · {w.sprite} + {w.edit}
                  </Check>
                )}
                {e.media.map((m) => (
                  <img key={m.id} {...preview(m.r2Key)} className="photo" alt="Uploaded" />
                ))}
                {share && sprites.includes(e.id) && !!e.media.length && (
                  <Check
                    disabled={!loaded[e.media[0].r2Key]}
                    checked={photos.includes(e.id)}
                    set={(v) => include(v ? [...photos, e.id] : photos.filter((k) => k !== e.id))}
                  >
                    {controls[lang].include}
                  </Check>
                )}
              </div>
            </article>
          ))}
          {share && (
            <>
              <label>
                {controls[lang].name}
                <input
                  placeholder={controls[lang].anonymous}
                  maxLength={50}
                  value={name}
                  onChange={(e) => attribute(e.target.value)}
                />
              </label>
              <Check checked={rights} set={agree}>
                {controls[lang].rights}
              </Check>
            </>
          )}
          <button
            disabled={share && (!rights || !sprites.length)}
            onClick={() =>
              run(async () => {
                const current = card && version !== card.selectedVersionIndex ? await edit() : view;
                if (c.phase === "art_painted" || share)
                  await api("submit", {
                    id: c.id,
                    revision: current.contribution.revision,
                    public: share,
                    rights,
                    name,
                    sprites,
                    photos,
                    cardOK,
                    includeCard,
                  });
                done();
              })
            }
          >
            {share ? w.share : w.save}
          </button>
        </>
      )}
      <p role="status">{message}</p>
      {notice}
    </fieldset>
  );
}
