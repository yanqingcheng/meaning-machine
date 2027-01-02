"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Entry, EntryKind, Phase, SiteLocale } from "../../domain/model";
import { themeStyle } from "../../domain/palette";
import { controls, ui } from "../../domain/words";
import { Artwork } from "../artwork";
import {
  api,
  Footer,
  google,
  hasSession,
  Header,
  RequestError,
  reset,
  session,
  useLanguage,
  useTask,
  type PageData,
  type View,
} from "../client";
import { BotanicalCorner, GouacheWashWall, InkRule, InviteTicket } from "../ui/HandDrawn";
import { HonestLine } from "../ui/HonestLine";
import { Icon } from "../ui/Icon";
import { Mark } from "../ui/Mark";
import { PhotoField } from "../ui/PhotoField";
import { PlacePicker } from "../ui/PlacePicker";
import { Print } from "../ui/Print";
import { TimeField } from "../ui/TimeField";
import { Words } from "../ui/Words";
import { WritingPage } from "../ui/WritingPage";
import styles from "./me.module.css";

type MeMicroCopy = {
  atlasShort: string;
  addShort: string;
  keepThisPage: string;
  addMemoryNote: string;
  contributionsHeading: string;
  accountActionsHeading: string;
  counts: (publicCount: number, privateCount: number) => string;
  unpublishImpact: (publicCount: number) => string;
  deleteItems: readonly [string, string, string, string];
};

const ME_COPY: Record<SiteLocale, MeMicroCopy> = {
  en: {
    atlasShort: "Atlas",
    addShort: "+ Add",
    keepThisPage: "Keep this page",
    addMemoryNote:
      "Your words and photo save privately right away. Painting a sprite for a later memory uses your own Gemini API key.",
    contributionsHeading: "Sharing by contribution",
    accountActionsHeading: "Data & account",
    counts: (pub, priv) => {
      const parts: string[] = [];
      if (pub > 0) parts.push(`${pub} public`);
      if (priv > 0) parts.push(`${priv} private`);
      return parts.join(", ");
    },
    unpublishImpact: (pub) =>
      pub === 1
        ? "Removes 1 public entry from the atlas."
        : `Removes ${pub} public entries from the atlas.`,
    deleteItems: [
      "All private and public entries, words, and photos",
      "Your painted keepsake card and sprites",
      "Any published pins on the Meaning Atlas",
      "Your private return link and personal invites",
    ],
  },
  "zh-Hans": {
    atlasShort: "地图",
    addShort: "+ 添加",
    keepThisPage: "保留此页",
    addMemoryNote:
      "你的文字和照片会立刻私密保存。为后续回忆绘制图标需要使用你自己的 Gemini API 密钥。",
    contributionsHeading: "按投稿管理分享",
    accountActionsHeading: "数据与账户",
    counts: (pub, priv) => {
      const parts: string[] = [];
      if (pub > 0) parts.push(`${pub} 条公开`);
      if (priv > 0) parts.push(`${priv} 条私密`);
      return parts.join("，");
    },
    unpublishImpact: (pub) => `将从地图撤下 ${pub} 条公开内容。`,
    deleteItems: [
      "所有私密和公开的条目、文字和照片",
      "你的纪念卡和绘制的图标",
      "意义地图上所有已发布的标记",
      "你的私人返回链接和个人邀请",
    ],
  },
  es: {
    atlasShort: "Atlas",
    addShort: "+ Añadir",
    keepThisPage: "Conserva esta página",
    addMemoryNote:
      "Tus palabras y tu foto se guardan en privado al instante. Pintar un icono para un recuerdo posterior usa tu propia clave de Gemini API.",
    contributionsHeading: "Visibilidad por contribución",
    accountActionsHeading: "Datos y cuenta",
    counts: (pub, priv) => {
      const parts: string[] = [];
      if (pub > 0) parts.push(pub === 1 ? "1 pública" : `${pub} públicas`);
      if (priv > 0) parts.push(priv === 1 ? "1 privada" : `${priv} privadas`);
      return parts.join(", ");
    },
    unpublishImpact: (pub) =>
      pub === 1
        ? "Retirará 1 entrada pública del atlas."
        : `Retirará ${pub} entradas públicas del atlas.`,
    deleteItems: [
      "Todas tus entradas privadas y públicas, palabras y fotos",
      "Tu tarjeta souvenir y tus iconos pintados",
      "Cualquier punto publicado en el Atlas del sentido",
      "Tu enlace privado de regreso y tus invitaciones personales",
    ],
  },
  ja: {
    atlasShort: "地図",
    addShort: "+ 追加",
    keepThisPage: "このページを残す",
    addMemoryNote:
      "言葉と写真はすぐに非公開で保存されます。後から追加した思い出の絵を描くには、ご自身の Gemini API キーが必要です。",
    contributionsHeading: "投稿ごとの公開設定",
    accountActionsHeading: "データとアカウント",
    counts: (pub, priv) => {
      const parts: string[] = [];
      if (pub > 0) parts.push(`公開 ${pub} 件`);
      if (priv > 0) parts.push(`非公開 ${priv} 件`);
      return parts.join("・");
    },
    unpublishImpact: (pub) => `地図から公開項目 ${pub} 件を取り下げます。`,
    deleteItems: [
      "非公開および公開のすべての項目、言葉、写真",
      "記念カードと描かれた絵",
      "意味の地図に公開されているすべてのピン",
      "専用リンクと個人招待",
    ],
  },
  fr: {
    atlasShort: "Atlas",
    addShort: "+ Ajouter",
    keepThisPage: "Conserver cette page",
    addMemoryNote:
      "Vos mots et votre photo sont enregistrés en privé tout de suite. Peindre une icône pour un souvenir ultérieur utilise votre propre clé API Gemini.",
    contributionsHeading: "Partage par contribution",
    accountActionsHeading: "Données et compte",
    counts: (pub, priv) => {
      const parts: string[] = [];
      if (pub > 0) parts.push(pub === 1 ? "1 publique" : `${pub} publiques`);
      if (priv > 0) parts.push(priv === 1 ? "1 privée" : `${priv} privées`);
      return parts.join(", ");
    },
    unpublishImpact: (pub) =>
      pub === 1
        ? "Retirera 1 entrée publique de l’atlas."
        : `Retirera ${pub} entrées publiques de l’atlas.`,
    deleteItems: [
      "Toutes vos entrées privées et publiques, vos mots et vos photos",
      "Votre carte souvenir et vos icônes peintes",
      "Tous les points publiés sur l’Atlas du sens",
      "Votre lien privé de retour et vos invitations personnelles",
    ],
  },
};

const KIND_RANK: Record<EntryKind, number> = {
  ideal: 0,
  wish_2027: 1,
  memory: 2,
};

const LOCKED_CONTRIBUTION_STATES = new Set<string>([
  "pending_screening",
  "pending_review",
  "approved",
]);

function canEditPrivateEntry(entry: Entry, bundle: View): boolean {
  const c = bundle.contribution;
  return (
    entry.visibility === "private" &&
    !LOCKED_CONTRIBUTION_STATES.has(c.phase) &&
    !LOCKED_CONTRIBUTION_STATES.has(c.review.status)
  );
}

type EntryRow = {
  entry: Entry;
  bundle: View;
};

function orderEntries(bundles: View[]): EntryRow[] {
  const rows: EntryRow[] = [];
  for (const bundle of bundles) {
    for (const entry of bundle.entries) {
      rows.push({ entry, bundle });
    }
  }
  return rows.sort((a, b) => {
    const kindDiff = KIND_RANK[a.entry.kind] - KIND_RANK[b.entry.kind];
    if (kindDiff !== 0) return kindDiff;
    if (a.entry.kind === "memory") {
      const ay = a.entry.time?.startYear;
      const by = b.entry.time?.startYear;
      if (ay != null && by != null && ay !== by) return ay - by;
      if (ay != null && by == null) return -1;
      if (ay == null && by != null) return 1;
    }
    return a.entry.createdAt - b.entry.createdAt;
  });
}

function phaseLabel(phase: Phase, lang: SiteLocale): string {
  const phases = ui[lang].me.phases;
  return phase === "deleted" ? phases.unpublished : phases[phase];
}

function entryStatus(
  entry: Entry,
  phase: Phase,
  lang: SiteLocale,
): { label: string; href: string | null } {
  const phases = ui[lang].me.phases;
  if (entry.visibility === "public") {
    return {
      label: phaseLabel(phase, lang),
      href:
        phase === "approved"
          ? `/?plane=${entry.kind}&pin=${encodeURIComponent(entry.publicId)}`
          : null,
    };
  }
  if (phase === "draft" || phase === "prompts_ready") {
    return { label: phases[phase], href: null };
  }
  return { label: phases.private, href: null };
}

function formatContributionDate(ts: number, lang: SiteLocale): string {
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export default function Me() {
  const [data, setData] = useState<PageData | undefined>();
  const [loaded, setLoaded] = useState(false);
  const [local, setLocal] = useState(true);
  const [isDesktop, setIsDesktop] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);

  const [returnLink, setReturnLink] = useState("");
  const [returnCopied, setReturnCopied] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [artworkBusy, setArtworkBusy] = useState(false);
  const activeViewIdRef = useRef<string | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [memoryText, setMemoryText] = useState("");
  const [memoryWhen, setMemoryWhen] = useState("");
  const [memoryWhere, setMemoryWhere] = useState("");
  const [uploadedPhoto, setUploadedPhoto] = useState<{ id: string; url: string } | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editWhere, setEditWhere] = useState("");
  const [editWhen, setEditWhen] = useState("");

  const [copiedInvite, setCopiedInvite] = useState<string | null>(null);

  const composerRef = useRef<HTMLElement>(null);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const { lang, w, u, picker } = useLanguage();
  const { run, busy, error } = useTask();
  const ctrl = controls[lang];
  const copy = ME_COPY[lang];

  async function refresh() {
    setLocal((await session()).local);
    if (!(await hasSession())) {
      setData(undefined);
      setLoaded(true);
      return;
    }
    const result = await api<PageData>("me").catch((err) => {
      if (err instanceof RequestError && err.status === 404) return undefined;
      throw err;
    });
    setData(result);
    setLoaded(true);
    if (result?.bundles.length) localStorage.setItem("page", "1");
  }

  useEffect(() => {
    void run(refresh);
    const mq = window.matchMedia("(min-width: 60rem)");
    const syncDesktop = () => setIsDesktop(mq.matches);
    syncDesktop();
    mq.addEventListener("change", syncDesktop);

    const coarse = window.matchMedia("(pointer: coarse)").matches;
    setCanNativeShare(coarse && typeof navigator.share === "function");

    return () => {
      mq.removeEventListener("change", syncDesktop);
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const card = useMemo(() => {
    if (!data) return undefined;
    for (const b of data.bundles) {
      if (b.card?.selectedVersionIndex != null) {
        const file = b.card.versions[b.card.selectedVersionIndex];
        if (file && b.links[file.r2Key]) {
          return { file, url: b.links[file.r2Key] };
        }
      }
    }
    return undefined;
  }, [data]);

  const entryRows = useMemo(() => (data ? orderEntries(data.bundles) : []), [data]);

  const activeInvites = useMemo(
    () =>
      data
        ? data.invites.filter((i) => !i.revoked && i.usesCount < i.maxUses).slice(0, 3)
        : [],
    [data],
  );

  const unpaintedInitial = useMemo(
    () =>
      data?.bundles.find(
        (b) => !!b.card && b.contribution.phase === "prompts_ready",
      ) ?? null,
    [data],
  );

  const rootStyle = themeStyle(card?.file.palette);
  const canAddLaterMemory = !!data && (data.user.stats.entriesCount > 0 || entryRows.length > 0);

  async function signIn() {
    await google(!!data);
    if (data) {
      await api("session", { lang, age: true, code: "", source: "direct" });
      setReturnLink("");
      setReturnCopied(false);
    }
    await refresh();
  }

  async function generateReturnLink() {
    const { token } = await api<{ token: string }>("me/recovery", {});
    const url = location.origin + "/me/recover/link#" + token;
    setReturnLink(url);
    setReturnCopied(false);
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.clipboard?.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(url);
        setReturnCopied(true);
      } catch {
        setReturnCopied(false);
      }
    }
  }

  function closeArtwork() {
    activeViewIdRef.current = null;
    setArtworkBusy(false);
    setView(null);
    void run(refresh);
  }

  function handleArtworkChange(nextView: View) {
    if (activeViewIdRef.current !== nextView.contribution.id) return;
    setView(nextView);
  }

  function openComposerAndScroll() {
    if (artworkBusy) return;
    if (activeViewIdRef.current !== null) {
      closeArtwork();
    }
    setEditingEntryId(null);
    setComposerOpen(true);
    window.requestAnimationFrame(() => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      composerRef.current?.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    });
  }

  function startEditingEntry(entry: Entry) {
    setComposerOpen(false);
    setEditingEntryId(entry.id);
    setEditText(entry.rawText ?? "");
    setEditWhere(entry.place?.publicLabel ?? entry.place?.originalText ?? "");
    setEditWhen(entry.time?.originalText ?? "");
  }

  function cancelEditingEntry() {
    setEditingEntryId(null);
  }

  async function handleSaveEntryEdit(entry: Entry) {
    const trimmed = editText.trim();
    if (!trimmed && entry.media.length === 0) return;
    await api(
      "me/entry",
      {
        entryId: entry.id,
        expectedUpdatedAt: entry.updatedAt,
        rawText: trimmed ? editText : null,
        where: editWhere,
        ...(entry.kind === "memory" ? { when: editWhen } : {}),
      },
      "PATCH",
    );
    setEditingEntryId(null);
    await refresh();
  }

  async function handlePhotoSelect(file: File) {
    setUploadingPhoto(true);
    setPhotoError("");
    try {
      const result = await api<{ id: string; url: string }>("media/upload", file);
      setUploadedPhoto(result);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : u.common.retry);
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleAddMemory() {
    const trimmed = memoryText.trim();
    if (!trimmed && !uploadedPhoto) return;
    await api("me/memories", {
      lang,
      items: [
        {
          slot: "memory0",
          text: trimmed,
          when: memoryWhen.trim(),
          where: memoryWhere,
          ...(uploadedPhoto ? { photo: uploadedPhoto.id } : {}),
        },
      ],
    });
    setMemoryText("");
    setMemoryWhen("");
    setMemoryWhere("");
    setUploadedPhoto(null);
    setPhotoError("");
    setComposerOpen(false);
    await refresh();
  }

  function markInviteCopied(code: string) {
    setCopiedInvite(code);
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedInvite(null), 2600);
  }

  async function handleCopyInvite(code: string) {
    const url = location.origin + "/contribute?invite=" + encodeURIComponent(code);
    if (
      typeof navigator === "undefined" ||
      typeof navigator.clipboard?.writeText !== "function"
    ) {
      throw new Error(u.common.retry);
    }
    await navigator.clipboard.writeText(url);
    markInviteCopied(code);
  }

  async function handleShareInvite(code: string) {
    const url = location.origin + "/contribute?invite=" + encodeURIComponent(code);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: u.common.brand, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await handleCopyInvite(code);
  }

  async function handleExportJson() {
    const json = await api("me/export");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }),
    );
    a.download = "meaning-machine.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function openDeleteDialog() {
    deleteDialogRef.current?.showModal();
    window.requestAnimationFrame(() => cancelDeleteRef.current?.focus());
  }

  function closeDeleteDialog() {
    deleteDialogRef.current?.close();
  }

  function openBundleArtwork(bundle: View) {
    setComposerOpen(false);
    setEditingEntryId(null);
    activeViewIdRef.current = bundle.contribution.id;
    setArtworkBusy(false);
    setView(bundle);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  const notice = (
    <div aria-live="polite">
      {busy && <p className="pending">{u.common.working}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );

  const keepThisPageStrip =
    data?.user.authKind === "anonymous" ? (
      <section
        className={card ? styles.keepStrip : `${styles.keepStrip} ${styles.keepStripInline}`}
        aria-label={copy.keepThisPage}
      >
        <div className={styles.keepActions}>
          <span className={styles.keepLabel}>{copy.keepThisPage}</span>
          <span className={styles.keepSep} aria-hidden="true">
            {" · "}
          </span>
          <button
            type="button"
            className={styles.keepButton}
            disabled={busy}
            onClick={() => void run(generateReturnLink)}
          >
            {ctrl.link}
          </button>
          {!local && (
            <>
              <span className={styles.keepSep} aria-hidden="true">
                {" · "}
              </span>
              <button
                type="button"
                className={styles.keepButton}
                disabled={busy}
                onClick={() => void run(signIn)}
              >
                {u.me.linkGoogle}
              </button>
            </>
          )}
        </div>
        <p className={styles.keepHint}>{ctrl.warn}</p>
        {returnLink && (
          <div className={styles.returnLinkBox}>
            <input
              aria-label={u.me.returnLinkLabel}
              className={styles.returnLinkInput}
              readOnly
              value={returnLink}
              onFocus={(e) => e.target.select()}
            />
            {returnCopied && (
              <p className={styles.copiedNote} role="status">
                <Icon name="check" size={14} />
                <span>{u.me.returnLinkCopied}</span>
              </p>
            )}
          </div>
        )}
      </section>
    ) : null;

  /* Signed-out state */
  if (loaded && !data) {
    return (
      <div className={styles.page} data-room="paper">
        <div className={styles.unwalled}>
          <Header lang={lang}>
            <a href="/">{u.atlas.title}</a>
            {picker}
          </Header>
          <main className={styles.mainUnwalled}>
            <h1 className={styles.heading}>{w.me}</h1>
            {notice}
            <section className={styles.emptyState}>
              <p className={styles.emptyCopy}>{u.me.emptyState}</p>
              <div className={styles.emptyActions}>
                <a className="cta" href="/contribute">
                  {w.add}
                </a>
                {!local && (
                  <button
                    type="button"
                    className="outline"
                    disabled={busy}
                    onClick={() => void run(signIn)}
                  >
                    {u.me.signInGoogle}
                  </button>
                )}
              </div>
            </section>
          </main>
          <Footer lang={lang} />
        </div>
      </div>
    );
  }

  /* Initial load before session / data resolves */
  if (!data) {
    return (
      <div className={styles.page} data-room="paper">
        <div className={styles.unwalled}>
          <Header lang={lang}>
            <a href="/">{u.atlas.title}</a>
            {picker}
          </Header>
          <main className={styles.mainUnwalled}>
            <h1 className={styles.heading}>{w.me}</h1>
            {notice}
          </main>
          <Footer lang={lang} />
        </div>
      </div>
    );
  }

  const hasCard = !!card;

  return (
    <div className={styles.page} data-room="paper" style={rootStyle}>
      <div className={hasCard ? styles.split : styles.unwalled}>
        <header className={styles.topBar}>
          <a href="/" className={styles.brandLink} aria-label={u.common.brand}>
            <Mark size={26} />
            <span className={styles.brandText}>{u.common.brand}</span>
          </a>
          <nav className={styles.topNav}>
            <a href="/" className={styles.navLink}>
              <span className={styles.navFull}>{u.atlas.title}</span>
              <span className={styles.navShort}>{copy.atlasShort}</span>
            </a>
            {picker}
            {canAddLaterMemory ? (
              <button
                type="button"
                className={styles.navAction}
                disabled={busy || artworkBusy}
                onClick={openComposerAndScroll}
              >
                <span className={styles.navFull}>{w.more}</span>
                <span className={styles.navShort}>{copy.addShort}</span>
              </button>
            ) : (
              <a href="/contribute" className={styles.navLink}>
                <span className={styles.navFull}>{w.add}</span>
                <span className={styles.navShort}>{copy.addShort}</span>
              </a>
            )}
          </nav>
        </header>

        {card && (
          <aside className={styles.rail} aria-label={w.card}>
            <GouacheWashWall
              variant={isDesktop ? "wall" : "banner"}
              className={isDesktop ? styles.wallDesktop : styles.wallMobile}
            >
              <Print src={card.url} alt={w.card} maxHeight="min(52svh, 30rem)" />
            </GouacheWashWall>
            <div className={styles.belowWall}>
              <a
                download="keepsake.webp"
                href={card.url}
                className={styles.saveLink}
              >
                {ctrl.save}
              </a>
              {keepThisPageStrip}
            </div>
          </aside>
        )}

        <main className={hasCard ? styles.main : styles.mainUnwalled}>
          <h1 className={styles.heading}>{w.me}</h1>
          {notice}

          {!hasCard && keepThisPageStrip}

          <fieldset className={styles.fieldset} disabled={busy}>
            {view ? (
              <section className={styles.artworkPane}>
                <button
                  type="button"
                  className={`quiet ${styles.backButton}`}
                  disabled={busy || artworkBusy}
                  onClick={closeArtwork}
                >
                  {w.back}
                </button>
                <Artwork
                  view={view}
                  lang={lang}
                  onChange={handleArtworkChange}
                  onBusyChange={setArtworkBusy}
                  done={closeArtwork}
                />
              </section>
            ) : (
              <>
                {!hasCard && unpaintedInitial && (
                  <div className={styles.draftCallout}>
                    <p className={styles.draftText}>{u.me.phases.prompts_ready}</p>
                    <button
                      type="button"
                      className="outline"
                      onClick={() => openBundleArtwork(unpaintedInitial)}
                    >
                      {ctrl.paint}
                    </button>
                  </div>
                )}

                {entryRows.length === 0 ? (
                  <section className={styles.emptyState}>
                    <p className={styles.emptyCopy}>{u.me.emptyState}</p>
                    <a className="cta" href="/contribute">
                      {w.add}
                    </a>
                  </section>
                ) : (
                  <ol className={styles.stream}>
                    {entryRows.map(({ entry, bundle }, index) => {
                      const spriteUrl = entry.sprite.r2Key
                        ? bundle.links[entry.sprite.r2Key]
                        : null;
                      const status = entryStatus(entry, bundle.contribution.phase, lang);
                      const isStandaloneUnpaintedMemory =
                        !entry.sprite.r2Key && !bundle.card;
                      const editable = canEditPrivateEntry(entry, bundle);
                      const isEditing = editable && editingEntryId === entry.id;
                      const entryPhotos = entry.media
                        .map((m) => ({ id: m.id, url: bundle.links[m.r2Key] }))
                        .filter((m): m is { id: string; url: string } => !!m.url);

                      return (
                        <li key={entry.id} className={styles.streamItem}>
                          {index > 0 && <InkRule className={styles.streamRule} />}
                          <article
                            className={
                              spriteUrl
                                ? `${styles.entryRow} ${styles.entryRowWithSprite}`
                                : styles.entryRow
                            }
                          >
                            {spriteUrl && (
                              <div className={styles.spriteSlot}>
                                <img
                                  className={styles.sprite}
                                  src={spriteUrl}
                                  alt={w.sprite}
                                  loading="lazy"
                                />
                              </div>
                            )}
                            <div className={styles.entryBody}>
                              <HonestLine
                                kind={entry.kind}
                                lang={lang}
                                time={entry.time}
                                place={entry.place}
                                showNoPlace={false}
                                status={status.label}
                                statusHref={status.href}
                              />
                              {isEditing ? (
                                <form
                                  className={styles.entryEditor}
                                  aria-label={u.me.editingEntry}
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void run(() => handleSaveEntryEdit(entry));
                                  }}
                                >
                                  <WritingPage
                                    value={editText}
                                    onChange={setEditText}
                                    lang={entry.originalLanguage}
                                    siteLocale={lang}
                                    ariaLabel={w.edit}
                                    placeholder={u.contribute.writingPlaceholder}
                                    maxLength={9010}
                                    minRows={3}
                                    autoFocusDesktop
                                    disabled={busy}
                                  />
                                  {entryPhotos.length > 0 && (
                                    <div className={styles.photoGroup}>
                                      {entryPhotos.map((photo) => (
                                        <figure key={photo.id} className={styles.photoFrame}>
                                          <img
                                            className={styles.entryPhoto}
                                            src={photo.url}
                                            alt={u.common.memoryAlt}
                                            loading="lazy"
                                          />
                                        </figure>
                                      ))}
                                    </div>
                                  )}
                                  <div
                                    className={
                                      entry.kind === "memory"
                                        ? styles.composerMetaGrid
                                        : styles.entryEditorMetaSingle
                                    }
                                  >
                                    {entry.kind === "memory" && (
                                      <TimeField
                                        lang={lang}
                                        value={editWhen}
                                        onChange={setEditWhen}
                                        disabled={busy}
                                      />
                                    )}
                                    <PlacePicker
                                      kind={entry.kind}
                                      lang={lang}
                                      value={editWhere}
                                      onChange={setEditWhere}
                                      disabled={busy}
                                    />
                                  </div>
                                  <div className={styles.composerActions}>
                                    <button
                                      type="submit"
                                      disabled={
                                        busy || (!editText.trim() && entry.media.length === 0)
                                      }
                                    >
                                      {w.save}
                                    </button>
                                    <button
                                      type="button"
                                      className="quiet"
                                      disabled={busy}
                                      onClick={cancelEditingEntry}
                                    >
                                      {u.common.cancel}
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <>
                                  <Words
                                    text={entry.rawText}
                                    lang={entry.originalLanguage}
                                    size="words"
                                  />
                                  {entryPhotos.length > 0 && (
                                    <div className={styles.photoGroup}>
                                      {entryPhotos.map((photo) => (
                                        <figure key={photo.id} className={styles.photoFrame}>
                                          <img
                                            className={styles.entryPhoto}
                                            src={photo.url}
                                            alt={u.common.memoryAlt}
                                            loading="lazy"
                                          />
                                        </figure>
                                      ))}
                                    </div>
                                  )}
                                  {(editable || isStandaloneUnpaintedMemory) && (
                                    <div className={styles.entryActions}>
                                      {editable && (
                                        <button
                                          type="button"
                                          className={`quiet ${styles.entryAction}`}
                                          onClick={() => startEditingEntry(entry)}
                                        >
                                          {u.me.editEntry}
                                        </button>
                                      )}
                                      {isStandaloneUnpaintedMemory && (
                                        <button
                                          type="button"
                                          className={`quiet ${styles.entryAction}`}
                                          onClick={() => openBundleArtwork(bundle)}
                                        >
                                          {u.contribute.paintSpriteWithKey}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          </article>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {canAddLaterMemory && (
                  <section
                    ref={composerRef}
                    className={styles.footSection}
                    aria-label={w.more}
                  >
                    {!composerOpen ? (
                      <div className={styles.addMemoryBar}>
                        <button
                          type="button"
                          className="outline"
                          onClick={() => setComposerOpen(true)}
                        >
                          {w.more}
                        </button>
                      </div>
                    ) : (
                      <form
                        className={styles.composer}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void run(handleAddMemory);
                        }}
                      >
                        <InkRule />
                        <div className={styles.composerHeader}>
                          <h2 className={styles.composerTitle}>{w.more}</h2>
                          <p className={styles.composerNote}>{copy.addMemoryNote}</p>
                        </div>

                        <WritingPage
                          value={memoryText}
                          onChange={setMemoryText}
                          siteLocale={lang}
                          ariaLabel={w.edit}
                          placeholder={u.contribute.writingPlaceholder}
                          minRows={4}
                          autoFocusDesktop
                          disabled={busy}
                        />

                        <PhotoField
                          lang={lang}
                          previewUrl={uploadedPhoto?.url ?? null}
                          busy={uploadingPhoto}
                          disabled={busy}
                          error={photoError}
                          onSelect={handlePhotoSelect}
                          onRemove={() => {
                            setUploadedPhoto(null);
                            setPhotoError("");
                          }}
                        />

                        <div className={styles.composerMetaGrid}>
                          <TimeField
                            lang={lang}
                            value={memoryWhen}
                            onChange={setMemoryWhen}
                            disabled={busy}
                          />
                          <PlacePicker
                            kind="memory"
                            lang={lang}
                            value={memoryWhere}
                            onChange={setMemoryWhere}
                            disabled={busy}
                          />
                        </div>

                        <p className={styles.composerNote}>{ctrl.optional}</p>

                        <div className={styles.composerActions}>
                          <button
                            type="submit"
                            disabled={
                              busy || uploadingPhoto || (!memoryText.trim() && !uploadedPhoto)
                            }
                          >
                            {w.private}
                          </button>
                          <button
                            type="button"
                            className="quiet"
                            onClick={() => setComposerOpen(false)}
                          >
                            {u.common.cancel}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>
                )}

                {activeInvites.length > 0 && (
                  <section
                    className={`${styles.footSection} ${styles.invitesSection}`}
                    aria-labelledby="invites-heading"
                  >
                    <div>
                      <h2 id="invites-heading" className={styles.invitesHeading}>
                        {u.me.invitesHeading}
                      </h2>
                      <p className={styles.invitesIntro}>{u.me.invitesIntro}</p>
                    </div>
                    <div className={styles.ticketList}>
                      {activeInvites.map((invite) => {
                        const remaining = invite.maxUses - invite.usesCount;
                        const isCopied = copiedInvite === invite.code;
                        return (
                          <InviteTicket
                            key={invite.code}
                            accentColor={card?.file.palette.accentPigment}
                          >
                            <div className={styles.ticketContent}>
                              <code className={styles.inviteCode}>{invite.code}</code>
                              <span className={styles.inviteMeta}>
                                {remaining} {u.me.usesRemaining}
                              </span>
                            </div>
                            <div className={styles.ticketActions}>
                              <button
                                type="button"
                                className={`quiet ${styles.ticketButton}`}
                                onClick={() => void run(() => handleCopyInvite(invite.code))}
                              >
                                {isCopied ? (
                                  <>
                                    <Icon name="check" size={16} />
                                    <span>{u.common.copied}</span>
                                  </>
                                ) : (
                                  <>
                                    <Icon name="link" size={16} />
                                    <span>{u.me.copyInvite}</span>
                                  </>
                                )}
                              </button>
                              {canNativeShare && (
                                <button
                                  type="button"
                                  className={`quiet ${styles.ticketButton}`}
                                  onClick={() =>
                                    void run(() => handleShareInvite(invite.code))
                                  }
                                >
                                  <Icon name="share" size={16} />
                                  <span>{u.common.share}</span>
                                </button>
                              )}
                            </div>
                          </InviteTicket>
                        );
                      })}
                    </div>
                    <span className={styles.srOnly} role="status" aria-live="polite">
                      {copiedInvite ? u.me.inviteCopied : ""}
                    </span>
                  </section>
                )}

                <details className={styles.disclosure}>
                  <summary className={styles.disclosureSummary}>{ctrl.data}</summary>
                  <div className={styles.disclosureBody}>
                    {data.bundles.length > 0 && (
                      <div className={styles.dataGroup}>
                        <h3 className={styles.dataSubheading}>
                          {copy.contributionsHeading}
                        </h3>
                        <ul className={styles.bundleList}>
                          {data.bundles.map((bundle) => {
                            const c = bundle.contribution;
                            const publicCount = bundle.entries.filter(
                              (e) => e.visibility === "public",
                            ).length;
                            const privateCount = bundle.entries.length - publicCount;
                            const isPublic = c.sharing.visibility === "public";
                            const reviewLabel =
                              !bundle.card && !bundle.sheet?.sheetR2Key
                                ? u.contribute.paintSpriteWithKey
                                : c.phase === "prompts_ready"
                                  ? ctrl.paint
                                  : ctrl.more;

                            return (
                              <li key={c.id} className={styles.bundleRow}>
                                <div className={styles.bundleInfo}>
                                  <span className={styles.bundleDate}>
                                    {formatContributionDate(c.createdAt, lang)}
                                  </span>
                                  <span className={styles.bundleMeta}>
                                    {[copy.counts(publicCount, privateCount), phaseLabel(c.phase, lang)]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </span>
                                </div>
                                <div className={styles.bundleActions}>
                                  {isPublic ? (
                                    <>
                                      <button
                                        type="button"
                                        className="outline"
                                        onClick={() =>
                                          void run(async () => {
                                            await api("unpublish", {
                                              id: c.id,
                                              revision: c.revision,
                                            });
                                            await refresh();
                                          })
                                        }
                                      >
                                        {ctrl.unpublish}
                                      </button>
                                      {publicCount > 0 && (
                                        <p className={styles.unpublishNote}>
                                          {copy.unpublishImpact(publicCount)}
                                        </p>
                                      )}
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="outline"
                                      onClick={() => openBundleArtwork(bundle)}
                                    >
                                      {reviewLabel}
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    <div className={styles.dataGroup}>
                      <h3 className={styles.dataSubheading}>
                        {copy.accountActionsHeading}
                      </h3>
                      <div className={styles.accountActions}>
                        <button
                          type="button"
                          className="outline"
                          onClick={() => void run(handleExportJson)}
                        >
                          {ctrl.export}
                        </button>
                        {!local && data.user.authKind === "google" && (
                          <span className={styles.linkedBadge}>{u.me.linkedGoogle}</span>
                        )}
                        <button
                          type="button"
                          className={`quiet ${styles.dangerLink}`}
                          onClick={openDeleteDialog}
                        >
                          {ctrl.remove}
                        </button>
                      </div>
                    </div>
                  </div>
                </details>

                <div className={styles.cornerRow}>
                  <BotanicalCorner size={44} corner="right" />
                </div>
              </>
            )}
          </fieldset>
        </main>

        <footer className={styles.folioFooter}>
          <a href="/privacy">{u.common.privacy}</a>
          <a href="/terms">{u.common.terms}</a>
          <a href="/">{u.atlas.title}</a>
        </footer>
      </div>

      <dialog
        ref={deleteDialogRef}
        className={styles.deleteDialog}
        aria-labelledby="delete-account-title"
        aria-describedby="delete-account-desc"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeDeleteDialog();
        }}
      >
        <h2 id="delete-account-title" className={styles.deleteDialogTitle}>
          {ctrl.remove}
        </h2>
        <p id="delete-account-desc" className={styles.deleteDialogDesc}>
          {u.me.deleteConfirm}
        </p>
        <ul className={styles.deleteList}>
          {copy.deleteItems.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className={styles.deleteDialogActions}>
          <button
            ref={cancelDeleteRef}
            type="button"
            className="outline"
            onClick={closeDeleteDialog}
          >
            {u.common.cancel}
          </button>
          <button
            type="button"
            className={styles.dangerButton}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api("me/account", undefined, "DELETE");
                closeDeleteDialog();
                await reset();
              })
            }
          >
            {ctrl.remove}
          </button>
        </div>
      </dialog>
    </div>
  );
}
