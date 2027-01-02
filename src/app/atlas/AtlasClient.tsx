"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { locales, type EntryKind, type PublicAtlasPin, type SiteLocale } from "../../domain/model";
import { pickWander } from "../../domain/wander";
import { api, Header, useLanguage } from "../client";
import { formatHonestPlace } from "../ui/HonestLine";
import { Icon } from "../ui/Icon";
import { ReadingSheet } from "./ReadingSheet";
import { SpinningGlobe, type FocusRequest } from "./SpinningGlobe";
import { buildTimeStops, filterMemoriesByStop, TimeRibbon } from "./TimeRibbon";
import styles from "./atlas.module.css";

const PLANES: readonly EntryKind[] = ["memory", "wish_2027", "ideal"];

const ATLAS_EXTRA: Record<
  SiteLocale,
  {
    readAsList: string;
    aboutMap: string;
    aboutColour: string;
    loadError: string;
    showAllTime: string;
  }
> = {
  en: {
    readAsList: "Read as a list",
    aboutMap: "About this map",
    aboutColour:
      "Every country takes its colour from the hand-painted contributions shared within it. Unpainted countries stay bare cotton paper until someone shares from there.",
    loadError: "Could not load the atlas right now.",
    showAllTime: "Show all time",
  },
  "zh-Hans": {
    readAsList: "以列表阅读",
    aboutMap: "关于这张地图",
    aboutColour:
      "每个国家的色彩都来自当地分享者的手绘作品。尚未有人分享的国家保留着素白棉纸，等待被点亮。",
    loadError: "暂时无法加载地图。",
    showAllTime: "显示全部时间",
  },
  es: {
    readAsList: "Leer como lista",
    aboutMap: "Acerca de este mapa",
    aboutColour:
      "Cada país toma su color de las aportaciones pintadas a mano compartidas en él. Los países sin entradas permanecen en papel de algodón blanco.",
    loadError: "No se pudo cargar el atlas en este momento.",
    showAllTime: "Mostrar todo el tiempo",
  },
  ja: {
    readAsList: "一覧で読む",
    aboutMap: "この地図について",
    aboutColour:
      "それぞれの国は、そこに寄せられた手描きの絵から色を受け取ります。まだ投稿のない国は白い綿紙のまま残ります。",
    loadError: "いま地図を読み込めませんでした。",
    showAllTime: "すべての時代を表示",
  },
  fr: {
    readAsList: "Lire en liste",
    aboutMap: "À propos de cette carte",
    aboutColour:
      "Chaque pays prend sa couleur des contributions peintes à la main qui y sont partagées. Les pays sans contribution restent en papier coton blanc.",
    loadError: "Impossible de charger l’atlas pour le moment.",
    showAllTime: "Afficher toutes les époques",
  },
};

function parsePlaneParam(raw: string | null): EntryKind | null {
  if (raw === "memory" || raw === "wish_2027" || raw === "ideal") return raw;
  return null;
}

function buildAtlasUrl(plane: EntryKind, pinId: string | null): string {
  const params = new URLSearchParams();
  params.set("plane", plane);
  if (pinId) params.set("pin", pinId);
  return `/?${params.toString()}`;
}

export type AtlasClientProps = {
  initialPlane: EntryKind;
  initialPinId: string | null;
};

export function AtlasClient({ initialPlane, initialPinId }: AtlasClientProps) {
  const { lang, w, u, picker } = useLanguage();
  const extra = ATLAS_EXTRA[lang];

  const [plane, setPlane] = useState<EntryKind>(initialPlane);
  const [allPins, setAllPins] = useState<PublicAtlasPin[]>([]);
  const [brokenSpriteIds, setBrokenSpriteIds] = useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<boolean>(false);

  const [activePinId, setActivePinId] = useState<string | null>(initialPinId);
  const [timeStopIndex, setTimeStopIndex] = useState<number>(0);
  const [returning, setReturning] = useState<boolean>(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);

  const [preferredTranslation, setPreferredTranslation] = useState<SiteLocale | "">("");
  const [copiedHeader, setCopiedHeader] = useState<boolean>(false);
  const [copiedSheet, setCopiedSheet] = useState<boolean>(false);
  const [aboutOpen, setAboutOpen] = useState<boolean>(false);
  const [listOpen, setListOpen] = useState<boolean>(false);
  const [unplacedExpanded, setUnplacedExpanded] = useState<boolean>(false);

  const seenWanderRef = useRef<Map<EntryKind, Set<string>>>(new Map());
  const didDeepLinkFocusRef = useRef<boolean>(false);
  const focusNonceRef = useRef<number>(1);
  const aboutWrapRef = useRef<HTMLDivElement | null>(null);
  const titleBlockRef = useRef<HTMLDivElement | null>(null);

  // INV-1: Public atlas reads ONLY atlas/snapshot.
  // INV-9: Sprites-only public atlas; discard pins without spriteUrl.
  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await api<PublicAtlasPin[]>("atlas/snapshot");
      const validSprites = Array.isArray(data)
        ? data.filter((p) => Boolean(p && p.id && p.spriteUrl && p.spriteUrl.trim()))
        : [];
      setAllPins(validSprites);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setReturning(Boolean(localStorage.getItem("page")));
    const savedTr = sessionStorage.getItem("atlas_translation") as SiteLocale | "" | null;
    if (savedTr && locales.includes(savedTr)) {
      setPreferredTranslation(savedTr);
    }
    void loadSnapshot();
  }, [loadSnapshot]);

  // Keep URL back/forward navigation synced cleanly (so mobile Back closes Reading Sheet)
  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const nextPlane = parsePlaneParam(params.get("plane")) ?? "memory";
      const nextPin = params.get("pin")?.trim() || null;
      setPlane(nextPlane);
      setActivePinId(nextPin);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Close list drawer on Escape when sheet is not open
  useEffect(() => {
    if (!listOpen || activePinId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setListOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [listOpen, activePinId]);

  // Close "About this map" popover on outside click or Escape
  useEffect(() => {
    if (!aboutOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (aboutWrapRef.current && !aboutWrapRef.current.contains(e.target as Node)) {
        setAboutOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAboutOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [aboutOpen]);

  const handleSpriteBroken = useCallback((pinId: string) => {
    setBrokenSpriteIds((prev) => {
      if (prev.has(pinId)) return prev;
      const next = new Set(prev);
      next.add(pinId);
      return next;
    });
  }, []);

  const usablePins = useMemo(
    () => allPins.filter((p) => !brokenSpriteIds.has(p.id)),
    [allPins, brokenSpriteIds],
  );

  const planePins = useMemo(
    () => usablePins.filter((p) => p.kind === plane),
    [usablePins, plane],
  );

  const timeStops = useMemo(
    () => (plane === "memory" ? buildTimeStops(planePins, lang) : []),
    [plane, planePins, lang],
  );

  const clampedStopIndex =
    timeStops.length > 0 ? Math.min(Math.max(0, timeStopIndex), timeStops.length - 1) : 0;

  const visiblePins = useMemo(() => {
    if (plane !== "memory" || timeStops.length === 0) return planePins;
    return filterMemoriesByStop(planePins, timeStops[clampedStopIndex]);
  }, [plane, planePins, timeStops, clampedStopIndex]);

  const unplacedPins = useMemo(
    () =>
      visiblePins.filter(
        (p) => !p.place || !Number.isFinite(p.place.lat) || !Number.isFinite(p.place.lng),
      ),
    [visiblePins],
  );

  const activePin = useMemo(
    () => (activePinId ? usablePins.find((p) => p.id === activePinId) ?? null : null),
    [usablePins, activePinId],
  );

  const requestFocusOnPin = useCallback((pin: PublicAtlasPin) => {
    if (!pin.place || !Number.isFinite(pin.place.lng) || !Number.isFinite(pin.place.lat)) return;
    focusNonceRef.current += 1;
    setFocusRequest({
      lng: pin.place.lng,
      lat: pin.place.lat,
      nonce: focusNonceRef.current,
    });
  }, []);

  // Resolve initial deep-link (?pin=...) once snapshot arrives
  useEffect(() => {
    if (didDeepLinkFocusRef.current || loading || !initialPinId) return;
    const found = usablePins.find((p) => p.id === initialPinId);
    if (!found) return;
    didDeepLinkFocusRef.current = true;
    if (found.kind !== plane) {
      setPlane(found.kind);
    }
    requestFocusOnPin(found);
  }, [initialPinId, loading, usablePins, plane, requestFocusOnPin]);

  const handleSelectPlane = useCallback((nextPlane: EntryKind) => {
    setPlane(nextPlane);
    setTimeStopIndex(0);
    setActivePinId(null);
    setUnplacedExpanded(false);
    window.history.replaceState(
      { atlasPinPushed: false, plane: nextPlane, pin: null },
      "",
      buildAtlasUrl(nextPlane, null),
    );
  }, []);

  const handleSelectPin = useCallback(
    (pin: PublicAtlasPin, shouldFocusGlobe = true) => {
      const targetPlane = pin.kind;
      if (targetPlane !== plane) {
        setPlane(targetPlane);
        setTimeStopIndex(0);
      } else if (
        targetPlane === "memory" &&
        clampedStopIndex > 0 &&
        !visiblePins.some((p) => p.id === pin.id)
      ) {
        setTimeStopIndex(0);
      }
      setActivePinId(pin.id);
      setListOpen(false);
      if (shouldFocusGlobe) {
        requestFocusOnPin(pin);
      }
      const nextUrl = buildAtlasUrl(targetPlane, pin.id);
      const currentState = window.history.state as
        | { atlasPinPushed?: boolean; originPlane?: EntryKind }
        | null;
      if (activePinId) {
        window.history.replaceState(
          {
            atlasPinPushed: Boolean(currentState?.atlasPinPushed),
            originPlane: currentState?.originPlane ?? plane,
            plane: targetPlane,
            pin: pin.id,
          },
          "",
          nextUrl,
        );
      } else {
        window.history.pushState(
          {
            atlasPinPushed: true,
            originPlane: plane,
            plane: targetPlane,
            pin: pin.id,
          },
          "",
          nextUrl,
        );
      }
    },
    [plane, clampedStopIndex, visiblePins, activePinId, requestFocusOnPin],
  );

  const handleCloseSheet = useCallback(() => {
    setActivePinId(null);
    const currentState = window.history.state as
      | { atlasPinPushed?: boolean; originPlane?: EntryKind }
      | null;
    if (currentState?.atlasPinPushed && currentState.originPlane === plane) {
      window.history.back();
      return;
    }
    window.history.replaceState(
      { atlasPinPushed: false, plane, pin: null },
      "",
      buildAtlasUrl(plane, null),
    );
  }, [plane]);

  const handleWander = useCallback(() => {
    const pool = visiblePins.length > 0 ? visiblePins : planePins;
    if (pool.length === 0) return;

    const seen = seenWanderRef.current.get(plane) ?? new Set<string>();
    const pick = pickWander(pool, seen);
    if (!pick) return;

    seenWanderRef.current.set(plane, new Set(pick.nextSeen));
    handleSelectPin(pick.pin, true);
  }, [visiblePins, planePins, plane, handleSelectPin]);

  const handlePreferredTranslationChange = useCallback((locale: SiteLocale | "") => {
    setPreferredTranslation(locale);
    if (locale) sessionStorage.setItem("atlas_translation", locale);
    else sessionStorage.removeItem("atlas_translation");
  }, []);

  const shareCurrentUrl = useCallback(
    async (target: "header" | "sheet") => {
      const shareUrl = window.location.href;
      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      if (isTouch && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: `${u.atlas.title} | ${u.common.brand}`,
            url: shareUrl,
          });
          return;
        } catch {
          // User cancelled or share unavailable; fall back to clipboard copy
        }
      }
      try {
        await navigator.clipboard.writeText(shareUrl);
        if (target === "header") {
          setCopiedHeader(true);
          window.setTimeout(() => setCopiedHeader(false), 2000);
        } else {
          setCopiedSheet(true);
          window.setTimeout(() => setCopiedSheet(false), 2000);
        }
      } catch {
        // Clipboard unavailable in insecure context
      }
    },
    [u.atlas.title, u.common.brand],
  );

  const isEmptyPlane = !loading && !loadError && planePins.length === 0;
  const isEmptyFiltered = !loading && !loadError && planePins.length > 0 && visiblePins.length === 0;

  return (
    <main className={styles.atlasStage} data-room="paper" data-plane={plane}>
      <div className={styles.headerWrap}>
        <Header lang={lang}>
          {picker}
          <button
            type="button"
            className={styles.headerShare}
            aria-label={copiedHeader ? u.common.copied : u.common.share}
            title={copiedHeader ? u.common.copied : u.common.share}
            onClick={() => void shareCurrentUrl("header")}
          >
            <Icon name={copiedHeader ? "check" : "share"} size={15} />
            <span className={styles.headerShareLabel}>
              {copiedHeader ? u.common.copied : u.common.share}
            </span>
          </button>
          <a
            className={`cta ${styles.headerCta}`}
            href={returning ? "/me" : "/contribute"}
          >
            {returning ? w.me : `+ ${w.add}`}
          </a>
        </Header>
      </div>

      <div className={styles.viewport}>
        <div ref={titleBlockRef} className={styles.titleBlock}>
          <h1 className={styles.atlasTitle}>{u.atlas.title}</h1>
          <p className={styles.planeSubtitle}>{u.atlas.planes[plane]}</p>
        </div>

        {loading && (
          <div className={styles.loadingChip} role="status" aria-live="polite">
            {u.common.working}
          </div>
        )}

        <SpinningGlobe
          pins={visiblePins}
          plane={plane}
          lang={lang}
          activePinId={activePin?.id ?? null}
          sheetOpen={Boolean(activePin)}
          focusRequest={focusRequest}
          titleBlockRef={titleBlockRef}
          onSelectPin={(pin) => handleSelectPin(pin, true)}
          onSpriteBroken={handleSpriteBroken}
        />

        {loadError && (
          <div className={styles.statusOverlay} role="alert" data-inline="true">
            <p>{extra.loadError}</p>
            <button type="button" onClick={() => void loadSnapshot()}>
              {u.common.retry}
            </button>
          </div>
        )}

        {isEmptyPlane && (
          <div className={styles.statusOverlay}>
            <p>{u.atlas.emptyPlane}</p>
            <a className={`cta ${styles.headerCta}`} href="/contribute">
              {`+ ${w.add}`}
            </a>
          </div>
        )}

        {isEmptyFiltered && (
          <div className={styles.statusOverlay}>
            <p>{u.atlas.emptyFiltered}</p>
            <button
              type="button"
              className={styles.sheetActionBtn}
              onClick={() => setTimeStopIndex(0)}
            >
              {extra.showAllTime}
            </button>
          </div>
        )}

        <div
          className={
            activePin ? `${styles.bottomDock} ${styles.bottomDockWithSheet}` : styles.bottomDock
          }
        >
          <div className={styles.controlsRow}>
            <div className={styles.planeSwitch} role="group" aria-label={u.atlas.title}>
              {PLANES.map((k, idx) => (
                <span key={k} style={{ display: "contents" }}>
                  {idx > 0 && <span className={styles.planeDivider} aria-hidden="true" />}
                  <button
                    type="button"
                    className={styles.planeBtn}
                    aria-pressed={plane === k}
                    onClick={() => handleSelectPlane(k)}
                  >
                    {w[k]}
                  </button>
                </span>
              ))}
            </div>

            <button
              type="button"
              className={styles.wanderBtn}
              disabled={visiblePins.length === 0 && planePins.length === 0}
              onClick={handleWander}
            >
              <Icon name="wander" size={18} />
              <span>{w.wander}</span>
            </button>
          </div>

          {plane === "memory" && timeStops.length > 1 && (
            <TimeRibbon
              pins={planePins}
              lang={lang}
              stops={timeStops}
              stopIndex={clampedStopIndex}
              onChangeIndex={setTimeStopIndex}
            />
          )}

          {unplacedPins.length > 0 && (
            <div className={styles.unplacedShelf} aria-label={u.atlas.unplacedLabel}>
              <span className={styles.unplacedHeading}>{u.atlas.unplacedLabel}</span>
              <button
                type="button"
                className={styles.unplacedToggle}
                aria-expanded={unplacedExpanded}
                onClick={() => setUnplacedExpanded((v) => !v)}
              >
                {`${u.atlas.unplacedLabel} (${unplacedPins.length})`}
              </button>
              <div
                className={
                  unplacedExpanded
                    ? styles.unplacedRow
                    : `${styles.unplacedRow} ${styles.unplacedRowCollapsed}`
                }
              >
                {unplacedPins.map((pin) => {
                  const isActive = activePin?.id === pin.id;
                  const timeStr = pin.time?.originalText?.trim();
                  const label = timeStr
                    ? `${u.atlas.unplacedLabel} · ${timeStr}`
                    : u.atlas.unplacedLabel;
                  return (
                    <button
                      key={pin.id}
                      type="button"
                      className={
                        isActive
                          ? `${styles.unplacedBtn} ${styles.unplacedBtnActive}`
                          : styles.unplacedBtn
                      }
                      aria-label={`${w[pin.kind]}: ${label}`}
                      aria-pressed={isActive}
                      title={label}
                      onClick={() => handleSelectPin(pin, false)}
                    >
                      <img
                        src={pin.spriteUrl}
                        alt=""
                        onError={() => handleSpriteBroken(pin.id)}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className={styles.atlasFooter}>
        <div className={styles.footerLinks}>
          <a href="/privacy">{u.common.privacy}</a>
          <a href="/terms">{u.common.terms}</a>
          <button
            type="button"
            className={styles.footerAction}
            onClick={() => setListOpen((open) => !open)}
          >
            {extra.readAsList}
          </button>
        </div>

        <div ref={aboutWrapRef} className={styles.aboutWrap}>
          <button
            type="button"
            className={styles.footerAction}
            aria-expanded={aboutOpen}
            onClick={() => setAboutOpen((open) => !open)}
          >
            {extra.aboutMap}
          </button>
          {aboutOpen && (
            <div className={styles.aboutPopover} role="dialog" aria-label={extra.aboutMap}>
              <p>{extra.aboutColour}</p>
              <p>{u.atlas.uncertaintyNote}</p>
            </div>
          )}
        </div>
      </footer>

      {listOpen && (
        <aside className={styles.listDrawer} aria-label={extra.readAsList}>
          <div className={styles.listHeader}>
            <h2>{`${w[plane]} (${visiblePins.length})`}</h2>
            <button
              type="button"
              className={styles.globeBtn}
              aria-label={u.common.close}
              onClick={() => setListOpen(false)}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
          {visiblePins.length === 0 ? (
            <p style={{ padding: "16px", margin: 0, color: "var(--muted)" }}>
              {u.atlas.emptyPlane}
            </p>
          ) : (
            <ul className={styles.listItems}>
              {visiblePins.map((pin) => {
                const placeStr = formatHonestPlace(pin.place, lang);
                const timeStr = pin.time?.originalText?.trim();
                const meta = [placeStr, timeStr].filter(Boolean).join(" · ");
                return (
                  <li key={pin.id}>
                    <button
                      type="button"
                      className={styles.listItemBtn}
                      onClick={() => handleSelectPin(pin, true)}
                    >
                      <img
                        src={pin.spriteUrl}
                        alt=""
                        className={styles.listItemImg}
                        onError={() => handleSpriteBroken(pin.id)}
                      />
                      <span className={styles.listItemBody}>
                        <span className={styles.listItemExcerpt} dir="auto" lang={pin.originalLanguage}>
                          {pin.originalText || w[pin.kind]}
                        </span>
                        <span className={styles.listItemMeta}>{meta}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      )}

      {activePin && (
        <ReadingSheet
          pin={activePin}
          allPins={usablePins}
          lang={lang}
          preferredTranslation={preferredTranslation}
          onPreferredTranslationChange={handlePreferredTranslationChange}
          onClose={handleCloseSheet}
          onSelectPin={(nextPin) => handleSelectPin(nextPin, true)}
          onWander={handleWander}
          onCopyLink={() => shareCurrentUrl("sheet")}
          copiedLink={copiedSheet}
          canWander={visiblePins.length > 0 || planePins.length > 0}
        />
      )}
    </main>
  );
}
