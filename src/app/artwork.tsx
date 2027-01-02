"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { EntryKind, SiteLocale } from "../domain/model";
import { controls, ui, words } from "../domain/words";
import { api, useTask, type View } from "./client";
import { InkRule } from "./ui/HandDrawn";
import { HonestLine } from "./ui/HonestLine";
import { PlacePicker } from "./ui/PlacePicker";
import { Print } from "./ui/Print";
import { TimeField } from "./ui/TimeField";
import { Words } from "./ui/Words";
import s from "./artwork.module.css";

type ArtworkCopy = {
  revealHeading: string;
  chooseSpritesHeading: string;
  staysPrivate: string;
  sceneHeading: string;
  spritePromptLabel: string;
  publishSpriteAndWords: string;
  emptySpriteNote: string;
  summary: (sprites: number, includeCard: boolean, photos: number, displayName: string) => string;
};

const artworkCopy: Record<SiteLocale, ArtworkCopy> = {
  en: {
    revealHeading: "Your keepsake card & sprites",
    chooseSpritesHeading: "Choose which sprites may go public",
    staysPrivate: "Stays private",
    sceneHeading: "Keepsake card scene",
    spritePromptLabel: "Sprite subject",
    publishSpriteAndWords: "Publish this sprite and these words on the atlas",
    emptySpriteNote:
      "No sprite was painted for this entry, so it stays private. You can repaint sprites above with your own key.",
    summary: (sprites, includeCard, photos, displayName) => {
      if (sprites === 0) {
        return "Going to review: no sprites selected yet. Visitors can see all chosen entries come from the same person across planes.";
      }
      const parts = [
        `${sprites} ${sprites === 1 ? "sprite" : "sprites"}`,
        ...(includeCard ? ["card included"] : []),
        ...(photos > 0 ? [`${photos} ${photos === 1 ? "photo" : "photos"}`] : []),
      ];
      return `Going to review: ${parts.join(", ")}, shown as ${displayName}. Visitors can see all chosen entries come from the same person across planes.`;
    },
  },
  "zh-Hans": {
    revealHeading: "你的纪念卡与图标",
    chooseSpritesHeading: "选择可以公开的图标",
    staysPrivate: "保持私密",
    sceneHeading: "纪念卡画面描述",
    spritePromptLabel: "图标画面描述",
    publishSpriteAndWords: "在地图上公开这个图标和这段文字",
    emptySpriteNote: "这条记录没有绘制出图标，因此保持私密。你可以在上方用自己的密钥重画图标。",
    summary: (sprites, includeCard, photos, displayName) => {
      if (sprites === 0) {
        return "待审核内容：尚未选择图标。访问者可以看到所有选中的条目来自同一位作者（跨不同层面）。";
      }
      const parts = [
        `${sprites} 个图标`,
        ...(includeCard ? ["附纪念卡"] : []),
        ...(photos > 0 ? [`${photos} 张照片`] : []),
      ];
      return `待审核内容：${parts.join("、")}，署名「${displayName}」。访问者可以看到所有选中的条目来自同一位作者（跨不同层面）。`;
    },
  },
  es: {
    revealHeading: "Tu tarjeta e iconos",
    chooseSpritesHeading: "Elige qué iconos pueden ser públicos",
    staysPrivate: "Queda en privado",
    sceneHeading: "Escena de la tarjeta recuerdo",
    spritePromptLabel: "Motivo del icono",
    publishSpriteAndWords: "Publicar este icono y estas palabras en el atlas",
    emptySpriteNote:
      "No se pintó un icono para esta entrada, por lo que queda en privado. Puedes repintar los iconos arriba con tu propia clave.",
    summary: (sprites, includeCard, photos, displayName) => {
      if (sprites === 0) {
        return "Para revisión: ningún icono elegido aún. Quienes visiten el atlas podrán ver que todas las entradas elegidas son de la misma persona en los distintos planos.";
      }
      const parts = [
        `${sprites} ${sprites === 1 ? "icono" : "iconos"}`,
        ...(includeCard ? ["tarjeta incluida"] : []),
        ...(photos > 0 ? [`${photos} ${photos === 1 ? "foto" : "fotos"}`] : []),
      ];
      return `Para revisión: ${parts.join(", ")}, como ${displayName}. Quienes visiten el atlas podrán ver que todas las entradas elegidas son de la misma persona en los distintos planos.`;
    },
  },
  ja: {
    revealHeading: "あなたの記念カードと絵",
    chooseSpritesHeading: "公開する絵を選んでください",
    staysPrivate: "非公開のまま",
    sceneHeading: "記念カードの情景",
    spritePromptLabel: "絵のモチーフ",
    publishSpriteAndWords: "この絵と言葉を地図に公開する",
    emptySpriteNote:
      "この項目には絵が描かれなかったため非公開のままになります。上からご自身のキーで絵を描き直せます。",
    summary: (sprites, includeCard, photos, displayName) => {
      if (sprites === 0) {
        return "審査へ送る内容：まだ絵が選ばれていません。選ばれた項目は、層をまたいで同じ人によるものとして表示されます。";
      }
      const parts = [
        `絵 ${sprites} 点`,
        ...(includeCard ? ["記念カード付き"] : []),
        ...(photos > 0 ? [`写真 ${photos} 枚`] : []),
      ];
      return `審査へ送る内容：${parts.join("、")}、表示名「${displayName}」。選ばれた項目は、層をまたいで同じ人によるものとして表示されます。`;
    },
  },
  fr: {
    revealHeading: "Votre carte souvenir et vos icônes",
    chooseSpritesHeading: "Choisissez les icônes pouvant être publiées",
    staysPrivate: "Reste privé",
    sceneHeading: "Scène de la carte souvenir",
    spritePromptLabel: "Sujet de l’icône",
    publishSpriteAndWords: "Publier cette icône et ces mots sur l’atlas",
    emptySpriteNote:
      "Aucune icône n’a été peinte pour cette entrée, elle reste donc privée. Vous pouvez repeindre les icônes ci-dessus avec votre propre clé.",
    summary: (sprites, includeCard, photos, displayName) => {
      if (sprites === 0) {
        return "En attente de modération : aucune icône choisie pour le moment. Les visiteurs pourront voir que toutes les entrées choisies viennent de la même personne à travers les plans.";
      }
      const parts = [
        `${sprites} ${sprites === 1 ? "icône" : "icônes"}`,
        ...(includeCard ? ["carte incluse"] : []),
        ...(photos > 0 ? [`${photos} ${photos === 1 ? "photo" : "photos"}`] : []),
      ];
      return `En attente de modération : ${parts.join(", ")}, sous le nom ${displayName}. Les visiteurs pourront voir que toutes les entrées choisies viennent de la même personne à travers les plans.`;
    },
  },
};

function formatLanguageName(code: string, uiLang: SiteLocale): string {
  const trimmed = code.trim();
  if (!trimmed) return "";
  try {
    return new Intl.DisplayNames([uiLang], { type: "language" }).of(trimmed) ?? trimmed;
  } catch {
    return trimmed;
  }
}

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
      <span>{children}</span>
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
  return (
    <div className="places">
      <PlacePicker
        kind={kind}
        lang={lang}
        value={value.where}
        onChange={(where) => change({ ...value, where })}
      />
      {kind === "memory" && (
        <TimeField
          lang={lang}
          value={value.when}
          onChange={(when) => change({ ...value, when })}
        />
      )}
    </div>
  );
}

export function Artwork({
  view,
  lang,
  onChange,
  done,
  onBusyChange,
}: {
  view: View;
  lang: SiteLocale;
  onChange: (v: View) => void;
  done: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const w = words[lang];
  const u = ui[lang];
  const ctrl = controls[lang];
  const c2 = artworkCopy[lang];
  const contributeExtra = u.contribute as typeof u.contribute & {
    publishSpriteAndWords?: string;
    emptySpriteNote?: string;
  };
  const publishSpriteAndWordsLabel =
    contributeExtra.publishSpriteAndWords ?? c2.publishSpriteAndWords;
  const emptySpriteNoteLabel =
    contributeExtra.emptySpriteNote ?? c2.emptySpriteNote;
  const { contribution: c, entries, card, sheet, links } = view;

  const [scene, setScene] = useState(card?.currentScenePrompt ?? "");
  const [version, choose] = useState<number | undefined>(card?.selectedVersionIndex ?? undefined);
  const [items, setItems] = useState(() =>
    entries.map((e) => ({
      text: e.rawText ?? "",
      language: e.originalLanguage,
      where: e.place?.publicLabel ?? "",
      when: e.time?.originalText ?? "",
      sprite: e.sprite.currentPrompt ?? "",
    })),
  );
  const [openMeta, setOpenMeta] = useState<Record<number, boolean>>({});
  const [share, toggle] = useState(false);
  const [sprites, endorse] = useState<string[]>([]);
  const [photos, include] = useState<string[]>([]);
  const [cardOK, ok] = useState(false);
  const [includeCard, attach] = useState(false);
  const [rights, agree] = useState(false);
  const [name, attribute] = useState("");
  const { busy, error, clearError, run } = useTask();
  const [message, say] = useState("");
  const [paintingTarget, setPaintingTarget] = useState<"card" | "sheet" | null>(null);
  const [loaded, markLoaded] = useState<Record<string, boolean>>({});
  const painting = paintingTarget !== null;
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  useEffect(() => {
    onBusyChangeRef.current?.(busy || painting);
    return () => {
      onBusyChangeRef.current?.(false);
    };
  }, [busy, painting]);

  useEffect(() => {
    setScene(card?.currentScenePrompt ?? "");
    choose(card?.selectedVersionIndex ?? undefined);
    setItems(
      entries.map((e) => ({
        text: e.rawText ?? "",
        language: e.originalLanguage,
        where: e.place?.publicLabel ?? "",
        when: e.time?.originalText ?? "",
        sprite: e.sprite.currentPrompt ?? "",
      })),
    );
    setOpenMeta({});
  }, [c.id]);

  useEffect(() => {
    choose(card?.selectedVersionIndex ?? undefined);
  }, [c.id, card?.selectedVersionIndex]);

  const markKeyLoaded = (key: string) =>
    markLoaded((prev) => (prev[key] ? prev : { ...prev, [key]: true }));

  const previewHandlers = (key: string) => ({
    src: links[key],
    onLoad: () => markKeyLoaded(key),
    onError: () => say(u.contribute.previewLoadError),
  });

  const imgRefFor = (key: string) => (el: HTMLImageElement | null) => {
    if (el && el.complete && el.naturalWidth > 0) markKeyLoaded(key);
  };

  const uncertain = card?.status === "outcome_unknown" || sheet?.status === "outcome_unknown";
  const currentCard = card?.versions[version ?? card?.selectedVersionIndex ?? 0]?.r2Key;
  const ready = sheet?.status === "ready" && (!card || card.status === "ready");
  const started = !!(card?.versions.length || sheet?.sheetR2Key);

  const modify = (i: number, p: Partial<(typeof items)[number]>) =>
    setItems((prev) => prev.map((x, j) => (i === j ? { ...x, ...p } : x)));

  const edit = async () => {
    const v = await api<View>(
      "draft",
      { id: c.id, revision: c.revision, scene: card ? scene : undefined, entries: items, version },
      "PATCH",
    );
    setItems((prev) =>
      prev.map((item, i) => ({
        ...item,
        where: v.entries[i]?.place?.publicLabel ?? "",
      })),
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
    setPaintingTarget(only ?? (card && card.status !== "ready" ? "card" : "sheet"));
    try {
      let v = await edit();
      for (const kind of ["card", "sheet"] as const) {
        if (!v[kind] || (only && kind !== only) || (!only && v[kind]?.status === "ready")) continue;
        setPaintingTarget(kind);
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
            say(u.contribute.budgetFull);
            break;
          }
        } catch (e) {
          const data = await api<{ bundles: View[] }>("me");
          const fresh = data.bundles.find((b) => b.contribution.id === c.id);
          if (fresh) {
            onChange(fresh);
            choose(fresh.card?.selectedVersionIndex ?? undefined);
          }
          throw e;
        }
      }
    } finally {
      setPaintingTarget(null);
    }
  }

  const prompts = (
    <div>
      {items.map((x, i) => {
        const entry = entries[i];
        if (!entry) return null;
        const langDisplay = formatLanguageName(x.language, lang);
        const metaParts = [
          x.where || w.none,
          ...(entry.kind === "memory" && x.when.trim() ? [x.when.trim()] : []),
          ...(langDisplay ? [langDisplay] : []),
        ];
        const metaExpanded = !!openMeta[i];
        return (
          <div key={entry.id}>
            {i > 0 && <InkRule orientation="horizontal" />}
            <section className={s.entryEditor}>
              <div className={s.entryEditorHead}>
                <h3 className={s.entryKind}>{w[entry.kind]}</h3>
                <div className={s.metaRow}>
                  <span>{metaParts.join(" · ")}</span>
                  {!started && (
                    <button
                      type="button"
                      className={`quiet ${s.metaToggle}`}
                      aria-expanded={metaExpanded}
                      onClick={() => setOpenMeta((prev) => ({ ...prev, [i]: !prev[i] }))}
                    >
                      {metaExpanded ? u.common.close : u.me.editEntry}
                    </button>
                  )}
                </div>
              </div>

              {!started && metaExpanded && (
                <div className={s.metaEditor}>
                  <PlacePicker
                    kind={entry.kind}
                    lang={lang}
                    value={x.where}
                    onChange={(where) => modify(i, { where })}
                  />
                  {entry.kind === "memory" && (
                    <TimeField
                      lang={lang}
                      value={x.when}
                      onChange={(when) => modify(i, { when })}
                    />
                  )}
                  <label className={s.metaLangField}>
                    <span>{ctrl.language}</span>
                    <input
                      value={x.language}
                      maxLength={35}
                      onChange={(e) => modify(i, { language: e.target.value })}
                    />
                  </label>
                </div>
              )}

              <div className={started ? s.pairSingle : s.pairGrid}>
                {!started && (
                  <label className={s.wordsPanel}>
                    <span className={s.fieldHeading}>{w.edit}</span>
                    <textarea
                      dir="auto"
                      lang={x.language && x.language !== "und" ? x.language : undefined}
                      value={x.text}
                      maxLength={9010}
                      className={s.wordsTextarea}
                      onChange={(e) => modify(i, { text: e.target.value })}
                    />
                  </label>
                )}
                <label className={s.promptPanel}>
                  <span className={s.fieldHeading}>{c2.spritePromptLabel}</span>
                  <textarea
                    value={x.sprite}
                    maxLength={800}
                    className={s.promptTextarea}
                    onChange={(e) => modify(i, { sprite: e.target.value })}
                  />
                </label>
              </div>
            </section>
          </div>
        );
      })}

      {card && (
        <div className={s.sceneBlock}>
          <label>
            <span className={s.fieldHeading}>{c2.sceneHeading}</span>
            <textarea
              maxLength={800}
              value={scene}
              className={s.promptTextarea}
              onChange={(e) => setScene(e.target.value)}
            />
          </label>
        </div>
      )}
    </div>
  );

  const repaintForm = (
    <form
      className={s.byokBody}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const key = String(new FormData(form).get("key") || "").trim();
        const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        form.reset();
        if (key) void run(() => paint(key, action === "card" ? "card" : "sheet"));
      }}
    >
      <p className={s.byokNote}>{u.contribute.byokSafetyNote}</p>
      {(!card || ready) && prompts}
      <label>
        {u.contribute.byokKeyLabel}
        <input name="key" type="password" required autoComplete="off" />
      </label>
      <div className={s.byokFormActions}>
        {card && (
          <button type="submit" value="card" className="outline">
            {u.contribute.repaintCard}
          </button>
        )}
        <button type="submit" value="sheet" className="outline">
          {card
            ? u.contribute.repaintSprites
            : ready
              ? u.contribute.repaintSprite
              : u.contribute.paintSprite}
        </button>
      </div>
    </form>
  );

  const displayName = name.trim() || ctrl.anonymous;
  const activeCardIncluded = Boolean(card && cardOK && includeCard);
  const summaryLine = c2.summary(sprites.length, activeCardIncluded, photos.length, displayName);

  return (
    <fieldset disabled={busy} className={s.root}>
      {uncertain && (
        <div className={`${s.callout} ${s.calloutWarn}`}>
          <p className={s.calloutText}>{u.contribute.uncertainPaint}</p>
          <div className={s.calloutActions}>
            <button
              type="button"
              className={s.primaryBtn}
              onClick={() =>
                run(async () => {
                  const updated = await edit();
                  if (c.phase === "prompts_ready") {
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
                  }
                  done();
                })
              }
            >
              {w.private}
            </button>
          </div>
        </div>
      )}

      {painting && (
        <section className={s.paintingStage} aria-live="polite">
          <p className={s.paintingStatus} role="status">
            {u.contribute.paintingStatus}
          </p>
          <div className={s.paintingGrid}>
            {card && (
              <div>
                {paintingTarget !== "card" && card.status === "ready" && currentCard && links[currentCard] ? (
                  <Print
                    key={currentCard}
                    alt={w.card}
                    maxHeight="56svh"
                    imgRef={imgRefFor(currentCard)}
                    {...previewHandlers(currentCard)}
                  />
                ) : (
                  <div className={s.cardFramePlaceholder} aria-hidden="true">
                    <div className={s.cardFrameInner} />
                  </div>
                )}
              </div>
            )}
            <div className={s.spriteFrameGrid}>
              {entries.map((entry) => (
                <div className={s.spriteFrameItem} key={entry.id}>
                  {paintingTarget !== "sheet" &&
                  entry.sprite.r2Key &&
                  links[entry.sprite.r2Key] &&
                  sheet?.status === "ready" ? (
                    <img
                      className={s.spriteImg}
                      alt={w.sprite}
                      ref={imgRefFor(entry.sprite.r2Key)}
                      {...previewHandlers(entry.sprite.r2Key)}
                    />
                  ) : (
                    <div className={s.spritePlaceholder} aria-hidden="true" />
                  )}
                  <span className={s.spritePlaceholderLabel}>{w[entry.kind]}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {!painting && !ready && card && (
        <>
          <header className={s.stepHeader}>
            <h2 className={s.stepTitle}>{u.contribute.steps.paint}</h2>
            <p className={s.houseNote}>{u.contribute.houseStyleNote}</p>
          </header>

          {prompts}

          {!uncertain && (
            <div className={s.paintActions}>
              <button type="button" className={s.primaryBtn} onClick={() => run(() => paint())}>
                {w.paint}
              </button>
            </div>
          )}

          <details className={s.byokDisclosure}>
            <summary className={s.byokSummary}>{u.contribute.byokTitleBeforeReady}</summary>
            {repaintForm}
          </details>
        </>
      )}

      {!painting && !ready && !card && (
        <>
          <header className={s.stepHeader}>
            <h2 className={s.stepTitle}>{u.contribute.paintSpriteWithKey}</h2>
            <p className={s.houseNote}>{u.contribute.houseStyleNote}</p>
          </header>
          {repaintForm}
        </>
      )}

      {!painting && ready && (
        <>
          <section className={card ? s.revealHero : s.revealHeroNoCard}>
            {card && currentCard && (
              <div className={s.cardStage}>
                <Print
                  key={currentCard}
                  alt={w.card}
                  maxHeight="58svh"
                  imgRef={imgRefFor(currentCard)}
                  {...previewHandlers(currentCard)}
                />
                {card.versions.length > 1 && (
                  <label className={s.versionControl}>
                    <span>{u.contribute.cardVersionLabel}</span>
                    <select
                      aria-label={u.contribute.cardVersionLabel}
                      className={s.versionSelect}
                      value={version ?? card.selectedVersionIndex ?? 0}
                      onChange={(e) => {
                        choose(+e.target.value);
                        ok(false);
                        attach(false);
                      }}
                    >
                      {card.versions.map((_, idx) => (
                        <option key={idx} value={idx}>
                          {u.contribute.versionPrefix} {idx + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            <div className={s.revealControls}>
              <h2 className={s.revealHeading}>{card ? c2.revealHeading : w.sprite}</h2>

              <details className={`${s.byokDisclosure} ${s.byokInline}`}>
                <summary className={s.byokSummary}>{u.contribute.byokTitleAfterReady}</summary>
                {repaintForm}
              </details>

              <div className={s.choiceRow}>
                <button
                  type="button"
                  aria-pressed={!share}
                  className={`${s.choiceBtn} ${!share ? s.choiceBtnActive : s.choiceBtnIdle}`}
                  onClick={() => toggle(false)}
                >
                  {w.private}
                </button>
                <button
                  type="button"
                  aria-pressed={share}
                  className={`${s.choiceBtn} ${share ? s.choiceBtnActive : s.choiceBtnIdle}`}
                  onClick={() => toggle(true)}
                >
                  {w.share}
                </button>
              </div>
            </div>
          </section>

          <InkRule orientation="horizontal" />

          <section className={s.consentSection}>
            {share && (
              <>
                <h3 className={s.sectionHeading}>{c2.chooseSpritesHeading}</h3>
                <p className={s.sectionHelper}>
                  {u.contribute.endorseHelper} {ctrl.review}
                </p>
              </>
            )}

            <div className={s.entryList}>
              {entries.map((entry) => {
                const spriteKey = entry.sprite.r2Key;
                const hasSprite = Boolean(spriteKey && links[spriteKey]);
                const isEndorsed = hasSprite && sprites.includes(entry.id);
                const firstPhoto = entry.media[0];
                return (
                  <article
                    key={entry.id}
                    className={share ? `${s.entryRow} ${s.entryRowShare}` : s.entryRow}
                  >
                    <div className={s.spriteSlot}>
                      {hasSprite && spriteKey ? (
                        <img
                          className={s.spriteImg}
                          alt={w.sprite}
                          ref={imgRefFor(spriteKey)}
                          {...previewHandlers(spriteKey)}
                        />
                      ) : (
                        <div className={s.emptySpriteSlot} aria-hidden="true" />
                      )}
                    </div>

                    <div className={s.entryBody}>
                      <Words
                        text={entry.rawText}
                        lang={entry.originalLanguage}
                        size="words"
                        className={s.entryWords}
                      />
                      <HonestLine
                        kind={entry.kind}
                        lang={lang}
                        time={entry.time}
                        place={entry.place}
                      />
                      {!hasSprite && !share && (
                        <p className={s.emptySpriteNote}>{emptySpriteNoteLabel}</p>
                      )}
                      {entry.media.length > 0 && (
                        <div className={s.entryPhotoWrap}>
                          {entry.media.map((m) => (
                            <img
                              key={m.id}
                              className={s.entryPhoto}
                              alt={u.common.uploadedAlt}
                              ref={imgRefFor(m.r2Key)}
                              {...previewHandlers(m.r2Key)}
                            />
                          ))}
                          {share && isEndorsed && firstPhoto && (
                            <Check
                              disabled={!loaded[firstPhoto.r2Key]}
                              checked={photos.includes(entry.id)}
                              set={(checked) =>
                                include(
                                  checked
                                    ? [...photos, entry.id]
                                    : photos.filter((id) => id !== entry.id),
                                )
                              }
                            >
                              {ctrl.include}
                            </Check>
                          )}
                        </div>
                      )}
                    </div>

                    {share && (
                      <div className={s.entryConsent}>
                        {hasSprite && spriteKey ? (
                          <>
                            <div className={s.consentCheck}>
                              <Check
                                disabled={!loaded[spriteKey]}
                                checked={isEndorsed}
                                set={(checked) => {
                                  if (checked) {
                                    endorse([...sprites, entry.id]);
                                  } else {
                                    endorse(sprites.filter((id) => id !== entry.id));
                                    include(photos.filter((id) => id !== entry.id));
                                  }
                                }}
                              >
                                {publishSpriteAndWordsLabel}
                              </Check>
                            </div>
                            {!isEndorsed && <p className={s.privateCue}>{c2.staysPrivate}</p>}
                          </>
                        ) : (
                          <p className={s.emptySpriteNote}>{emptySpriteNoteLabel}</p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            {share && card && currentCard && (
              <div className={s.cardConsentBox}>
                <Check
                  disabled={!loaded[currentCard]}
                  checked={cardOK}
                  set={(checked) => {
                    ok(checked);
                    if (!checked) attach(false);
                  }}
                >
                  {w.approve} · {w.card}
                </Check>
                {cardOK && (
                  <div className={s.cardIncludeIndent}>
                    <Check checked={includeCard} set={attach}>
                      {ctrl.picture}
                    </Check>
                  </div>
                )}
              </div>
            )}

            {share && (
              <div className={s.rightsBlock}>
                <label className={s.nameField}>
                  {ctrl.name}
                  <input
                    placeholder={ctrl.anonymous}
                    maxLength={50}
                    value={name}
                    onChange={(e) => attribute(e.target.value)}
                  />
                </label>
                <Check checked={rights} set={agree}>
                  {ctrl.rights}
                </Check>
              </div>
            )}

            <div className={s.summaryBar}>
              <div className={s.summaryCopy} aria-live="polite">
                {share ? (
                  <>
                    <p className={s.summaryText}>{summaryLine}</p>
                    {sprites.length === 0 && (
                      <p className={s.summaryHint}>{u.contribute.endorseRequiredHint}</p>
                    )}
                  </>
                ) : (
                  <p className={s.summaryText}>{w.private}</p>
                )}
              </div>

              <div className={s.summaryAction}>
                <button
                  type="button"
                  className={s.primaryBtn}
                  disabled={share && (!rights || !sprites.length)}
                  onClick={() =>
                    run(async () => {
                      const needsVersionSave =
                        Boolean(card) &&
                        version !== undefined &&
                        version !== (card?.selectedVersionIndex ?? undefined);
                      const current = needsVersionSave ? await edit() : view;
                      if (c.phase === "art_painted" || share) {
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
                      }
                      done();
                    })
                  }
                >
                  {share ? w.share : w.save}
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {error && (
        <div role="alert" data-inline="true" className={s.inlineErrorBar}>
          <p className={s.inlineErrorText}>{error}</p>
          <button type="button" className={`quiet ${s.dismissBtn}`} onClick={clearError}>
            {u.common.close}
          </button>
        </div>
      )}
      <p role="status" className={s.statusMessage}>
        {message || (busy && !painting ? u.common.working : "")}
      </p>
    </fieldset>
  );
}
