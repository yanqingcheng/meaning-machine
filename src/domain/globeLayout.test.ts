import { geoContains, geoOrthographic } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import world from "world-atlas/countries-110m.json";
import { alpha2FromIsoNumeric } from "./globe";
import {
  CLUSTER_BADGE_MIN_SEP_PX,
  advanceSpotSelections,
  computeLandFitSpots,
  computeMinSep,
  computeZoomOffsetScale,
  findClusterBadgePosition,
  isStrictLandFit,
  materializeSpotPlacements,
  maxPinsPerSpotForBucket,
  pickNextClusterPinId,
  reconcileSpotSelections,
  scalePinOffsetForZoom,
  selectSpotVisibleIds,
  shouldDrawLeaderLine,
  zoomBucketFor,
  type LandClassifier,
  type LandFitPinInput,
} from "./globeLayout";

const worldTopology = world as unknown as Topology<{
  countries: GeometryCollection<Record<string, unknown>>;
  land: GeometryCollection<Record<string, unknown>>;
}>;
const countryCollection = feature(worldTopology, worldTopology.objects.countries);
const landFeature = feature(worldTopology, worldTopology.objects.land);

const countryByAlpha2 = new Map<string, (typeof countryCollection.features)[number]>();
for (const feat of countryCollection.features) {
  const code = alpha2FromIsoNumeric(feat.id);
  if (code) countryByAlpha2.set(code, feat);
}

function makeWorldClassifier(
  projection: ReturnType<typeof geoOrthographic>,
): LandClassifier {
  return (x, y, countryCode) => {
    const lonLat = projection.invert?.([x, y]);
    if (!lonLat || !Number.isFinite(lonLat[0]) || !Number.isFinite(lonLat[1])) {
      return "ocean";
    }
    if (countryCode) {
      const feat = countryByAlpha2.get(countryCode.toUpperCase());
      if (feat && geoContains(feat, lonLat)) return "own-country";
    }
    if (geoContains(landFeature, lonLat)) return "land";
    return "ocean";
  };
}

describe("computeMinSep", () => {
  it("scales proportionally to globe radius on phones and opens up with zoom", () => {
    // 375px phone globe (radius ~154px) at 1x zoom uses tight ~27.7px spacing
    const phone1x = computeMinSep(154, 1);
    expect(phone1x).toBeCloseTo(27.72, 2);
    expect(phone1x).toBeLessThan(29);

    // Tiny landscape globe clamps cleanly to 25px floor
    expect(computeMinSep(100, 1)).toBe(25);

    // Desktop globe at 1x zoom caps base at 34px and grows smoothly with zoom up to 46px
    expect(computeMinSep(300, 1)).toBe(34);
    expect(computeMinSep(300, 3)).toBe(41);
    expect(computeMinSep(300, 5)).toBe(46);
  });
});

describe("zoomBucketFor and maxPinsPerSpotForBucket", () => {
  it("maps zoom thresholds to tight low-zoom caps and uncapped high-zoom land-fit", () => {
    expect(zoomBucketFor(1.0)).toBe(1);
    expect(zoomBucketFor(1.75)).toBe(1);
    expect(zoomBucketFor(1.8)).toBe(2);
    expect(zoomBucketFor(2.8)).toBe(3);

    expect(maxPinsPerSpotForBucket(1)).toBe(3);
    expect(maxPinsPerSpotForBucket(2)).toBe(6);
    expect(maxPinsPerSpotForBucket(3)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("shouldDrawLeaderLine", () => {
  it("tethers off-country sprites (> 4px) and far-displaced pins while keeping in-country pairs uncluttered", () => {
    expect(shouldDrawLeaderLine(0, 0)).toBe(false);
    expect(shouldDrawLeaderLine(0, 16)).toBe(false);
    expect(shouldDrawLeaderLine(12, 12)).toBe(false);
    expect(shouldDrawLeaderLine(18.5, 0)).toBe(true);
    expect(shouldDrawLeaderLine(25, 20)).toBe(true);

    // Displaced outside own country polygon (> 4px) always draws a tether
    expect(shouldDrawLeaderLine(2, 2, true)).toBe(false);
    expect(shouldDrawLeaderLine(0, 14.4, true)).toBe(true);
    expect(shouldDrawLeaderLine(0, 14.4, false)).toBe(false);

    // Zoomed-in symmetric pair sitting inside own country remains untethered; ring-1 pins still tether
    const zoom25MinSep = computeMinSep(154 * 2.5, 2.5);
    expect(shouldDrawLeaderLine(0, zoom25MinSep * 0.52, false, zoom25MinSep)).toBe(false);
    expect(shouldDrawLeaderLine(0, zoom25MinSep * 1.02, false, zoom25MinSep)).toBe(true);
  });
});

describe("computeLandFitSpots + materializeSpotPlacements: strict land-fit & regressions", () => {
  it("caps 2 UK pins on a 375px phone at 1x zoom to capacity 1 centered on GB with a +1 overflow pool", () => {
    const cx = 187.5;
    const cy = 200;
    const radius = 154;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const ukAnchor = projection([-2, 54])!;
    const pins: LandFitPinInput[] = [
      {
        id: "chessboard",
        publicGroupId: "person-a",
        ax: ukAnchor[0],
        ay: ukAnchor[1],
        lat: 54,
        lng: -2,
        countryCode: "GB",
      },
      {
        id: "turkey",
        publicGroupId: "person-a",
        ax: ukAnchor[0],
        ay: ukAnchor[1],
        lat: 54,
        lng: -2,
        countryCode: "GB",
      },
    ];

    const spots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius,
      zoom: 1,
      classifyLand: makeWorldClassifier(projection),
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    expect(spots).toHaveLength(1);
    expect(spots[0].capacity).toBe(1);
    expect(spots[0].overflowCount).toBe(1);
    expect(spots[0].pool.map((p) => p.id)).toEqual(["chessboard", "turkey"]);
    expect(spots[0].slots).toHaveLength(1);
    expect(spots[0].slots[0].x).toBeCloseTo(ukAnchor[0], 4);
    expect(spots[0].slots[0].y).toBeCloseTo(ukAnchor[1], 4);
    expect(spots[0].slots[0].offCountry).toBe(false);
    expect(spots[0].slots[0].needsTether).toBe(false);

    const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
    const materialized = materializeSpotPlacements(spots, selections);
    expect(materialized.visiblePinIds.size).toBe(1);
    expect(materialized.clusters).toHaveLength(1);
    expect(materialized.clusters[0].overflowCount).toBe(1);

    const visibleId = Array.from(materialized.visiblePinIds)[0];
    const off = materialized.offsets.get(visibleId)!;
    expect(off.dx).toBe(0);
    expect(off.dy).toBe(0);
    expect(off.offCountry).toBe(false);
    expect(off.needsTether).toBe(false);
  });

  it("reveals both UK pins cleanly inside GB at 2.6x and 2.8x zoom on a 375px phone with zero overflow", () => {
    const cx = 187.5;
    const cy = 200;

    for (const zoom of [2.6, 2.8]) {
      const radius = 154 * zoom;
      const projection = geoOrthographic()
        .scale(radius)
        .translate([cx, cy])
        .rotate([2, -54, 0])
        .clipAngle(90);

      const classify = makeWorldClassifier(projection);
      const ukAnchor = projection([-2, 54])!;
      const pins: LandFitPinInput[] = [
        {
          id: "chessboard",
          publicGroupId: "person-a",
          ax: ukAnchor[0],
          ay: ukAnchor[1],
          lat: 54,
          lng: -2,
          countryCode: "GB",
        },
        {
          id: "turkey",
          publicGroupId: "person-a",
          ax: ukAnchor[0],
          ay: ukAnchor[1],
          lat: 54,
          lng: -2,
          countryCode: "GB",
        },
      ];

      const spots = computeLandFitSpots(pins, {
        cx,
        cy,
        radius,
        zoom,
        classifyLand: classify,
        hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
      });

      expect(spots).toHaveLength(1);
      expect(spots[0].capacity).toBe(2);
      expect(spots[0].overflowCount).toBe(0);

      const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
      const materialized = materializeSpotPlacements(spots, selections);
      expect(materialized.visiblePinIds.size).toBe(2);
      expect(materialized.clusters).toHaveLength(0);

      const coords = pins.map((pin) => {
        const off = materialized.offsets.get(pin.id)!;
        const x = pin.ax + off.dx;
        const y = pin.ay + off.dy;
        expect(classify(x, y, "GB")).toBe("own-country");
        expect(off.offCountry).toBe(false);
        expect(off.needsTether).toBe(false);
        return { x, y };
      });

      const minSep = computeMinSep(radius, zoom);
      expect(Math.hypot(coords[0].x - coords[1].x, coords[0].y - coords[1].y)).toBeGreaterThanOrEqual(
        minSep - 0.5,
      );
    }
  });

  it("preserves displaced collision offsets for London + Oxford at 375px 2.6x zoom (never resets Oxford to 0,0)", () => {
    const cx = 187.5;
    const cy = 200;
    const zoom = 2.6;
    const radius = 154 * zoom;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const minSep = computeMinSep(radius, zoom);
    const londonAnchor = projection([-0.12, 51.5])!;
    const oxfordAnchor = projection([-1.25, 51.75])!;

    const pins: LandFitPinInput[] = [
      {
        id: "london",
        publicGroupId: "person-a",
        ax: londonAnchor[0],
        ay: londonAnchor[1],
        lat: 51.5,
        lng: -0.12,
        countryCode: "GB",
      },
      {
        id: "oxford",
        publicGroupId: "person-b",
        ax: oxfordAnchor[0],
        ay: oxfordAnchor[1],
        lat: 51.75,
        lng: -1.25,
        countryCode: "GB",
      },
    ];

    const spots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius,
      zoom,
      classifyLand: classify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
    const materialized = materializeSpotPlacements(spots, selections);

    expect(materialized.visiblePinIds.has("london")).toBe(true);
    expect(materialized.visiblePinIds.has("oxford")).toBe(true);

    const lonOff = materialized.offsets.get("london")!;
    const oxfOff = materialized.offsets.get("oxford")!;
    const lonFinal = { x: londonAnchor[0] + lonOff.dx, y: londonAnchor[1] + lonOff.dy };
    const oxfFinal = { x: oxfordAnchor[0] + oxfOff.dx, y: oxfordAnchor[1] + oxfOff.dy };

    // Final materialized rendered coordinates must stay >= minSep - 0.5 apart and both inside GB
    const renderedDist = Math.hypot(lonFinal.x - oxfFinal.x, lonFinal.y - oxfFinal.y);
    expect(renderedDist).toBeGreaterThanOrEqual(minSep - 0.5);
    expect(classify(lonFinal.x, lonFinal.y, "GB")).toBe("own-country");
    expect(classify(oxfFinal.x, oxfFinal.y, "GB")).toBe("own-country");
    expect(Math.hypot(oxfOff.dx, oxfOff.dy)).toBeGreaterThan(10);
  });

  it("never merges Brussels (BE) into GB's overflow pool or places Brussels inside England across rotation ticks", () => {
    const cx = 187.5;
    const cy = 200;
    const zoom = 2.6;
    const radius = 154 * zoom;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([0, -52.5, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const minSep = computeMinSep(radius, zoom);
    const londonAnchor = projection([-0.12, 51.5])!;
    const brusselsAnchor = projection([4.35, 50.85])!;

    for (const brusselsId of ["z-brussels", "a-brussels"]) {
      for (const gbCount of [2, 3]) {
        const gbPins: LandFitPinInput[] = Array.from({ length: gbCount }, (_, i) => ({
          id: `gb-${i}`,
          publicGroupId: `gb-person-${i}`,
          ax: londonAnchor[0],
          ay: londonAnchor[1],
          lat: 51.5,
          lng: -0.12,
          countryCode: "GB",
        }));
        const brusselsPin: LandFitPinInput = {
          id: brusselsId,
          publicGroupId: "be-person",
          ax: brusselsAnchor[0],
          ay: brusselsAnchor[1],
          lat: 50.85,
          lng: 4.35,
          countryCode: "BE",
        };
        const pins = [...gbPins, brusselsPin];
        const pinById = new Map(pins.map((p) => [p.id, p]));

        const spots = computeLandFitSpots(pins, {
          cx,
          cy,
          radius,
          zoom,
          classifyLand: classify,
          hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
        });

        // Strict country-pool invariant: every spot pool belongs to ONE normalized countryCode
        for (const spot of spots) {
          const codes = new Set(spot.pool.map((p) => p.countryCode?.trim().toUpperCase() || null));
          expect(codes.size).toBe(1);
        }

        const gbSpot = spots.find((s) => s.countryCode === "GB")!;
        const beSpot = spots.find((s) => s.countryCode === "BE")!;
        expect(gbSpot).toBeDefined();
        expect(beSpot).toBeDefined();
        expect(gbSpot.pool.some((p) => p.id === brusselsId)).toBe(false);
        expect(beSpot.pool.map((p) => p.id)).toEqual([brusselsId]);

        // Deterministic RNG across 10 rotation ticks
        let seed = 42;
        const rng = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };

        let selections = reconcileSpotSelections(spots, new Map(), null, rng);
        let prevSlots: Map<string, Map<string, number>> | undefined;

        for (let tick = 0; tick < 10; tick++) {
          const materialized = materializeSpotPlacements(spots, selections, prevSlots);
          prevSlots = materialized.slotAssignments;

          const visibleCoords: Array<{ id: string; countryCode: string | null; x: number; y: number }> = [];
          for (const id of materialized.visiblePinIds) {
            const pin = pinById.get(id)!;
            const off = materialized.offsets.get(id)!;
            const x = pin.ax + off.dx;
            const y = pin.ay + off.dy;
            visibleCoords.push({ id, countryCode: pin.countryCode, x, y });

            if (id === brusselsId) {
              // If Brussels is visible, it MUST sit inside BE and NEVER inside GB
              expect(classify(x, y, "BE")).toBe("own-country");
              expect(classify(x, y, "GB")).not.toBe("own-country");
            } else {
              expect(classify(x, y, "GB")).toBe("own-country");
            }
          }

          // If Brussels could not fit on BE at 2.6x, it must have its own BE cluster badge at Brussels
          if (!materialized.visiblePinIds.has(brusselsId)) {
            const beCluster = materialized.clusters.find((c) => c.key === beSpot.key);
            expect(beCluster).toBeDefined();
            expect(beCluster!.overflowCount).toBe(1);
            expect(beCluster!.lat).toBeCloseTo(50.85, 2);
            expect(beCluster!.lng).toBeCloseTo(4.35, 2);
          }

          // Every pair of visible pins must respect minSep
          for (let i = 0; i < visibleCoords.length; i++) {
            for (let j = i + 1; j < visibleCoords.length; j++) {
              const dist = Math.hypot(
                visibleCoords[i].x - visibleCoords[j].x,
                visibleCoords[i].y - visibleCoords[j].y,
              );
              expect(dist).toBeGreaterThanOrEqual(minSep - 0.5);
            }
          }

          selections = advanceSpotSelections(spots, selections, null, rng);
        }
      }
    }
  });

  it("keeps UK charms strictly inside Great Britain across every intermediate zoom-out frame (2.8x -> 1.8x -> 1.0x)", () => {
    const cx = 187.5;
    const cy = 200;
    const baseRadius = 154;
    const startZoom = 2.8;
    const startRadius = baseRadius * startZoom;

    const startProjection = geoOrthographic()
      .scale(startRadius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const startClassify = makeWorldClassifier(startProjection);
    const startUkAnchor = startProjection([-2, 54])!;

    const pins: LandFitPinInput[] = [
      {
        id: "chessboard",
        publicGroupId: "person-a",
        ax: startUkAnchor[0],
        ay: startUkAnchor[1],
        lat: 54,
        lng: -2,
        countryCode: "GB",
      },
      {
        id: "turkey",
        publicGroupId: "person-a",
        ax: startUkAnchor[0],
        ay: startUkAnchor[1],
        lat: 54,
        lng: -2,
        countryCode: "GB",
      },
    ];

    const spots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius: startRadius,
      zoom: startZoom,
      classifyLand: startClassify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });
    expect(spots[0].capacity).toBe(2);

    const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
    const settledAt28 = materializeSpotPlacements(spots, selections);

    // Pure scale math invariants
    expect(computeZoomOffsetScale(2.8, 2.8)).toBe(1);
    expect(computeZoomOffsetScale(3.5, 2.8)).toBe(1);
    expect(computeZoomOffsetScale(1.8, 2.8)).toBeLessThan(1.8 / 2.8);
    expect(computeZoomOffsetScale(1.0, 2.8)).toBeGreaterThan(0);
    expect(computeZoomOffsetScale(1.0, 2.8)).toBeLessThan(computeZoomOffsetScale(1.8, 2.8));

    // Simulate intermediate zoom-out frames (both stationary and rotating toward reset [2, -36])
    const frames: Array<{ zoom: number; rot: [number, number] }> = [
      { zoom: 2.8, rot: [2, -54] },
      { zoom: 2.3, rot: [2, -49] },
      { zoom: 1.8, rot: [2, -44] },
      { zoom: 1.4, rot: [2, -40] },
      { zoom: 1.0, rot: [2, -36] },
    ];

    let prevDistFromAnchor = Number.POSITIVE_INFINITY;
    for (const frame of frames) {
      const proj = geoOrthographic()
        .scale(baseRadius * frame.zoom)
        .translate([cx, cy])
        .rotate([frame.rot[0], frame.rot[1], 0])
        .clipAngle(90);
      const classify = makeWorldClassifier(proj);
      const anchor = proj([-2, 54])!;

      let maxFrameOffset = 0;
      for (const pin of pins) {
        const baseOff = settledAt28.offsets.get(pin.id)!;
        const scaled = scalePinOffsetForZoom(baseOff.dx, baseOff.dy, frame.zoom, startZoom);
        const rx = anchor[0] + scaled.dx;
        const ry = anchor[1] + scaled.dy;

        // Every intermediate frame must stay tightly on Great Britain (never drifting into
        // the Atlantic or France; allow <= 1.5px tolerance for concave 110m coastal notches)
        const lonLat = proj.invert!([rx, ry])!;
        expect(lonLat[0]).toBeGreaterThan(-5.5);
        expect(lonLat[0]).toBeLessThan(1.8);
        expect(lonLat[1]).toBeGreaterThan(50.2);
        expect(lonLat[1]).toBeLessThan(58.2);
        const nearOwnCountry =
          classify(rx, ry, "GB") === "own-country" ||
          [
            [1.5, 0],
            [-1.5, 0],
            [0, 1.5],
            [0, -1.5],
          ].some(([ox, oy]) => classify(rx + ox, ry + oy, "GB") === "own-country");
        expect(nearOwnCountry).toBe(true);
        maxFrameOffset = Math.max(maxFrameOffset, Math.hypot(scaled.dx, scaled.dy));
      }

      expect(maxFrameOffset).toBeLessThanOrEqual(prevDistFromAnchor + 1e-6);
      prevDistFromAnchor = maxFrameOffset;
    }
  });

  it("keeps capacity 2 (symmetric pair) + 1 overflow for 3 UK pins at 2.6x zoom", () => {
    const cx = 187.5;
    const cy = 200;
    const zoom = 2.6;
    const radius = 154 * zoom;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const ukAnchor = projection([-2, 54])!;
    const pins: LandFitPinInput[] = ["p1", "p2", "p3"].map((id) => ({
      id,
      publicGroupId: `grp-${id}`,
      ax: ukAnchor[0],
      ay: ukAnchor[1],
      lat: 54,
      lng: -2,
      countryCode: "GB",
    }));

    const spots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius,
      zoom,
      classifyLand: classify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    expect(spots).toHaveLength(1);
    expect(spots[0].capacity).toBe(2);
    expect(spots[0].overflowCount).toBe(1);
    for (const slot of spots[0].slots) {
      expect(classify(slot.x, slot.y, "GB")).toBe("own-country");
      expect(slot.offCountry).toBe(false);
    }
  });

  it("fits 2 and 3 pins cleanly inside a large country (US at 1x phone zoom) with zero overflow", () => {
    const cx = 187.5;
    const cy = 200;
    const radius = 154;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([98, -39, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const usAnchor = projection([-98, 39])!;

    for (const count of [2, 3]) {
      const pins: LandFitPinInput[] = Array.from({ length: count }, (_, i) => ({
        id: `us-${i}`,
        publicGroupId: `grp-${i}`,
        ax: usAnchor[0],
        ay: usAnchor[1],
        lat: 39,
        lng: -98,
        countryCode: "US",
      }));

      const spots = computeLandFitSpots(pins, {
        cx,
        cy,
        radius,
        zoom: 1,
        classifyLand: classify,
        hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
      });

      expect(spots).toHaveLength(1);
      expect(spots[0].capacity).toBe(count);
      expect(spots[0].overflowCount).toBe(0);
      for (const slot of spots[0].slots) {
        expect(classify(slot.x, slot.y, "US")).toBe("own-country");
        expect(slot.offCountry).toBe(false);
      }
    }
  });

  it("places 3 to 5 co-located coastal pins strictly inland rather than ocean", () => {
    const cx = 320;
    const cy = 320;
    const radius = 280;
    const westCoastClassifier: LandClassifier = (x) => (x >= cx - 2 ? "own-country" : "ocean");

    for (const count of [3, 5]) {
      const pins: LandFitPinInput[] = Array.from({ length: count }, (_, i) => ({
        id: `lisbon-${i}`,
        publicGroupId: `grp-${i}`,
        ax: cx,
        ay: cy,
        lat: 38.72,
        lng: -9.14,
        countryCode: "PT",
      }));

      const spots = computeLandFitSpots(pins, {
        cx,
        cy,
        radius,
        zoom: 2,
        classifyLand: westCoastClassifier,
      });

      expect(spots).toHaveLength(1);
      expect(spots[0].capacity).toBe(count);

      const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
      const materialized = materializeSpotPlacements(spots, selections);
      const minSep = computeMinSep(radius, 2);
      const positions = pins.map((p) => {
        const off = materialized.offsets.get(p.id)!;
        return { x: p.ax + off.dx, y: p.ay + off.dy };
      });

      for (const pos of positions) {
        expect(westCoastClassifier(pos.x, pos.y, "PT")).toBe("own-country");
      }
      for (let i = 0; i < positions.length; i++) {
        for (let j = i + 1; j < positions.length; j++) {
          expect(
            Math.hypot(positions[i].x - positions[j].x, positions[i].y - positions[j].y),
          ).toBeGreaterThanOrEqual(minSep - 0.5);
        }
      }
    }
  });

  it("aligns 2 co-located pins along an east-west island chain deterministically regardless of input order", () => {
    const cx = 250;
    const cy = 250;
    const eastWestIsland: LandClassifier = (x, y) =>
      Math.abs(y - cy) <= 8 && Math.abs(x - cx) <= 50 ? "own-country" : "ocean";

    const p1: LandFitPinInput = {
      id: "alpha",
      publicGroupId: "g1",
      ax: cx,
      ay: cy,
      lat: 21.5,
      lng: -79.5,
      countryCode: "CU",
    };
    const p2: LandFitPinInput = {
      id: "beta",
      publicGroupId: "g2",
      ax: cx,
      ay: cy,
      lat: 21.5,
      lng: -79.5,
      countryCode: "CU",
    };

    const forwardSpots = computeLandFitSpots([p1, p2], {
      cx,
      cy,
      radius: 220,
      zoom: 1,
      classifyLand: eastWestIsland,
    });
    const reverseSpots = computeLandFitSpots([p2, p1], {
      cx,
      cy,
      radius: 220,
      zoom: 1,
      classifyLand: eastWestIsland,
    });

    const fMat = materializeSpotPlacements(
      forwardSpots,
      reconcileSpotSelections(forwardSpots, new Map(), null, () => 0),
    );
    const rMat = materializeSpotPlacements(
      reverseSpots,
      reconcileSpotSelections(reverseSpots, new Map(), null, () => 0),
    );

    expect(fMat.offsets.get("alpha")).toEqual(rMat.offsets.get("alpha"));
    expect(fMat.offsets.get("beta")).toEqual(rMat.offsets.get("beta"));
    expect(Math.abs(fMat.offsets.get("alpha")!.dx)).toBeGreaterThan(
      Math.abs(fMat.offsets.get("alpha")!.dy) * 3,
    );
  });

  it("folds nearby colliding same-country UK pins (centroid + London at 1x phone) into one GB pool with zero offshore drift", () => {
    const cx = 187.5;
    const cy = 200;
    const radius = 154;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const ukAnchor = projection([-2, 54])!;
    const londonAnchor = projection([-0.12, 51.5])!;

    const pins: LandFitPinInput[] = [
      {
        id: "uk-country",
        publicGroupId: "person-a",
        ax: ukAnchor[0],
        ay: ukAnchor[1],
        lat: 54,
        lng: -2,
        countryCode: "GB",
      },
      {
        id: "uk-london",
        publicGroupId: "person-b",
        ax: londonAnchor[0],
        ay: londonAnchor[1],
        lat: 51.5,
        lng: -0.12,
        countryCode: "GB",
      },
    ];

    const spots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius,
      zoom: 1,
      classifyLand: classify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    expect(spots).toHaveLength(1);
    expect(spots[0].capacity).toBe(1);
    expect(spots[0].overflowCount).toBe(1);
    expect(spots[0].pool.map((p) => p.id)).toEqual(["uk-country", "uk-london"]);

    // Verify rendered coordinates stay inside GB when rotating to uk-london
    const rotated = materializeSpotPlacements(spots, new Map([[spots[0].key, ["uk-london"]]]));
    const londonOff = rotated.offsets.get("uk-london")!;
    expect(classify(londonAnchor[0] + londonOff.dx, londonAnchor[1] + londonOff.dy, "GB")).toBe(
      "own-country",
    );
  });

  it("enforces strict land check for territories without a country polygon", () => {
    expect(isStrictLandFit("own-country", "GB", () => true)).toBe(true);
    expect(isStrictLandFit("land", "GB", () => true)).toBe(false);
    expect(isStrictLandFit("ocean", "GB", () => true)).toBe(false);
    expect(isStrictLandFit("land", "SG", () => false)).toBe(true);
    expect(isStrictLandFit("ocean", "SG", () => false)).toBe(false);

    const cx = 200;
    const cy = 200;
    const pins: LandFitPinInput[] = [
      { id: "sg-1", publicGroupId: "a", ax: cx, ay: cy, lat: 1.35, lng: 103.8, countryCode: "SG" },
      { id: "sg-2", publicGroupId: "b", ax: cx, ay: cy, lat: 1.35, lng: 103.8, countryCode: "SG" },
    ];

    const oceanSpots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius: 154,
      zoom: 1,
      classifyLand: () => "ocean",
      hasCountryPolygon: () => false,
    });
    expect(oceanSpots[0].capacity).toBe(1);
    expect(oceanSpots[0].overflowCount).toBe(1);

    const landSpots = computeLandFitSpots(pins, {
      cx,
      cy,
      radius: 154,
      zoom: 1,
      classifyLand: () => "land",
      hasCountryPolygon: () => false,
    });
    expect(landSpots[0].capacity).toBe(2);
    expect(landSpots[0].overflowCount).toBe(0);
  });
});

describe("spot rotation helpers: fair person-first, no-immediate-repeat sampling", () => {
  it("alternates cleanly on a 2-pin UK pool with capacity 1 regardless of RNG values", () => {
    const spot = {
      key: "spot:chessboard|turkey",
      capacity: 1,
      pool: [
        { id: "chessboard", publicGroupId: "qing" },
        { id: "turkey", publicGroupId: "qing" },
      ],
    };

    for (const fixedRng of [0, 0.25, 0.5, 0.99]) {
      const tick1 = selectSpotVisibleIds(spot, ["chessboard"], null, () => fixedRng);
      expect(tick1).toEqual(["turkey"]);

      const tick2 = selectSpotVisibleIds(spot, tick1, null, () => fixedRng);
      expect(tick2).toEqual(["chessboard"]);
    }
  });

  it("handles capacity-0 collapsed country spots cleanly without surfacing hidden pins", () => {
    const spot = {
      key: "spot:be-brussels",
      capacity: 0,
      pool: [{ id: "be-brussels", publicGroupId: "be-person" }],
    };

    expect(selectSpotVisibleIds(spot, undefined, null, () => 0)).toEqual([]);
    expect(reconcileSpotSelections([spot], new Map(), null, () => 0).get(spot.key)).toEqual([]);
    expect(advanceSpotSelections([spot], new Map(), null, () => 0).get(spot.key)).toEqual([]);
  });

  it("samples randomly without immediate repeat across a 5-pin pool at capacity 1 and capacity 2", () => {
    const pool = Array.from({ length: 5 }, (_, i) => ({
      id: `p-${i}`,
      publicGroupId: `person-${i}`,
    }));

    let seed = 1337;
    const rng = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const capacity of [1, 2]) {
      const spot = { key: `spot:cap-${capacity}`, capacity, pool };
      let current = selectSpotVisibleIds(spot, undefined, null, rng);
      const seen = new Set<string>(current);

      for (let t = 0; t < 20; t++) {
        const next = selectSpotVisibleIds(spot, current, null, rng);
        expect(next).toHaveLength(capacity);
        expect(new Set(next).size).toBe(capacity);
        for (const id of next) {
          expect(current).not.toContain(id);
          seen.add(id);
        }
        current = next;
      }

      expect(seen.size).toBe(5);
    }
  });

  it("prioritizes distinct contributors first while avoiding exact repeats", () => {
    const spot = {
      key: "spot:mixed",
      capacity: 2,
      pool: [
        { id: "a1", publicGroupId: "alice" },
        { id: "a2", publicGroupId: "alice" },
        { id: "a3", publicGroupId: "alice" },
        { id: "b1", publicGroupId: "bob" },
      ],
    };

    const next = selectSpotVisibleIds(spot, ["a1", "b1"], null, () => 0.4);
    expect(next).toHaveLength(2);
    expect(next).toContain("b1");
    expect(next).not.toContain("a1");
    expect(["a2", "a3"]).toContain(next.find((id) => id !== "b1"));
  });

  it("always keeps activePinId visible and gives distinct contributors remaining slots", () => {
    const spot = {
      key: "spot:active",
      capacity: 2,
      pool: [
        { id: "a1", publicGroupId: "alice" },
        { id: "a2", publicGroupId: "alice" },
        { id: "b1", publicGroupId: "bob" },
        { id: "c1", publicGroupId: "carol" },
      ],
    };

    const next = selectSpotVisibleIds(spot, ["a1", "b1"], "a1", () => 0.5);
    expect(next).toHaveLength(2);
    expect(next).toContain("a1");
    expect(next).toContain("c1");
  });

  it("keeps non-overflowing spots stable while rotating overflowing spots on advanceSpotSelections", () => {
    const spots = [
      {
        key: "spot:solo",
        capacity: 1,
        pool: [{ id: "solo-1", publicGroupId: "p1" }],
      },
      {
        key: "spot:pair-fits",
        capacity: 2,
        pool: [
          { id: "us-1", publicGroupId: "p2" },
          { id: "us-2", publicGroupId: "p3" },
        ],
      },
      {
        key: "spot:uk-overflow",
        capacity: 1,
        pool: [
          { id: "chessboard", publicGroupId: "qing" },
          { id: "turkey", publicGroupId: "qing" },
        ],
      },
    ];

    const initial = new Map<string, string[]>([
      ["spot:solo", ["solo-1"]],
      ["spot:pair-fits", ["us-1", "us-2"]],
      ["spot:uk-overflow", ["chessboard"]],
    ]);

    const afterTick = advanceSpotSelections(spots, initial, null, () => 0.5);
    expect(afterTick.get("spot:solo")).toEqual(["solo-1"]);
    expect(afterTick.get("spot:pair-fits")).toEqual(["us-1", "us-2"]);
    expect(afterTick.get("spot:uk-overflow")).toEqual(["turkey"]);
  });

  it("preserves staying charm slot indices on rotation and preserves existing charms when capacity grows", () => {
    const spot = {
      key: "spot:gb-3",
      ax: 187.5,
      ay: 200,
      lat: 54,
      lng: -2,
      countryCode: "GB",
      pool: [
        { id: "a", publicGroupId: "g1", ax: 187.5, ay: 200, lat: 54, lng: -2, countryCode: "GB" },
        { id: "b", publicGroupId: "g2", ax: 187.5, ay: 200, lat: 54, lng: -2, countryCode: "GB" },
        { id: "c", publicGroupId: "g3", ax: 187.5, ay: 200, lat: 54, lng: -2, countryCode: "GB" },
      ],
      capacity: 2,
      slots: [
        { x: 187.5, y: 180, offCountry: false, needsTether: false },
        { x: 187.5, y: 220, offCountry: false, needsTether: false },
      ],
      overflowCount: 1,
    };

    const tick1 = materializeSpotPlacements([spot], new Map([["spot:gb-3", ["a", "b"]]]));
    expect(tick1.slotAssignments.get("spot:gb-3")!.get("a")).toBe(0);
    expect(tick1.slotAssignments.get("spot:gb-3")!.get("b")).toBe(1);

    // Rotate from [a, b] to [b, c]: b stays in slot 1 (y=220), c takes vacated slot 0 (y=180)
    const tick2 = materializeSpotPlacements(
      [spot],
      new Map([["spot:gb-3", ["b", "c"]]]),
      tick1.slotAssignments,
    );
    expect(tick2.slotAssignments.get("spot:gb-3")!.get("b")).toBe(1);
    expect(tick2.slotAssignments.get("spot:gb-3")!.get("c")).toBe(0);
    expect(tick2.offsets.get("b")!.dy).toBe(20);
    expect(tick2.offsets.get("c")!.dy).toBe(-20);

    // Zoom-in reconciliation from capacity 1 ([a]) to capacity 2 keeps a and picks a distinct contributor
    const reconciled = reconcileSpotSelections(
      [
        {
          key: "spot:gb-3",
          capacity: 2,
          pool: [
            { id: "a1", publicGroupId: "g1" },
            { id: "a2", publicGroupId: "g1" },
            { id: "b1", publicGroupId: "g2" },
          ],
        },
      ],
      new Map([["spot:gb-3", ["a1"]]]),
      null,
      () => 0,
    );
    expect(reconciled.get("spot:gb-3")).toEqual(["a1", "b1"]);
  });
});

describe("cluster badge placement and max-zoom cycling", () => {
  it("keeps +N badges >= 36px apart from both sprites and previously placed badges for 2 GB + Amsterdam + Brussels at 1x", () => {
    const width = 375;
    const height = 667;
    const cx = width * 0.5;
    const cy = height * 0.485;
    const radius = Math.min(width * 0.41, height * 0.41, 230);
    const rimMargin = 18;

    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([-2, -52, 0])
      .clipAngle(90);
    const classifyLand = makeWorldClassifier(projection);

    const gbPt = projection([-2, 54])!;
    const amsPt = projection([4.9, 52.37])!;
    const bruPt = projection([4.35, 50.85])!;

    const spots = computeLandFitSpots(
      [
        { id: "amsterdam", publicGroupId: "p1", ax: amsPt[0], ay: amsPt[1], lat: 52.37, lng: 4.9, countryCode: "NL" },
        { id: "brussels", publicGroupId: "p2", ax: bruPt[0], ay: bruPt[1], lat: 50.85, lng: 4.35, countryCode: "BE" },
        { id: "gb-1", publicGroupId: "p3", ax: gbPt[0], ay: gbPt[1], lat: 54, lng: -2, countryCode: "GB" },
        { id: "gb-2", publicGroupId: "p4", ax: gbPt[0], ay: gbPt[1], lat: 54, lng: -2, countryCode: "GB" },
      ],
      {
        cx,
        cy,
        radius,
        zoom: 1,
        rimMargin,
        classifyLand,
        hasCountryPolygon: (code) => countryByAlpha2.has(code),
      },
    );

    const selections = reconcileSpotSelections(spots, new Map(), null, () => 0);
    const materialized = materializeSpotPlacements(spots, selections);

    expect(materialized.clusters.length).toBeGreaterThanOrEqual(2);

    const placedSprites: Array<{ x: number; y: number }> = [];
    for (const spot of spots) {
      for (const slot of spot.slots) {
        placedSprites.push({ x: slot.x, y: slot.y });
      }
    }

    const placedBadges: Array<{ x: number; y: number }> = [];
    for (const cluster of materialized.clusters) {
      const pt = projection([cluster.lng, cluster.lat])!;
      const pos = findClusterBadgePosition(pt[0], pt[1], placedSprites, placedBadges, {
        cx,
        cy,
        maxRimR: radius - rimMargin,
        width,
        height,
      });

      expect(Math.hypot(pos.x - cx, pos.y - cy)).toBeLessThanOrEqual(radius - rimMargin + 1e-6);
      for (const sprite of placedSprites) {
        expect(Math.hypot(pos.x - sprite.x, pos.y - sprite.y)).toBeGreaterThanOrEqual(
          CLUSTER_BADGE_MIN_SEP_PX - 1e-6,
        );
      }
      for (const prev of placedBadges) {
        expect(Math.hypot(pos.x - prev.x, pos.y - prev.y)).toBeGreaterThanOrEqual(
          CLUSTER_BADGE_MIN_SEP_PX - 1e-6,
        );
      }
      placedBadges.push(pos);
    }
  });

  it("cycles cleanly through every pin in capacity-0 and overflowing spots at max zoom", () => {
    // Capacity-0 single pin (e.g. Brussels blocked by Amsterdam)
    expect(pickNextClusterPinId(["brussels"], new Set(["amsterdam"]), null, null)).toBe("brussels");
    expect(pickNextClusterPinId(["brussels"], new Set(["amsterdam"]), "brussels", "brussels")).toBe(
      "brussels",
    );

    // Capacity-0 multi-pin pool cycles through both pins without sticking
    const pool2 = ["b1", "b2"];
    const p1 = pickNextClusterPinId(pool2, new Set(), null, null);
    expect(p1).toBe("b1");
    const p2 = pickNextClusterPinId(pool2, new Set(), p1, p1);
    expect(p2).toBe("b2");
    const p3 = pickNextClusterPinId(pool2, new Set(), p2, p2);
    expect(p3).toBe("b1");

    // Capacity-1 spot with 3 pins [a, b, c]: visits b -> c -> a -> b instead of bouncing a <-> b
    const pool3 = ["a", "b", "c"];
    const click1 = pickNextClusterPinId(pool3, new Set(["a"]), null, null);
    expect(click1).toBe("b");
    const click2 = pickNextClusterPinId(pool3, new Set(["b"]), click1, click1);
    expect(click2).toBe("c");
    const click3 = pickNextClusterPinId(pool3, new Set(["c"]), click2, click2);
    expect(click3).toBe("a");
    const click4 = pickNextClusterPinId(pool3, new Set(["a"]), click3, click3);
    expect(click4).toBe("b");
  });
});
