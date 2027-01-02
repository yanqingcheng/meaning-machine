import { describe, expect, it } from "vitest";
import type { CardPalette, PublicAtlasPin } from "./model";
import { hexToOklch } from "./palette";
import {
  alpha2FromIsoNumeric,
  countryWashes,
  isoNumericByAlpha2,
  pinPigment,
} from "./globe";

function makePalette(primaryPigment: string, accentPigment: string): CardPalette {
  return {
    paperTint: "#f4f6f7",
    deepInk: "#14252e",
    mutedTone: "#4a5c66",
    primaryPigment,
    accentPigment,
    isDarkDominant: false,
  };
}

function makePin(overrides: Partial<PublicAtlasPin> & { id: string }): PublicAtlasPin {
  return {
    publicGroupId: "grp-" + overrides.id,
    kind: "memory",
    publishedAt: 1000,
    displayName: null,
    originalLanguage: "en",
    originalText: "A quiet moment.",
    translations: {},
    spriteUrl: "/api/assets/public/" + overrides.id + "/sprite.webp",
    spritePalette: null,
    cardImageUrl: null,
    cardThumbUrl: null,
    cardPalette: null,
    photoUrl: null,
    place: null,
    time: null,
    ...overrides,
  };
}

describe("isoNumericByAlpha2 and alpha2FromIsoNumeric", () => {
  it("maps major ISO alpha-2 country codes to 3-digit world-atlas numeric IDs", () => {
    const expected: Record<string, string> = {
      JP: "392",
      GB: "826",
      US: "840",
      BR: "076",
      KE: "404",
      CN: "156",
      FR: "250",
      MX: "484",
      AU: "036",
    };
    for (const [alpha2, numeric] of Object.entries(expected)) {
      expect(isoNumericByAlpha2[alpha2]).toBe(numeric);
      expect(alpha2FromIsoNumeric(numeric)).toBe(alpha2);
    }
    expect(alpha2FromIsoNumeric(36)).toBe("AU");
    expect(alpha2FromIsoNumeric("76")).toBe("BR");
    expect(alpha2FromIsoNumeric(null)).toBeNull();
    expect(alpha2FromIsoNumeric("")).toBeNull();
  });
});

describe("pinPigment", () => {
  it("prefers spritePalette, falls back to cardPalette, and falls back deterministically by pin.id", () => {
    const sp = makePalette("#d94f30", "#2a4a9a");
    const cp = makePalette("#3c8d7a", "#e2a03f");

    expect(pinPigment(makePin({ id: "p1", spritePalette: sp, cardPalette: cp }))).toEqual({
      primary: "#d94f30",
      accent: "#2a4a9a",
    });

    expect(pinPigment(makePin({ id: "p2", spritePalette: null, cardPalette: cp }))).toEqual({
      primary: "#3c8d7a",
      accent: "#e2a03f",
    });

    const fallbackA = pinPigment(makePin({ id: "legacy-pin-42" }));
    const fallbackB = pinPigment(makePin({ id: "legacy-pin-42" }));
    expect(fallbackA).toEqual(fallbackB);
    expect(fallbackA.primary).toMatch(/^#[0-9a-f]{6}$/);
    expect(fallbackA.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(hexToOklch(fallbackA.primary)!.chroma).toBeGreaterThan(0.03);
    expect(hexToOklch(fallbackA.accent)!.chroma).toBeGreaterThan(0.03);
  });
});

describe("countryWashes dynamic country and regional gouache colouring", () => {
  it("computes a softened hue-preserving wash for a single-entry country", () => {
    const pin = makePin({
      id: "kyoto-1",
      spritePalette: makePalette("#d94f30", "#2a4a9a"),
      place: {
        publicLabel: "Kyoto, Japan",
        countryCode: "JP",
        lat: 35,
        lng: 135.8,
        precision: "city",
        precisionKm: 25,
      },
    });

    const washes = countryWashes([pin]);
    expect(washes.size).toBe(1);
    const jp = washes.get("JP")!;
    expect(jp.countryCode).toBe("JP");
    expect(jp.pinCount).toBe(1);
    expect(jp.spots).toHaveLength(1);
    expect(jp.spots[0]).toMatchObject({
      lat: 35,
      lng: 135.8,
      precisionKm: 25,
      weight: 1,
      primary: jp.dominantPrimary,
      accent: jp.dominantAccent,
    });

    const raw = hexToOklch("#d94f30")!;
    const softened = hexToOklch(jp.dominantPrimary)!;
    // Preserves hue character while softening saturation into matte gouache range
    expect(Math.cos(softened.hue - raw.hue)).toBeGreaterThan(0.98);
    expect(softened.chroma).toBeLessThanOrEqual(raw.chroma);
    expect(softened.chroma).toBeGreaterThan(0.05);
    expect(softened.light).toBeGreaterThanOrEqual(0.45);
    expect(softened.light).toBeLessThanOrEqual(0.77);
  });

  it("aggregates multi-entry large countries into distinct regional spots without turning muddy grey", () => {
    const pins: PublicAtlasPin[] = [
      makePin({
        id: "nyc-1",
        spritePalette: makePalette("#2a4a9a", "#e2a03f"),
        place: {
          publicLabel: "New York City, USA",
          countryCode: "US",
          lat: 40.7,
          lng: -74,
          precision: "city",
          precisionKm: 45,
        },
      }),
      makePin({
        id: "nyc-2",
        spritePalette: makePalette("#2e5ca8", "#d96d43"),
        place: {
          publicLabel: "New York City, USA",
          countryCode: "US",
          lat: 40.7,
          lng: -74,
          precision: "city",
          precisionKm: 45,
        },
      }),
      makePin({
        id: "sf-1",
        spritePalette: makePalette("#d94f30", "#3c8d7a"),
        place: {
          publicLabel: "San Francisco, USA",
          countryCode: "US",
          lat: 37.8,
          lng: -122.4,
          precision: "city",
          precisionKm: 35,
        },
      }),
      makePin({
        id: "seattle-1",
        spritePalette: makePalette("#3c8d7a", "#e2a03f"),
        place: {
          publicLabel: "Seattle, USA",
          countryCode: "US",
          lat: 47.6,
          lng: -122.3,
          precision: "city",
          precisionKm: 35,
        },
      }),
    ];

    const washes = countryWashes(pins);
    expect(washes.size).toBe(1);
    const us = washes.get("US")!;
    expect(us.pinCount).toBe(4);
    expect(us.spots).toHaveLength(3);

    // Highest-weight spot (NYC with 2 pins) comes first
    expect(us.spots[0].weight).toBe(2);
    expect(us.spots[0].lat).toBe(40.7);
    expect(us.spots[0].lng).toBe(-74);

    // Each city spot preserves its own regional pigment hue
    const sfSpot = us.spots.find((s) => s.lat === 37.8)!;
    const seattleSpot = us.spots.find((s) => s.lat === 47.6)!;
    expect(Math.cos(hexToOklch(sfSpot.primary)!.hue - hexToOklch("#d94f30")!.hue)).toBeGreaterThan(
      0.95,
    );
    expect(
      Math.cos(hexToOklch(seattleSpot.primary)!.hue - hexToOklch("#3c8d7a")!.hue),
    ).toBeGreaterThan(0.95);

    // Dominant country wash stays vivid rather than collapsing to muddy grey
    expect(hexToOklch(us.dominantPrimary)!.chroma).toBeGreaterThan(0.05);
    expect(hexToOklch(us.dominantAccent)!.chroma).toBeGreaterThan(0.05);
  });

  it("ignores unplaced pins and supranational regions without a countryCode", () => {
    const pins: PublicAtlasPin[] = [
      makePin({
        id: "nowhere",
        spritePalette: makePalette("#d94f30", "#2a4a9a"),
        place: null,
      }),
      makePin({
        id: "himalayas",
        spritePalette: makePalette("#3c8d7a", "#e2a03f"),
        place: {
          publicLabel: "Himalayas",
          countryCode: null,
          lat: 28,
          lng: 86,
          precision: "region",
          precisionKm: 400,
        },
      }),
      makePin({
        id: "oaxaca",
        spritePalette: null,
        cardPalette: null,
        place: {
          publicLabel: "Oaxaca, Mexico",
          countryCode: "MX",
          lat: 17.1,
          lng: -96.7,
          precision: "city",
          precisionKm: 30,
        },
      }),
    ];

    const washes = countryWashes(pins);
    expect(washes.size).toBe(1);
    expect(washes.has("MX")).toBe(true);
    // Even a legacy pin with no palettes gives Mexico a real gouache fill, never blank/grey
    expect(hexToOklch(washes.get("MX")!.dominantPrimary)!.chroma).toBeGreaterThan(0.03);
  });

  it("keeps earthy muted pigments like #905530 rich and legible on small countries", () => {
    const pin = makePin({
      id: "gb-roast",
      spritePalette: makePalette("#905530", "#4b7a6b"),
      place: {
        publicLabel: "United Kingdom",
        countryCode: "GB",
        lat: 54,
        lng: -2,
        precision: "country",
        precisionKm: 400,
      },
    });

    const washes = countryWashes([pin]);
    const gb = washes.get("GB")!;
    const raw = hexToOklch("#905530")!;
    const washed = hexToOklch(gb.dominantPrimary)!;

    // Retains earthy chroma and warm depth without washing out to near-white or turning neon
    expect(Math.cos(washed.hue - raw.hue)).toBeGreaterThan(0.98);
    expect(washed.chroma).toBeGreaterThan(0.08);
    expect(washed.chroma).toBeLessThanOrEqual(0.155);
    expect(washed.light).toBeGreaterThanOrEqual(0.46);
    expect(washed.light).toBeLessThanOrEqual(0.58);
  });
});
