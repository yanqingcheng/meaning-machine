import { describe, it, expect } from "vitest";
import {
  coerceHonestPlace,
  isCoarsePublicLabel,
  matchClosePlace,
  place,
  places,
  searchPlaces,
  tryExactPlace,
} from "./places";

describe("global coarse places gazetteer", () => {
  it("preserves all 10 original labels and spans all inhabited continents", () => {
    const originals = [
      "Kyoto, Japan",
      "Northern Italy",
      "London, UK",
      "São Paulo, Brazil",
      "Vancouver, Canada",
      "Shanghai, China",
      "New York City, USA",
      "Barcelona, Spain",
      "Nairobi, Kenya",
      "Melbourne, Australia",
    ];
    for (const label of originals) {
      expect(place("memory", label)?.publicLabel).toBe(label);
    }
    const nonCountry = places.filter((p) => p.precision !== "country");
    expect(nonCountry.length).toBeGreaterThanOrEqual(200);
    expect(nonCountry.length).toBeLessThanOrEqual(260);
    expect(new Set(places.map((p) => p.label)).size).toBe(places.length);
  });

  it("enforces INV-3 coarse precision bounds and valid coordinates everywhere", () => {
    for (const p of places) {
      expect(p.lat).toBeGreaterThanOrEqual(-90);
      expect(p.lat).toBeLessThanOrEqual(90);
      expect(p.lng).toBeGreaterThanOrEqual(-180);
      expect(p.lng).toBeLessThanOrEqual(180);
      expect(p.km).toBeGreaterThanOrEqual(25);
      if (p.precision === "city") {
        expect(p.km).toBeGreaterThanOrEqual(25);
        expect(p.km).toBeLessThanOrEqual(50);
      } else if (p.precision === "region") {
        expect(p.km).toBeGreaterThanOrEqual(150);
        expect(p.km).toBeLessThanOrEqual(400);
      }
    }
  });

  it("supports accent- and case-insensitive searchPlaces across cities, regions, and countries", () => {
    expect(searchPlaces("sao paulo")[0]?.label).toBe("São Paulo, Brazil");
    expect(searchPlaces("bogota")[0]?.label).toBe("Bogotá, Colombia");
    expect(searchPlaces("ZÜRICH")[0]?.label).toBe("Zurich, Switzerland");
    expect(searchPlaces("kyot")[0]?.label).toBe("Kyoto, Japan");
    expect(searchPlaces("northern it")[0]?.label).toBe("Northern Italy");
    expect(searchPlaces("Japan", 20).map((p) => p.label)).toContain("Tokyo, Japan");
    expect(searchPlaces("United Kingdom", 20).map((p) => p.label)).toContain("London, UK");
    expect(searchPlaces("", 5)).toHaveLength(5);
    expect(searchPlaces("   ", 5)).toHaveLength(5);
    expect(searchPlaces("kyoto", 0)).toEqual([]);
    expect(searchPlaces("日本")).toEqual([]);
    expect(searchPlaces("中国")).toEqual([]);
  });

  it("keeps place() exact and strict for relations and rejects arbitrary strings", () => {
    expect(place("ideal", "Oaxaca, Mexico")).toMatchObject({
      publicLabel: "Oaxaca, Mexico",
      countryCode: "MX",
      precision: "city",
      relation: "imagined_here",
    });
    expect(place("wish_2027", "Patagonia")).toMatchObject({
      publicLabel: "Patagonia",
      precision: "region",
      relation: "wished_here",
    });
    expect(place("memory", "")).toBeNull();
    expect(() => place("memory", "sao paulo")).toThrow("Choose a coarse place");
    expect(() => place("memory", "221B Baker Street, London")).toThrow("Choose a coarse place");
  });

  it("supports non-throwing tryExactPlace and strict matchClosePlace helpers", () => {
    expect(tryExactPlace("ideal", "  Kyoto, Japan  ")).toMatchObject({
      originalText: "Kyoto, Japan",
      publicLabel: "Kyoto, Japan",
      countryCode: "JP",
      precision: "city",
      relation: "imagined_here",
    });
    expect(tryExactPlace("memory", "")).toBeNull();
    expect(tryExactPlace("memory", "Bath, UK")).toBeNull();

    expect(matchClosePlace("sao paulo")?.publicLabel).toBe("São Paulo, Brazil");
    expect(matchClosePlace("london")?.publicLabel).toBe("London, UK");
    expect(matchClosePlace("Kyoto")?.publicLabel).toBe("Kyoto, Japan");
    expect(matchClosePlace("kyoto, japan")?.publicLabel).toBe("Kyoto, Japan");
    expect(matchClosePlace("United Kingdom")?.publicLabel).toBe("United Kingdom");
    expect(matchClosePlace("Sing")).toBeNull();
    expect(matchClosePlace("Port")).toBeNull();
    expect(matchClosePlace("kyot")).toBeNull();
    expect(matchClosePlace("a")).toBeNull();
    expect(matchClosePlace("in my dreams")).toBeNull();
    expect(matchClosePlace("123 Main St")).toBeNull();
  });

  it("enforces independent code-level INV-3 coarsening in isCoarsePublicLabel and coerceHonestPlace", () => {
    for (const p of places) {
      expect(isCoarsePublicLabel(p.label)).toBe(true);
    }

    const allowedLabels = [
      "Barnet, North London",
      "Bath, UK",
      "St. Louis, USA",
      "St. Petersburg, Russia",
      "Saint-Malo, France",
      "New York City, USA",
      "São Paulo, Brazil",
      "箱根, 日本",
      "DR Congo",
    ];
    for (const label of allowedLabels) {
      expect(isCoarsePublicLabel(label)).toBe(true);
      const coerced = coerceHonestPlace("memory", label, {
        publicLabel: label,
        countryCode: null,
        lat: 35.2,
        lng: 139.1,
        precision: "city",
        precisionKm: 25,
      });
      expect(coerced?.publicLabel).toBe(label);
    }

    const blockedLabels = [
      "12 Example Street, AB1 2CD (51.12345, -0.23456)",
      "AB1 2CD",
      "94107",
      "東京都渋谷区１−２−３",
      "Baker St., London",
      "Baker St, London",
      "Oxford Rd., Reading",
      "My nan's house, Devon",
      "user@example.com",
      "https://example.com",
      "www.example.com",
      "London (N, W)",
      "51°N 0°W",
    ];
    for (const label of blockedLabels) {
      expect(isCoarsePublicLabel(label)).toBe(false);
    }

    // Fail-closed privacy fallback to canonical country entry when countryCode is valid
    const gbFallback = coerceHonestPlace(
      "memory",
      "12 Example Street, AB1 2CD (51.12345, -0.23456)",
      {
        publicLabel: "12 Example Street, AB1 2CD (51.12345, -0.23456)",
        countryCode: "GB",
        lat: 51.12345,
        lng: -0.23456,
        precision: "city",
        precisionKm: 25,
      },
    );
    const uk = places.find((p) => p.label === "United Kingdom")!;
    expect(gbFallback).toEqual({
      originalText: "12 Example Street, AB1 2CD (51.12345, -0.23456)",
      publicLabel: "United Kingdom",
      countryCode: "GB",
      lat: Math.round(uk.lat * 10) / 10,
      lng: Math.round(uk.lng * 10) / 10,
      precision: "country",
      precisionKm: uk.km,
      relation: "happened_here",
    });

    // Fail-closed privacy fallback to null when countryCode is absent or invalid
    expect(
      coerceHonestPlace("memory", "12 Example Street, AB1 2CD (51.12345, -0.23456)", {
        publicLabel: "12 Example Street, AB1 2CD (51.12345, -0.23456)",
        countryCode: null,
        lat: 51.12345,
        lng: -0.23456,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    // Blocks non-ASCII Unicode decimal digits (e.g. Arabic-Indic coordinates)
    expect(isCoarsePublicLabel("٥١٫١٢٣٤٥، −٠٫٢٣٤٥٦")).toBe(false);
    expect(
      coerceHonestPlace("memory", "٥١٫١٢٣٤٥، −٠٫٢٣٤٥٦", {
        publicLabel: "٥١٫١٢٣٤٥، −٠٫٢٣٤٥٦",
        countryCode: null,
        lat: 51.12345,
        lng: -0.23456,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("ideal", "Baker St., London", {
        publicLabel: "Baker St., London",
        countryCode: "GB",
        lat: 51.523,
        lng: -0.158,
        precision: "city",
        precisionKm: 25,
      }),
    ).toMatchObject({
      publicLabel: "United Kingdom",
      countryCode: "GB",
      precision: "country",
      relation: "imagined_here",
    });
  });

  it("enforces INV-3 rounding, precisionKm bounds, countryCode validation, and null handling in coerceHonestPlace", () => {
    // Rounds precise coordinates to 1 decimal place (~11 km grid) and avoids -0
    expect(
      coerceHonestPlace("ideal", "  Barnet, North London  ", {
        publicLabel: "  North London, UK  ",
        countryCode: "gb",
        lat: 51.65321,
        lng: -0.04,
        precision: "city",
        precisionKm: 5,
      }),
    ).toEqual({
      originalText: "Barnet, North London",
      publicLabel: "North London, UK",
      countryCode: "GB",
      lat: 51.7,
      lng: 0,
      precision: "city",
      precisionKm: 25,
      relation: "imagined_here",
    });

    // Clamps region precisionKm >= 100 and country precisionKm >= 25
    expect(
      coerceHonestPlace("memory", "a lake in Vermont", {
        publicLabel: "Vermont, USA",
        countryCode: "US",
        lat: 44.5588,
        lng: -72.5778,
        precision: "region",
        precisionKm: 40,
      }),
    ).toMatchObject({
      originalText: "a lake in Vermont",
      publicLabel: "Vermont, USA",
      countryCode: "US",
      lat: 44.6,
      lng: -72.6,
      precision: "region",
      precisionKm: 100,
      relation: "happened_here",
    });

    expect(
      coerceHonestPlace("wish_2027", "Iceland", {
        publicLabel: "Iceland",
        countryCode: "IS",
        lat: 64.9631,
        lng: -19.0208,
        precision: "country",
        precisionKm: 10,
      }),
    ).toMatchObject({
      precision: "country",
      precisionKm: 25,
      relation: "wished_here",
    });

    // Sanitizes invalid ISO country codes to null instead of storing bogus codes
    expect(
      coerceHonestPlace("memory", "Himalayas", {
        publicLabel: "Himalayas",
        countryCode: "XX",
        lat: 28.04,
        lng: 86.92,
        precision: "region",
        precisionKm: 400,
      }),
    ).toMatchObject({
      publicLabel: "Himalayas",
      countryCode: null,
      lat: 28,
      lng: 86.9,
      precisionKm: 400,
    });
    expect(
      coerceHonestPlace("memory", "Bath", {
        publicLabel: "Bath, UK",
        countryCode: "UK",
        lat: 51.38,
        lng: -2.36,
        precision: "city",
        precisionKm: 25,
      })?.countryCode,
    ).toBeNull();

    // Metaphorical / unmappable null input stays null
    expect(coerceHonestPlace("ideal", "in my dreams", null)).toBeNull();
    expect(coerceHonestPlace("memory", "anywhere by the sea", null)).toBeNull();

    // Rejects invalid coordinates, empty/overlong labels, and invalid precision
    expect(
      coerceHonestPlace("memory", "bad lat", {
        publicLabel: "Nowhere",
        countryCode: null,
        lat: 91,
        lng: 0,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("memory", "bad lng", {
        publicLabel: "Nowhere",
        countryCode: null,
        lat: 0,
        lng: -181,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("memory", "NaN coord", {
        publicLabel: "Nowhere",
        countryCode: null,
        lat: Number.NaN,
        lng: 0,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("memory", "empty label", {
        publicLabel: "   ",
        countryCode: null,
        lat: 10,
        lng: 10,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("memory", "long label", {
        publicLabel: "x".repeat(81),
        countryCode: null,
        lat: 10,
        lng: 10,
        precision: "city",
        precisionKm: 25,
      }),
    ).toBeNull();
    expect(
      coerceHonestPlace("memory", "bad precision", {
        publicLabel: "Bath, UK",
        countryCode: "GB",
        lat: 51.4,
        lng: -2.4,
        precision: "street" as unknown as "city",
        precisionKm: 25,
      }),
    ).toBeNull();
  });
});
