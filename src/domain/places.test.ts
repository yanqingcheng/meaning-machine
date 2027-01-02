import { describe, it, expect } from "vitest";
import { place, places, searchPlaces } from "./places";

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
});
