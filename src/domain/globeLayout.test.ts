import { geoContains, geoOrthographic } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import world from "world-atlas/countries-110m.json";
import { alpha2FromIsoNumeric } from "./globe";
import {
  advanceSpotSelections,
  buildSpotLayout,
  computeLandFitSpots,
  computeMinSep,
  computePinOffsets,
  isStrictLandFit,
  materializeSpotPlacements,
  reconcileSpotSelections,
  selectSpotVisibleIds,
  shouldDrawLeaderLine,
  zoomBucketFor,
  type LandClassifier,
  type LandFitPinInput,
  type ProjectedPinInput,
} from "./globeLayout";
import type { PublicAtlasPin } from "./model";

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

function makeAtlasPin(overrides: Partial<PublicAtlasPin> & { id: string }): PublicAtlasPin {
  return {
    publicGroupId: "grp-" + overrides.id,
    kind: "memory",
    publishedAt: 1000,
    displayName: null,
    originalLanguage: "en",
    originalText: "A lived moment.",
    translations: {},
    spriteUrl: `/api/assets/public/${overrides.id}/sprite.webp`,
    spritePalette: null,
    cardImageUrl: null,
    cardThumbUrl: null,
    cardPalette: null,
    photoUrl: null,
    place: {
      publicLabel: "United Kingdom",
      countryCode: "GB",
      lat: 54,
      lng: -2,
      precision: "country",
      precisionKm: 400,
    },
    time: null,
    ...overrides,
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

describe("computePinOffsets: land-aware symmetric pair placement", () => {
  it("hugs Great Britain tightly at 375px phone 1x zoom and tethers offshore sprites back to the UK anchor", () => {
    const cx = 187.5;
    const cy = 200;
    const radius = 154;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const ukAnchor = projection([-2, 54])!;
    const pins: ProjectedPinInput[] = [
      { id: "chessboard", ax: ukAnchor[0], ay: ukAnchor[1], countryCode: "GB" },
      { id: "turkey", ax: ukAnchor[0], ay: ukAnchor[1], countryCode: "GB" },
    ];

    const offsets = computePinOffsets(pins, {
      cx,
      cy,
      radius,
      zoom: 1,
      classifyLand: makeWorldClassifier(projection),
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    const a = offsets.get("chessboard")!;
    const b = offsets.get("turkey")!;

    // Strictly symmetric around the UK anchor
    expect(a.dx + b.dx).toBeCloseTo(0, 4);
    expect(a.dy + b.dy).toBeCloseTo(0, 4);

    // Tightly hugs Britain (~14.4px from anchor), aligned along N-S Great Britain spine
    expect(Math.hypot(a.dx, a.dy)).toBeLessThan(16);
    expect(Math.hypot(b.dx, b.dy)).toBeLessThan(16);
    expect(Math.abs(a.dx)).toBeLessThan(Math.abs(a.dy));

    // Separated cleanly by >= minSep
    const sep = Math.hypot(a.dx - b.dx, a.dy - b.dy);
    expect(sep).toBeGreaterThanOrEqual(computeMinSep(radius, 1));

    // Because Great Britain is narrower than 28px at 375px phone 1x zoom, both centres
    // extend past the GB polygon and MUST carry needsTether so neither floats offshore untethered
    expect(a.offCountry).toBe(true);
    expect(b.offCountry).toBe(true);
    expect(a.needsTether).toBe(true);
    expect(b.needsTether).toBe(true);
  });

  it("places both co-located UK pins inside the GB polygon with needsTether === false once zoomed in (2.5x phone)", () => {
    const cx = 187.5;
    const cy = 200;
    const zoom = 2.5;
    const radius = 154 * zoom;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const classify = makeWorldClassifier(projection);
    const ukAnchor = projection([-2, 54])!;
    const pins: ProjectedPinInput[] = [
      { id: "chessboard", ax: ukAnchor[0], ay: ukAnchor[1], countryCode: "GB" },
      { id: "turkey", ax: ukAnchor[0], ay: ukAnchor[1], countryCode: "GB" },
    ];

    const offsets = computePinOffsets(pins, {
      cx,
      cy,
      radius,
      zoom,
      classifyLand: classify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    for (const pin of pins) {
      const off = offsets.get(pin.id)!;
      expect(classify(pin.ax + off.dx, pin.ay + off.dy, "GB")).toBe("own-country");
      expect(off.offCountry).toBe(false);
      expect(off.needsTether).toBe(false);
    }
  });

  it("keeps both centres inside a large country (US at 1x phone) with needsTether === false", () => {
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
    const pins: ProjectedPinInput[] = [
      { id: "us-1", ax: usAnchor[0], ay: usAnchor[1], countryCode: "US" },
      { id: "us-2", ax: usAnchor[0], ay: usAnchor[1], countryCode: "US" },
    ];

    const offsets = computePinOffsets(pins, {
      cx,
      cy,
      radius,
      zoom: 1,
      classifyLand: classify,
      hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
    });

    for (const pin of pins) {
      const off = offsets.get(pin.id)!;
      expect(classify(pin.ax + off.dx, pin.ay + off.dy, "US")).toBe("own-country");
      expect(off.offCountry).toBe(false);
      expect(off.needsTether).toBe(false);
    }
  });

  it("falls back to land check for territories without a country polygon", () => {
    const cx = 200;
    const cy = 200;
    const allOcean: LandClassifier = () => "ocean";
    const allGenericLand: LandClassifier = () => "land";

    const oceanOffsets = computePinOffsets(
      [
        { id: "sg-1", ax: cx, ay: cy, countryCode: "SG" },
        { id: "sg-2", ax: cx, ay: cy, countryCode: "SG" },
      ],
      {
        cx,
        cy,
        radius: 154,
        zoom: 1,
        classifyLand: allOcean,
        hasCountryPolygon: () => false,
      },
    );
    expect(oceanOffsets.get("sg-1")!.offCountry).toBe(true);
    expect(oceanOffsets.get("sg-1")!.needsTether).toBe(true);

    const landOffsets = computePinOffsets(
      [
        { id: "sg-1", ax: cx, ay: cy, countryCode: "SG" },
        { id: "sg-2", ax: cx, ay: cy, countryCode: "SG" },
      ],
      {
        cx,
        cy,
        radius: 154,
        zoom: 1,
        classifyLand: allGenericLand,
        hasCountryPolygon: () => false,
      },
    );
    expect(landOffsets.get("sg-1")!.offCountry).toBe(false);
    expect(landOffsets.get("sg-1")!.needsTether).toBe(false);
  });

  it("keeps 2 co-located pins deterministic regardless of input ordering", () => {
    const cx = 200;
    const cy = 200;
    const narrowIsland: LandClassifier = (x, y) =>
      Math.abs(x - cx) <= 8 && Math.abs(y - cy) <= 40 ? "own-country" : "ocean";

    const forward = computePinOffsets(
      [
        { id: "alpha", ax: cx, ay: cy, countryCode: "IS" },
        { id: "beta", ax: cx, ay: cy, countryCode: "IS" },
      ],
      { cx, cy, radius: 160, zoom: 1, classifyLand: narrowIsland },
    );

    const reversed = computePinOffsets(
      [
        { id: "beta", ax: cx, ay: cy, countryCode: "IS" },
        { id: "alpha", ax: cx, ay: cy, countryCode: "IS" },
      ],
      { cx, cy, radius: 160, zoom: 1, classifyLand: narrowIsland },
    );

    expect(forward.get("alpha")).toEqual(reversed.get("alpha"));
    expect(forward.get("beta")).toEqual(reversed.get("beta"));
  });

  it("aligns 2 co-located pins east-west on an east-west island chain", () => {
    const cx = 250;
    const cy = 250;
    const eastWestIsland: LandClassifier = (x, y) =>
      Math.abs(y - cy) <= 8 && Math.abs(x - cx) <= 50 ? "own-country" : "ocean";

    const offsets = computePinOffsets(
      [
        { id: "p1", ax: cx, ay: cy, countryCode: "CU" },
        { id: "p2", ax: cx, ay: cy, countryCode: "CU" },
      ],
      { cx, cy, radius: 220, zoom: 1, classifyLand: eastWestIsland },
    );

    const o1 = offsets.get("p1")!;
    const o2 = offsets.get("p2")!;
    expect(Math.abs(o1.dx)).toBeGreaterThan(Math.abs(o1.dy) * 3);
    expect(Math.abs(o2.dx)).toBeGreaterThan(Math.abs(o2.dy) * 3);
  });
});

describe("computePinOffsets: 3-7 co-located pins & coastal preference", () => {
  it("places 3 to 7 co-located coastal city pins inland (own-country) rather than ocean", () => {
    const cx = 320;
    const cy = 320;
    const radius = 280;
    // West of cx is Atlantic ocean; east of cx is own-country mainland (like Lisbon)
    const westCoastClassifier: LandClassifier = (x) => (x >= cx - 2 ? "own-country" : "ocean");

    for (const count of [3, 5, 7]) {
      const pins: ProjectedPinInput[] = Array.from({ length: count }, (_, i) => ({
        id: `lisbon-${i}`,
        ax: cx,
        ay: cy,
        countryCode: "PT",
      }));

      const offsets = computePinOffsets(pins, {
        cx,
        cy,
        radius,
        zoom: 2,
        classifyLand: westCoastClassifier,
      });

      const minSep = computeMinSep(radius, 2);
      const positions = pins.map((p) => {
        const off = offsets.get(p.id)!;
        return { x: p.ax + off.dx, y: p.ay + off.dy };
      });

      // Every placed pin stays on own-country land (never pushed west into the ocean)
      for (const pos of positions) {
        expect(westCoastClassifier(pos.x, pos.y, "PT")).toBe("own-country");
      }

      // Every pair respects minSep
      for (let i = 0; i < positions.length; i++) {
        for (let j = i + 1; j < positions.length; j++) {
          expect(
            Math.hypot(positions[i].x - positions[j].x, positions[i].y - positions[j].y),
          ).toBeGreaterThanOrEqual(minSep - 0.5);
        }
      }

      // First ring starts tightly near minSep * 1.02 (never bloated to 50px+ needlessly)
      const secondOff = offsets.get("lisbon-1")!;
      expect(Math.hypot(secondOff.dx, secondOff.dy)).toBeCloseTo(minSep * 1.02, 1);
    }
  });

  it("handles city vs country pins in the same region without overlap and keeps leader-line rules uniform", () => {
    const cx = 300;
    const cy = 300;
    const radius = 260;
    const allLand: LandClassifier = () => "own-country";

    const pins: ProjectedPinInput[] = [
      { id: "country-pin", ax: cx, ay: cy, countryCode: "FR" },
      { id: "city-pin-1", ax: cx + 8, ay: cy + 5, countryCode: "FR" },
      { id: "city-pin-2", ax: cx + 8, ay: cy + 5, countryCode: "FR" },
    ];

    const offsets = computePinOffsets(pins, {
      cx,
      cy,
      radius,
      zoom: 1,
      classifyLand: allLand,
    });

    const minSep = computeMinSep(radius, 1);
    const pts = pins.map((p) => {
      const o = offsets.get(p.id)!;
      return { id: p.id, x: p.ax + o.dx, y: p.ay + o.dy, dx: o.dx, dy: o.dy };
    });

    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)).toBeGreaterThanOrEqual(
          minSep - 0.5,
        );
      }
    }

    // Any pin pushed > 18px gets a leader line regardless of whether it was city or country
    const displaced = pts.filter((p) => Math.hypot(p.dx, p.dy) > 18);
    for (const p of displaced) {
      expect(shouldDrawLeaderLine(p.dx, p.dy)).toBe(true);
    }
  });
});

describe("buildSpotLayout: tight low-zoom spot capping", () => {
  it("caps crowded co-located spots to 3 sprites at low zoom (< 1.8x) and folds extras into a +N badge", () => {
    const ukPins = Array.from({ length: 6 }, (_, i) =>
      makeAtlasPin({
        id: `uk-${i}`,
        publicGroupId: `person-${i % 4}`,
      }),
    );

    expect(zoomBucketFor(1.0)).toBe(1);
    expect(zoomBucketFor(1.75)).toBe(1);
    expect(zoomBucketFor(1.8)).toBe(2);
    expect(zoomBucketFor(2.8)).toBe(3);

    const lowZoom = buildSpotLayout(ukPins, 1, "uk-5");
    expect(lowZoom.shownPins).toHaveLength(3);
    expect(lowZoom.shownPins.some((p) => p.id === "uk-5")).toBe(true);
    expect(lowZoom.clusters).toHaveLength(1);
    expect(lowZoom.clusters[0].overflowCount).toBe(3);

    // At high zoom (bucket 3), all 6 pins are revealed with no overflow cluster
    const highZoom = buildSpotLayout(ukPins, 3, "uk-5");
    expect(highZoom.shownPins).toHaveLength(6);
    expect(highZoom.clusters).toHaveLength(0);
  });

  it("fills all 3 slots when 4 co-located pins belong to 1 contributor and the first pin is activePinId", () => {
    const singleContributorPins = Array.from({ length: 4 }, (_, i) =>
      makeAtlasPin({
        id: `solo-${i}`,
        publicGroupId: "solo-contributor",
      }),
    );

    const layout = buildSpotLayout(singleContributorPins, 1, "solo-0");
    expect(layout.shownPins).toHaveLength(3);
    expect(layout.shownPins.map((p) => p.id)).toEqual(["solo-0", "solo-1", "solo-2"]);
    expect(layout.clusters).toHaveLength(1);
    expect(layout.clusters[0].overflowCount).toBe(1);
  });

  it("still prioritizes distinct contributors first when activePinId is the first entry of one contributor", () => {
    const mixedPins = [
      makeAtlasPin({ id: "a-0", publicGroupId: "person-a" }),
      makeAtlasPin({ id: "a-1", publicGroupId: "person-a" }),
      makeAtlasPin({ id: "b-0", publicGroupId: "person-b" }),
      makeAtlasPin({ id: "c-0", publicGroupId: "person-c" }),
    ];

    const layout = buildSpotLayout(mixedPins, 1, "a-0");
    expect(layout.shownPins).toHaveLength(3);
    expect(new Set(layout.shownPins.map((p) => p.publicGroupId)).size).toBe(3);
    expect(layout.clusters).toHaveLength(1);
    expect(layout.clusters[0].overflowCount).toBe(1);
  });
});

describe("computeLandFitSpots: strict land-fit capacity (zero offshore pins)", () => {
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

  it("reveals both UK pins cleanly inside GB at 2.6x zoom on a 375px phone and removes the +1 badge", () => {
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

    for (const pin of pins) {
      const off = materialized.offsets.get(pin.id)!;
      expect(classify(pin.ax + off.dx, pin.ay + off.dy, "GB")).toBe("own-country");
      expect(off.offCountry).toBe(false);
      expect(off.needsTether).toBe(false);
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

  it("folds nearby colliding UK pins (centroid + London at 1x phone) into one overflow pool with zero offshore drift", () => {
    const cx = 187.5;
    const cy = 200;
    const radius = 154;
    const projection = geoOrthographic()
      .scale(radius)
      .translate([cx, cy])
      .rotate([2, -54, 0])
      .clipAngle(90);

    const ukAnchor = projection([-2, 54])!;
    const londonAnchor = projection([-0.12, 51.5])!;

    const spots = computeLandFitSpots(
      [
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
      ],
      {
        cx,
        cy,
        radius,
        zoom: 1,
        classifyLand: makeWorldClassifier(projection),
        hasCountryPolygon: (code) => countryByAlpha2.has(code.toUpperCase()),
      },
    );

    expect(spots).toHaveLength(1);
    expect(spots[0].capacity).toBe(1);
    expect(spots[0].overflowCount).toBe(1);
    expect(spots[0].pool.map((p) => p.id)).toEqual(["uk-country", "uk-london"]);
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

  it("samples randomly without immediate repeat across a 5-pin pool at capacity 1 and capacity 2", () => {
    const pool = Array.from({ length: 5 }, (_, i) => ({
      id: `p-${i}`,
      publicGroupId: `person-${i}`,
    }));

    // Deterministic LCG RNG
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
        // Never repeats any pin from the previous tick when enough unseen pins exist (5 - 2 >= 2)
        for (const id of next) {
          expect(current).not.toContain(id);
          seen.add(id);
        }
        current = next;
      }

      // All 5 pins get turns over time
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
    // Must include bob (distinct contributor) AND rotate alice away from a1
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
    // Carol was unseen last tick and is a distinct contributor from Alice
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
