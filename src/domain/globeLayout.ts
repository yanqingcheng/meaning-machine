export const COLOCATED_EPS_PX = 4;
export const LEADER_LINE_MIN_PX = 18;
export const CLUSTER_BADGE_MIN_SEP_PX = 32;
export const CLUSTER_BADGE_SIBLING_MIN_SEP_PX = 36;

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
  minSep?: number;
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

function normalizeCountryCode(code: string | null | undefined): string | null {
  const trimmed = code?.trim().toUpperCase();
  return trimmed ? trimmed : null;
}

/**
 * Scales settled screen-space pin offsets during zoom transitions so charms
 * contract smoothly inward toward their geographic anchor when zooming out
 * instead of floating offshore past shrinking coastlines mid-animation.
 * Returns 1 when `zoom >= offsetZoom` (or `offsetZoom <= 0`).
 */
export function computeZoomOffsetScale(zoom: number, offsetZoom: number): number {
  if (!Number.isFinite(zoom) || !Number.isFinite(offsetZoom) || offsetZoom <= 0) {
    return 1;
  }
  if (zoom >= offsetZoom) return 1;
  const ratio = clamp(zoom / offsetZoom, 0, 1);
  return Math.pow(ratio, 1.8);
}

export function scalePinOffsetForZoom(
  dx: number,
  dy: number,
  zoom: number,
  offsetZoom: number,
): { dx: number; dy: number } {
  const scale = computeZoomOffsetScale(zoom, offsetZoom);
  return { dx: dx * scale, dy: dy * scale };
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
  if (ring <= 1) {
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

const BLOCKED_ANCHOR_SUBRING_MULTS = [0.25, 0.45, 0.65, 0.85] as const;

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
  includeSubRings = false,
): { x: number; y: number } | null {
  const searchRadius = (d: number, ringTier: number, phase: number): { x: number; y: number } | null => {
    let best: { x: number; y: number; score: number } | null = null;
    for (let k = 0; k < RING_SAMPLES; k++) {
      const angle = -Math.PI / 2 + (k * 2 * Math.PI) / RING_SAMPLES + phase;
      const candX = ax + d * Math.cos(angle);
      const candY = ay + d * Math.sin(angle);

      if (!insideRim(candX, candY, cx, cy, maxRimR)) continue;
      if (collidesAny(candX, candY, placed, minSep)) continue;

      const endHit = classifyLand(candX, candY, countryCode);
      if (!isStrictLandFit(endHit, countryCode, hasCountryPolygon)) continue;

      const midHit = classifyLand(ax + (candX - ax) * 0.5, ay + (candY - ay) * 0.5, countryCode);
      const score = scoreRingCandidate(ringTier, endHit, midHit, angle);

      if (!best || score > best.score) {
        best = { x: candX, y: candY, score };
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  };

  // When the anchor itself was blocked by a neighboring pin (not placed), check
  // tighter nudges inside own country first before jumping a full ring outward.
  if (includeSubRings) {
    for (let i = 0; i < BLOCKED_ANCHOR_SUBRING_MULTS.length; i++) {
      const phase = i % 2 === 1 ? Math.PI / RING_SAMPLES : 0;
      const hit = searchRadius(minSep * BLOCKED_ANCHOR_SUBRING_MULTS[i], 1, phase);
      if (hit) return hit;
    }
  }

  for (let ring = 1; ring <= maxRing; ring++) {
    const d = minSep * (1.02 + (ring - 1) * 0.88);
    const phase = ring % 2 === 0 ? Math.PI / RING_SAMPLES : 0;
    const hit = searchRadius(d, ring, phase);
    // Prefer tighter rings whenever a valid own-country/land slot exists on this ring
    if (hit) return hit;
  }

  return null;
}

function findBestSymmetricPair(
  pinA: ProjectedPinInput,
  pinB: ProjectedPinInput,
  countryCode: string | null,
  placed: ReadonlyArray<{ x: number; y: number }>,
  minSep: number,
  cx: number,
  cy: number,
  maxRimR: number,
  classifyLand: LandClassifier,
  hasCountryPolygon?: (countryCode: string) => boolean,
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

    const hit1 = classifyLand(p1.x, p1.y, countryCode);
    const hit2 = classifyLand(p2.x, p2.y, countryCode);

    if (
      !isStrictLandFit(hit1, countryCode, hasCountryPolygon) ||
      !isStrictLandFit(hit2, countryCode, hasCountryPolygon)
    ) {
      continue;
    }

    const s1 = landTierScore(hit1);
    const s2 = landTierScore(hit2);
    const q1 = landTierScore(
      classifyLand(mx + half * 0.75 * ux, my + half * 0.75 * uy, countryCode),
    );
    const q2 = landTierScore(
      classifyLand(mx - half * 0.75 * ux, my - half * 0.75 * uy, countryCode),
    );
    const m1 = landTierScore(
      classifyLand(mx + half * 0.45 * ux, my + half * 0.45 * uy, countryCode),
    );
    const m2 = landTierScore(
      classifyLand(mx - half * 0.45 * ux, my - half * 0.45 * uy, countryCode),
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
    countryCode: string | null;
    pins: LandFitPinInput[];
  };

  const groups: AnchorGroup[] = [];
  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    const pinCountry = normalizeCountryCode(pin.countryCode);
    let matched: AnchorGroup | null = null;
    for (let g = 0; g < groups.length; g++) {
      if (
        groups[g].countryCode === pinCountry &&
        Math.hypot(groups[g].ax - pin.ax, groups[g].ay - pin.ay) <= COLOCATED_EPS_PX
      ) {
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
        countryCode: pinCountry,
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
    const countryCode = group.countryCode;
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
          countryCode,
          placedScreen,
          minSep,
          cx,
          cy,
          maxRimR,
          classifyLand,
          hasCountryPolygon,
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
            countryCode,
            placedScreen,
            minSep,
            cx,
            cy,
            maxRimR,
            classifyLand,
            hasCountryPolygon,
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
        minSep,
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

    // Anchor collides with an already-placed neighbor: search inside own country/land
    // (trying tight sub-ring nudges first when searching for slot #1).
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
        ownSlots.length === 0,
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
        minSep,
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

    // Cannot fit anywhere on own country/land without colliding:
    // ONLY fold into an existing spot of the exact same normalized countryCode
    // (and for null countryCode, only within the same uncoded territory <= minSep).
    // NEVER merge different countries into one shared rotation pool.
    let nearestSameCountrySpotIndex = -1;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < spots.length; i++) {
      const candidate = spots[i];
      if (candidate.countryCode !== countryCode) continue;
      const anchorDist = Math.hypot(candidate.ax - group.ax, candidate.ay - group.ay);
      if (countryCode === null && anchorDist > minSep) continue;

      let bestCandDist = anchorDist;
      for (let s = 0; s < candidate.slots.length; s++) {
        const d = Math.hypot(candidate.slots[s].x - group.ax, candidate.slots[s].y - group.ay);
        if (d < bestCandDist) bestCandDist = d;
      }
      if (bestCandDist < nearestDist) {
        nearestDist = bestCandDist;
        nearestSameCountrySpotIndex = i;
      }
    }

    if (nearestSameCountrySpotIndex >= 0) {
      const host = spots[nearestSameCountrySpotIndex];
      host.pool.push(...group.pins);
      host.pool.sort((a, b) => a.id.localeCompare(b.id));
      host.key = makeSpotKey(host.pool);
      host.overflowCount = Math.max(0, host.pool.length - host.capacity);
      continue;
    }

    // No same-country host exists yet: collapse into this country's OWN
    // capacity-0 cluster spot anchored at its true location (never into a neighbor's pool).
    spots.push({
      key: makeSpotKey(group.pins),
      ax: group.ax,
      ay: group.ay,
      lat: group.lat,
      lng: group.lng,
      countryCode,
      minSep,
      pool: [...group.pins],
      capacity: 0,
      slots: [],
      overflowCount: group.pins.length,
    });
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
  const capacity = Math.max(0, Math.floor(spot.capacity));
  if (capacity === 0) {
    return [];
  }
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
    const capacity = Math.max(0, Math.floor(spot.capacity));
    if (capacity === 0) {
      next.set(spot.key, []);
      continue;
    }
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
    const capacity = Math.max(0, Math.floor(spot.capacity));
    if (capacity === 0) {
      next.set(spot.key, []);
      continue;
    }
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

      const dx = slot.x - pin.ax;
      const dy = slot.y - pin.ay;
      const isColocatedWithSpot =
        Math.hypot(pin.ax - spot.ax, pin.ay - spot.ay) <= COLOCATED_EPS_PX;
      const needsTether = isColocatedWithSpot
        ? slot.needsTether
        : shouldDrawLeaderLine(dx, dy, slot.offCountry, spot.minSep);

      offsets.set(pinId, {
        dx,
        dy,
        offCountry: slot.offCountry,
        needsTether,
      });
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

export type ClusterBadgePlacementBounds = {
  cx: number;
  cy: number;
  maxRimR: number;
  width: number;
  height: number;
  viewportMargin?: number;
};

const BADGE_OFFSET_RINGS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = (() => {
  const deg = (d: number) => (d * Math.PI) / 180;
  const ringFromAngles = (
    r: number,
    anglesDeg: ReadonlyArray<number>,
  ): Array<readonly [number, number]> =>
    anglesDeg.map((a) => [Math.cos(deg(a)) * r, Math.sin(deg(a)) * r] as const);
  const evenRing = (
    r: number,
    count: number,
    startDeg: number,
  ): Array<readonly [number, number]> => {
    const pts: Array<readonly [number, number]> = [];
    for (let i = 0; i < count; i++) {
      const a = deg(startDeg + (i * 360) / count);
      pts.push([Math.cos(a) * r, Math.sin(a) * r] as const);
    }
    return pts;
  };
  return [
    [[0, 0] as const],
    ringFromAngles(32.2, [-39, 0, -141, 39, 180, 141, -90, 90, -65, 65, -115, 115]),
    evenRing(44, 16, -39),
    evenRing(58, 16, -28),
    evenRing(74, 20, -39),
    evenRing(90, 20, -28),
  ];
})();

/**
 * Finds the closest offset around a cluster anchor (ax, ay) inside the globe rim
 * that maintains >= minSep clearance from placed sprites (default 32px) and
 * >= max(minSep, 36px) separation from previously placed cluster badges.
 * Falls back to the highest-clearance in-rim candidate when no offset can
 * satisfy full separation.
 */
export function findClusterBadgePosition(
  ax: number,
  ay: number,
  placedSprites: ReadonlyArray<{ x: number; y: number }>,
  placedBadges: ReadonlyArray<{ x: number; y: number }>,
  bounds: ClusterBadgePlacementBounds,
  minSep = CLUSTER_BADGE_MIN_SEP_PX,
): { x: number; y: number } {
  const { cx, cy, maxRimR, width, height, viewportMargin = 22 } = bounds;
  const badgeMinSep = Math.max(minSep, CLUSTER_BADGE_SIBLING_MIN_SEP_PX);
  let fallbackX = ax;
  let fallbackY = ay;
  let fallbackClearance = -1;

  for (let r = 0; r < BADGE_OFFSET_RINGS.length; r++) {
    const ring = BADGE_OFFSET_RINGS[r];
    let bestInsetX = 0;
    let bestInsetY = 0;
    let bestInsetClearance = -1;
    let bestViewX = 0;
    let bestViewY = 0;
    let bestViewClearance = -1;

    for (let c = 0; c < ring.length; c++) {
      const candX = ax + ring[c][0];
      const candY = ay + ring[c][1];

      if (Math.hypot(candX - cx, candY - cy) > maxRimR) continue;
      if (candX < 0 || candX > width || candY < 0 || candY > height) continue;

      let minSpriteDist = Number.POSITIVE_INFINITY;
      for (let s = 0; s < placedSprites.length; s++) {
        const d = Math.hypot(placedSprites[s].x - candX, placedSprites[s].y - candY);
        if (d < minSpriteDist) minSpriteDist = d;
      }
      let minBadgeDist = Number.POSITIVE_INFINITY;
      for (let b = 0; b < placedBadges.length; b++) {
        const d = Math.hypot(placedBadges[b].x - candX, placedBadges[b].y - candY);
        if (d < minBadgeDist) minBadgeDist = d;
      }
      const minDist = Math.min(minSpriteDist, minBadgeDist);

      if (fallbackClearance < 0 || minDist > fallbackClearance + 1e-6) {
        fallbackClearance = minDist;
        fallbackX = candX;
        fallbackY = candY;
      }

      if (minSpriteDist < minSep || minBadgeDist < badgeMinSep) continue;

      const inInset =
        candX >= viewportMargin &&
        candX <= width - viewportMargin &&
        candY >= viewportMargin &&
        candY <= height - viewportMargin;

      if (inInset) {
        if (bestInsetClearance < 0 || minDist > bestInsetClearance + 1e-6) {
          bestInsetClearance = minDist;
          bestInsetX = candX;
          bestInsetY = candY;
        }
      } else if (bestViewClearance < 0 || minDist > bestViewClearance + 1e-6) {
        bestViewClearance = minDist;
        bestViewX = candX;
        bestViewY = candY;
      }
    }

    if (bestInsetClearance >= 0) {
      return { x: bestInsetX, y: bestInsetY };
    }
    if (bestViewClearance >= 0) {
      return { x: bestViewX, y: bestViewY };
    }
  }

  return { x: fallbackX, y: fallbackY };
}

/**
 * Picks the next hidden pin ID in a cluster spot in deterministic round-robin order
 * when a user clicks a +N badge at max zoom, ensuring every overflow or capacity-0
 * pin remains reachable and cycles cleanly on repeated clicks.
 */
export function pickNextClusterPinId(
  poolIds: ReadonlyArray<string>,
  visibleIds: ReadonlySet<string>,
  activePinId: string | null,
  lastPickedId: string | null,
): string | null {
  const n = poolIds.length;
  if (n === 0) return null;

  const anchorId =
    lastPickedId && poolIds.includes(lastPickedId)
      ? lastPickedId
      : activePinId && poolIds.includes(activePinId)
        ? activePinId
        : null;
  const startIndex = anchorId !== null ? (poolIds.indexOf(anchorId) + 1) % n : 0;

  for (let offset = 0; offset < n; offset++) {
    const id = poolIds[(startIndex + offset) % n];
    if (!visibleIds.has(id) && id !== activePinId) return id;
  }
  for (let offset = 0; offset < n; offset++) {
    const id = poolIds[(startIndex + offset) % n];
    if (!visibleIds.has(id)) return id;
  }
  for (let offset = 0; offset < n; offset++) {
    const id = poolIds[(startIndex + offset) % n];
    if (id !== activePinId) return id;
  }
  return poolIds[startIndex];
}
