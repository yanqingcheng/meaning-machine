import type { PublicAtlasPin } from "./model";

export const COLOCATED_EPS_PX = 4;
export const LEADER_LINE_MIN_PX = 18;

export type LandHit = "own-country" | "land" | "ocean";

export type LandClassifier = (x: number, y: number, countryCode: string | null) => LandHit;

export type ProjectedPinInput = {
  id: string;
  ax: number;
  ay: number;
  countryCode: string | null;
};

export type PinOffset = {
  dx: number;
  dy: number;
  offCountry: boolean;
  needsTether: boolean;
};

export type LayoutOptions = {
  cx: number;
  cy: number;
  radius: number;
  zoom: number;
  rimMargin?: number;
  classifyLand: LandClassifier;
  hasCountryPolygon?: (countryCode: string) => boolean;
};

export type ClusterBadge = {
  key: string;
  lat: number;
  lng: number;
  overflowCount: number;
};

const RING_SAMPLES = 16;
const PAIR_AXIS_SAMPLES = 16;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function landTierScore(hit: LandHit): number {
  if (hit === "own-country") return 10;
  if (hit === "land") return 4;
  return 0;
}

/**
 * Radius-proportional minimum separation between sprite centres.
 * Scales tightly on phone-sized globes at 1x zoom (~28px) while opening up
 * naturally on desktop and zoomed-in views.
 */
export function computeMinSep(radius: number, zoom: number): number {
  return clamp(Math.min(radius * 0.18, 34) + (zoom - 1) * 3.5, 25, 46);
}

/**
 * Any pin displaced off its own country polygon (or off land when no country
 * polygon exists) by > 4px, or displaced beyond the leader-line threshold,
 * gets a delicate dashed tether and shared inked anchor dot.
 * When `minSep` is supplied, the in-country threshold scales gently with
 * `max(18, minSep * 0.65)` so zoomed-in symmetric pairs sitting inside their
 * own country remain untethered while ring-displaced pins (>= 1.02 * minSep)
 * always draw a tether.
 */
export function shouldDrawLeaderLine(
  dx: number,
  dy: number,
  offCountry = false,
  minSep?: number,
): boolean {
  const dist = Math.hypot(dx, dy);
  const threshold =
    minSep !== undefined ? Math.max(LEADER_LINE_MIN_PX, minSep * 0.65) : LEADER_LINE_MIN_PX;
  if (dist > threshold) return true;
  return offCountry && dist > COLOCATED_EPS_PX;
}

/**
 * Zoom bucket helper shared by spot clustering and the globe renderer.
 * Bucket 1 (< 1.8x): tight cap (3 per spot) so crowded small countries never ring the ocean.
 * Bucket 2 (1.8x..2.8x): moderate cap (6 per spot).
 * Bucket 3 (>= 2.8x): all pins shown individually.
 */
export function zoomBucketFor(zoom: number): 1 | 2 | 3 {
  if (zoom >= 2.8) return 3;
  if (zoom >= 1.8) return 2;
  return 1;
}

export function maxPinsPerSpotForBucket(zoomBucket: number): number {
  if (zoomBucket >= 3) return Number.POSITIVE_INFINITY;
  return zoomBucket === 1 ? 3 : 6;
}

/**
 * Person-first spot bucketing: caps crowded geographic spots at low zoom
 * (cycling through distinct contributors first and preserving the active pin),
 * folding extras into crisp +N zoom-in cluster badges.
 */
export function buildSpotLayout(
  pins: PublicAtlasPin[],
  zoomBucket: number,
  activePinId: string | null,
): { shownPins: PublicAtlasPin[]; clusters: ClusterBadge[] } {
  const maxPinsPerSpot = maxPinsPerSpotForBucket(zoomBucket);
  if (!Number.isFinite(maxPinsPerSpot) || pins.length <= maxPinsPerSpot) {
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
    if (list.length <= maxPinsPerSpot) {
      shownPins.push(...list);
      continue;
    }

    const picked: PublicAtlasPin[] = [];
    let activeId: string | null = null;
    let activeGroupId: string | null = null;

    if (activePinId) {
      const active = list.find((p) => p.id === activePinId);
      if (active) {
        picked.push(active);
        activeId = active.id;
        activeGroupId = active.publicGroupId;
      }
    }

    const byGroup = new Map<string, PublicAtlasPin[]>();
    for (const pin of list) {
      if (activeId !== null && pin.id === activeId) continue;
      const g = byGroup.get(pin.publicGroupId);
      if (g) g.push(pin);
      else byGroup.set(pin.publicGroupId, [pin]);
    }

    // Queue other contributors before the active pin's contributor so distinct
    // contributors still get first-round representation before a second entry
    // from the active contributor is added.
    const queues: PublicAtlasPin[][] = [];
    for (const [groupId, q] of byGroup) {
      if (groupId !== activeGroupId) queues.push(q);
    }
    if (activeGroupId !== null) {
      const activeGroupQueue = byGroup.get(activeGroupId);
      if (activeGroupQueue) queues.push(activeGroupQueue);
    }

    let round = 0;
    while (picked.length < maxPinsPerSpot) {
      let addedInRound = false;
      for (const q of queues) {
        if (round < q.length && picked.length < maxPinsPerSpot) {
          picked.push(q[round]);
          addedInRound = true;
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

function collidesAny(
  x: number,
  y: number,
  placed: ReadonlyArray<{ x: number; y: number }>,
  minSep: number,
): boolean {
  const limit = minSep - 0.5;
  for (let i = 0; i < placed.length; i++) {
    if (Math.hypot(placed[i].x - x, placed[i].y - y) < limit) {
      return true;
    }
  }
  return false;
}

function insideRim(x: number, y: number, cx: number, cy: number, maxRimR: number): boolean {
  return Math.hypot(x - cx, y - cy) <= maxRimR;
}

function scoreRingCandidate(
  ring: number,
  endHit: LandHit,
  midHit: LandHit,
  angle: number,
): number {
  let base: number;
  if (ring === 1) {
    base = endHit === "own-country" ? 300 : endHit === "land" ? 120 : 80;
  } else if (ring === 2) {
    // Own-country inland on ring 2 beats ocean/foreign-land on ring 1,
    // while foreign land on ring 2 never pulls a small-island pin onto a distant neighbor.
    base = endHit === "own-country" ? 240 : endHit === "land" ? 60 : 20;
  } else {
    const ringPenalty = (ring - 2) * 35;
    base =
      (endHit === "own-country" ? 150 : endHit === "land" ? 30 : 0) - ringPenalty;
  }

  const midBonus = midHit === "own-country" ? 25 : midHit === "land" ? 10 : 0;
  // Deterministic gentle preference toward top/side clarity on exact ties
  const tieBreak = 0.05 * Math.cos(angle) + 0.02 * Math.sin(angle);
  return base + midBonus + tieBreak;
}

function findBestRingPosition(
  ax: number,
  ay: number,
  countryCode: string | null,
  placed: ReadonlyArray<{ x: number; y: number }>,
  minSep: number,
  cx: number,
  cy: number,
  maxRimR: number,
  classifyLand: LandClassifier,
): { x: number; y: number } {
  // Search rings 1..2 together first (ring 1 starts right at minSep * 1.02 so no steps are wasted inside minSep)
  const searchRingRange = (startRing: number, endRing: number): { x: number; y: number } | null => {
    let best: { x: number; y: number; score: number } | null = null;

    for (let ring = startRing; ring <= endRing; ring++) {
      const d = minSep * (1.02 + (ring - 1) * 0.88);
      const phase = ring % 2 === 0 ? Math.PI / RING_SAMPLES : 0;

      for (let k = 0; k < RING_SAMPLES; k++) {
        const angle = -Math.PI / 2 + (k * 2 * Math.PI) / RING_SAMPLES + phase;
        const candX = ax + d * Math.cos(angle);
        const candY = ay + d * Math.sin(angle);

        if (!insideRim(candX, candY, cx, cy, maxRimR)) continue;
        if (collidesAny(candX, candY, placed, minSep)) continue;

        const endHit = classifyLand(candX, candY, countryCode);
        const midHit = classifyLand(ax + (candX - ax) * 0.5, ay + (candY - ay) * 0.5, countryCode);
        const score = scoreRingCandidate(ring, endHit, midHit, angle);

        if (!best || score > best.score) {
          best = { x: candX, y: candY, score };
        }
      }
    }

    return best ? { x: best.x, y: best.y } : null;
  };

  const primary = searchRingRange(1, 2);
  if (primary) return primary;

  const extended = searchRingRange(3, 4);
  if (extended) return extended;

  // Rim-corner fallback: pick the ring-1 point inside the rim with largest clearance from placed pins
  const fallbackD = minSep * 1.02;
  let fallback = { x: ax, y: ay };
  let bestClearance = -1;
  for (let k = 0; k < RING_SAMPLES; k++) {
    const angle = -Math.PI / 2 + (k * 2 * Math.PI) / RING_SAMPLES;
    let candX = ax + fallbackD * Math.cos(angle);
    let candY = ay + fallbackD * Math.sin(angle);
    const distCenter = Math.hypot(candX - cx, candY - cy);
    if (distCenter > maxRimR && distCenter > 0.001) {
      const pull = maxRimR / distCenter;
      candX = cx + (candX - cx) * pull;
      candY = cy + (candY - cy) * pull;
    }
    let minClearance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < placed.length; i++) {
      const dist = Math.hypot(placed[i].x - candX, placed[i].y - candY);
      if (dist < minClearance) minClearance = dist;
    }
    if (minClearance > bestClearance) {
      bestClearance = minClearance;
      fallback = { x: candX, y: candY };
    }
  }
  return fallback;
}

function findBestSymmetricPair(
  pinA: ProjectedPinInput,
  pinB: ProjectedPinInput,
  placed: ReadonlyArray<{ x: number; y: number }>,
  minSep: number,
  cx: number,
  cy: number,
  maxRimR: number,
  classifyLand: LandClassifier,
): [{ x: number; y: number }, { x: number; y: number }] | null {
  const mx = (pinA.ax + pinB.ax) * 0.5;
  const my = (pinA.ay + pinB.ay) * 0.5;
  const half = minSep * 0.52;

  let best: {
    p1: { x: number; y: number };
    p2: { x: number; y: number };
    score: number;
  } | null = null;

  for (let k = 0; k < PAIR_AXIS_SAMPLES; k++) {
    const theta = -Math.PI / 2 + (k * Math.PI) / PAIR_AXIS_SAMPLES;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);

    const p1 = { x: mx + half * ux, y: my + half * uy };
    const p2 = { x: mx - half * ux, y: my - half * uy };

    if (!insideRim(p1.x, p1.y, cx, cy, maxRimR) || !insideRim(p2.x, p2.y, cx, cy, maxRimR)) {
      continue;
    }
    if (collidesAny(p1.x, p1.y, placed, minSep) || collidesAny(p2.x, p2.y, placed, minSep)) {
      continue;
    }

    const s1 = landTierScore(classifyLand(p1.x, p1.y, pinA.countryCode));
    const s2 = landTierScore(classifyLand(p2.x, p2.y, pinB.countryCode));
    const q1 = landTierScore(
      classifyLand(mx + half * 0.75 * ux, my + half * 0.75 * uy, pinA.countryCode),
    );
    const q2 = landTierScore(
      classifyLand(mx - half * 0.75 * ux, my - half * 0.75 * uy, pinB.countryCode),
    );
    const m1 = landTierScore(
      classifyLand(mx + half * 0.45 * ux, my + half * 0.45 * uy, pinA.countryCode),
    );
    const m2 = landTierScore(
      classifyLand(mx - half * 0.45 * ux, my - half * 0.45 * uy, pinB.countryCode),
    );

    // Weight endpoints heavily, plus 75% and 45% interior samples so narrow landmasses
    // (like Great Britain on a 375px phone) lock cleanly onto their true land spine.
    const tieBreak = 0.02 * Math.abs(ux);
    const score = 3 * (s1 + s2) + 2 * (q1 + q2) + 1 * (m1 + m2) + tieBreak;

    if (!best || score > best.score) {
      best = { p1, p2, score };
    }
  }

  if (!best) return null;

  // Assign pinA to the upper (or left-most on horizontal ties) slot deterministically
  const { p1, p2 } = best;
  const p1First = p1.y < p2.y - 0.5 || (Math.abs(p1.y - p2.y) <= 0.5 && p1.x <= p2.x);
  return p1First ? [p1, p2] : [p2, p1];
}

/**
 * Pure land-aware, symmetric collision layout for front-hemisphere globe pins.
 * - 2 co-located pins (within 4px) split symmetrically (+/- minSep * 0.52) along
 *   the best axis that stays over own-country > land.
 * - 3+ co-located pins anchor cleanly and fan onto 16-angle rings starting at
 *   minSep * 1.02, preferring own-country > land > nearest to anchor.
 */
export function computePinOffsets(
  pins: ReadonlyArray<ProjectedPinInput>,
  options: LayoutOptions,
): Map<string, PinOffset> {
  const { cx, cy, radius, zoom, rimMargin = 18, classifyLand, hasCountryPolygon } = options;
  const minSep = computeMinSep(radius, zoom);
  const maxRimR = Math.max(0, radius - rimMargin);

  const buildOffset = (pin: ProjectedPinInput, x: number, y: number): PinOffset => {
    const dx = x - pin.ax;
    const dy = y - pin.ay;
    let offCountry = false;
    if (Math.hypot(dx, dy) > COLOCATED_EPS_PX) {
      const hit = classifyLand(x, y, pin.countryCode);
      const hasOwnPolygon = pin.countryCode
        ? hasCountryPolygon
          ? hasCountryPolygon(pin.countryCode)
          : true
        : false;
      offCountry = hasOwnPolygon ? hit !== "own-country" : hit === "ocean";
    }
    return {
      dx,
      dy,
      offCountry,
      needsTether: shouldDrawLeaderLine(dx, dy, offCountry, minSep),
    };
  };

  // Cluster pins whose projected anchors are co-located within COLOCATED_EPS_PX
  type AnchorGroup = {
    ax: number;
    ay: number;
    pins: ProjectedPinInput[];
  };
  const groups: AnchorGroup[] = [];

  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    let matched: AnchorGroup | null = null;
    for (let g = 0; g < groups.length; g++) {
      if (Math.hypot(groups[g].ax - pin.ax, groups[g].ay - pin.ay) <= COLOCATED_EPS_PX) {
        matched = groups[g];
        break;
      }
    }
    if (matched) {
      matched.pins.push(pin);
    } else {
      groups.push({ ax: pin.ax, ay: pin.ay, pins: [pin] });
    }
  }

  const offsets = new Map<string, PinOffset>();
  const placedScreen: Array<{ x: number; y: number }> = [];

  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];

    if (group.pins.length === 1) {
      const pin = group.pins[0];
      if (!collidesAny(pin.ax, pin.ay, placedScreen, minSep)) {
        placedScreen.push({ x: pin.ax, y: pin.ay });
        offsets.set(pin.id, buildOffset(pin, pin.ax, pin.ay));
      } else {
        const pos = findBestRingPosition(
          pin.ax,
          pin.ay,
          pin.countryCode,
          placedScreen,
          minSep,
          cx,
          cy,
          maxRimR,
          classifyLand,
        );
        placedScreen.push(pos);
        offsets.set(pin.id, buildOffset(pin, pos.x, pos.y));
      }
      continue;
    }

    // Sort co-located members stably by id so selecting one never swaps their positions
    const stablePins = [...group.pins].sort((a, b) => a.id.localeCompare(b.id));

    if (stablePins.length === 2) {
      const [pinA, pinB] = stablePins;
      const pair = findBestSymmetricPair(
        pinA,
        pinB,
        placedScreen,
        minSep,
        cx,
        cy,
        maxRimR,
        classifyLand,
      );

      if (pair) {
        const [posA, posB] = pair;
        placedScreen.push(posA, posB);
        offsets.set(pinA.id, buildOffset(pinA, posA.x, posA.y));
        offsets.set(pinB.id, buildOffset(pinB, posB.x, posB.y));
        continue;
      }
      // Fall through to ring placement if rim/neighbors blocked every symmetric axis
    }

    // 3+ co-located pins (or rim-blocked 2-pin fallback)
    for (let i = 0; i < stablePins.length; i++) {
      const pin = stablePins[i];
      if (i === 0 && !collidesAny(pin.ax, pin.ay, placedScreen, minSep)) {
        placedScreen.push({ x: pin.ax, y: pin.ay });
        offsets.set(pin.id, buildOffset(pin, pin.ax, pin.ay));
      } else {
        const pos = findBestRingPosition(
          pin.ax,
          pin.ay,
          pin.countryCode,
          placedScreen,
          minSep,
          cx,
          cy,
          maxRimR,
          classifyLand,
        );
        placedScreen.push(pos);
        offsets.set(pin.id, buildOffset(pin, pos.x, pos.y));
      }
    }
  }

  return offsets;
}
