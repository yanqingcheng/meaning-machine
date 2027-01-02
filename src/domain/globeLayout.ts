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

export type LandFitPinInput = ProjectedPinInput & {
  publicGroupId: string;
  lat: number;
  lng: number;
};

export type LandFitSlot = {
  x: number;
  y: number;
  offCountry: boolean;
  needsTether: boolean;
};

export type LandFitSpot = {
  key: string;
  ax: number;
  ay: number;
  lat: number;
  lng: number;
  countryCode: string | null;
  pool: LandFitPinInput[];
  capacity: number;
  slots: LandFitSlot[];
  overflowCount: number;
};

export type LandFitLayoutOptions = LayoutOptions & {
  maxPinsPerSpot?: number;
  activePinId?: string | null;
};

export type RotationPinCandidate = {
  id: string;
  publicGroupId: string;
};

export type SpotSelectionInput = {
  key: string;
  capacity: number;
  pool: ReadonlyArray<RotationPinCandidate>;
};

export type Rng = () => number;

export type MaterializedSpotPlacements = {
  offsets: Map<string, PinOffset>;
  visiblePinIds: Set<string>;
  clusters: ClusterBadge[];
  slotAssignments: Map<string, Map<string, number>>;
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
 * Strict land-fit check for placing additional pins at a spot:
 * - When the country has a polygon in countries-110m.json, the slot MUST lie
 *   inside its own country polygon ("own-country").
 * - When the territory has no country polygon (or countryCode is null), the
 *   slot MUST lie on land ("land" or "own-country"), never in the ocean.
 */
export function isStrictLandFit(
  hit: LandHit,
  countryCode: string | null,
  hasCountryPolygon?: (countryCode: string) => boolean,
): boolean {
  const hasOwnPolygon = countryCode
    ? hasCountryPolygon
      ? hasCountryPolygon(countryCode)
      : true
    : false;
  return hasOwnPolygon ? hit === "own-country" : hit === "land" || hit === "own-country";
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
 * Bucket 3 (>= 2.8x): all pins that fit cleanly on land are shown individually.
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

function findStrictLandRingPosition(
  ax: number,
  ay: number,
  countryCode: string | null,
  placed: ReadonlyArray<{ x: number; y: number }>,
  minSep: number,
  cx: number,
  cy: number,
  maxRimR: number,
  classifyLand: LandClassifier,
  hasCountryPolygon: ((countryCode: string) => boolean) | undefined,
  maxRing: number,
): { x: number; y: number } | null {
  let best: { x: number; y: number; score: number } | null = null;

  for (let ring = 1; ring <= maxRing; ring++) {
    const d = minSep * (1.02 + (ring - 1) * 0.88);
    const phase = ring % 2 === 0 ? Math.PI / RING_SAMPLES : 0;

    for (let k = 0; k < RING_SAMPLES; k++) {
      const angle = -Math.PI / 2 + (k * 2 * Math.PI) / RING_SAMPLES + phase;
      const candX = ax + d * Math.cos(angle);
      const candY = ay + d * Math.sin(angle);

      if (!insideRim(candX, candY, cx, cy, maxRimR)) continue;
      if (collidesAny(candX, candY, placed, minSep)) continue;

      const endHit = classifyLand(candX, candY, countryCode);
      if (!isStrictLandFit(endHit, countryCode, hasCountryPolygon)) continue;

      const midHit = classifyLand(ax + (candX - ax) * 0.5, ay + (candY - ay) * 0.5, countryCode);
      const score = scoreRingCandidate(ring, endHit, midHit, angle);

      if (!best || score > best.score) {
        best = { x: candX, y: candY, score };
      }
    }

    // Prefer tighter rings whenever a valid own-country/land slot exists on this ring
    if (best) return { x: best.x, y: best.y };
  }

  return null;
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
  strictLand?: { hasCountryPolygon?: (countryCode: string) => boolean },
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

    const hit1 = classifyLand(p1.x, p1.y, pinA.countryCode);
    const hit2 = classifyLand(p2.x, p2.y, pinB.countryCode);

    if (strictLand) {
      if (
        !isStrictLandFit(hit1, pinA.countryCode, strictLand.hasCountryPolygon) ||
        !isStrictLandFit(hit2, pinB.countryCode, strictLand.hasCountryPolygon)
      ) {
        continue;
      }
    }

    const s1 = landTierScore(hit1);
    const s2 = landTierScore(hit2);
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

function makeSpotKey(pool: ReadonlyArray<{ id: string }>): string {
  const ids = pool.map((p) => p.id).sort();
  return `spot:${ids.join("|")}`;
}

/**
 * Computes strict land-fit capacity and clean non-colliding slots for every
 * front-hemisphere spot at the current zoom and projection:
 * - Pin #1 at an unblocked spot ALWAYS sits cleanly on its true anchor (ax, ay).
 * - Additional pins (#2, #3, ...) are ONLY placed visibly if non-colliding slots
 *   fit cleanly inside their own country polygon (when drawn in countries-110m)
 *   or on land within a tight radius (for territories without a polygon).
 * - Any pin that cannot fit cleanly on land at this zoom is folded into its
 *   spot's overflow pool (never pushed offshore into the ocean!).
 */
export function computeLandFitSpots(
  pins: ReadonlyArray<LandFitPinInput>,
  options: LandFitLayoutOptions,
): LandFitSpot[] {
  const {
    cx,
    cy,
    radius,
    zoom,
    rimMargin = 18,
    classifyLand,
    hasCountryPolygon,
    activePinId = null,
  } = options;

  const minSep = computeMinSep(radius, zoom);
  const maxRimR = Math.max(0, radius - rimMargin);
  const maxPinsPerSpot =
    options.maxPinsPerSpot ?? maxPinsPerSpotForBucket(zoomBucketFor(zoom));

  type AnchorGroup = {
    ax: number;
    ay: number;
    lat: number;
    lng: number;
    pins: LandFitPinInput[];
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
      groups.push({
        ax: pin.ax,
        ay: pin.ay,
        lat: pin.lat,
        lng: pin.lng,
        pins: [pin],
      });
    }
  }

  for (let g = 0; g < groups.length; g++) {
    groups[g].pins.sort((a, b) => a.id.localeCompare(b.id));
  }

  // Prioritize the group containing activePinId first so the user's selected pin
  // always claims its anchor; sort remaining groups deterministically by id.
  groups.sort((a, b) => {
    const aActive = activePinId !== null && a.pins.some((p) => p.id === activePinId) ? 0 : 1;
    const bActive = activePinId !== null && b.pins.some((p) => p.id === activePinId) ? 0 : 1;
    if (aActive !== bActive) return aActive - bActive;
    return a.pins[0].id.localeCompare(b.pins[0].id);
  });

  const makeSlot = (x: number, y: number, ax: number, ay: number): LandFitSlot => ({
    x,
    y,
    offCountry: false,
    needsTether: shouldDrawLeaderLine(x - ax, y - ay, false, minSep),
  });

  const spots: LandFitSpot[] = [];
  const placedScreen: Array<{ x: number; y: number; spotIndex: number }> = [];

  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    const primaryPin = group.pins[0];
    const countryCode = primaryPin.countryCode;
    const hasOwnPolygon = Boolean(
      countryCode && (hasCountryPolygon ? hasCountryPolygon(countryCode) : true),
    );
    const maxRing = hasOwnPolygon ? (zoom >= 2.8 ? 3 : 2) : 1;
    const targetMax = Math.max(1, Math.min(group.pins.length, maxPinsPerSpot));

    if (!collidesAny(group.ax, group.ay, placedScreen, minSep)) {
      let chosenSlots: LandFitSlot[] = [];

      if (targetMax === 1) {
        chosenSlots = [makeSlot(group.ax, group.ay, group.ax, group.ay)];
      } else if (targetMax === 2) {
        const pair = findBestSymmetricPair(
          group.pins[0],
          group.pins[1],
          placedScreen,
          minSep,
          cx,
          cy,
          maxRimR,
          classifyLand,
          { hasCountryPolygon },
        );
        if (pair) {
          chosenSlots = [
            makeSlot(pair[0].x, pair[0].y, group.ax, group.ay),
            makeSlot(pair[1].x, pair[1].y, group.ax, group.ay),
          ];
        } else {
          // Coastal fallback: anchor pin #1 cleanly, add pin #2 only if a tight land slot fits
          chosenSlots = [makeSlot(group.ax, group.ay, group.ax, group.ay)];
          const second = findStrictLandRingPosition(
            group.ax,
            group.ay,
            countryCode,
            [...placedScreen, { x: group.ax, y: group.ay }],
            minSep,
            cx,
            cy,
            maxRimR,
            classifyLand,
            hasCountryPolygon,
            maxRing,
          );
          if (second) {
            chosenSlots.push(makeSlot(second.x, second.y, group.ax, group.ay));
          }
        }
      } else {
        // targetMax >= 3: anchor + tight strict-land ring slots
        const ringSlots: LandFitSlot[] = [makeSlot(group.ax, group.ay, group.ax, group.ay)];
        const tempPlaced: Array<{ x: number; y: number }> = [
          ...placedScreen,
          { x: group.ax, y: group.ay },
        ];
        while (ringSlots.length < targetMax) {
          const nextPos = findStrictLandRingPosition(
            group.ax,
            group.ay,
            countryCode,
            tempPlaced,
            minSep,
            cx,
            cy,
            maxRimR,
            classifyLand,
            hasCountryPolygon,
            maxRing,
          );
          if (!nextPos) break;
          ringSlots.push(makeSlot(nextPos.x, nextPos.y, group.ax, group.ay));
          tempPlaced.push(nextPos);
        }

        if (ringSlots.length >= 3) {
          chosenSlots = ringSlots;
        } else {
          // If 3 pins didn't fit via anchor + rings, check whether a clean symmetric pair
          // fits inside the country (e.g. 3 UK pins at 2.6x zoom -> capacity 2 symmetric pair + 1 overflow).
          const pair = findBestSymmetricPair(
            group.pins[0],
            group.pins[1],
            placedScreen,
            minSep,
            cx,
            cy,
            maxRimR,
            classifyLand,
            { hasCountryPolygon },
          );
          if (pair) {
            chosenSlots = [
              makeSlot(pair[0].x, pair[0].y, group.ax, group.ay),
              makeSlot(pair[1].x, pair[1].y, group.ax, group.ay),
            ];
          } else {
            chosenSlots = ringSlots;
          }
        }
      }

      const spotIndex = spots.length;
      spots.push({
        key: makeSpotKey(group.pins),
        ax: group.ax,
        ay: group.ay,
        lat: group.lat,
        lng: group.lng,
        countryCode,
        pool: [...group.pins],
        capacity: chosenSlots.length,
        slots: chosenSlots,
        overflowCount: Math.max(0, group.pins.length - chosenSlots.length),
      });
      for (let s = 0; s < chosenSlots.length; s++) {
        placedScreen.push({ x: chosenSlots[s].x, y: chosenSlots[s].y, spotIndex });
      }
      continue;
    }

    // Anchor collides with an already-placed neighbor: try strict-land ring slots inside own country/land
    const ownSlots: LandFitSlot[] = [];
    const tempPlaced: Array<{ x: number; y: number }> = [...placedScreen];
    while (ownSlots.length < targetMax) {
      const nextPos = findStrictLandRingPosition(
        group.ax,
        group.ay,
        countryCode,
        tempPlaced,
        minSep,
        cx,
        cy,
        maxRimR,
        classifyLand,
        hasCountryPolygon,
        maxRing,
      );
      if (!nextPos) break;
      ownSlots.push(makeSlot(nextPos.x, nextPos.y, group.ax, group.ay));
      tempPlaced.push(nextPos);
    }

    if (ownSlots.length > 0) {
      const spotIndex = spots.length;
      spots.push({
        key: makeSpotKey(group.pins),
        ax: group.ax,
        ay: group.ay,
        lat: group.lat,
        lng: group.lng,
        countryCode,
        pool: [...group.pins],
        capacity: ownSlots.length,
        slots: ownSlots,
        overflowCount: Math.max(0, group.pins.length - ownSlots.length),
      });
      for (let s = 0; s < ownSlots.length; s++) {
        placedScreen.push({ x: ownSlots[s].x, y: ownSlots[s].y, spotIndex });
      }
      continue;
    }

    // Cannot fit anywhere on own country/land without colliding: fold into nearest blocking spot's pool
    let nearestSpotIndex = 0;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < placedScreen.length; i++) {
      const d = Math.hypot(placedScreen[i].x - group.ax, placedScreen[i].y - group.ay);
      if (d < nearestDist) {
        nearestDist = d;
        nearestSpotIndex = placedScreen[i].spotIndex;
      }
    }

    const host = spots[nearestSpotIndex];
    host.pool.push(...group.pins);
    host.pool.sort((a, b) => a.id.localeCompare(b.id));
    host.key = makeSpotKey(host.pool);
    host.overflowCount = Math.max(0, host.pool.length - host.capacity);
  }

  return spots;
}

function shuffleWithRng<T>(items: ReadonlyArray<T>, rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const raw = rng();
    const u = Number.isFinite(raw) ? clamp(raw, 0, 0.9999999999) : 0;
    const j = Math.floor(u * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Pure, RNG-injectable fair person-first selection for one spot:
 * - Always keeps activePinId visible if it belongs to the spot.
 * - Prioritizes distinct contributors (publicGroupId) before taking a second pin
 *   from the same contributor.
 * - On rotation ticks (when prevVisibleIds is supplied and pool.length > capacity),
 *   samples randomly without immediately repeating the exact previous selection.
 */
export function selectSpotVisibleIds(
  spot: SpotSelectionInput,
  prevVisibleIds: ReadonlyArray<string> | undefined,
  activePinId: string | null,
  rng: Rng = Math.random,
): string[] {
  const capacity = Math.max(1, Math.floor(spot.capacity));
  if (spot.pool.length <= capacity) {
    return spot.pool.map((p) => p.id);
  }

  const prevSet = new Set(prevVisibleIds ?? []);
  const picked: RotationPinCandidate[] = [];
  const usedGroups = new Set<string>();
  let activeId: string | null = null;

  if (activePinId) {
    const active = spot.pool.find((p) => p.id === activePinId);
    if (active) {
      picked.push(active);
      usedGroups.add(active.publicGroupId);
      activeId = active.id;
      if (picked.length >= capacity) {
        return picked.map((p) => p.id);
      }
    }
  }

  const byGroupRaw = new Map<string, RotationPinCandidate[]>();
  for (let i = 0; i < spot.pool.length; i++) {
    const pin = spot.pool[i];
    if (activeId !== null && pin.id === activeId) continue;
    const list = byGroupRaw.get(pin.publicGroupId);
    if (list) list.push(pin);
    else byGroupRaw.set(pin.publicGroupId, [pin]);
  }

  // Within each contributor, order unshown-last-tick pins ahead of previously shown pins
  const queues = new Map<string, RotationPinCandidate[]>();
  const freshGroups: string[] = [];
  const partiallyFreshGroups: string[] = [];
  const repeatOnlyGroups: string[] = [];

  for (const [groupId, list] of byGroupRaw) {
    const notPrev: RotationPinCandidate[] = [];
    const inPrev: RotationPinCandidate[] = [];
    for (let i = 0; i < list.length; i++) {
      if (prevSet.has(list[i].id)) inPrev.push(list[i]);
      else notPrev.push(list[i]);
    }
    queues.set(groupId, [...shuffleWithRng(notPrev, rng), ...shuffleWithRng(inPrev, rng)]);

    if (usedGroups.has(groupId)) continue;
    if (inPrev.length === 0) {
      freshGroups.push(groupId);
    } else if (notPrev.length > 0) {
      partiallyFreshGroups.push(groupId);
    } else {
      repeatOnlyGroups.push(groupId);
    }
  }

  // Pass 1 (person-first): pick at most 1 pin per distinct contributor not yet represented,
  // preferring fresh contributors -> contributors with an unshown pin -> remaining contributors.
  const orderedNewGroups = [
    ...shuffleWithRng(freshGroups, rng),
    ...shuffleWithRng(partiallyFreshGroups, rng),
    ...shuffleWithRng(repeatOnlyGroups, rng),
  ];

  for (let i = 0; i < orderedNewGroups.length && picked.length < capacity; i++) {
    const q = queues.get(orderedNewGroups[i]);
    if (q && q.length > 0) {
      picked.push(q.shift()!);
      usedGroups.add(orderedNewGroups[i]);
    }
  }

  // Pass 2: if fewer distinct contributors exist than capacity, fill remaining slots
  // round-robin across contributors, always preferring unshown-last-tick pins first.
  if (picked.length < capacity) {
    const remainingGroups = shuffleWithRng(
      Array.from(queues.entries())
        .filter(([, q]) => q.length > 0)
        .map(([g]) => g),
      rng,
    );

    // Sub-pass 2a: unshown-last-tick pins first
    let progressed = true;
    while (picked.length < capacity && progressed) {
      progressed = false;
      for (let i = 0; i < remainingGroups.length && picked.length < capacity; i++) {
        const q = queues.get(remainingGroups[i]);
        if (q && q.length > 0 && !prevSet.has(q[0].id)) {
          picked.push(q.shift()!);
          progressed = true;
        }
      }
    }

    // Sub-pass 2b: any remaining pins
    progressed = true;
    while (picked.length < capacity && progressed) {
      progressed = false;
      for (let i = 0; i < remainingGroups.length && picked.length < capacity; i++) {
        const q = queues.get(remainingGroups[i]);
        if (q && q.length > 0) {
          picked.push(q.shift()!);
          progressed = true;
        }
      }
    }
  }

  return picked.map((p) => p.id);
}

/**
 * Reconciles spot visible selections after a pan/zoom/resize/data settle without
 * jarring random swaps:
 * - Non-overflowing spots always show all pins.
 * - Overflowing spots keep their existing selection if it is still valid for the
 *   current pool, capacity, and activePinId.
 * - If capacity changed or activePinId moved to a hidden pin, preserves currently
 *   visible pins where possible and fills any newly opened slots fairly.
 */
export function reconcileSpotSelections(
  spots: ReadonlyArray<SpotSelectionInput>,
  currentSelections: ReadonlyMap<string, ReadonlyArray<string>>,
  activePinId: string | null,
  rng: Rng = Math.random,
): Map<string, string[]> {
  const next = new Map<string, string[]>();

  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i];
    const capacity = Math.max(1, Math.floor(spot.capacity));
    if (spot.pool.length <= capacity) {
      next.set(
        spot.key,
        spot.pool.map((p) => p.id),
      );
      continue;
    }

    const poolById = new Map<string, RotationPinCandidate>();
    for (let j = 0; j < spot.pool.length; j++) {
      poolById.set(spot.pool[j].id, spot.pool[j]);
    }
    const activeInSpot = activePinId !== null && poolById.has(activePinId);

    const existing = currentSelections.get(spot.key);
    if (existing && existing.length === capacity) {
      const validExisting = existing.filter((id) => poolById.has(id));
      const uniqueValid = new Set(validExisting);
      const honorsActive = !activeInSpot || uniqueValid.has(activePinId!);
      if (uniqueValid.size === capacity && honorsActive) {
        next.set(spot.key, [...validExisting]);
        continue;
      }
    }

    // Preserve currently shown pins when capacity grew/shrank or spot changed slightly
    const retained: RotationPinCandidate[] = [];
    const retainedIds = new Set<string>();
    const retainedGroups = new Set<string>();

    if (activeInSpot) {
      const activePin = poolById.get(activePinId!)!;
      retained.push(activePin);
      retainedIds.add(activePin.id);
      retainedGroups.add(activePin.publicGroupId);
    }

    if (existing && retained.length < capacity) {
      for (let j = 0; j < existing.length && retained.length < capacity; j++) {
        const pin = poolById.get(existing[j]);
        if (!pin || retainedIds.has(pin.id)) continue;
        // Keep person-first representation when shrinking or growing capacity
        if (retainedGroups.has(pin.publicGroupId)) continue;
        retained.push(pin);
        retainedIds.add(pin.id);
        retainedGroups.add(pin.publicGroupId);
      }
    }

    if (retained.length === capacity) {
      next.set(
        spot.key,
        retained.map((p) => p.id),
      );
      continue;
    }

    if (retained.length > 0 && retained.length < capacity) {
      // Fill remaining slots from the rest of the pool, keeping person-first fairness
      // across already-retained contributors before taking a second pin from a retained contributor.
      const remainingPool = spot.pool.filter((p) => !retainedIds.has(p.id));
      const newGroupPool = remainingPool.filter((p) => !retainedGroups.has(p.publicGroupId));
      const need = capacity - retained.length;

      let added: string[] = [];
      if (newGroupPool.length > 0) {
        const fromNewGroups = selectSpotVisibleIds(
          { key: spot.key, capacity: Math.min(need, newGroupPool.length), pool: newGroupPool },
          existing,
          null,
          rng,
        );
        added.push(...fromNewGroups);
      }
      if (added.length < need) {
        const addedSet = new Set(added);
        const fallbackPool = remainingPool.filter((p) => !addedSet.has(p.id));
        const extra = selectSpotVisibleIds(
          { key: spot.key, capacity: need - added.length, pool: fallbackPool },
          existing,
          null,
          rng,
        );
        added = [...added, ...extra];
      }
      next.set(spot.key, [...retained.map((p) => p.id), ...added]);
      continue;
    }

    next.set(spot.key, selectSpotVisibleIds(spot, existing, activePinId, rng));
  }

  return next;
}

/**
 * Advances one calm rotation tick across all spots:
 * - Spots with no overflow (pool.length <= capacity) stay completely stable.
 * - Overflowing spots (pool.length > capacity) pick a sensible random next
 *   selection without immediately repeating the exact same visible pin(s).
 */
export function advanceSpotSelections(
  spots: ReadonlyArray<SpotSelectionInput>,
  currentSelections: ReadonlyMap<string, ReadonlyArray<string>>,
  activePinId: string | null,
  rng: Rng = Math.random,
): Map<string, string[]> {
  const next = new Map<string, string[]>();

  for (let i = 0; i < spots.length; i++) {
    const spot = spots[i];
    const capacity = Math.max(1, Math.floor(spot.capacity));
    if (spot.pool.length <= capacity) {
      next.set(
        spot.key,
        spot.pool.map((p) => p.id),
      );
      continue;
    }
    const prev = currentSelections.get(spot.key);
    next.set(spot.key, selectSpotVisibleIds(spot, prev, activePinId, rng));
  }

  return next;
}

/**
 * Converts LandFitSpots + per-spot visible pin selections into concrete screen
 * offsets, visible pin IDs, and +N cluster badges. Preserves slot indices for
 * pins that stay visible across a rotation tick so staying charms never jump.
 */
export function materializeSpotPlacements(
  spots: ReadonlyArray<LandFitSpot>,
  selections: ReadonlyMap<string, ReadonlyArray<string>>,
  prevSlotAssignments?: ReadonlyMap<string, ReadonlyMap<string, number>>,
): MaterializedSpotPlacements {
  const offsets = new Map<string, PinOffset>();
  const visiblePinIds = new Set<string>();
  const clusters: ClusterBadge[] = [];
  const slotAssignments = new Map<string, Map<string, number>>();

  for (let s = 0; s < spots.length; s++) {
    const spot = spots[s];
    const poolById = new Map<string, LandFitPinInput>();
    for (let i = 0; i < spot.pool.length; i++) {
      poolById.set(spot.pool[i].id, spot.pool[i]);
    }

    const rawSelected = selections.get(spot.key) ?? [];
    const selectedPins: LandFitPinInput[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < rawSelected.length && selectedPins.length < spot.capacity; i++) {
      const pin = poolById.get(rawSelected[i]);
      if (pin && !seen.has(pin.id)) {
        seen.add(pin.id);
        selectedPins.push(pin);
      }
    }
    for (let i = 0; i < spot.pool.length && selectedPins.length < spot.capacity; i++) {
      const pin = spot.pool[i];
      if (!seen.has(pin.id)) {
        seen.add(pin.id);
        selectedPins.push(pin);
      }
    }

    const spotSlotMap = new Map<string, number>();

    if (spot.pool.length <= spot.capacity || !prevSlotAssignments?.has(spot.key)) {
      const ordered = [...selectedPins].sort((a, b) => a.id.localeCompare(b.id));
      for (let i = 0; i < ordered.length && i < spot.slots.length; i++) {
        spotSlotMap.set(ordered[i].id, i);
      }
    } else {
      const prevMap = prevSlotAssignments.get(spot.key)!;
      const usedSlots = new Set<number>();
      const newlyEntered: LandFitPinInput[] = [];

      for (let i = 0; i < selectedPins.length; i++) {
        const pin = selectedPins[i];
        const prevIdx = prevMap.get(pin.id);
        if (prevIdx !== undefined && prevIdx >= 0 && prevIdx < spot.slots.length && !usedSlots.has(prevIdx)) {
          spotSlotMap.set(pin.id, prevIdx);
          usedSlots.add(prevIdx);
        } else {
          newlyEntered.push(pin);
        }
      }

      newlyEntered.sort((a, b) => a.id.localeCompare(b.id));
      let nextFree = 0;
      for (let i = 0; i < newlyEntered.length; i++) {
        while (usedSlots.has(nextFree) && nextFree < spot.slots.length) nextFree++;
        if (nextFree < spot.slots.length) {
          spotSlotMap.set(newlyEntered[i].id, nextFree);
          usedSlots.add(nextFree);
          nextFree++;
        }
      }
    }

    slotAssignments.set(spot.key, spotSlotMap);

    for (const [pinId, slotIdx] of spotSlotMap) {
      const pin = poolById.get(pinId)!;
      const slot = spot.slots[slotIdx];
      visiblePinIds.add(pinId);

      // Single-pin spot sits cleanly on the visible pin's own geographic anchor
      // (both for co-located pins and when a neighboring country's pin folded into this spot).
      if (
        spot.capacity === 1 &&
        (Math.hypot(pin.ax - spot.ax, pin.ay - spot.ay) <= COLOCATED_EPS_PX ||
          pin.countryCode !== spot.countryCode)
      ) {
        offsets.set(pinId, {
          dx: 0,
          dy: 0,
          offCountry: false,
          needsTether: false,
        });
      } else {
        offsets.set(pinId, {
          dx: slot.x - pin.ax,
          dy: slot.y - pin.ay,
          offCountry: slot.offCountry,
          needsTether: slot.needsTether,
        });
      }
    }

    if (spot.overflowCount > 0) {
      clusters.push({
        key: spot.key,
        lat: spot.lat,
        lng: spot.lng,
        overflowCount: spot.overflowCount,
      });
    }
  }

  return { offsets, visiblePinIds, clusters, slotAssignments };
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
      offCountry = !isStrictLandFit(hit, pin.countryCode, hasCountryPolygon);
    }
    return {
      dx,
      dy,
      offCountry,
      needsTether: shouldDrawLeaderLine(dx, dy, offCountry, minSep),
    };
  };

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
    }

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
