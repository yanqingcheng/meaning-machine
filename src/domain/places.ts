import countries from "world-countries";
import type { HonestPlace, EntryKind } from "./model";

type Location = {
  label: string;
  code: string;
  lat: number;
  lng: number;
  km: number;
  precision: "city" | "region" | "country";
};
const extras: [string, string, number, number, number][] = [
  ["Kyoto, Japan", "JP", 35, 135.8, 25],
  ["Northern Italy", "IT", 45, 10, 320],
  ["London, UK", "GB", 51.5, -0.1, 40],
  ["São Paulo, Brazil", "BR", -23.6, -46.6, 45],
  ["Vancouver, Canada", "CA", 49.3, -123.1, 35],
  ["Shanghai, China", "CN", 31.2, 121.5, 50],
  ["New York City, USA", "US", 40.7, -74, 45],
  ["Barcelona, Spain", "ES", 41.4, 2.2, 30],
  ["Nairobi, Kenya", "KE", -1.3, 36.8, 35],
  ["Melbourne, Australia", "AU", -37.8, 145, 50],
];
export const places: Location[] = extras.map(([label, code, lat, lng, km]) => ({
  label,
  code,
  lat,
  lng,
  km,
  precision: km > 100 ? "region" : "city",
}));
for (const c of countries) {
  const [lat, lng] = c.latlng;
  if (!Number.isFinite(lat + lng)) continue;
  places.push({
    label: c.name.common,
    code: c.cca2,
    lat,
    lng,
    km: Math.max(25, Math.round(Math.sqrt(c.area))),
    precision: "country",
  });
}
places.sort((a, b) => a.label.localeCompare(b.label, "en"));
export function place(kind: EntryKind, label: string): HonestPlace | null {
  if (!label) return null;
  const p = places.find((x) => x.label === label);
  if (!p) throw new Error("Choose a coarse place");
  return {
    originalText: label,
    publicLabel: p.label,
    countryCode: p.code,
    lat: p.lat,
    lng: p.lng,
    precisionKm: p.km,
    precision: p.precision,
    relation: kind === "ideal" ? "imagined_here" : kind === "memory" ? "happened_here" : "wished_here",
  };
}
