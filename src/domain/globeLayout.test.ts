import { geoContains, geoOrthographic } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { describe, expect, it } from "vitest";
import world from "world-atlas/countries-110m.json";
import { alpha2FromIsoNumeric } from "./globe";
import {
  buildSpotLayout,
  computeMinSep,
  computePinOffsets,
  shouldDrawLeaderLine,
  zoomBucketFor,
  type LandClassifier,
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
    // 375px phone globe (radius ~154px) at 1x zoom uses tight ~30.8px spacing
    const phone1x = computeMinSep(154, 1);
    expect(phone1x).toBeCloseTo(30.8, 1);
    expect(phone1x).toBeLessThan(34);

    // Tiny landscape globe clamps cleanly to 26px floor
    expect(computeMinSep(100, 1)).toBe(26);

    // Desktop globe at 1x zoom caps base at 36px and grows smoothly with zoom up to 46px
    expect(computeMinSep(300, 1)).toBe(36);
    expect(computeMinSep(300, 3)).toBe(43);
    expect(computeMinSep(300, 5)).toBe(46);
  });
});

describe("shouldDrawLeaderLine", () => {
  it("keeps symmetric phone pairs uncluttered while tethering pins pushed beyond 18px", () => {
    expect(shouldDrawLeaderLine(0, 0)).toBe(false);
    expect(shouldDrawLeaderLine(0, 16)).toBe(false);
    expect(shouldDrawLeaderLine(12, 12)).toBe(false);
    expect(shouldDrawLeaderLine(18.5, 0)).toBe(true);
    expect(shouldDrawLeaderLine(25, 20)).toBe(true);
  });
});

describe("computePinOffsets: land-aware symmetric pair placement", () => {
  it("places 2 co-located UK pins symmetrically along northern/southern Great Britain on a 375px phone (never 50px west in the Atlantic)", () => {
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
    });

    const a = offsets.get("chessboard")!;
    const b = offsets.get("turkey")!;

    // Strictly symmetric around the UK anchor
    expect(a.dx + b.dx).toBeCloseTo(0, 4);
    expect(a.dy + b.dy).toBeCloseTo(0, 4);

    // Neither pin is flung 50px west into the North Atlantic Ocean
    expect(Math.hypot(a.dx, a.dy)).toBeLessThan(18);
    expect(Math.hypot(b.dx, b.dy)).toBeLessThan(18);
    expect(Math.abs(a.dx)).toBeLessThan(Math.abs(a.dy)); // aligned along N-S Great Britain spine, not E-W ocean!

    // Separated cleanly by >= minSep
    const sep = Math.hypot(a.dx - b.dx, a.dy - b.dy);
    expect(sep).toBeGreaterThanOrEqual(computeMinSep(radius, 1));
  });

  it("places both co-located UK pins directly inside the GB polygon when GB spans the pair spacing", () => {
    const cx = 480;
    const cy = 300;
    const zoom = 1.5;
    const radius = 290 * zoom;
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
    });

    for (const pin of pins) {
      const off = offsets.get(pin.id)!;
      expect(classify(pin.ax + off.dx, pin.ay + off.dy, "GB")).toBe("own-country");
    }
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
});
