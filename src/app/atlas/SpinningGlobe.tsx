"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { geoContains, geoDistance, geoGraticule, geoOrthographic, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { EntryKind, PublicAtlasPin, SiteLocale } from "../../domain/model";
import {
  alpha2FromIsoNumeric,
  countryWashes,
  pinPigment,
  type CountryWash,
} from "../../domain/globe";
import {
  advanceSpotSelections,
  computeLandFitSpots,
  computeMinSep,
  computeZoomOffsetScale,
  findClusterBadgePosition,
  materializeSpotPlacements,
  pickNextClusterPinId,
  reconcileSpotSelections,
  shouldDrawLeaderLine,
  type ClusterBadge,
  type LandClassifier,
  type LandFitPinInput,
  type LandFitSpot,
  type PinOffset,
} from "../../domain/globeLayout";
import { ui, words } from "../../domain/words";
import { formatHonestPlace } from "../ui/HonestLine";
import { Icon } from "../ui/Icon";
import styles from "./atlas.module.css";

const worldTopology = world as unknown as Topology<{
  countries: GeometryCollection<Record<string, unknown>>;
  land: GeometryCollection<Record<string, unknown>>;
}>;

const countryCollection = feature(worldTopology, worldTopology.objects.countries);
const landFeature = feature(worldTopology, worldTopology.objects.land);
const bordersMesh = mesh(worldTopology, worldTopology.objects.countries, (a, b) => a !== b);
const graticule30 = geoGraticule().step([30, 30])();
const SPHERE = { type: "Sphere" as const };

type CountryFeature = (typeof countryCollection.features)[number];

const countryRecords = countryCollection.features.map((feat) => ({
  feat,
  alpha2: alpha2FromIsoNumeric(feat.id),
}));

const countryFeaturesByAlpha2 = new Map<string, CountryFeature[]>();
for (const rec of countryRecords) {
  if (!rec.alpha2) continue;
  const list = countryFeaturesByAlpha2.get(rec.alpha2);
  if (list) list.push(rec.feat);
  else countryFeaturesByAlpha2.set(rec.alpha2, [rec.feat]);
}

const drawnCountryCodes = new Set<string>(countryFeaturesByAlpha2.keys());

const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const MAX_PHI = 55;
const FADE_START_RAD = (66 * Math.PI) / 180;
const FADE_END_RAD = (84 * Math.PI) / 180;
const MAX_VISIBLE_RAD = Math.PI * 0.47;
const PLANE_VISIBLE_RAD = Math.PI * 0.46;
const SPRITE_DRAG_THRESHOLD_PX = 6;
const OFFSET_SETTLE_TAU_MS = 60;
const OFFSET_SNAP_EPS_PX = 0.25;
const CAM_GEOM_TAU_MS = 68;
const CAM_SNAP_EPS_PX = 0.15;
const ZOOM_SETTLE_TAU_MS = 65;
const ZOOM_SNAP_EPS = 0.0015;
const VEL_EMA_TAU_MS = 28;
const COAST_STOP_EPS = 0.018;
const WASH_FADE_MS = 300;
const RESIZE_SETTLE_MS = 140;
const WHEEL_SETTLE_MS = 120;
const SPOT_ROTATION_INTERVAL_MS = 7000;
const ROTATION_INTERACTION_COOLDOWN_MS = 2200;
const ROTATE_CROSSFADE_MS = 380;

const GLOBE_COPY: Record<
  SiteLocale,
  {
    canvasLabel: string;
    moreHere: string;
  }
> = {
  en: {
    canvasLabel:
      "Interactive spinning globe. Drag to spin, scroll or pinch to zoom, use arrow keys to rotate.",
    moreHere: "{count} more entries here. Click to zoom in.",
  },
  "zh-Hans": {
    canvasLabel: "可旋转地球仪。拖动可旋转，滚轮或双指可缩放，方向键可转动视角。",
    moreHere: "此处还有 {count} 条公开记录，点击放大查看。",
  },
  es: {
    canvasLabel:
      "Globo interactivo giratorio. Arrastra para girar, usa la rueda o pellizca para acercar, y las flechas para rotar.",
    moreHere: "{count} entradas más aquí. Haz clic para acercar.",
  },
  ja: {
    canvasLabel:
      "回転できる地球儀です。ドラッグで回転、スクロールやピンチで拡大縮小、矢印キーでも動かせます。",
    moreHere: "この場所にはさらに {count} 件あります。クリックして拡大。",
  },
  fr: {
    canvasLabel:
      "Globe interactif. Faites glisser pour tourner, utilisez la molette ou pincez pour zoomer, et les flèches pour pivoter.",
    moreHere: "{count} autres entrées ici. Cliquez pour zoomer.",
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

function shortestLonDelta(from: number, to: number): number {
  return ((((to - from + 540) % 360) + 360) % 360) - 180;
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function hexToRgba(hex: string, alpha: number): string {
  const a = clamp(alpha, 0, 1);
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
  }
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
  }
  return `rgba(59, 110, 140, ${a.toFixed(3)})`;
}

function washesEqual(a: CountryWash, b: CountryWash): boolean {
  if (
    a.dominantPrimary !== b.dominantPrimary ||
    a.dominantAccent !== b.dominantAccent ||
    a.spots.length !== b.spots.length
  ) {
    return false;
  }
  for (let i = 0; i < a.spots.length; i++) {
    const sa = a.spots[i];
    const sb = b.spots[i];
    if (
      sa.lat !== sb.lat ||
      sa.lng !== sb.lng ||
      sa.primary !== sb.primary ||
      sa.accent !== sb.accent ||
      sa.weight !== sb.weight
    ) {
      return false;
    }
  }
  return true;
}

function createPaperGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 421973;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < data.length; i += 4) {
    const r = next();
    if (r < 0.32) {
      // Cool dark slate cotton tooth
      data[i] = 20;
      data[i + 1] = 37;
      data[i + 2] = 46;
      data[i + 3] = Math.floor(4 + next() * 10);
    } else if (r > 0.72) {
      // Cool bright fiber highlight
      data[i] = 252;
      data[i + 1] = 253;
      data[i + 2] = 253;
      data[i + 3] = Math.floor(5 + next() * 12);
    } else {
      data[i + 3] = 0;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function createDryBrushCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let seed = 918273;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Subtle horizontal & slightly angled dry-brush tooth + matte stipple pores
  for (let i = 0; i < 240; i++) {
    const x = next() * size;
    const y = next() * size;
    const len = 4 + next() * 14;
    const light = next() > 0.46;
    ctx.strokeStyle = light
      ? `rgba(252, 253, 253, ${(0.04 + next() * 0.08).toFixed(3)})`
      : `rgba(20, 37, 46, ${(0.03 + next() * 0.06).toFixed(3)})`;
    ctx.lineWidth = 0.65 + next() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + len, y + (next() - 0.5) * 2.2);
    ctx.stroke();
  }

  for (let i = 0; i < 320; i++) {
    const x = next() * size;
    const y = next() * size;
    const r = 0.45 + next() * 0.95;
    ctx.fillStyle =
      next() > 0.5
        ? `rgba(252, 253, 253, ${(0.05 + next() * 0.09).toFixed(3)})`
        : `rgba(20, 37, 46, ${(0.03 + next() * 0.07).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

function defaultRotationForPins(pins: PublicAtlasPin[]): [number, number] {
  const placed = pins.filter(
    (p) => p.place && Number.isFinite(p.place.lng) && Number.isFinite(p.place.lat),
  );
  if (placed.length === 0) return [15, -18];

  const byLng = [...placed].sort(
    (a, b) => a.place!.lng - b.place!.lng || a.place!.lat - b.place!.lat,
  );
  const medianPin = byLng[Math.floor(byLng.length / 2)].place!;
  return [wrapLon(-medianPin.lng), clamp(-medianPin.lat * 0.72, -36, 26)];
}

export type FocusRequest = {
  lng: number;
  lat: number;
  zoom?: number;
  nonce: number;
};

export type SpinningGlobeProps = {
  pins: PublicAtlasPin[];
  plane: EntryKind;
  lang: SiteLocale;
  activePinId: string | null;
  sheetOpen: boolean;
  focusRequest: FocusRequest | null;
  titleBlockRef?: RefObject<HTMLDivElement | null>;
  onSelectPin: (pin: PublicAtlasPin) => void;
  onSpriteBroken: (pinId: string) => void;
};

type AnimationState = {
  startTime: number;
  duration: number;
  fromRot: [number, number];
  toRot: [number, number];
  fromZoom: number;
  toZoom: number;
};

type CameraGeom = {
  cx: number;
  cy: number;
  baseRadius: number;
};

type WashTransition = {
  from: Map<string, CountryWash>;
  to: Map<string, CountryWash>;
  startTime: number;
  duration: number;
};

type SpriteDragState = {
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
};

type SettledViewState = {
  evaluatedPinIds: Set<string>;
  visibleEvaluatedIds: Set<string>;
  clusters: ClusterBadge[];
  rotatedInIds: Set<string>;
  rotationGen: number;
};

type LeavingSprite = {
  key: string;
  pin: PublicAtlasPin;
  x: number;
  y: number;
  fade: number;
  sphereScale: number;
};

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

function clustersEqual(a: ReadonlyArray<ClusterBadge>, b: ReadonlyArray<ClusterBadge>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].key !== b[i].key ||
      a[i].overflowCount !== b[i].overflowCount ||
      a[i].lat !== b[i].lat ||
      a[i].lng !== b[i].lng
    ) {
      return false;
    }
  }
  return true;
}

export function SpinningGlobe({
  pins,
  plane,
  lang,
  activePinId,
  sheetOpen,
  focusRequest,
  titleBlockRef,
  onSelectPin,
  onSpriteBroken,
}: SpinningGlobeProps) {
  const u = ui[lang];
  const w = words[lang];
  const copy = GLOBE_COPY[lang];

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spriteLayerRef = useRef<HTMLDivElement | null>(null);
  const sheetProbeRef = useRef<HTMLDivElement | null>(null);
  const grainPatternRef = useRef<CanvasPattern | null>(null);
  const dryBrushPatternRef = useRef<CanvasPattern | null>(null);

  const stageSizeRef = useRef<{ width: number; height: number }>({ width: 960, height: 580 });

  const placedPins = useMemo(
    () =>
      pins.filter(
        (p) =>
          Boolean(p.spriteUrl && p.spriteUrl.trim()) &&
          Boolean(p.place && Number.isFinite(p.place.lat) && Number.isFinite(p.place.lng)),
      ),
    [pins],
  );

  // Country matte-gouache washes always reflect ALL visible-plane placed pins (including hidden pool pins)
  const washes = useMemo(() => countryWashes(placedPins), [placedPins]);

  const [settledView, setSettledView] = useState<SettledViewState>(() => ({
    evaluatedPinIds: new Set<string>(),
    visibleEvaluatedIds: new Set<string>(),
    clusters: [],
    rotatedInIds: new Set<string>(),
    rotationGen: 0,
  }));
  const [leavingSprites, setLeavingSprites] = useState<LeavingSprite[]>([]);

  // Rendered pins = currently selected visible pins for evaluated spots, plus 1 representative
  // per geographic cell for unevaluated back-hemisphere pins so spinning reveals the far side smoothly.
  const shownPins = useMemo(() => {
    const seenUnevaluatedCells = new Set<string>();
    const out: PublicAtlasPin[] = [];

    for (let i = 0; i < placedPins.length; i++) {
      const pin = placedPins[i];
      if (settledView.evaluatedPinIds.has(pin.id)) {
        if (settledView.visibleEvaluatedIds.has(pin.id)) {
          out.push(pin);
        }
        continue;
      }
      const place = pin.place!;
      const cellKey = `${Math.round(place.lat / 2)}:${Math.round(place.lng / 2)}`;
      if (pin.id === activePinId || !seenUnevaluatedCells.has(cellKey)) {
        seenUnevaluatedCells.add(cellKey);
        out.push(pin);
      }
    }
    return out;
  }, [placedPins, settledView, activePinId]);

  const clusters = settledView.clusters;

  // Live imperative view refs for 60fps canvas + DOM transform sync without React churn
  const rotRef = useRef<[number, number]>([15, -18]);
  const zoomRef = useRef<number>(1);
  const targetZoomRef = useRef<number>(1);
  const velRef = useRef<[number, number]>([0, 0]);
  const animRef = useRef<AnimationState | null>(null);
  const camGeomRef = useRef<CameraGeom | null>(null);
  const camStillMovingRef = useRef<boolean>(false);
  const prevWashesRef = useRef<Map<string, CountryWash> | null>(null);
  const washTransRef = useRef<WashTransition | null>(null);
  const userSpunRef = useRef<boolean>(false);
  const hasAutoCenteredRef = useRef<boolean>(false);
  const prevPlaneRef = useRef<EntryKind>(plane);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  // Land-fit spots, calm rotation selections, and smoothed screen-space offsets
  // (never running geoContains during drag/coast/turn/zoom/resize)
  const landFitSpotsRef = useRef<LandFitSpot[]>([]);
  const spotSelectionsRef = useRef<Map<string, string[]>>(new Map());
  const slotAssignmentsRef = useRef<Map<string, Map<string, number>>>(new Map());
  const settledViewRef = useRef<SettledViewState>(settledView);
  settledViewRef.current = settledView;
  const currentOffsetsRef = useRef<Map<string, { dx: number; dy: number }>>(new Map());
  const targetOffsetsRef = useRef<Map<string, PinOffset>>(new Map());
  const offsetZoomRef = useRef<number>(1);
  const lastRenderPlacementsRef = useRef<
    Map<string, { x: number; y: number; fade: number; sphereScale: number }>
  >(new Map());
  const lastTargetKeyRef = useRef<string>("");
  const lastTargetZoomRef = useRef<number>(1);
  const hasTargetsRef = useRef<boolean>(false);
  const wasMovingRef = useRef<boolean>(false);
  const isResizingRef = useRef<boolean>(false);
  const resizeSettleTimerRef = useRef<number | null>(null);
  const isWheelSettlingRef = useRef<boolean>(false);
  const wheelSettleTimerRef = useRef<number | null>(null);
  const leavingTimerRef = useRef<number | null>(null);
  const lastRenderTimeRef = useRef<number>(0);

  // Rotation pause tracking (hover/focus + recent interaction cooldown)
  const hoveredKeysRef = useRef<Set<string>>(new Set());
  const focusedKeysRef = useRef<Set<string>>(new Set());
  const lastInteractionAtRef = useRef<number>(0);

  // Imperative DOM node maps + stable ref callbacks for front-hemisphere sprites & +N badges
  const pinNodeMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const clusterNodeMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pinRefCallbacksRef = useRef<Map<string, (node: HTMLButtonElement | null) => void>>(
    new Map(),
  );
  const clusterRefCallbacksRef = useRef<Map<string, (node: HTMLButtonElement | null) => void>>(
    new Map(),
  );
  const clusterCycleRef = useRef<Map<string, string>>(new Map());

  // Multi-pointer drag, pinch, and sprite-initiated drag state
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastMoveTimeRef = useRef<number>(0);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const spriteDragRef = useRef<SpriteDragState | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);

  // Keep fresh references for the rAF render function and calm rotation timer
  const dataRef = useRef({
    sheetOpen,
    washes,
    placedPins,
    shownPins,
    clusters,
    activePinId,
  });
  dataRef.current = { sheetOpen, washes, placedPins, shownPins, clusters, activePinId };

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const markInteraction = useCallback(() => {
    lastInteractionAtRef.current = performance.now();
  }, []);

  const clearLeavingSprites = useCallback(() => {
    if (leavingTimerRef.current !== null) {
      window.clearTimeout(leavingTimerRef.current);
      leavingTimerRef.current = null;
    }
    setLeavingSprites((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const clearWheelSettleTimer = useCallback(() => {
    if (wheelSettleTimerRef.current !== null) {
      window.clearTimeout(wheelSettleTimerRef.current);
      wheelSettleTimerRef.current = null;
    }
    isWheelSettlingRef.current = false;
  }, []);

  const getPinRefCallback = useCallback((pinId: string) => {
    let cb = pinRefCallbacksRef.current.get(pinId);
    if (!cb) {
      cb = (node: HTMLButtonElement | null) => {
        if (node) {
          pinNodeMapRef.current.set(pinId, node);
        } else {
          pinNodeMapRef.current.delete(pinId);
        }
      };
      pinRefCallbacksRef.current.set(pinId, cb);
    }
    return cb;
  }, []);

  const getClusterRefCallback = useCallback((clusterKey: string) => {
    let cb = clusterRefCallbacksRef.current.get(clusterKey);
    if (!cb) {
      cb = (node: HTMLButtonElement | null) => {
        if (node) {
          clusterNodeMapRef.current.set(clusterKey, node);
        } else {
          clusterNodeMapRef.current.delete(clusterKey);
        }
      };
      clusterRefCallbacksRef.current.set(clusterKey, cb);
    }
    return cb;
  }, []);

  const getGlobeMetrics = useCallback(
    (width: number, height: number, isSheetOpen: boolean): CameraGeom => {
      const isDesktop = width >= 960;
      const isPhone = width <= 640;

      if (isDesktop && isSheetOpen) {
        const measuredSheetW = sheetProbeRef.current?.getBoundingClientRect().width ?? 0;
        const sheetW = measuredSheetW > 0 ? measuredSheetW : clamp(width * 0.26, 328, 392);
        const sheetReserve = sheetW + 40;
        const availW = Math.max(220, width - sheetReserve);

        const stageRect = stageRef.current?.getBoundingClientRect();
        const titleRect = titleBlockRef?.current?.getBoundingClientRect();
        const measuredTitleBottom =
          stageRect && titleRect && titleRect.height > 0
            ? Math.max(0, titleRect.bottom - stageRect.top)
            : 118;

        const topReserve = clamp(measuredTitleBottom + 14, 108, Math.max(108, height * 0.34));
        const bottomReserve = 16;
        const availH = Math.max(120, height - topReserve - bottomReserve);

        const baseRadius = Math.max(56, Math.min(availW * 0.4, availH * 0.49, 305));
        const cx = Math.max(baseRadius + 24, availW * 0.5);
        const cy = topReserve + availH * 0.5;
        return { cx, cy, baseRadius };
      }

      const baseRadius = isDesktop
        ? Math.max(56, Math.min(width * 0.42, height * 0.43, 330))
        : isPhone
          ? Math.max(56, Math.min(width * 0.41, height * 0.41, 230))
          : Math.max(56, Math.min(width * 0.43, height * 0.42, 250));
      const cx = width * 0.5;
      const cy = isPhone ? height * 0.485 : height * 0.5;
      return { cx, cy, baseRadius };
    },
    [titleBlockRef],
  );

  const renderFrame = useCallback((): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    // Synchronously read stage's real CSS box so canvas bitmap never stretches out of 1:1
    const stageEl = stageRef.current;
    if (stageEl && stageEl.clientWidth > 0 && stageEl.clientHeight > 0) {
      stageSizeRef.current.width = stageEl.clientWidth;
      stageSizeRef.current.height = stageEl.clientHeight;
    }

    const { width, height } = stageSizeRef.current;
    if (width <= 0 || height <= 0) return false;

    const {
      sheetOpen: open,
      washes: countryMap,
      placedPins: allPlacedPins,
      shownPins: activePins,
      clusters: activeClusters,
      activePinId: selectedId,
    } = dataRef.current;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (!grainPatternRef.current) {
      const grainCanvas = createPaperGrainCanvas();
      if (grainCanvas) {
        grainPatternRef.current = ctx.createPattern(grainCanvas, "repeat");
      }
    }
    if (!dryBrushPatternRef.current) {
      const dryBrushCanvas = createDryBrushCanvas();
      if (dryBrushCanvas) {
        dryBrushPatternRef.current = ctx.createPattern(dryBrushCanvas, "repeat");
      }
    }

    const now = performance.now();
    const rawDt = lastRenderTimeRef.current > 0 ? now - lastRenderTimeRef.current : 16.67;
    const frameDt = rawDt > 100 ? 16.67 : clamp(rawDt, 4, 34);
    lastRenderTimeRef.current = now;

    const reduceMotion = prefersReducedMotion();

    // Smoothly animate camera geometry (cx, cy, baseRadius) over ~260ms
    const targetGeom = getGlobeMetrics(width, height, open);
    let camStillMoving = false;
    if (!camGeomRef.current || reduceMotion) {
      camGeomRef.current = { ...targetGeom };
    } else {
      const g = camGeomRef.current;
      const dCx = targetGeom.cx - g.cx;
      const dCy = targetGeom.cy - g.cy;
      const dR = targetGeom.baseRadius - g.baseRadius;
      if (Math.max(Math.abs(dCx), Math.abs(dCy), Math.abs(dR)) < CAM_SNAP_EPS_PX) {
        g.cx = targetGeom.cx;
        g.cy = targetGeom.cy;
        g.baseRadius = targetGeom.baseRadius;
      } else {
        const camAlpha = 1 - Math.exp(-frameDt / CAM_GEOM_TAU_MS);
        g.cx += dCx * camAlpha;
        g.cy += dCy * camAlpha;
        g.baseRadius += dR * camAlpha;
        camStillMoving = true;
      }
    }

    camStillMovingRef.current = camStillMoving;
    const { cx, cy, baseRadius } = camGeomRef.current;
    const zoom = zoomRef.current;
    const radius = baseRadius * zoom;
    const [lambda, phi] = rotRef.current;
    const centerLonLat: [number, number] = [wrapLon(-lambda), -phi];

    // Evaluate ~300ms country gouache wash crossfade state
    let washFadeT = 1;
    let fromWashMap: Map<string, CountryWash> | null = null;
    let washesCrossfading = false;
    const washTrans = washTransRef.current;
    if (washTrans) {
      if (reduceMotion || washTrans.duration <= 0) {
        washTransRef.current = null;
      } else {
        const progress = clamp((now - washTrans.startTime) / washTrans.duration, 0, 1);
        if (progress >= 1) {
          washTransRef.current = null;
        } else {
          washFadeT = easeOutCubic(progress);
          fromWashMap = washTrans.from;
          washesCrossfading = true;
        }
      }
    }

    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([lambda, phi, 0])
      .clipAngle(90)
      .precision(0.45);

    const path = geoPath(projection, ctx);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 1. Grounded elliptical ambient contact shadow + directional studio cast shadow beneath sphere
    const zoomLift = clamp((zoom - 1) / 3.2, 0, 1);
    const contactAlpha = 0.145 * (1 - zoomLift * 0.85);
    if (contactAlpha > 0.006) {
      const contactRx = radius * (0.74 - zoomLift * 0.08);
      const contactRy = radius * 0.115;
      const contactX = cx + radius * 0.05;
      const contactY = cy + radius * 0.995;
      ctx.save();
      ctx.translate(contactX, contactY);
      ctx.scale(1, contactRy / Math.max(1, contactRx));
      const contactGrad = ctx.createRadialGradient(0, 0, contactRx * 0.05, 0, 0, contactRx);
      contactGrad.addColorStop(0, `rgba(20, 37, 46, ${contactAlpha.toFixed(3)})`);
      contactGrad.addColorStop(0.52, `rgba(20, 37, 46, ${(contactAlpha * 0.42).toFixed(3)})`);
      contactGrad.addColorStop(1, "rgba(20, 37, 46, 0)");
      ctx.fillStyle = contactGrad;
      ctx.beginPath();
      ctx.arc(0, 0, contactRx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const haloOffsetX = radius * (0.036 * (1 - zoomLift * 0.45));
    const haloOffsetY = radius * (0.048 * (1 - zoomLift * 0.45));
    const haloRadius = radius * (1.075 + zoomLift * 0.015);
    const haloAlpha = 0.105 * (1 - zoomLift * 0.3);
    const shadowGrad = ctx.createRadialGradient(
      cx + haloOffsetX,
      cy + haloOffsetY,
      radius * 0.84,
      cx + haloOffsetX,
      cy + haloOffsetY,
      haloRadius,
    );
    shadowGrad.addColorStop(0, `rgba(20, 37, 46, ${haloAlpha.toFixed(3)})`);
    shadowGrad.addColorStop(0.62, `rgba(20, 37, 46, ${(haloAlpha * 0.36).toFixed(3)})`);
    shadowGrad.addColorStop(1, "rgba(20, 37, 46, 0)");
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(cx + haloOffsetX, cy + haloOffsetY, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // 2. Clip inside the circular globe
    ctx.save();
    ctx.beginPath();
    path(SPHERE);
    ctx.clip();

    // 3. Pale cool-washed slate-blue gouache ocean (matte, studio daylight lit from upper-left)
    const oceanGrad = ctx.createRadialGradient(
      cx - radius * 0.28,
      cy - radius * 0.28,
      radius * 0.06,
      cx,
      cy,
      radius * 1.06,
    );
    oceanGrad.addColorStop(0, "#E9F1F5");
    oceanGrad.addColorStop(0.54, "#DCE7ED");
    oceanGrad.addColorStop(0.84, "#CCDCE5");
    oceanGrad.addColorStop(1, "#BDD1DC");
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

    if (grainPatternRef.current) {
      ctx.save();
      ctx.globalAlpha = 0.58;
      ctx.fillStyle = grainPatternRef.current;
      ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
      ctx.restore();
    }

    // 4. Subtle 30-degree hand-drawn slate graticule arcs
    ctx.beginPath();
    path(graticule30);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.16)";
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // Helper to paint one country wash layer inside an already-clipped country path
    const paintCountryWashLayer = (feat: CountryFeature, wash: CountryWash, alphaMul: number) => {
      if (alphaMul <= 0.01) return;
      const multiSpot = wash.spots.length > 1;
      ctx.beginPath();
      path(feat);
      ctx.fillStyle = hexToRgba(wash.dominantPrimary, (multiSpot ? 0.58 : 0.86) * alphaMul);
      ctx.fill();

      for (let s = 0; s < wash.spots.length; s++) {
        const spot = wash.spots[s];
        const spotDist = geoDistance(centerLonLat, [spot.lng, spot.lat]);
        if (spotDist > Math.PI * 0.58) continue;

        const projected = projection([spot.lng, spot.lat]);
        if (!projected) continue;
        const [sx, sy] = projected;

        const kmScale = clamp(Math.sqrt(spot.precisionKm / 55), 0.75, 1.6);
        const weightScale = Math.min(1.45, 0.94 + spot.weight * 0.1);
        const bloomR = Math.max(28, radius * (multiSpot ? 0.27 : 0.22) * kmScale * weightScale);

        const primaryGrad = ctx.createRadialGradient(sx, sy, bloomR * 0.08, sx, sy, bloomR);
        primaryGrad.addColorStop(0, hexToRgba(spot.primary, (multiSpot ? 0.9 : 0.66) * alphaMul));
        primaryGrad.addColorStop(0.55, hexToRgba(spot.primary, (multiSpot ? 0.58 : 0.34) * alphaMul));
        primaryGrad.addColorStop(1, hexToRgba(spot.primary, 0));
        ctx.fillStyle = primaryGrad;
        ctx.beginPath();
        ctx.arc(sx, sy, bloomR, 0, Math.PI * 2);
        ctx.fill();

        // Offset warm/cool accent wash for organic hand-painted depth
        const ax = sx + bloomR * 0.2;
        const ay = sy + bloomR * 0.14;
        const accentR = bloomR * 0.78;
        const accentGrad = ctx.createRadialGradient(ax, ay, accentR * 0.05, ax, ay, accentR);
        accentGrad.addColorStop(0, hexToRgba(spot.accent, 0.38 * alphaMul));
        accentGrad.addColorStop(0.62, hexToRgba(spot.accent, 0.15 * alphaMul));
        accentGrad.addColorStop(1, hexToRgba(spot.accent, 0));
        ctx.fillStyle = accentGrad;
        ctx.beginPath();
        ctx.arc(ax, ay, accentR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft inner gouache edge pooling where brush meets coastline
      ctx.beginPath();
      path(feat);
      ctx.strokeStyle = hexToRgba(wash.dominantPrimary, 0.3 * alphaMul);
      ctx.lineWidth = clamp(2.6 * Math.sqrt(zoom), 2.0, 4.2);
      ctx.lineJoin = "round";
      ctx.stroke();
    };

    // 5. Countries: crisp bare cotton paper for unpopulated, smoothly crossfading matte gouache for populated
    for (let i = 0; i < countryRecords.length; i++) {
      const rec = countryRecords[i];
      const toWash = rec.alpha2 ? countryMap.get(rec.alpha2) : undefined;
      const fromWash = fromWashMap && rec.alpha2 ? fromWashMap.get(rec.alpha2) : undefined;

      ctx.beginPath();
      path(rec.feat);
      ctx.fillStyle = "#FCFDFD";
      ctx.fill();

      if (!toWash && !fromWash) continue;

      ctx.save();
      ctx.clip();

      let textureAlpha = 0;
      if (fromWash && toWash) {
        if (washesEqual(fromWash, toWash)) {
          paintCountryWashLayer(rec.feat, toWash, 1);
          textureAlpha = 1;
        } else {
          paintCountryWashLayer(rec.feat, fromWash, 1 - washFadeT);
          paintCountryWashLayer(rec.feat, toWash, washFadeT);
          textureAlpha = 1;
        }
      } else if (toWash) {
        const a = fromWashMap ? washFadeT : 1;
        paintCountryWashLayer(rec.feat, toWash, a);
        textureAlpha = a;
      } else if (fromWash) {
        const a = 1 - washFadeT;
        paintCountryWashLayer(rec.feat, fromWash, a);
        textureAlpha = a;
      }

      // Layered paper tooth + dry-brush stipple texture inside wash
      if (textureAlpha > 0.02) {
        if (grainPatternRef.current) {
          ctx.globalAlpha = 0.56 * textureAlpha;
          ctx.fillStyle = grainPatternRef.current;
          ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
        }
        if (dryBrushPatternRef.current) {
          ctx.save();
          ctx.translate(17, 11);
          ctx.globalAlpha = 0.42 * textureAlpha;
          ctx.fillStyle = dryBrushPatternRef.current;
          ctx.fillRect(cx - radius - 20, cy - radius - 14, radius * 2 + 28, radius * 2 + 28);
          ctx.restore();
        }
      }

      ctx.restore();
    }

    // 6. Hand-inked borders & organic double-stroke coastlines
    ctx.beginPath();
    path(bordersMesh);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.46)";
    ctx.lineWidth = clamp(0.74 * Math.sqrt(zoom), 0.7, 1.25);
    ctx.lineJoin = "round";
    ctx.stroke();

    // Soft graphite-slate under-stroke slightly offset for a hand-inked nib feel
    ctx.save();
    ctx.translate(0.55, 0.65);
    ctx.beginPath();
    path(landFeature);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.22)";
    ctx.lineWidth = clamp(1.55 * Math.sqrt(zoom), 1.3, 2.25);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // Primary charcoal-slate coastline ink pass
    ctx.beginPath();
    path(landFeature);
    ctx.strokeStyle = "#3E515C";
    ctx.lineWidth = clamp(1.04 * Math.sqrt(zoom), 0.9, 1.55);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    // 6b. Small countries & territories omitted by countries-110m.json (e.g. Singapore, Hong Kong, islands)
    const paintSmallTerritoryDab = (
      lng: number,
      lat: number,
      primary: string,
      accent: string,
      weight: number,
      alphaMul = 1,
    ) => {
      if (alphaMul <= 0.02) return;
      const dist = geoDistance(centerLonLat, [lng, lat]);
      if (dist > Math.PI * 0.5) return;
      const pt = projection([lng, lat]);
      if (!pt) return;
      const [dx, dy] = pt;
      const dabFade =
        (dist <= FADE_START_RAD
          ? 1
          : dist >= FADE_END_RAD
            ? 0
            : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD))) *
        alphaMul;
      if (dabFade <= 0.04) return;

      const dabR = clamp(
        radius * 0.048 * Math.sqrt(zoom) * Math.min(1.35, 0.92 + weight * 0.08),
        9,
        24,
      );
      const tilt = ((Math.abs(lng * 13.7 + lat * 7.3) % 1) - 0.5) * 1.1;

      ctx.save();
      ctx.globalAlpha = dabFade;

      const haloGrad = ctx.createRadialGradient(dx, dy, dabR * 0.15, dx, dy, dabR * 1.45);
      haloGrad.addColorStop(0, hexToRgba(primary, 0.56));
      haloGrad.addColorStop(0.58, hexToRgba(primary, 0.24));
      haloGrad.addColorStop(1, hexToRgba(primary, 0));
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(dx, dy, dabR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(dx, dy, dabR * 0.78, dabR * 0.62, tilt, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(primary, 0.84);
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(
        dx + dabR * 0.2,
        dy + dabR * 0.12,
        dabR * 0.55,
        dabR * 0.44,
        tilt + 0.45,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = hexToRgba(accent, 0.38);
      ctx.fill();
      if (grainPatternRef.current) {
        ctx.globalAlpha = 0.52 * dabFade;
        ctx.fillStyle = grainPatternRef.current;
        ctx.fillRect(dx - dabR, dy - dabR, dabR * 2, dabR * 2);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.ellipse(dx, dy, dabR * 0.78, dabR * 0.62, tilt, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(62, 81, 92, 0.38)";
      ctx.lineWidth = 0.75;
      ctx.stroke();

      ctx.restore();
    };

    if (fromWashMap) {
      const outAlpha = 1 - washFadeT;
      for (const [code, wash] of fromWashMap) {
        if (drawnCountryCodes.has(code) || countryMap.has(code)) continue;
        for (let s = 0; s < wash.spots.length; s++) {
          const spot = wash.spots[s];
          paintSmallTerritoryDab(spot.lng, spot.lat, spot.primary, spot.accent, spot.weight, outAlpha);
        }
      }
    }

    for (const [code, wash] of countryMap) {
      if (drawnCountryCodes.has(code)) continue;
      const inAlpha = fromWashMap && !fromWashMap.has(code) ? washFadeT : 1;
      for (let s = 0; s < wash.spots.length; s++) {
        const spot = wash.spots[s];
        paintSmallTerritoryDab(spot.lng, spot.lat, spot.primary, spot.accent, spot.weight, inAlpha);
      }
    }

    for (let i = 0; i < allPlacedPins.length; i++) {
      const pin = allPlacedPins[i];
      const place = pin.place;
      if (!place) continue;
      const code = place.countryCode?.trim().toUpperCase();
      if (code && countryMap.has(code)) continue;
      const pigment = pinPigment(pin);
      paintSmallTerritoryDab(place.lng, place.lat, pigment.primary, pigment.accent, 1);
    }

    // 6c. 2026 matte-gouache spherical 3D shading:
    // Directional upper-left studio paper daylight + gentle spherical limb darkening / ambient terminator
    const sphereShade = ctx.createRadialGradient(
      cx - radius * 0.34,
      cy - radius * 0.34,
      radius * 0.06,
      cx + radius * 0.08,
      cy + radius * 0.08,
      radius * 1.18,
    );
    sphereShade.addColorStop(0, "rgba(255, 255, 253, 0.13)");
    sphereShade.addColorStop(0.36, "rgba(255, 255, 253, 0.02)");
    sphereShade.addColorStop(0.62, "rgba(20, 37, 46, 0)");
    sphereShade.addColorStop(0.84, "rgba(20, 37, 46, 0.065)");
    sphereShade.addColorStop(0.95, "rgba(20, 37, 46, 0.145)");
    sphereShade.addColorStop(1, "rgba(20, 37, 46, 0.21)");
    ctx.fillStyle = sphereShade;
    ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

    // 6d. Delicate atmospheric Fresnel-like paper-blue inner rim glow
    const fresnelRim = ctx.createRadialGradient(cx, cy, radius * 0.79, cx, cy, radius);
    fresnelRim.addColorStop(0, "rgba(218, 234, 244, 0)");
    fresnelRim.addColorStop(0.58, "rgba(218, 234, 244, 0.08)");
    fresnelRim.addColorStop(0.86, "rgba(232, 242, 248, 0.22)");
    fresnelRim.addColorStop(0.97, "rgba(246, 250, 252, 0.34)");
    fresnelRim.addColorStop(1, "rgba(252, 253, 253, 0.18)");
    ctx.fillStyle = fresnelRim;
    ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

    // 7. Front-hemisphere projection, honest place cues, and land-aware smoothed collision spacing
    const rimMargin = 18;

    // Order deterministically with active pin prioritized for non-co-located anchors
    const orderedPins =
      selectedId && activePins.some((p) => p.id === selectedId)
        ? [
            ...activePins.filter((p) => p.id === selectedId),
            ...activePins.filter((p) => p.id !== selectedId),
          ]
        : activePins;

    type ProjectedAnchor = {
      pin: PublicAtlasPin;
      ax: number;
      ay: number;
      fade: number;
      sphereScale: number;
      visible: boolean;
    };

    const anchors: ProjectedAnchor[] = [];

    for (let i = 0; i < orderedPins.length; i++) {
      const pin = orderedPins[i];
      const place = pin.place!;
      const dist = geoDistance(centerLonLat, [place.lng, place.lat]);

      if (dist >= MAX_VISIBLE_RAD) {
        anchors.push({ pin, ax: -200, ay: -200, fade: 0, sphereScale: 1, visible: false });
        continue;
      }

      const pt = projection([place.lng, place.lat]);
      if (!pt) {
        anchors.push({ pin, ax: -200, ay: -200, fade: 0, sphereScale: 1, visible: false });
        continue;
      }

      const [ax, ay] = pt;
      if (Math.hypot(ax - cx, ay - cy) > radius - rimMargin) {
        anchors.push({ pin, ax, ay, fade: 0, sphereScale: 1, visible: false });
        continue;
      }

      const fade =
        dist <= FADE_START_RAD
          ? 1
          : dist >= FADE_END_RAD
            ? 0
            : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD));

      if (fade <= 0.04) {
        anchors.push({ pin, ax, ay, fade: 0, sphereScale: 1, visible: false });
        continue;
      }

      // 2.5D spherical foreshortening toward the limb
      const cosTheta = Math.max(0, Math.cos(dist));
      const sphereScale = 0.84 + 0.16 * Math.pow(cosTheta, 0.55);

      // Honest place visual cue on canvas for region-level entries
      if (place.precision === "region") {
        const pigment = pinPigment(pin);
        const poolR = clamp(18 * Math.sqrt(zoom), 14, 30);
        const pool = ctx.createRadialGradient(ax, ay, 2, ax, ay, poolR);
        pool.addColorStop(0, hexToRgba(pigment.primary, 0.3 * fade));
        pool.addColorStop(1, hexToRgba(pigment.primary, 0));
        ctx.fillStyle = pool;
        ctx.beginPath();
        ctx.arc(ax, ay, poolR, 0, Math.PI * 2);
        ctx.fill();
      }

      anchors.push({ pin, ax, ay, fade, sphereScale, visible: true });
    }

    // Never run expensive geoContains during drag, pinch, coast, rotation, active wheel-zoom, or live resize frames
    const isDragging = pointersRef.current.size === 1 && !pinchStartRef.current;
    const isPinching = pinchStartRef.current !== null;
    const isCoasting = Math.hypot(velRef.current[0], velRef.current[1]) > COAST_STOP_EPS;
    const isRotatingAnim = animRef.current !== null;
    const isZoomSettling = Math.abs(targetZoomRef.current - zoom) > ZOOM_SNAP_EPS * 1.5;
    const isWheelSettling = isWheelSettlingRef.current;
    const isResizing = isResizingRef.current;
    const isMoving =
      isDragging ||
      isPinching ||
      isCoasting ||
      isRotatingAnim ||
      isZoomSettling ||
      isWheelSettling ||
      camStillMoving ||
      isResizing;

    const justSettled = wasMovingRef.current && !isMoving;
    wasMovingRef.current = isMoving;

    let shouldRecomputeTargets = false;
    let frontAllInputs: LandFitPinInput[] | null = null;
    let layoutKey = lastTargetKeyRef.current;

    if (!isMoving) {
      const inputs: LandFitPinInput[] = [];
      const frontIds: string[] = [];
      for (let i = 0; i < allPlacedPins.length; i++) {
        const pin = allPlacedPins[i];
        const place = pin.place!;
        const dist = geoDistance(centerLonLat, [place.lng, place.lat]);
        if (dist >= MAX_VISIBLE_RAD) continue;
        const pt = projection([place.lng, place.lat]);
        if (!pt) continue;
        const [ax, ay] = pt;
        if (Math.hypot(ax - cx, ay - cy) > radius - rimMargin) continue;
        const fade =
          dist <= FADE_START_RAD
            ? 1
            : dist >= FADE_END_RAD
              ? 0
              : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD));
        if (fade <= 0.04) continue;
        frontIds.push(pin.id);
        inputs.push({
          id: pin.id,
          publicGroupId: pin.publicGroupId,
          ax,
          ay,
          lat: place.lat,
          lng: place.lng,
          countryCode: place.countryCode?.trim().toUpperCase() || null,
        });
      }
      frontIds.sort();
      layoutKey = `${allPlacedPins.map((p) => p.id).join(",")}|${frontIds.join(",")}|${open ? 1 : 0}|${selectedId ?? ""}|${Math.round(width)}x${Math.round(height)}`;
      const zoomChanged = Math.abs(zoom - lastTargetZoomRef.current) > 0.04;
      const layoutChanged = layoutKey !== lastTargetKeyRef.current;
      if (!hasTargetsRef.current || justSettled || layoutChanged || zoomChanged) {
        shouldRecomputeTargets = true;
        frontAllInputs = inputs;
      }
    }

    if (shouldRecomputeTargets && frontAllInputs) {
      const classifyLand: LandClassifier = (x, y, countryCode) => {
        const lonLat = projection.invert?.([x, y]);
        if (!lonLat || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) {
          return "ocean";
        }
        if (countryCode) {
          const feats = countryFeaturesByAlpha2.get(countryCode);
          if (feats) {
            for (let f = 0; f < feats.length; f++) {
              if (geoContains(feats[f], lonLat)) return "own-country";
            }
          }
        }
        if (geoContains(landFeature, lonLat)) return "land";
        return "ocean";
      };

      const spots = computeLandFitSpots(frontAllInputs, {
        cx,
        cy,
        radius,
        zoom,
        rimMargin,
        classifyLand,
        hasCountryPolygon: (code) => drawnCountryCodes.has(code),
        activePinId: selectedId,
      });

      const nextSelections = reconcileSpotSelections(
        spots,
        spotSelectionsRef.current,
        selectedId,
        Math.random,
      );

      const materialized = materializeSpotPlacements(
        spots,
        nextSelections,
        slotAssignmentsRef.current,
      );

      landFitSpotsRef.current = spots;
      spotSelectionsRef.current = nextSelections;
      slotAssignmentsRef.current = materialized.slotAssignments;

      const evaluatedPinIds = new Set<string>(frontAllInputs.map((p) => p.id));
      for (const existingId of Array.from(targetOffsetsRef.current.keys())) {
        if (!materialized.visiblePinIds.has(existingId)) {
          targetOffsetsRef.current.delete(existingId);
          currentOffsetsRef.current.delete(existingId);
        }
      }

      // Bake any active zoom-out contraction into surviving current offsets before
      // updating offsetZoomRef so settling never pops outward for a single frame.
      const prevZoomScale = computeZoomOffsetScale(zoom, offsetZoomRef.current);
      if (prevZoomScale !== 1) {
        for (const cur of currentOffsetsRef.current.values()) {
          cur.dx *= prevZoomScale;
          cur.dy *= prevZoomScale;
        }
      }
      offsetZoomRef.current = zoom;

      for (const [id, nextTarget] of materialized.offsets) {
        targetOffsetsRef.current.set(id, nextTarget);
        if (!currentOffsetsRef.current.has(id)) {
          currentOffsetsRef.current.set(id, { dx: nextTarget.dx, dy: nextTarget.dy });
        }
      }

      lastTargetKeyRef.current = layoutKey;
      lastTargetZoomRef.current = zoom;
      hasTargetsRef.current = true;

      const prevView = settledViewRef.current;
      if (
        !setsEqual(prevView.evaluatedPinIds, evaluatedPinIds) ||
        !setsEqual(prevView.visibleEvaluatedIds, materialized.visiblePinIds) ||
        !clustersEqual(prevView.clusters, materialized.clusters)
      ) {
        setSettledView({
          evaluatedPinIds,
          visibleEvaluatedIds: materialized.visiblePinIds,
          clusters: materialized.clusters,
          rotatedInIds: new Set<string>(),
          rotationGen: prevView.rotationGen,
        });
      }
    }

    // Gently interpolate currentOffset toward targetOffset over ~180ms (instant if reduced motion),
    // and contract rendered offsets smoothly toward the anchor while zooming out below offsetZoom.
    const blendAlpha = reduceMotion ? 1 : 1 - Math.exp(-frameDt / OFFSET_SETTLE_TAU_MS);
    const zoomOffsetScale = computeZoomOffsetScale(zoom, offsetZoomRef.current);
    let offsetsStillMoving = false;
    const minSep = computeMinSep(radius, zoom);

    const pinPlacements = new Map<
      string,
      {
        x: number;
        y: number;
        ax: number;
        ay: number;
        fade: number;
        sphereScale: number;
        visible: boolean;
      }
    >();

    const maxRimR = Math.max(0, radius - rimMargin);
    const placedSpriteCoords: Array<{ x: number; y: number }> = [];
    const tetherAnchors: Array<{ ax: number; ay: number; fade: number }> = [];

    for (let i = 0; i < anchors.length; i++) {
      const item = anchors[i];
      if (!item.visible) {
        pinPlacements.set(item.pin.id, {
          x: -200,
          y: -200,
          ax: item.ax,
          ay: item.ay,
          fade: 0,
          sphereScale: 1,
          visible: false,
        });
        continue;
      }

      const target = targetOffsetsRef.current.get(item.pin.id);
      const targetDx = target?.dx ?? 0;
      const targetDy = target?.dy ?? 0;
      const targetOffCountry = target?.offCountry ?? false;
      let current = currentOffsetsRef.current.get(item.pin.id);
      if (!current) {
        current = { dx: targetDx, dy: targetDy };
        currentOffsetsRef.current.set(item.pin.id, current);
      } else {
        const diffX = targetDx - current.dx;
        const diffY = targetDy - current.dy;
        if (reduceMotion || Math.hypot(diffX, diffY) < OFFSET_SNAP_EPS_PX) {
          current.dx = targetDx;
          current.dy = targetDy;
        } else {
          current.dx += diffX * blendAlpha;
          current.dy += diffY * blendAlpha;
          offsetsStillMoving = true;
        }
      }

      let sx = item.ax + current.dx * zoomOffsetScale;
      let sy = item.ay + current.dy * zoomOffsetScale;
      const dCenter = Math.hypot(sx - cx, sy - cy);
      if (dCenter > maxRimR && dCenter > 0.001) {
        const pull = maxRimR / dCenter;
        sx = cx + (sx - cx) * pull;
        sy = cy + (sy - cy) * pull;
      }

      // Delicate dashed leader line whenever a pin is displaced off its country/land or past the tether threshold
      if (shouldDrawLeaderLine(sx - item.ax, sy - item.ay, targetOffCountry, minSep)) {
        ctx.save();
        ctx.globalAlpha = 0.44 * item.fade;
        ctx.beginPath();
        ctx.moveTo(item.ax, item.ay);
        ctx.lineTo(sx, sy);
        ctx.strokeStyle = "#3E515C";
        ctx.lineWidth = 0.95;
        ctx.setLineDash([2.5, 2.5]);
        ctx.stroke();
        ctx.restore();

        // Deduplicate shared anchor dots so two tethered co-located pins share one crisp dot
        let existingAnchor: { ax: number; ay: number; fade: number } | null = null;
        for (let t = 0; t < tetherAnchors.length; t++) {
          if (Math.hypot(tetherAnchors[t].ax - item.ax, tetherAnchors[t].ay - item.ay) <= 2) {
            existingAnchor = tetherAnchors[t];
            break;
          }
        }
        if (existingAnchor) {
          if (item.fade > existingAnchor.fade) existingAnchor.fade = item.fade;
        } else {
          tetherAnchors.push({ ax: item.ax, ay: item.ay, fade: item.fade });
        }
      }

      placedSpriteCoords.push({ x: sx, y: sy });
      pinPlacements.set(item.pin.id, {
        x: sx,
        y: sy,
        ax: item.ax,
        ay: item.ay,
        fade: item.fade,
        sphereScale: item.sphereScale,
        visible: true,
      });
    }

    // Draw each shared inked anchor dot once on top of the dashed leader lines
    for (let t = 0; t < tetherAnchors.length; t++) {
      const anchor = tetherAnchors[t];
      ctx.save();
      ctx.globalAlpha = 0.88 * anchor.fade;
      ctx.beginPath();
      ctx.arc(anchor.ax, anchor.ay, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = "#14252E";
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = "#FCFDFD";
      ctx.stroke();
      ctx.restore();
    }

    // Restore sphere clip before drawing outer ink ring
    ctx.restore();

    // 8. Crisp charcoal-slate outer globe ring + delicate cartographic rim line
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "#3E515C";
    ctx.lineWidth = 1.55;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.14)";
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.restore();

    // 9. Imperatively sync front-hemisphere sprite DOM nodes at 60fps with 2.5D foreshortening
    const renderPlacements = new Map<
      string,
      { x: number; y: number; fade: number; sphereScale: number }
    >();
    for (const [id, el] of pinNodeMapRef.current) {
      const pos = pinPlacements.get(id);
      const inBounds =
        Boolean(pos && pos.visible) &&
        pos!.x >= 0 &&
        pos!.x <= width &&
        pos!.y >= 0 &&
        pos!.y <= height;

      if (!pos || !inBounds) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
        const hoverKey = `pin:${id}`;
        hoveredKeysRef.current.delete(hoverKey);
        focusedKeysRef.current.delete(hoverKey);
        continue;
      }
      renderPlacements.set(id, {
        x: pos.x,
        y: pos.y,
        fade: pos.fade,
        sphereScale: pos.sphereScale,
      });
      el.style.visibility = "visible";
      el.style.pointerEvents = "auto";
      el.style.opacity = pos.fade.toFixed(3);
      el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) scale(${pos.sphereScale.toFixed(3)})`;
      el.tabIndex = 0;
      el.removeAttribute("aria-hidden");
    }
    lastRenderPlacementsRef.current = renderPlacements;

    // 10. Sync +N overflow cluster badges (clear of placed sprites and earlier badges)
    const placedBadgeCoords: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < activeClusters.length; i++) {
      const cluster = activeClusters[i];
      const el = clusterNodeMapRef.current.get(cluster.key);
      if (!el) continue;

      const dist = geoDistance(centerLonLat, [cluster.lng, cluster.lat]);
      const pt = dist < MAX_VISIBLE_RAD ? projection([cluster.lng, cluster.lat]) : null;
      const clusterHoverKey = `cluster:${cluster.key}`;
      if (!pt || Math.hypot(pt[0] - cx, pt[1] - cy) > radius - rimMargin) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
        hoveredKeysRef.current.delete(clusterHoverKey);
        focusedKeysRef.current.delete(clusterHoverKey);
        continue;
      }

      const fade =
        dist <= FADE_START_RAD
          ? 1
          : dist >= FADE_END_RAD
            ? 0
            : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD));

      if (fade <= 0.05) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
        hoveredKeysRef.current.delete(clusterHoverKey);
        focusedKeysRef.current.delete(clusterHoverKey);
        continue;
      }

      const { x: bx, y: by } = findClusterBadgePosition(
        pt[0],
        pt[1],
        placedSpriteCoords,
        placedBadgeCoords,
        {
          cx,
          cy,
          maxRimR: Math.max(0, radius - rimMargin),
          width,
          height,
        },
      );

      if (bx < 0 || bx > width || by < 0 || by > height) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
        hoveredKeysRef.current.delete(clusterHoverKey);
        focusedKeysRef.current.delete(clusterHoverKey);
        continue;
      }

      placedBadgeCoords.push({ x: bx, y: by });

      const cosTheta = Math.max(0, Math.cos(dist));
      const sphereScale = 0.84 + 0.16 * Math.pow(cosTheta, 0.55);

      el.style.visibility = "visible";
      el.style.pointerEvents = "auto";
      el.style.opacity = fade.toFixed(3);
      el.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0) scale(${sphereScale.toFixed(3)})`;
      el.tabIndex = 0;
      el.removeAttribute("aria-hidden");
    }

    return offsetsStillMoving || camStillMoving || washesCrossfading;
  }, [getGlobeMetrics]);

  const scheduleTick = useCallback(() => {
    if (rafRef.current !== null) return;
    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      rafRef.current = null;
      const dt = Math.min(48, Math.max(4, now - lastFrameRef.current));
      lastFrameRef.current = now;
      let keepGoing = false;

      if (animRef.current) {
        const anim = animRef.current;
        const progress =
          anim.duration <= 0 ? 1 : clamp((now - anim.startTime) / anim.duration, 0, 1);
        const eased = easeOutCubic(progress);
        const dLon = shortestLonDelta(anim.fromRot[0], anim.toRot[0]);
        rotRef.current = [
          wrapLon(anim.fromRot[0] + dLon * eased),
          clamp(anim.fromRot[1] + (anim.toRot[1] - anim.fromRot[1]) * eased, -MAX_PHI, MAX_PHI),
        ];
        zoomRef.current = clamp(
          anim.fromZoom + (anim.toZoom - anim.fromZoom) * eased,
          MIN_ZOOM,
          MAX_ZOOM,
        );
        targetZoomRef.current = zoomRef.current;

        if (progress < 1) {
          keepGoing = true;
        } else {
          animRef.current = null;
        }
      } else {
        // Exponential-damped wheel zoom convergence at 60fps
        const zDiff = targetZoomRef.current - zoomRef.current;
        if (Math.abs(zDiff) > ZOOM_SNAP_EPS) {
          const zAlpha = 1 - Math.exp(-dt / ZOOM_SETTLE_TAU_MS);
          zoomRef.current = clamp(zoomRef.current + zDiff * zAlpha, MIN_ZOOM, MAX_ZOOM);
          keepGoing = true;
        } else if (zDiff !== 0) {
          zoomRef.current = targetZoomRef.current;
        }

        // Silky inertia coast after touch/mouse flick
        if (pointersRef.current.size === 0) {
          const [vx, vy] = velRef.current;
          if (Math.hypot(vx, vy) > COAST_STOP_EPS) {
            const factor = dt / 16.667;
            rotRef.current = [
              wrapLon(rotRef.current[0] + vx * factor),
              clamp(rotRef.current[1] + vy * factor, -MAX_PHI, MAX_PHI),
            ];
            const damp = Math.pow(0.935, factor);
            velRef.current = [vx * damp, vy * damp];
            keepGoing = true;
          } else {
            velRef.current = [0, 0];
          }
        }
      }

      const stillAnimating = renderFrame();
      if (keepGoing || stillAnimating) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, [renderFrame]);

  const renderAndSettle = useCallback(() => {
    const stillAnimating = renderFrame();
    if (stillAnimating) {
      scheduleTick();
    }
  }, [renderFrame, scheduleTick]);

  const animateTo = useCallback(
    (targetRot: [number, number], targetZoom?: number, duration = 640) => {
      velRef.current = [0, 0];
      clearWheelSettleTimer();
      clearLeavingSprites();
      const clampedRot: [number, number] = [
        wrapLon(targetRot[0]),
        clamp(targetRot[1], -MAX_PHI, MAX_PHI),
      ];
      const nextZoom = clamp(targetZoom ?? targetZoomRef.current, MIN_ZOOM, MAX_ZOOM);
      targetZoomRef.current = nextZoom;

      if (prefersReducedMotion() || duration <= 0) {
        animRef.current = null;
        rotRef.current = clampedRot;
        zoomRef.current = nextZoom;
        hasTargetsRef.current = false;
        renderAndSettle();
        return;
      }

      animRef.current = {
        startTime: performance.now(),
        duration,
        fromRot: [...rotRef.current],
        toRot: clampedRot,
        fromZoom: zoomRef.current,
        toZoom: nextZoom,
      };
      scheduleTick();
    },
    [clearLeavingSprites, clearWheelSettleTimer, renderAndSettle, scheduleTick],
  );

  // Measure globe stage via ResizeObserver and repaint synchronously (zero stretched frames)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let hasMeasured = false;
    let lastObservedW = 0;
    let lastObservedH = 0;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        const sizeChanged = hasMeasured && (w !== lastObservedW || h !== lastObservedH);
        const bigJump =
          hasMeasured && (Math.abs(w - lastObservedW) > 120 || Math.abs(h - lastObservedH) > 120);
        hasMeasured = true;
        lastObservedW = w;
        lastObservedH = h;
        stageSizeRef.current = { width: w, height: h };
        if (bigJump) {
          camGeomRef.current = null;
        }
        if (sizeChanged) {
          isResizingRef.current = true;
          clearLeavingSprites();
          if (resizeSettleTimerRef.current !== null) {
            window.clearTimeout(resizeSettleTimerRef.current);
          }
          resizeSettleTimerRef.current = window.setTimeout(() => {
            resizeSettleTimerRef.current = null;
            isResizingRef.current = false;
            hasTargetsRef.current = false;
            renderAndSettle();
          }, RESIZE_SETTLE_MS);
        }
        renderAndSettle();
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (resizeSettleTimerRef.current !== null) {
        window.clearTimeout(resizeSettleTimerRef.current);
        resizeSettleTimerRef.current = null;
      }
      isResizingRef.current = false;
    };
  }, [clearLeavingSprites, renderAndSettle]);

  // Clear crossfading ghosts immediately if sheet opens, selection changes, or plane switches
  useEffect(() => {
    clearLeavingSprites();
  }, [clearLeavingSprites, sheetOpen, activePinId, plane, placedPins]);

  // Prune stale hover/focus keys and cached ref callbacks only when a pin or cluster
  // is actually removed from the active list (never on routine rerenders like ghost cleanup).
  useEffect(() => {
    const livePinIds = new Set(shownPins.map((p) => p.id));
    const liveClusterKeys = new Set(clusters.map((c) => c.key));
    const liveKeys = new Set<string>();
    for (const id of livePinIds) liveKeys.add(`pin:${id}`);
    for (const key of liveClusterKeys) liveKeys.add(`cluster:${key}`);

    for (const key of Array.from(hoveredKeysRef.current)) {
      if (!liveKeys.has(key)) hoveredKeysRef.current.delete(key);
    }
    for (const key of Array.from(focusedKeysRef.current)) {
      if (!liveKeys.has(key)) focusedKeysRef.current.delete(key);
    }
    for (const id of Array.from(pinRefCallbacksRef.current.keys())) {
      if (!livePinIds.has(id)) pinRefCallbacksRef.current.delete(id);
    }
    for (const key of Array.from(clusterRefCallbacksRef.current.keys())) {
      if (!liveClusterKeys.has(key)) clusterRefCallbacksRef.current.delete(key);
    }
    for (const key of Array.from(clusterCycleRef.current.keys())) {
      if (!liveClusterKeys.has(key)) clusterCycleRef.current.delete(key);
    }
  }, [shownPins, clusters]);

  // Calm ~7s spot rotation for spots with hidden overflow (auto-pauses on interaction,
  // open sheet/selection, sprite/badge hover or focus, hidden tab, or reduced motion).
  const rotateSpotsRef = useRef<() => void>(() => {});
  rotateSpotsRef.current = () => {
    if (prefersReducedMotion()) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    const { sheetOpen: open, activePinId: selectedId, placedPins: allPins } = dataRef.current;
    if (open || selectedId !== null) return;

    if (hoveredKeysRef.current.size > 0 || focusedKeysRef.current.size > 0) return;
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    if (activeEl && spriteLayerRef.current?.contains(activeEl)) return;

    const isDragging = pointersRef.current.size > 0 || spriteDragRef.current !== null;
    const isPinching = pinchStartRef.current !== null;
    const isCoasting = Math.hypot(velRef.current[0], velRef.current[1]) > COAST_STOP_EPS;
    const isAnimating = animRef.current !== null;
    const isZoomSettling =
      Math.abs(targetZoomRef.current - zoomRef.current) > ZOOM_SNAP_EPS * 1.5;

    if (
      isDragging ||
      isPinching ||
      isCoasting ||
      isAnimating ||
      isZoomSettling ||
      isWheelSettlingRef.current ||
      isResizingRef.current ||
      camStillMovingRef.current ||
      washTransRef.current !== null
    ) {
      return;
    }

    if (performance.now() - lastInteractionAtRef.current < ROTATION_INTERACTION_COOLDOWN_MS) {
      return;
    }

    const spots = landFitSpotsRef.current;
    if (!spots.some((s) => s.capacity > 0 && s.pool.length > s.capacity)) return;

    const prevSelections = spotSelectionsRef.current;
    const nextSelections = advanceSpotSelections(spots, prevSelections, null, Math.random);
    const prevVisible = settledViewRef.current.visibleEvaluatedIds;

    const materialized = materializeSpotPlacements(
      spots,
      nextSelections,
      slotAssignmentsRef.current,
    );

    const rotatedInIds = new Set<string>();
    for (const id of materialized.visiblePinIds) {
      if (!prevVisible.has(id)) {
        rotatedInIds.add(id);
      }
    }
    if (rotatedInIds.size === 0) return;

    const pinById = new Map<string, PublicAtlasPin>();
    for (let i = 0; i < allPins.length; i++) {
      pinById.set(allPins[i].id, allPins[i]);
    }

    const leaving: LeavingSprite[] = [];
    const stamp = performance.now();
    for (const oldId of prevVisible) {
      if (materialized.visiblePinIds.has(oldId)) continue;
      const pin = pinById.get(oldId);
      const pos = lastRenderPlacementsRef.current.get(oldId);
      if (pin && pos) {
        leaving.push({
          key: `${oldId}-${stamp}`,
          pin,
          x: pos.x,
          y: pos.y,
          fade: pos.fade,
          sphereScale: pos.sphereScale,
        });
      }
    }

    spotSelectionsRef.current = nextSelections;
    slotAssignmentsRef.current = materialized.slotAssignments;

    for (const [id, nextTarget] of materialized.offsets) {
      targetOffsetsRef.current.set(id, nextTarget);
      if (rotatedInIds.has(id) || !currentOffsetsRef.current.has(id)) {
        currentOffsetsRef.current.set(id, { dx: nextTarget.dx, dy: nextTarget.dy });
      }
    }

    if (leavingTimerRef.current !== null) {
      window.clearTimeout(leavingTimerRef.current);
      leavingTimerRef.current = null;
    }
    if (leaving.length > 0) {
      setLeavingSprites(leaving);
      leavingTimerRef.current = window.setTimeout(() => {
        leavingTimerRef.current = null;
        setLeavingSprites([]);
      }, ROTATE_CROSSFADE_MS);
    }

    setSettledView((prev) => ({
      evaluatedPinIds: prev.evaluatedPinIds,
      visibleEvaluatedIds: materialized.visiblePinIds,
      clusters: materialized.clusters,
      rotatedInIds,
      rotationGen: prev.rotationGen + 1,
    }));
  };

  useEffect(() => {
    const timerId = window.setInterval(() => {
      rotateSpotsRef.current();
    }, SPOT_ROTATION_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") {
        clearLeavingSprites();
      } else {
        lastInteractionAtRef.current = performance.now();
      }
    };

    const mq =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const onMotionChange = () => {
      if (mq?.matches) {
        clearLeavingSprites();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    mq?.addEventListener?.("change", onMotionChange);

    return () => {
      window.clearInterval(timerId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      mq?.removeEventListener?.("change", onMotionChange);
      clearLeavingSprites();
    };
  }, [clearLeavingSprites]);

  // Trigger ~300ms gouache wash crossfade whenever country washes change (plane switch / Time Ribbon)
  useEffect(() => {
    const prev = prevWashesRef.current;
    prevWashesRef.current = washes;
    if (!prev || (prev.size === 0 && washes.size === 0)) return;
    if (prefersReducedMotion()) {
      washTransRef.current = null;
      return;
    }
    washTransRef.current = {
      from: prev,
      to: washes,
      startTime: performance.now(),
      duration: WASH_FADE_MS,
    };
  }, [washes]);

  // Re-render canvas whenever data, sheet state, or visible sprites update
  useEffect(() => {
    renderAndSettle();
  }, [renderAndSettle, washes, shownPins, clusters, sheetOpen, activePinId, lang, plane]);

  // Clean up any active animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Initial gentle orientation toward median longitude once pins arrive
  useEffect(() => {
    if (userSpunRef.current || hasAutoCenteredRef.current || placedPins.length === 0) return;
    hasAutoCenteredRef.current = true;
    const target = defaultRotationForPins(placedPins);
    animateTo(target, 1, 520);
  }, [placedPins, animateTo]);

  // On plane switch, smoothly rotate to the new plane's median pin if zero placed pins are in view
  useEffect(() => {
    if (prevPlaneRef.current === plane) return;
    prevPlaneRef.current = plane;
    if (placedPins.length === 0) return;

    const { width, height } = stageSizeRef.current;
    const { sheetOpen: open } = dataRef.current;
    const { cx, cy, baseRadius } = getGlobeMetrics(width, height, open);
    const edgeMargin = 18;
    const hasVisiblePinAt = (rot: [number, number], zoom: number): boolean => {
      const [lam, ph] = rot;
      const centerLonLat: [number, number] = [wrapLon(-lam), -ph];
      const radius = baseRadius * zoom;
      const projection = geoOrthographic()
        .scale(radius)
        .translate([cx, cy])
        .rotate([lam, ph, 0])
        .clipAngle(90);

      return placedPins.some((p) => {
        const place = p.place;
        if (!place) return false;
        if (geoDistance(centerLonLat, [place.lng, place.lat]) >= PLANE_VISIBLE_RAD) return false;
        const pt = projection([place.lng, place.lat]);
        if (!pt) return false;
        const [x, y] = pt;
        return (
          x >= edgeMargin &&
          x <= width - edgeMargin &&
          y >= edgeMargin &&
          y <= height - edgeMargin &&
          Math.hypot(x - cx, y - cy) <= radius - edgeMargin
        );
      });
    };

    if (!hasVisiblePinAt(rotRef.current, zoomRef.current)) {
      const targetRot = defaultRotationForPins(placedPins);
      const targetZoom = hasVisiblePinAt(targetRot, zoomRef.current) ? undefined : MIN_ZOOM;
      animateTo(targetRot, targetZoom, 620);
    }
  }, [plane, placedPins, animateTo, getGlobeMetrics]);

  // Respond to external focus requests (Wander, More from contributor, deep-link)
  useEffect(() => {
    if (!focusRequest) return;
    animateTo(
      [wrapLon(-focusRequest.lng), clamp(-focusRequest.lat, -MAX_PHI, MAX_PHI)],
      focusRequest.zoom,
      660,
    );
  }, [focusRequest, animateTo]);

  // Non-passive smooth exponential-damped wheel zoom on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      animRef.current = null;
      velRef.current = [0, 0];
      markInteraction();
      clearLeavingSprites();

      const deltaPx =
        e.deltaMode === 1
          ? e.deltaY * 18
          : e.deltaMode === 2
            ? e.deltaY * 240
            : e.deltaY;
      const clampedDelta = clamp(deltaPx, -180, 180);
      const nextTarget = clamp(
        targetZoomRef.current * Math.exp(-clampedDelta * 0.0022),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      targetZoomRef.current = nextTarget;

      if (prefersReducedMotion()) {
        zoomRef.current = nextTarget;
        isWheelSettlingRef.current = true;
        if (wheelSettleTimerRef.current !== null) {
          window.clearTimeout(wheelSettleTimerRef.current);
        }
        wheelSettleTimerRef.current = window.setTimeout(() => {
          wheelSettleTimerRef.current = null;
          isWheelSettlingRef.current = false;
          hasTargetsRef.current = false;
          renderAndSettle();
        }, WHEEL_SETTLE_MS);
        renderAndSettle();
      } else {
        scheduleTick();
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      clearWheelSettleTimer();
    };
  }, [clearLeavingSprites, clearWheelSettleTimer, markInteraction, renderAndSettle, scheduleTick]);

  const startPointerOnGlobe = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      animRef.current = null;
      velRef.current = [0, 0];
      clearWheelSettleTimer();
      targetZoomRef.current = zoomRef.current;
      userSpunRef.current = true;
      markInteraction();
      clearLeavingSprites();

      pointersRef.current.set(pointerId, { x: clientX, y: clientY });
      lastMoveTimeRef.current = performance.now();

      if (pointersRef.current.size === 2) {
        const [p1, p2] = Array.from(pointersRef.current.values());
        pinchStartRef.current = {
          dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          zoom: zoomRef.current,
        };
      }
    },
    [clearLeavingSprites, clearWheelSettleTimer, markInteraction],
  );

  const movePointerOnGlobe = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      const prev = pointersRef.current.get(pointerId);
      if (!prev) return;

      const curr = { x: clientX, y: clientY };
      pointersRef.current.set(pointerId, curr);
      markInteraction();

      if (pointersRef.current.size === 2 && pinchStartRef.current) {
        const [p1, p2] = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const nextZoom = clamp(
          pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        zoomRef.current = nextZoom;
        targetZoomRef.current = nextZoom;
        renderAndSettle();
        return;
      }

      if (pointersRef.current.size === 1) {
        const now = performance.now();
        const moveDt = clamp(now - lastMoveTimeRef.current, 4, 48);
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const { width, height } = stageSizeRef.current;
        const { sheetOpen: open } = dataRef.current;
        const baseRadius =
          camGeomRef.current?.baseRadius ?? getGlobeMetrics(width, height, open).baseRadius;
        const radius = baseRadius * zoomRef.current;
        const degPerPx = 180 / (Math.PI * Math.max(80, radius));
        const dLon = dx * degPerPx;
        const dPhi = -dy * degPerPx;

        rotRef.current = [
          wrapLon(rotRef.current[0] + dLon),
          clamp(rotRef.current[1] + dPhi, -MAX_PHI, MAX_PHI),
        ];

        // Time-invariant velocity EMA normalized to 60fps frame step for silky mobile flicks
        const instVx = clamp((dLon / moveDt) * 16.667, -9, 9);
        const instVy = clamp((dPhi / moveDt) * 16.667, -6, 6);
        const emaAlpha = 1 - Math.exp(-moveDt / VEL_EMA_TAU_MS);
        velRef.current = [
          velRef.current[0] + (instVx - velRef.current[0]) * emaAlpha,
          velRef.current[1] + (instVy - velRef.current[1]) * emaAlpha,
        ];
        lastMoveTimeRef.current = now;
        renderFrame();
      }
    },
    [getGlobeMetrics, markInteraction, renderAndSettle, renderFrame],
  );

  const endPointerOnGlobe = useCallback(
    (pointerId: number) => {
      pointersRef.current.delete(pointerId);
      markInteraction();
      if (pointersRef.current.size < 2) {
        pinchStartRef.current = null;
      }
      if (pointersRef.current.size === 0) {
        const stale = performance.now() - lastMoveTimeRef.current > 95;
        if (stale || prefersReducedMotion()) {
          velRef.current = [0, 0];
          renderAndSettle();
        } else if (Math.hypot(velRef.current[0], velRef.current[1]) > 0.045) {
          scheduleTick();
        } else {
          velRef.current = [0, 0];
          renderAndSettle();
        }
        if (suppressNextClickRef.current) {
          window.setTimeout(() => {
            suppressNextClickRef.current = false;
          }, 0);
        }
      }
    },
    [markInteraction, renderAndSettle, scheduleTick],
  );

  function handlePointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    startPointerOnGlobe(e.pointerId, e.clientX, e.clientY);
  }

  function handlePointerMove(e: PointerEvent<HTMLCanvasElement>) {
    movePointerOnGlobe(e.pointerId, e.clientX, e.clientY);
  }

  function handlePointerUp(e: PointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    endPointerOnGlobe(e.pointerId);
  }

  function handleSpritePointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    suppressNextClickRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    spriteDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  }

  function handleSpritePointerMove(e: PointerEvent<HTMLButtonElement>) {
    const sd = spriteDragRef.current;
    if (!sd || sd.pointerId !== e.pointerId) return;
    if (!sd.dragging) {
      if (Math.hypot(e.clientX - sd.startX, e.clientY - sd.startY) < SPRITE_DRAG_THRESHOLD_PX) {
        return;
      }
      sd.dragging = true;
      suppressNextClickRef.current = true;
      startPointerOnGlobe(e.pointerId, sd.startX, sd.startY);
      movePointerOnGlobe(e.pointerId, e.clientX, e.clientY);

      const canvas = canvasRef.current;
      if (canvas) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          canvas.setPointerCapture(e.pointerId);
          spriteDragRef.current = null;
        } catch {
          // Keep tracking on the sprite button if capture transfer is unsupported
        }
      }
      return;
    }
    movePointerOnGlobe(e.pointerId, e.clientX, e.clientY);
  }

  function handleSpritePointerUp(e: PointerEvent<HTMLButtonElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const sd = spriteDragRef.current;
    if (sd && sd.pointerId === e.pointerId) {
      const wasDragging = sd.dragging;
      spriteDragRef.current = null;
      if (wasDragging) {
        endPointerOnGlobe(e.pointerId);
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }
    }
  }

  function handleDoubleClick(e: MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    markInteraction();
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const { width, height } = stageSizeRef.current;
    const { cx, cy, baseRadius } = camGeomRef.current ?? getGlobeMetrics(width, height, sheetOpen);
    const radius = baseRadius * zoomRef.current;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([rotRef.current[0], rotRef.current[1], 0])
      .clipAngle(90);

    const inverted = projection.invert?.([x, y]);
    const nextZoom =
      targetZoomRef.current >= MAX_ZOOM - 0.8
        ? 1
        : clamp(targetZoomRef.current * 1.75, MIN_ZOOM, MAX_ZOOM);
    if (inverted && Number.isFinite(inverted[0]) && Number.isFinite(inverted[1])) {
      animateTo([wrapLon(-inverted[0]), clamp(-inverted[1], -MAX_PHI, MAX_PHI)], nextZoom, 460);
    } else {
      animateTo(rotRef.current, nextZoom, 380);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    const step = 14 / Math.sqrt(zoomRef.current);
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      userSpunRef.current = true;
      markInteraction();
      animateTo([rotRef.current[0] + step, rotRef.current[1]], undefined, 220);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      userSpunRef.current = true;
      markInteraction();
      animateTo([rotRef.current[0] - step, rotRef.current[1]], undefined, 220);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      userSpunRef.current = true;
      markInteraction();
      animateTo([rotRef.current[0], rotRef.current[1] - step], undefined, 220);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      userSpunRef.current = true;
      markInteraction();
      animateTo([rotRef.current[0], rotRef.current[1] + step], undefined, 220);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      markInteraction();
      animateTo(rotRef.current, clamp(targetZoomRef.current * 1.4, MIN_ZOOM, MAX_ZOOM), 260);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      markInteraction();
      animateTo(rotRef.current, clamp(targetZoomRef.current / 1.4, MIN_ZOOM, MAX_ZOOM), 260);
    } else if (e.key === "0") {
      e.preventDefault();
      markInteraction();
      animateTo(defaultRotationForPins(placedPins), 1, 460);
    }
  }

  const handleZoomIn = () => {
    markInteraction();
    animateTo(rotRef.current, clamp(targetZoomRef.current * 1.45, MIN_ZOOM, MAX_ZOOM), 320);
  };

  const handleZoomOut = () => {
    markInteraction();
    animateTo(rotRef.current, clamp(targetZoomRef.current / 1.45, MIN_ZOOM, MAX_ZOOM), 320);
  };

  const handleResetGlobe = () => {
    userSpunRef.current = false;
    markInteraction();
    animateTo(defaultRotationForPins(placedPins), 1, 560);
  };

  return (
    <div ref={stageRef} className={styles.globeStage}>
      <div ref={sheetProbeRef} className={styles.sheetProbe} aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className={styles.globeCanvas}
        role="application"
        tabIndex={0}
        aria-label={copy.canvasLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      />

      <div ref={spriteLayerRef} className={styles.spriteLayer}>
        {leavingSprites.map((item) => (
          <span
            key={item.key}
            className={styles.spritePinLeaving}
            aria-hidden="true"
            style={{
              opacity: item.fade.toFixed(3),
              transform: `translate3d(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px, 0) scale(${item.sphereScale.toFixed(3)})`,
            }}
          >
            <span className={styles.spriteInner}>
              <img
                src={item.pin.spriteUrl}
                alt=""
                className={styles.spriteImgRotateOut}
                draggable={false}
              />
            </span>
          </span>
        ))}

        {shownPins.map((pin, idx) => {
          const isSelected = pin.id === activePinId;
          const isDimmed = Boolean(activePinId && !isSelected);
          const isRotatedIn = settledView.rotatedInIds.has(pin.id);
          const placeStr = formatHonestPlace(pin.place, lang);
          const timeStr = pin.time?.originalText?.trim() || "";
          const label = timeStr ? `${placeStr} · ${timeStr}` : placeStr;
          const hoverKey = `pin:${pin.id}`;

          return (
            <button
              key={pin.id}
              type="button"
              ref={getPinRefCallback(pin.id)}
              className={[
                styles.spritePin,
                isSelected ? styles.spritePinSelected : "",
                isDimmed ? styles.spritePinDimmed : "",
              ]
                .filter(Boolean)
                .join(" ")}
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              tabIndex={-1}
              aria-hidden="true"
              aria-label={`${w[pin.kind]}: ${label}`}
              aria-pressed={isSelected}
              onPointerEnter={() => {
                hoveredKeysRef.current.add(hoverKey);
                markInteraction();
              }}
              onPointerLeave={() => {
                hoveredKeysRef.current.delete(hoverKey);
                markInteraction();
              }}
              onFocus={() => {
                focusedKeysRef.current.add(hoverKey);
                markInteraction();
              }}
              onBlur={() => {
                focusedKeysRef.current.delete(hoverKey);
                markInteraction();
              }}
              onPointerDown={handleSpritePointerDown}
              onPointerMove={handleSpritePointerMove}
              onPointerUp={handleSpritePointerUp}
              onPointerCancel={handleSpritePointerUp}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                markInteraction();
                onSelectPin(pin);
              }}
            >
              <span className={styles.spriteInner}>
                <img
                  src={pin.spriteUrl}
                  alt=""
                  className={
                    isRotatedIn ? `${styles.spriteImg} ${styles.spriteImgRotateIn}` : styles.spriteImg
                  }
                  style={isRotatedIn ? undefined : { animationDelay: `${Math.min(idx * 22, 140)}ms` }}
                  draggable={false}
                  onError={() => onSpriteBroken(pin.id)}
                />
                <span className={styles.spriteLabel} aria-hidden="true">
                  {label}
                </span>
              </span>
            </button>
          );
        })}

        {clusters.map((cluster) => {
          const hoverKey = `cluster:${cluster.key}`;
          return (
            <button
              key={cluster.key}
              type="button"
              ref={getClusterRefCallback(cluster.key)}
              className={styles.clusterBadge}
              style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
              tabIndex={-1}
              aria-hidden="true"
              aria-label={copy.moreHere.replace("{count}", String(cluster.overflowCount))}
              onPointerEnter={() => {
                hoveredKeysRef.current.add(hoverKey);
                markInteraction();
              }}
              onPointerLeave={() => {
                hoveredKeysRef.current.delete(hoverKey);
                markInteraction();
              }}
              onFocus={() => {
                focusedKeysRef.current.add(hoverKey);
                markInteraction();
              }}
              onBlur={() => {
                focusedKeysRef.current.delete(hoverKey);
                markInteraction();
              }}
              onPointerDown={handleSpritePointerDown}
              onPointerMove={handleSpritePointerMove}
              onPointerUp={handleSpritePointerUp}
              onPointerCancel={handleSpritePointerUp}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                markInteraction();
                clearLeavingSprites();
                const atMaxZoom =
                  zoomRef.current >= MAX_ZOOM - 0.1 && targetZoomRef.current >= MAX_ZOOM - 0.1;
                if (atMaxZoom) {
                  const spot = landFitSpotsRef.current.find((s) => s.key === cluster.key);
                  if (spot) {
                    const nextPinId = pickNextClusterPinId(
                      spot.pool.map((p) => p.id),
                      settledViewRef.current.visibleEvaluatedIds,
                      dataRef.current.activePinId,
                      clusterCycleRef.current.get(cluster.key) ?? null,
                    );
                    const nextPin = nextPinId
                      ? placedPins.find((p) => p.id === nextPinId)
                      : undefined;
                    if (nextPin) {
                      clusterCycleRef.current.set(cluster.key, nextPin.id);
                      onSelectPin(nextPin);
                      return;
                    }
                  }
                }
                animateTo(
                  [wrapLon(-cluster.lng), clamp(-cluster.lat, -MAX_PHI, MAX_PHI)],
                  clamp(Math.max(zoomRef.current * 1.9, 2.8), MIN_ZOOM, MAX_ZOOM),
                  560,
                );
              }}
            >
              <span className={styles.clusterPill}>+{cluster.overflowCount}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.globeControls}>
        <button
          type="button"
          className={`${styles.globeBtn} ${styles.globeZoomBtn}`}
          aria-label={u.atlas.zoomIn}
          title={u.atlas.zoomIn}
          onClick={handleZoomIn}
        >
          <Icon name="plus" size={18} />
        </button>
        <button
          type="button"
          className={`${styles.globeBtn} ${styles.globeZoomBtn}`}
          aria-label={u.atlas.zoomOut}
          title={u.atlas.zoomOut}
          onClick={handleZoomOut}
        >
          <Icon name="minus" size={18} />
        </button>
        <button
          type="button"
          className={styles.globeBtn}
          aria-label={u.atlas.resetView}
          title={u.atlas.resetView}
          onClick={handleResetGlobe}
        >
          <Icon name="world" size={18} />
        </button>
      </div>
    </div>
  );
}
