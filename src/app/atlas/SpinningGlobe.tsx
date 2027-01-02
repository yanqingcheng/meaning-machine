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
import { geoDistance, geoGraticule, geoOrthographic, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import type { EntryKind, PublicAtlasPin, SiteLocale } from "../../domain/model";
import { alpha2FromIsoNumeric, countryWashes, pinPigment } from "../../domain/globe";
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

const countryRecords = countryCollection.features.map((feat) => ({
  feat,
  alpha2: alpha2FromIsoNumeric(feat.id),
}));

const drawnCountryCodes = new Set<string>(
  countryRecords.flatMap((rec) => (rec.alpha2 ? [rec.alpha2] : [])),
);

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const MAX_PHI = 55;
const MAX_PINS_PER_SPOT = 7;
const FADE_START_RAD = (66 * Math.PI) / 180;
const FADE_END_RAD = (84 * Math.PI) / 180;
const MAX_VISIBLE_RAD = Math.PI * 0.47;
const PLANE_VISIBLE_RAD = Math.PI * 0.46;
const GOLDEN_ANGLE = 2.399963229728653;
const SPRITE_DRAG_THRESHOLD_PX = 6;
const OFFSET_SETTLE_TAU_MS = 60;
const OFFSET_SNAP_EPS_PX = 0.25;

const GLOBE_COPY: Record<
  SiteLocale,
  {
    canvasLabel: string;
    moreHere: string;
  }
> = {
  en: {
    canvasLabel: "Interactive spinning globe. Drag to spin, scroll or pinch to zoom, use arrow keys to rotate.",
    moreHere: "{count} more entries here. Click to zoom in.",
  },
  "zh-Hans": {
    canvasLabel: "可旋转地球仪。拖动可旋转，滚轮或双指可缩放，方向键可转动视角。",
    moreHere: "此处还有 {count} 条公开记录，点击放大查看。",
  },
  es: {
    canvasLabel: "Globo interactivo giratorio. Arrastra para girar, usa la rueda o pellizca para acercar, y las flechas para rotar.",
    moreHere: "{count} entradas más aquí. Haz clic para acercar.",
  },
  ja: {
    canvasLabel: "回転できる地球儀です。ドラッグで回転、スクロールやピンチで拡大縮小、矢印キーでも動かせます。",
    moreHere: "この場所にはさらに {count} 件あります。クリックして拡大。",
  },
  fr: {
    canvasLabel: "Globe interactif. Faites glisser pour tourner, utilisez la molette ou pincez pour zoomer, et les flèches pour pivoter.",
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    }
  }
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    }
  }
  return `rgba(59, 110, 140, ${alpha.toFixed(3)})`;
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

type ClusterBadge = {
  key: string;
  lat: number;
  lng: number;
  overflowCount: number;
};

/**
 * Person-first spot bucketing: up to 7 pins per crowded geographic spot at low zoom,
 * cycling through distinct contributors first, plus a +N badge that zooms in.
 * At higher zoom (>= 2.8x), every pin is revealed individually.
 */
function buildSpotLayout(
  pins: PublicAtlasPin[],
  zoomBucket: number,
  activePinId: string | null,
): { shownPins: PublicAtlasPin[]; clusters: ClusterBadge[] } {
  if (zoomBucket >= 3 || pins.length <= MAX_PINS_PER_SPOT) {
    return { shownPins: pins, clusters: [] };
  }

  const cellDeg = zoomBucket === 1 ? 6 : 3;
  const buckets = new Map<string, PublicAtlasPin[]>();

  for (const pin of pins) {
    const place = pin.place;
    if (!place) continue;
    const latCell = Math.round(place.lat / cellDeg);
    const cosLat = Math.max(0.25, Math.cos((place.lat * Math.PI) / 180));
    const lngStep = cellDeg / cosLat;
    const lngCell = Math.round(place.lng / lngStep);
    const key = `${latCell}:${lngCell}`;
    const list = buckets.get(key);
    if (list) list.push(pin);
    else buckets.set(key, [pin]);
  }

  const shownPins: PublicAtlasPin[] = [];
  const clusters: ClusterBadge[] = [];

  for (const [key, list] of buckets) {
    if (list.length <= MAX_PINS_PER_SPOT) {
      shownPins.push(...list);
      continue;
    }

    // Group by contributor for person-first round-robin selection
    const byGroup = new Map<string, PublicAtlasPin[]>();
    for (const pin of list) {
      const g = byGroup.get(pin.publicGroupId);
      if (g) g.push(pin);
      else byGroup.set(pin.publicGroupId, [pin]);
    }

    const picked: PublicAtlasPin[] = [];
    const pickedIds = new Set<string>();

    // Always include the currently active pin if it belongs to this spot
    if (activePinId) {
      const active = list.find((p) => p.id === activePinId);
      if (active) {
        picked.push(active);
        pickedIds.add(active.id);
      }
    }

    const queues = Array.from(byGroup.values());
    let round = 0;
    while (picked.length < MAX_PINS_PER_SPOT) {
      let addedInRound = false;
      for (const q of queues) {
        if (round < q.length && picked.length < MAX_PINS_PER_SPOT) {
          const candidate = q[round];
          if (!pickedIds.has(candidate.id)) {
            picked.push(candidate);
            pickedIds.add(candidate.id);
            addedInRound = true;
          }
        }
      }
      if (!addedInRound) break;
      round++;
    }

    shownPins.push(...picked);

    let latSum = 0;
    let lngSum = 0;
    for (const p of list) {
      latSum += p.place!.lat;
      lngSum += p.place!.lng;
    }
    clusters.push({
      key,
      lat: latSum / list.length,
      lng: lngSum / list.length,
      overflowCount: list.length - picked.length,
    });
  }

  return { shownPins, clusters };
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

type ScreenOffset = {
  dx: number;
  dy: number;
};

type SpriteDragState = {
  pointerId: number;
  startX: number;
  startY: number;
  dragging: boolean;
};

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
  const sheetProbeRef = useRef<HTMLDivElement | null>(null);
  const grainPatternRef = useRef<CanvasPattern | null>(null);
  const dryBrushPatternRef = useRef<CanvasPattern | null>(null);

  const [size, setSize] = useState({ width: 960, height: 580 });
  const [zoomBucket, setZoomBucket] = useState(1);

  const placedPins = useMemo(
    () =>
      pins.filter(
        (p) =>
          Boolean(p.spriteUrl && p.spriteUrl.trim()) &&
          Boolean(p.place && Number.isFinite(p.place.lat) && Number.isFinite(p.place.lng)),
      ),
    [pins],
  );

  const washes = useMemo(() => countryWashes(placedPins), [placedPins]);

  const { shownPins, clusters } = useMemo(
    () => buildSpotLayout(placedPins, zoomBucket, activePinId),
    [placedPins, zoomBucket, activePinId],
  );

  // Live imperative view refs for 60fps canvas + DOM transform sync without React churn
  const rotRef = useRef<[number, number]>([15, -18]);
  const zoomRef = useRef<number>(1);
  const velRef = useRef<[number, number]>([0, 0]);
  const animRef = useRef<AnimationState | null>(null);
  const userSpunRef = useRef<boolean>(false);
  const hasAutoCenteredRef = useRef<boolean>(false);
  const prevPlaneRef = useRef<EntryKind>(plane);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);

  // Smoothed screen-space collision offsets (frozen targets while spinning, ~180ms glide on settle)
  const currentOffsetsRef = useRef<Map<string, ScreenOffset>>(new Map());
  const targetOffsetsRef = useRef<Map<string, ScreenOffset>>(new Map());
  const lastTargetKeyRef = useRef<string>("");
  const lastTargetZoomRef = useRef<number>(1);
  const hasTargetsRef = useRef<boolean>(false);
  const wasSpinningRef = useRef<boolean>(false);
  const lastOffsetTimeRef = useRef<number>(0);

  // Imperative DOM node maps for front-hemisphere sprites & +N badges
  const pinNodeMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const clusterNodeMapRef = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Multi-pointer drag, pinch, and sprite-initiated drag state
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const lastMoveTimeRef = useRef<number>(0);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const spriteDragRef = useRef<SpriteDragState | null>(null);
  const suppressNextClickRef = useRef<boolean>(false);

  // Keep fresh references for the rAF render function
  const dataRef = useRef({
    size,
    sheetOpen,
    washes,
    placedPins,
    shownPins,
    clusters,
    activePinId,
  });
  dataRef.current = { size, sheetOpen, washes, placedPins, shownPins, clusters, activePinId };

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const syncZoomBucket = useCallback((z: number) => {
    const nextBucket = z >= 2.8 ? 3 : z >= 1.65 ? 2 : 1;
    setZoomBucket((prev) => (prev === nextBucket ? prev : nextBucket));
  }, []);

  const getGlobeMetrics = useCallback((width: number, height: number, isSheetOpen: boolean) => {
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
  }, [titleBlockRef]);

  const renderFrame = useCallback((): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    const {
      size: sz,
      sheetOpen: open,
      washes: countryMap,
      placedPins: allPlacedPins,
      shownPins: activePins,
      clusters: activeClusters,
      activePinId: selectedId,
    } = dataRef.current;
    const { width, height } = sz;
    if (width <= 0 || height <= 0) return false;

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

    const { cx, cy, baseRadius } = getGlobeMetrics(width, height, open);
    const zoom = zoomRef.current;
    const radius = baseRadius * zoom;
    const [lambda, phi] = rotRef.current;
    const centerLonLat: [number, number] = [wrapLon(-lambda), -phi];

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

    // 1. Soft grounded paper shadow underneath the circular globe
    const shadowGrad = ctx.createRadialGradient(
      cx,
      cy + radius * 0.04,
      radius * 0.86,
      cx,
      cy + radius * 0.04,
      radius * 1.07,
    );
    shadowGrad.addColorStop(0, "rgba(20, 37, 46, 0.11)");
    shadowGrad.addColorStop(0.65, "rgba(20, 37, 46, 0.04)");
    shadowGrad.addColorStop(1, "rgba(20, 37, 46, 0)");
    ctx.fillStyle = shadowGrad;
    ctx.beginPath();
    ctx.arc(cx, cy + radius * 0.04, radius * 1.07, 0, Math.PI * 2);
    ctx.fill();

    // 2. Clip inside the circular globe
    ctx.save();
    ctx.beginPath();
    path(SPHERE);
    ctx.clip();

    // 3. Pale cool-washed slate-blue gouache ocean (matte, non-glossy)
    const oceanGrad = ctx.createRadialGradient(
      cx - radius * 0.24,
      cy - radius * 0.24,
      radius * 0.08,
      cx,
      cy,
      radius * 1.04,
    );
    oceanGrad.addColorStop(0, "#E5EEF2");
    oceanGrad.addColorStop(0.62, "#DCE6EC");
    oceanGrad.addColorStop(1, "#CDDCE5");
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);

    if (grainPatternRef.current) {
      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = grainPatternRef.current;
      ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
      ctx.restore();
    }

    // 4. Subtle 30-degree hand-drawn slate graticule arcs
    ctx.beginPath();
    path(graticule30);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.17)";
    ctx.lineWidth = 0.85;
    ctx.stroke();

    // 5. Countries: crisp bare cotton paper for unpopulated, dynamic hand-painted gouache washes for populated
    for (let i = 0; i < countryRecords.length; i++) {
      const rec = countryRecords[i];
      const wash = rec.alpha2 ? countryMap.get(rec.alpha2) : undefined;

      ctx.beginPath();
      path(rec.feat);

      if (!wash) {
        ctx.fillStyle = "#FCFDFD";
        ctx.fill();
        continue;
      }

      // Base cotton paper undercoat + unified dominant matte gouache wash
      const multiSpot = wash.spots.length > 1;
      ctx.fillStyle = "#FCFDFD";
      ctx.fill();
      ctx.fillStyle = hexToRgba(wash.dominantPrimary, multiSpot ? 0.46 : 0.78);
      ctx.fill();

      // Dynamic multi-region gouache blooms + layered dry-brush stipple clipped inside country borders
      ctx.save();
      ctx.clip();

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
        primaryGrad.addColorStop(0, hexToRgba(spot.primary, multiSpot ? 0.88 : 0.62));
        primaryGrad.addColorStop(0.55, hexToRgba(spot.primary, multiSpot ? 0.54 : 0.3));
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
        accentGrad.addColorStop(0, hexToRgba(spot.accent, 0.36));
        accentGrad.addColorStop(0.62, hexToRgba(spot.accent, 0.14));
        accentGrad.addColorStop(1, hexToRgba(spot.accent, 0));
        ctx.fillStyle = accentGrad;
        ctx.beginPath();
        ctx.arc(ax, ay, accentR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft inner gouache edge pooling where brush meets coastline
      ctx.beginPath();
      path(rec.feat);
      ctx.strokeStyle = hexToRgba(wash.dominantPrimary, 0.24);
      ctx.lineWidth = clamp(2.6 * Math.sqrt(zoom), 2.0, 4.2);
      ctx.lineJoin = "round";
      ctx.stroke();

      // Layered paper tooth + dry-brush stipple texture inside wash
      if (grainPatternRef.current) {
        ctx.globalAlpha = 0.62;
        ctx.fillStyle = grainPatternRef.current;
        ctx.fillRect(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
      }
      if (dryBrushPatternRef.current) {
        ctx.save();
        ctx.translate(17, 11);
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = dryBrushPatternRef.current;
        ctx.fillRect(cx - radius - 20, cy - radius - 14, radius * 2 + 28, radius * 2 + 28);
        ctx.restore();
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
    const paintSmallTerritoryDab = (lng: number, lat: number, primary: string, accent: string, weight: number) => {
      const dist = geoDistance(centerLonLat, [lng, lat]);
      if (dist > Math.PI * 0.5) return;
      const pt = projection([lng, lat]);
      if (!pt) return;
      const [dx, dy] = pt;
      const dabFade =
        dist <= FADE_START_RAD
          ? 1
          : dist >= FADE_END_RAD
            ? 0
            : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD));
      if (dabFade <= 0.04) return;

      const dabR = clamp(radius * 0.048 * Math.sqrt(zoom) * Math.min(1.35, 0.92 + weight * 0.08), 9, 24);
      const tilt = (((Math.abs(lng * 13.7 + lat * 7.3) % 1) - 0.5) * 1.1);

      ctx.save();
      ctx.globalAlpha = dabFade;

      // Soft outer gouache halo
      const haloGrad = ctx.createRadialGradient(dx, dy, dabR * 0.15, dx, dy, dabR * 1.45);
      haloGrad.addColorStop(0, hexToRgba(primary, 0.52));
      haloGrad.addColorStop(0.58, hexToRgba(primary, 0.22));
      haloGrad.addColorStop(1, hexToRgba(primary, 0));
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(dx, dy, dabR * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Organic matte gouache dab shape
      ctx.beginPath();
      ctx.ellipse(dx, dy, dabR * 0.78, dabR * 0.62, tilt, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(primary, 0.78);
      ctx.fill();

      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(dx + dabR * 0.2, dy + dabR * 0.12, dabR * 0.55, dabR * 0.44, tilt + 0.45, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(accent, 0.36);
      ctx.fill();
      if (grainPatternRef.current) {
        ctx.globalAlpha = 0.55 * dabFade;
        ctx.fillStyle = grainPatternRef.current;
        ctx.fillRect(dx - dabR, dy - dabR, dabR * 2, dabR * 2);
      }
      ctx.restore();

      // Delicate hand-inked island contour whisper
      ctx.beginPath();
      ctx.ellipse(dx, dy, dabR * 0.78, dabR * 0.62, tilt, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(62, 81, 92, 0.38)";
      ctx.lineWidth = 0.75;
      ctx.stroke();

      ctx.restore();
    };

    for (const [code, wash] of countryMap) {
      if (drawnCountryCodes.has(code)) continue;
      for (let s = 0; s < wash.spots.length; s++) {
        const spot = wash.spots[s];
        paintSmallTerritoryDab(spot.lng, spot.lat, spot.primary, spot.accent, spot.weight);
      }
    }

    // Also dab any placed pin that has coordinates without a countryCode in countryMap
    for (let i = 0; i < allPlacedPins.length; i++) {
      const pin = allPlacedPins[i];
      const place = pin.place;
      if (!place) continue;
      const code = place.countryCode?.trim().toUpperCase();
      if (code && countryMap.has(code)) continue;
      const pigment = pinPigment(pin);
      paintSmallTerritoryDab(place.lng, place.lat, pigment.primary, pigment.accent, 1);
    }

    // 7. Front-hemisphere projection, honest place cues, and smoothed collision spacing
    const rimMargin = 18;
    const minSep = clamp(42 + zoom * 2.5, 38, 54);

    // Order deterministically with active pin anchored first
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
      visible: boolean;
    };

    const anchors: ProjectedAnchor[] = [];

    for (let i = 0; i < orderedPins.length; i++) {
      const pin = orderedPins[i];
      const place = pin.place!;
      const dist = geoDistance(centerLonLat, [place.lng, place.lat]);

      if (dist >= MAX_VISIBLE_RAD) {
        anchors.push({ pin, ax: -200, ay: -200, fade: 0, visible: false });
        continue;
      }

      const pt = projection([place.lng, place.lat]);
      if (!pt) {
        anchors.push({ pin, ax: -200, ay: -200, fade: 0, visible: false });
        continue;
      }

      const [ax, ay] = pt;
      if (Math.hypot(ax - cx, ay - cy) > radius - rimMargin) {
        anchors.push({ pin, ax, ay, fade: 0, visible: false });
        continue;
      }

      const fade =
        dist <= FADE_START_RAD
          ? 1
          : dist >= FADE_END_RAD
            ? 0
            : 1 - smoothstep((dist - FADE_START_RAD) / (FADE_END_RAD - FADE_START_RAD));

      if (fade <= 0.04) {
        anchors.push({ pin, ax, ay, fade: 0, visible: false });
        continue;
      }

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

      anchors.push({ pin, ax, ay, fade, visible: true });
    }

    // Determine whether globe is actively spinning; freeze targetOffsets during drag/coast/turn
    const isDragging = pointersRef.current.size === 1 && !pinchStartRef.current;
    const isCoasting = Math.hypot(velRef.current[0], velRef.current[1]) > 0.025;
    const isRotatingAnim = animRef.current !== null;
    const isSpinning = isDragging || isCoasting || isRotatingAnim;

    const pinSetKey = `${orderedPins.map((p) => p.id).join(",")}|${selectedId ?? ""}|${Math.round(width)}x${Math.round(height)}|${open ? 1 : 0}`;
    const zoomChanged = Math.abs(zoom - lastTargetZoomRef.current) > 0.04;
    const pinSetOrLayoutChanged = pinSetKey !== lastTargetKeyRef.current;
    const justSettled = wasSpinningRef.current && !isSpinning;
    const shouldRecomputeTargets =
      !isSpinning || zoomChanged || pinSetOrLayoutChanged || justSettled || !hasTargetsRef.current;

    wasSpinningRef.current = isSpinning;

    if (shouldRecomputeTargets) {
      const placedScreen: Array<{ x: number; y: number }> = [];
      const activeIdSet = new Set(orderedPins.map((p) => p.id));

      for (const existingId of Array.from(targetOffsetsRef.current.keys())) {
        if (!activeIdSet.has(existingId)) {
          targetOffsetsRef.current.delete(existingId);
          currentOffsetsRef.current.delete(existingId);
        }
      }

      for (let i = 0; i < anchors.length; i++) {
        const item = anchors[i];
        if (!item.visible) continue;

        let sx = item.ax;
        let sy = item.ay;
        for (let step = 1; step <= 40; step++) {
          let collides = false;
          for (let j = 0; j < placedScreen.length; j++) {
            if (Math.hypot(placedScreen[j].x - sx, placedScreen[j].y - sy) < minSep) {
              collides = true;
              break;
            }
          }
          if (!collides) break;
          const angle = step * GOLDEN_ANGLE;
          const d = minSep * 0.56 * Math.sqrt(step);
          const candX = item.ax + d * Math.cos(angle);
          const candY = item.ay + d * Math.sin(angle);
          if (Math.hypot(candX - cx, candY - cy) <= radius - rimMargin) {
            sx = candX;
            sy = candY;
          }
        }

        placedScreen.push({ x: sx, y: sy });
        const nextTarget = { dx: sx - item.ax, dy: sy - item.ay };
        targetOffsetsRef.current.set(item.pin.id, nextTarget);

        // Snap on very first appearance of a pin so initial layout has no startup drift
        if (!currentOffsetsRef.current.has(item.pin.id)) {
          currentOffsetsRef.current.set(item.pin.id, { ...nextTarget });
        }
      }

      lastTargetKeyRef.current = pinSetKey;
      lastTargetZoomRef.current = zoom;
      hasTargetsRef.current = true;
    }

    // Gently interpolate currentOffset toward targetOffset over ~180ms (instant if reduced motion)
    const now = performance.now();
    const rawDt = lastOffsetTimeRef.current > 0 ? now - lastOffsetTimeRef.current : 16.67;
    const offsetDt = rawDt > 100 ? 16.67 : clamp(rawDt, 4, 34);
    lastOffsetTimeRef.current = now;

    const reduceMotion = prefersReducedMotion();
    const blendAlpha = reduceMotion ? 1 : 1 - Math.exp(-offsetDt / OFFSET_SETTLE_TAU_MS);
    let offsetsStillMoving = false;

    const pinPlacements = new Map<
      string,
      { x: number; y: number; ax: number; ay: number; fade: number; visible: boolean }
    >();

    const maxRimR = Math.max(0, radius - rimMargin);

    for (let i = 0; i < anchors.length; i++) {
      const item = anchors[i];
      if (!item.visible) {
        pinPlacements.set(item.pin.id, {
          x: -200,
          y: -200,
          ax: item.ax,
          ay: item.ay,
          fade: 0,
          visible: false,
        });
        continue;
      }

      const target = targetOffsetsRef.current.get(item.pin.id) ?? { dx: 0, dy: 0 };
      let current = currentOffsetsRef.current.get(item.pin.id);
      if (!current) {
        current = { ...target };
        currentOffsetsRef.current.set(item.pin.id, current);
      } else {
        const diffX = target.dx - current.dx;
        const diffY = target.dy - current.dy;
        if (reduceMotion || Math.hypot(diffX, diffY) < OFFSET_SNAP_EPS_PX) {
          current.dx = target.dx;
          current.dy = target.dy;
        } else {
          current.dx += diffX * blendAlpha;
          current.dy += diffY * blendAlpha;
          offsetsStillMoving = true;
        }
      }

      let sx = item.ax + current.dx;
      let sy = item.ay + current.dy;
      const dCenter = Math.hypot(sx - cx, sy - cy);
      if (dCenter > maxRimR && dCenter > 0.001) {
        const pull = maxRimR / dCenter;
        sx = cx + (sx - cx) * pull;
        sy = cy + (sy - cy) * pull;
      }

      // Delicate leader line + hand-inked city dot/ring only when collision spacing displaced the sprite
      const displacement = Math.hypot(sx - item.ax, sy - item.ay);
      if (item.pin.place?.precision === "city" && displacement > 10) {
        ctx.save();
        ctx.globalAlpha = 0.34 * item.fade;
        ctx.beginPath();
        ctx.moveTo(item.ax, item.ay);
        ctx.lineTo(sx, sy);
        ctx.strokeStyle = "#3E515C";
        ctx.lineWidth = 0.9;
        ctx.setLineDash([2, 2.5]);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = 0.85 * item.fade;
        ctx.beginPath();
        ctx.arc(item.ax, item.ay, 2.7, 0, Math.PI * 2);
        ctx.fillStyle = "#14252E";
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = "#FCFDFD";
        ctx.stroke();
        ctx.restore();
      }

      pinPlacements.set(item.pin.id, {
        x: sx,
        y: sy,
        ax: item.ax,
        ay: item.ay,
        fade: item.fade,
        visible: true,
      });
    }

    // Restore sphere clip before drawing outer ink ring
    ctx.restore();

    // 8. Crisp charcoal-slate outer globe ring + delicate cartographic rim line
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = "#3E515C";
    ctx.lineWidth = 1.65;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(62, 81, 92, 0.16)";
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.restore();

    // 9. Imperatively sync front-hemisphere sprite DOM nodes at 60fps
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
        continue;
      }
      el.style.visibility = "visible";
      el.style.pointerEvents = "auto";
      el.style.opacity = pos.fade.toFixed(3);
      el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0)`;
      el.tabIndex = 0;
      el.removeAttribute("aria-hidden");
    }

    // 10. Sync +N overflow cluster badges
    for (let i = 0; i < activeClusters.length; i++) {
      const cluster = activeClusters[i];
      const el = clusterNodeMapRef.current.get(cluster.key);
      if (!el) continue;

      const dist = geoDistance(centerLonLat, [cluster.lng, cluster.lat]);
      const pt = dist < MAX_VISIBLE_RAD ? projection([cluster.lng, cluster.lat]) : null;
      if (!pt || Math.hypot(pt[0] - cx, pt[1] - cy) > radius - rimMargin) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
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
        continue;
      }

      let bx = pt[0] + 24;
      let by = pt[1] - 20;
      if (Math.hypot(bx - cx, by - cy) > radius - rimMargin) {
        bx = pt[0];
        by = pt[1];
      }

      if (bx < 0 || bx > width || by < 0 || by > height) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        el.tabIndex = -1;
        el.setAttribute("aria-hidden", "true");
        continue;
      }

      el.style.visibility = "visible";
      el.style.pointerEvents = "auto";
      el.style.opacity = fade.toFixed(3);
      el.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
      el.tabIndex = 0;
      el.removeAttribute("aria-hidden");
    }

    return offsetsStillMoving;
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
        const progress = anim.duration <= 0 ? 1 : clamp((now - anim.startTime) / anim.duration, 0, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const dLon = shortestLonDelta(anim.fromRot[0], anim.toRot[0]);
        rotRef.current = [
          wrapLon(anim.fromRot[0] + dLon * eased),
          clamp(anim.fromRot[1] + (anim.toRot[1] - anim.fromRot[1]) * eased, -MAX_PHI, MAX_PHI),
        ];
        zoomRef.current = clamp(anim.fromZoom + (anim.toZoom - anim.fromZoom) * eased, MIN_ZOOM, MAX_ZOOM);
        syncZoomBucket(zoomRef.current);

        if (progress < 1) {
          keepGoing = true;
        } else {
          animRef.current = null;
        }
      } else if (pointersRef.current.size === 0) {
        const [vx, vy] = velRef.current;
        if (Math.hypot(vx, vy) > 0.025) {
          const factor = dt / 16.667;
          rotRef.current = [
            wrapLon(rotRef.current[0] + vx * factor),
            clamp(rotRef.current[1] + vy * factor, -MAX_PHI, MAX_PHI),
          ];
          const damp = Math.pow(0.92, factor);
          velRef.current = [vx * damp, vy * damp];
          keepGoing = true;
        } else {
          velRef.current = [0, 0];
        }
      }

      const offsetsMoving = renderFrame();
      if (keepGoing || offsetsMoving) {
        rafRef.current = requestAnimationFrame(step);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, [renderFrame, syncZoomBucket]);

  const renderAndSettle = useCallback(() => {
    const offsetsMoving = renderFrame();
    if (offsetsMoving) {
      scheduleTick();
    }
  }, [renderFrame, scheduleTick]);

  const animateTo = useCallback(
    (targetRot: [number, number], targetZoom?: number, duration = 640) => {
      velRef.current = [0, 0];
      const clampedRot: [number, number] = [
        wrapLon(targetRot[0]),
        clamp(targetRot[1], -MAX_PHI, MAX_PHI),
      ];
      const nextZoom = clamp(targetZoom ?? zoomRef.current, MIN_ZOOM, MAX_ZOOM);

      if (prefersReducedMotion() || duration <= 0) {
        animRef.current = null;
        rotRef.current = clampedRot;
        zoomRef.current = nextZoom;
        syncZoomBucket(nextZoom);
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
    [renderAndSettle, scheduleTick, syncZoomBucket],
  );

  // Measure globe stage via ResizeObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Re-render canvas whenever data, layout size, or visible sprites update
  useEffect(() => {
    renderAndSettle();
  }, [renderAndSettle, size, washes, shownPins, clusters, sheetOpen, activePinId, lang, plane]);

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

    const { size: sz, sheetOpen: open } = dataRef.current;
    const { width, height } = sz;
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

  // Non-passive wheel zoom on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      animRef.current = null;
      velRef.current = [0, 0];
      const nextZoom = clamp(zoomRef.current * Math.exp(-e.deltaY * 0.0018), MIN_ZOOM, MAX_ZOOM);
      zoomRef.current = nextZoom;
      syncZoomBucket(nextZoom);
      renderAndSettle();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [renderAndSettle, syncZoomBucket]);

  const startPointerOnGlobe = useCallback((pointerId: number, clientX: number, clientY: number) => {
    animRef.current = null;
    velRef.current = [0, 0];
    userSpunRef.current = true;

    pointersRef.current.set(pointerId, { x: clientX, y: clientY });
    lastMoveTimeRef.current = performance.now();

    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        zoom: zoomRef.current,
      };
    }
  }, []);

  const movePointerOnGlobe = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      const prev = pointersRef.current.get(pointerId);
      if (!prev) return;

      const curr = { x: clientX, y: clientY };
      pointersRef.current.set(pointerId, curr);

      if (pointersRef.current.size === 2 && pinchStartRef.current) {
        const [p1, p2] = Array.from(pointersRef.current.values());
        const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
        const nextZoom = clamp(
          pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        zoomRef.current = nextZoom;
        syncZoomBucket(nextZoom);
        renderAndSettle();
        return;
      }

      if (pointersRef.current.size === 1) {
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const { size: sz, sheetOpen: open } = dataRef.current;
        const { baseRadius } = getGlobeMetrics(sz.width, sz.height, open);
        const radius = baseRadius * zoomRef.current;
        const degPerPx = 180 / (Math.PI * Math.max(80, radius));
        const dLon = dx * degPerPx;
        const dPhi = -dy * degPerPx;

        rotRef.current = [
          wrapLon(rotRef.current[0] + dLon),
          clamp(rotRef.current[1] + dPhi, -MAX_PHI, MAX_PHI),
        ];

        velRef.current = [
          velRef.current[0] * 0.45 + dLon * 0.55,
          velRef.current[1] * 0.45 + dPhi * 0.55,
        ];
        lastMoveTimeRef.current = performance.now();
        renderFrame();
      }
    },
    [getGlobeMetrics, renderAndSettle, renderFrame, syncZoomBucket],
  );

  const endPointerOnGlobe = useCallback(
    (pointerId: number) => {
      pointersRef.current.delete(pointerId);
      if (pointersRef.current.size < 2) {
        pinchStartRef.current = null;
      }
      if (pointersRef.current.size === 0) {
        const stale = performance.now() - lastMoveTimeRef.current > 85;
        if (stale || prefersReducedMotion()) {
          velRef.current = [0, 0];
          renderAndSettle();
        } else if (Math.hypot(velRef.current[0], velRef.current[1]) > 0.05) {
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
    [renderAndSettle, scheduleTick],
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

      // Hand off capture to the always-visible canvas so dragging stays alive
      // even if the starting sprite rotates past the globe rim.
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
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const { cx, cy, baseRadius } = getGlobeMetrics(size.width, size.height, sheetOpen);
    const radius = baseRadius * zoomRef.current;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([rotRef.current[0], rotRef.current[1], 0])
      .clipAngle(90);

    const inverted = projection.invert?.([x, y]);
    const nextZoom = zoomRef.current >= 4.2 ? 1 : clamp(zoomRef.current * 1.75, MIN_ZOOM, MAX_ZOOM);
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
      animateTo([rotRef.current[0] + step, rotRef.current[1]], undefined, 220);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      userSpunRef.current = true;
      animateTo([rotRef.current[0] - step, rotRef.current[1]], undefined, 220);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      userSpunRef.current = true;
      animateTo([rotRef.current[0], rotRef.current[1] - step], undefined, 220);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      userSpunRef.current = true;
      animateTo([rotRef.current[0], rotRef.current[1] + step], undefined, 220);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      animateTo(rotRef.current, clamp(zoomRef.current * 1.4, MIN_ZOOM, MAX_ZOOM), 260);
    } else if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      animateTo(rotRef.current, clamp(zoomRef.current / 1.4, MIN_ZOOM, MAX_ZOOM), 260);
    } else if (e.key === "0") {
      e.preventDefault();
      animateTo(defaultRotationForPins(placedPins), 1, 460);
    }
  }

  const handleZoomIn = () =>
    animateTo(rotRef.current, clamp(zoomRef.current * 1.45, MIN_ZOOM, MAX_ZOOM), 320);

  const handleZoomOut = () =>
    animateTo(rotRef.current, clamp(zoomRef.current / 1.45, MIN_ZOOM, MAX_ZOOM), 320);

  const handleResetGlobe = () => {
    userSpunRef.current = false;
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

      <div className={styles.spriteLayer}>
        {shownPins.map((pin) => {
          const isSelected = pin.id === activePinId;
          const isDimmed = Boolean(activePinId && !isSelected);
          const placeStr = formatHonestPlace(pin.place, lang);
          const timeStr = pin.time?.originalText?.trim() || "";
          const label = timeStr ? `${placeStr} · ${timeStr}` : placeStr;

          return (
            <button
              key={pin.id}
              type="button"
              ref={(node) => {
                if (node) pinNodeMapRef.current.set(pin.id, node);
                else pinNodeMapRef.current.delete(pin.id);
              }}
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
              onPointerDown={handleSpritePointerDown}
              onPointerMove={handleSpritePointerMove}
              onPointerUp={handleSpritePointerUp}
              onPointerCancel={handleSpritePointerUp}
              onClick={() => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  return;
                }
                onSelectPin(pin);
              }}
            >
              <span className={styles.spriteInner}>
                <img
                  src={pin.spriteUrl}
                  alt=""
                  className={styles.spriteImg}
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

        {clusters.map((cluster) => (
          <button
            key={cluster.key}
            type="button"
            ref={(node) => {
              if (node) clusterNodeMapRef.current.set(cluster.key, node);
              else clusterNodeMapRef.current.delete(cluster.key);
            }}
            className={styles.clusterBadge}
            style={{ opacity: 0, visibility: "hidden", pointerEvents: "none" }}
            tabIndex={-1}
            aria-hidden="true"
            aria-label={copy.moreHere.replace("{count}", String(cluster.overflowCount))}
            onPointerDown={handleSpritePointerDown}
            onPointerMove={handleSpritePointerMove}
            onPointerUp={handleSpritePointerUp}
            onPointerCancel={handleSpritePointerUp}
            onClick={() => {
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                return;
              }
              animateTo(
                [wrapLon(-cluster.lng), clamp(-cluster.lat, -MAX_PHI, MAX_PHI)],
                clamp(Math.max(zoomRef.current * 1.9, 3.0), MIN_ZOOM, MAX_ZOOM),
                560,
              );
            }}
          >
            <span className={styles.clusterPill}>+{cluster.overflowCount}</span>
          </button>
        ))}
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
