"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { locales, type EntryKind, type PublicAtlasPin, type SiteLocale } from "../../domain/model";
import { pickWander } from "../../domain/wander";
import { api, Header, useLanguage } from "../client";
import { formatHonestPlace } from "../ui/HonestLine";
import { Icon } from "../ui/Icon";
import { Mark } from "../ui/Mark";
import { ReadingSheet } from "./ReadingSheet";
import { SpinningGlobe, type FocusRequest } from "./SpinningGlobe";
import { buildTimeStops, filterMemoriesByStop, TimeRibbon } from "./TimeRibbon";
import styles from "./atlas.module.css";

const PLANES: readonly EntryKind[] = ["memory", "wish_2027", "ideal"];
const WELCOME_STORAGE_KEY = "mm_welcome_seen";
const MODAL_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function renderWelcomeCredit(template: string, authorName: string, hackathonName: string) {
  return template.split(/(\{author\}|\{hackathon\})/g).map((part, index) => {
    if (part === "{author}") {
      return (
        <a key={index} href="https://yanqingcheng.com">
          {authorName}
        </a>
      );
    }
    if (part === "{hackathon}") {
      return (
        <a key={index} href="https://cerebralvalley.ai/e/gemini-new-year-hackathon">
          {hackathonName}
        </a>
      );
    }
    return part;
  });
}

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
      "Every country takes its colour from the Gemini-painted contributions shared within it. Unpainted countries stay bare cotton paper until someone shares from there.",
    loadError: "Could not load the atlas right now.",
    showAllTime: "Show all time",
  },
  "zh-Hans": {
    readAsList: "以列表阅读",
    aboutMap: "关于这张地图",
    aboutColour:
      "每个国家的颜色，都取自人们在那里分享、由 Gemini 绘制的作品。还没有人分享的国家先留白，露出棉浆纸的本色。",
    loadError: "暂时无法加载地图。",
    showAllTime: "显示全部时间",
  },
  es: {
    readAsList: "Leer como lista",
    aboutMap: "Acerca de este mapa",
    aboutColour:
      "Cada país toma su color de las ilustraciones pintadas por Gemini a partir de lo que se comparte allí. Donde aún nadie ha compartido nada, el papel de algodón queda al natural.",
    loadError: "No se pudo cargar el atlas en este momento.",
    showAllTime: "Mostrar todo el tiempo",
  },
  ja: {
    readAsList: "一覧で読む",
    aboutMap: "この地図について",
    aboutColour:
      "それぞれの国の色は、そこに寄せられた話をもとに Gemini が描いた絵から生まれます。まだ色のない国は、誰かがそこから話を寄せてくれるまで、まっさらなコットン紙のままです。",
    loadError: "いま地図を読み込めませんでした。",
    showAllTime: "すべての時代を表示",
  },
  fr: {
    readAsList: "Lire en liste",
    aboutMap: "À propos de cette carte",
    aboutColour:
      "Chaque pays tire sa couleur des illustrations peintes par Gemini à partir de ce qui y est partagé. Là où personne n’a encore rien partagé, le papier de coton reste à nu.",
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
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(false);
  const [unplacedExpanded, setUnplacedExpanded] = useState<boolean>(false);
  const [pillMetrics, setPillMetrics] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const seenWanderRef = useRef<Map<EntryKind, Set<string>>>(new Map());
  const didDeepLinkFocusRef = useRef<boolean>(false);
  const focusNonceRef = useRef<number>(1);
  const aboutWrapRef = useRef<HTMLDivElement | null>(null);
  const welcomeCardRef = useRef<HTMLDivElement | null>(null);
  const welcomeReturnFocusRef = useRef<HTMLElement | null>(null);
  const exploreBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleBlockRef = useRef<HTMLDivElement | null>(null);
  const planeSwitchRef = useRef<HTMLDivElement | null>(null);
  const planeBtnRefs = useRef<Partial<Record<EntryKind, HTMLButtonElement | null>>>({});
  const planeRef = useRef<EntryKind>(plane);
  planeRef.current = plane;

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

  const dismissWelcome = useCallback((restoreFocus = true) => {
    setWelcomeOpen(false);
    try {
      localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Ignore storage failures in restricted contexts
    }
    if (!restoreFocus) {
      welcomeReturnFocusRef.current = null;
      return;
    }
    const target = welcomeReturnFocusRef.current;
    welcomeReturnFocusRef.current = null;
    window.requestAnimationFrame(() => {
      if (target && target !== document.body && target.isConnected) {
        target.focus();
      } else {
        planeBtnRefs.current[planeRef.current]?.focus();
      }
    });
  }, []);

  useEffect(() => {
    let hasPage = false;
    let welcomeSeen = false;
    try {
      hasPage = Boolean(localStorage.getItem("page"));
      welcomeSeen = Boolean(localStorage.getItem(WELCOME_STORAGE_KEY));
    } catch {
      // Ignore storage failures in restricted contexts
    }
    setReturning(hasPage);
    if (!hasPage && !initialPinId && !welcomeSeen) {
      setWelcomeOpen(true);
    }
    try {
      const savedTr = sessionStorage.getItem("atlas_translation") as SiteLocale | "" | null;
      if (savedTr && locales.includes(savedTr)) {
        setPreferredTranslation(savedTr);
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
    void loadSnapshot();
  }, [loadSnapshot, initialPinId]);

  useEffect(() => {
    if (!welcomeOpen) return;
    const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (prevActive && prevActive !== document.body && !welcomeCardRef.current?.contains(prevActive)) {
      welcomeReturnFocusRef.current = prevActive;
    }
    exploreBtnRef.current?.focus();

    const getFocusables = (): HTMLElement[] => {
      const dialog = welcomeCardRef.current;
      if (!dialog) return [];
      return Array.from(dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)).filter(
        (el) => !el.hasAttribute("hidden") && el.getClientRects().length > 0,
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dismissWelcome();
        return;
      }
      if (e.key !== "Tab") return;
      const dialog = welcomeCardRef.current;
      if (!dialog) return;
      const focusables = getFocusables();
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      if (!active || !dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const dialog = welcomeCardRef.current;
      if (!dialog || (e.target instanceof Node && dialog.contains(e.target))) return;
      const focusables = getFocusables();
      (exploreBtnRef.current ?? focusables[0])?.focus();
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [welcomeOpen, dismissWelcome]);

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

  const memoryPins = useMemo(
    () => usablePins.filter((p) => p.kind === "memory"),
    [usablePins],
  );

  const memoryTimeStops = useMemo(
    () => buildTimeStops(memoryPins, lang),
    [memoryPins, lang],
  );

  const hasTimeRibbon = memoryTimeStops.length > 1;
  const showTimeRibbon = plane === "memory" && hasTimeRibbon;

  const clampedStopIndex =
    memoryTimeStops.length > 0
      ? Math.min(Math.max(0, timeStopIndex), memoryTimeStops.length - 1)
      : 0;

  const visiblePins = useMemo(() => {
    if (plane !== "memory" || memoryTimeStops.length === 0) return planePins;
    return filterMemoriesByStop(planePins, memoryTimeStops[clampedStopIndex]);
  }, [plane, planePins, memoryTimeStops, clampedStopIndex]);

  // Measure active plane button so the ink pill slides smoothly across all 5 locales & viewports
  const syncPlanePill = useCallback(() => {
    const activeBtn = planeBtnRefs.current[plane];
    if (!activeBtn) return;
    const nextLeft = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    if (nextWidth <= 0) return;
    setPillMetrics((prev) =>
      prev.ready && Math.abs(prev.left - nextLeft) < 0.5 && Math.abs(prev.width - nextWidth) < 0.5
        ? prev
        : { left: nextLeft, width: nextWidth, ready: true },
    );
  }, [plane]);

  useLayoutEffect(() => {
    let cancelled = false;
    syncPlanePill();
    const container = planeSwitchRef.current;
    const observer =
      container && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(syncPlanePill)
        : null;
    if (observer && container) {
      observer.observe(container);
    }
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) syncPlanePill();
      });
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [syncPlanePill, lang]);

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
          <p key={plane} className={styles.planeSubtitle}>
            {u.atlas.planes[plane]}
          </p>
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
            <div
              ref={planeSwitchRef}
              className={styles.planeSwitch}
              role="group"
              aria-label={u.atlas.title}
              data-pill-ready={pillMetrics.ready ? "true" : undefined}
            >
              {pillMetrics.ready && (
                <span
                  className={styles.planePill}
                  aria-hidden="true"
                  style={{
                    width: `${pillMetrics.width}px`,
                    transform: `translate3d(${pillMetrics.left}px, 0, 0)`,
                  }}
                />
              )}
              {PLANES.map((k, idx) => {
                const prevPlane = idx > 0 ? PLANES[idx - 1] : null;
                const hideDivider = plane === k || plane === prevPlane;
                return (
                  <span key={k} style={{ display: "contents" }}>
                    {idx > 0 && (
                      <span
                        className={styles.planeDivider}
                        data-hidden={hideDivider ? "true" : undefined}
                        aria-hidden="true"
                      />
                    )}
                    <button
                      ref={(node) => {
                        planeBtnRefs.current[k] = node;
                      }}
                      type="button"
                      className={styles.planeBtn}
                      aria-pressed={plane === k}
                      onClick={() => handleSelectPlane(k)}
                    >
                      {w[k]}
                    </button>
                  </span>
                );
              })}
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

          {hasTimeRibbon && (
            <div
              className={
                showTimeRibbon
                  ? styles.ribbonSlot
                  : `${styles.ribbonSlot} ${styles.ribbonSlotHidden}`
              }
              aria-hidden={!showTimeRibbon}
            >
              <TimeRibbon
                pins={memoryPins}
                lang={lang}
                stops={memoryTimeStops}
                stopIndex={clampedStopIndex}
                hidden={!showTimeRibbon}
                onChangeIndex={setTimeStopIndex}
              />
            </div>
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
          <a href="/about">{u.common.about}</a>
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
              <p>
                <a href="/about">{u.common.about}</a>
              </p>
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

      {welcomeOpen && (
        <div
          className={styles.welcomeBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) dismissWelcome();
          }}
        >
          <div
            ref={welcomeCardRef}
            className={styles.welcomeCard}
            role="dialog"
            aria-modal="true"
            aria-labelledby="welcome-title"
          >
            <div className={styles.welcomeHeader}>
              <div className={styles.welcomeBrand}>
                <Mark size={26} />
                <h2 id="welcome-title" className={styles.welcomeTitle}>
                  {u.welcome.title}
                </h2>
              </div>
              <button
                type="button"
                className={styles.welcomeClose}
                aria-label={u.common.close}
                onClick={() => dismissWelcome()}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <p className={styles.welcomeLead}>{u.welcome.lead}</p>
            <p className={styles.welcomeBody}>{u.welcome.body}</p>
            <p className={styles.welcomeCredit}>
              {renderWelcomeCredit(
                u.welcome.credit,
                u.welcome.authorName,
                u.welcome.hackathonName,
              )}
            </p>
            <div className={styles.welcomeActions}>
              <button
                ref={exploreBtnRef}
                type="button"
                className="cta"
                onClick={() => dismissWelcome()}
              >
                {u.welcome.explore}
              </button>
              <a
                className="cta outline"
                href="/contribute"
                onClick={() => dismissWelcome(false)}
              >
                {u.welcome.contribute}
              </a>
            </div>
          </div>
        </div>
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
