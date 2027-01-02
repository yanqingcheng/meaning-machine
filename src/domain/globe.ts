import countries from "world-countries";
import type { PublicAtlasPin } from "./model";
import { hexToOklch, oklchToHex, type OklchColor } from "./palette";

export type PinPigment = {
  primary: string;
  accent: string;
};

export type CountrySpot = {
  lat: number;
  lng: number;
  precisionKm: number;
  primary: string;
  accent: string;
  weight: number;
};

export type CountryWash = {
  countryCode: string;
  pinCount: number;
  dominantPrimary: string;
  dominantAccent: string;
  spots: CountrySpot[];
};

const FALLBACK_GOUACHE_PALETTE: ReadonlyArray<PinPigment> = [
  { primary: "#3b6e8c", accent: "#d98254" },
  { primary: "#c96846", accent: "#3a7a78" },
  { primary: "#4b8573", accent: "#dfa046" },
  { primary: "#5a6394", accent: "#d88d63" },
  { primary: "#b85d63", accent: "#4c8480" },
  { primary: "#c99242", accent: "#365f7a" },
  { primary: "#3a787e", accent: "#d4734d" },
  { primary: "#7c658a", accent: "#c79a4c" },
];

export const isoNumericByAlpha2: Record<string, string> = {};
export const alpha2ByIsoNumeric: Record<string, string> = {};

for (const c of countries) {
  const alpha2 = c.cca2?.trim().toUpperCase();
  const numeric = c.ccn3?.trim();
  if (!alpha2 || !numeric) continue;
  const padded = numeric.padStart(3, "0");
  isoNumericByAlpha2[alpha2] = padded;
  alpha2ByIsoNumeric[padded] = alpha2;
}

export function alpha2FromIsoNumeric(id: string | number | null | undefined): string | null {
  if (id === null || id === undefined) return null;
  const clean = String(id).trim();
  if (!clean) return null;
  return alpha2ByIsoNumeric[clean.padStart(3, "0")] ?? null;
}

function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function validHex(value: string | null | undefined): value is string {
  return typeof value === "string" && hexToOklch(value) !== null;
}

export function pinPigment(pin: PublicAtlasPin): PinPigment {
  const sp = pin.spritePalette;
  if (sp && validHex(sp.primaryPigment) && validHex(sp.accentPigment)) {
    return {
      primary: sp.primaryPigment,
      accent: sp.accentPigment,
    };
  }
  const cp = pin.cardPalette;
  if (cp && validHex(cp.primaryPigment) && validHex(cp.accentPigment)) {
    return {
      primary: cp.primaryPigment,
      accent: cp.accentPigment,
    };
  }
  const fallback = FALLBACK_GOUACHE_PALETTE[hashId(pin.id) % FALLBACK_GOUACHE_PALETTE.length];
  return { primary: fallback.primary, accent: fallback.accent };
}

function softenWash(color: OklchColor): string {
  // Keep calm matte gouache on vivid inputs while preserving earthy/muted pigments
  // (such as #905530 terracotta-umber) so small countries stay legible on cotton paper.
  const light = Math.min(0.73, Math.max(0.46, color.light * 0.86 + 0.58 * 0.14));
  const chroma = Math.min(
    0.152,
    color.chroma <= 0.11 ? color.chroma * 0.96 : 0.1056 + (color.chroma - 0.11) * 0.55,
  );
  return oklchToHex(light, chroma, color.hue);
}

function averageOklch(items: OklchColor[]): OklchColor {
  let sumW = 0;
  let sumL = 0;
  let sumA = 0;
  let sumB = 0;
  for (const c of items) {
    const w = 0.02 + c.chroma;
    sumW += w;
    sumL += w * c.light;
    sumA += w * c.chroma * Math.cos(c.hue);
    sumB += w * c.chroma * Math.sin(c.hue);
  }
  const meanA = sumA / sumW;
  const meanB = sumB / sumW;
  return {
    light: sumL / sumW,
    chroma: Math.hypot(meanA, meanB),
    hue: Math.atan2(meanB, meanA),
  };
}

function blendColors(hexes: string[]): OklchColor {
  const parsed: OklchColor[] = [];
  for (const hex of hexes) {
    const c = hexToOklch(hex);
    if (c) parsed.push(c);
  }
  if (parsed.length === 0) {
    return hexToOklch(FALLBACK_GOUACHE_PALETTE[0].primary)!;
  }
  if (parsed.length === 1) return parsed[0];

  let sumW = 0;
  let sumC = 0;
  for (const c of parsed) {
    const w = 0.02 + c.chroma;
    sumW += w;
    sumC += w * c.chroma;
  }
  const avgC = sumC / sumW;
  const blended = averageOklch(parsed);

  // Harmonious pigments blend smoothly in OKLab; opposing pigments fall back
  // to the strongest hue cluster so multi-city countries stay vivid rather than turning grey.
  if (avgC < 0.02 || blended.chroma >= avgC * 0.45) {
    return blended;
  }

  const sectorWeight = new Float64Array(12);
  const sectorChroma = new Float64Array(12);
  for (const c of parsed) {
    const deg = ((c.hue * 180) / Math.PI + 360) % 360;
    const sector = Math.floor(((deg + 15) % 360) / 30);
    const w = 0.02 + c.chroma;
    sectorWeight[sector] += w;
    sectorChroma[sector] += c.chroma;
  }

  let bestSector = 0;
  for (let s = 1; s < 12; s++) {
    if (
      sectorWeight[s] > sectorWeight[bestSector] + 1e-9 ||
      (Math.abs(sectorWeight[s] - sectorWeight[bestSector]) <= 1e-9 &&
        sectorChroma[s] > sectorChroma[bestSector])
    ) {
      bestSector = s;
    }
  }

  const centerHue = (bestSector * 30 * Math.PI) / 180;
  const cluster = parsed.filter((c) => Math.cos(c.hue - centerHue) >= 0.866);
  return averageOklch(cluster.length ? cluster : [parsed[0]]);
}

function chooseDominantAccent(
  dominantPrimary: OklchColor,
  primaries: string[],
  accents: string[],
): OklchColor {
  const contrasting: string[] = [];
  for (const hex of [...accents, ...primaries]) {
    const c = hexToOklch(hex);
    if (c && c.chroma >= 0.02 && Math.cos(c.hue - dominantPrimary.hue) < 0.5) {
      contrasting.push(hex);
    }
  }
  return blendColors(contrasting.length ? contrasting : accents);
}

type SpotBucket = {
  latSum: number;
  lngSum: number;
  precisionKmSum: number;
  primaries: string[];
  accents: string[];
  weight: number;
};

type CountryBucket = {
  pinCount: number;
  primaries: string[];
  accents: string[];
  spots: Map<string, SpotBucket>;
};

export function countryWashes(pins: PublicAtlasPin[]): Map<string, CountryWash> {
  const byCountry = new Map<string, CountryBucket>();

  for (const pin of pins) {
    const place = pin.place;
    if (!place) continue;
    const code = place.countryCode?.trim().toUpperCase();
    if (!code || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) continue;

    const pigment = pinPigment(pin);
    let bucket = byCountry.get(code);
    if (!bucket) {
      bucket = { pinCount: 0, primaries: [], accents: [], spots: new Map() };
      byCountry.set(code, bucket);
    }

    bucket.pinCount++;
    bucket.primaries.push(pigment.primary);
    bucket.accents.push(pigment.accent);

    const spotKey = `${(Math.round(place.lat * 10) / 10).toFixed(1)},${(Math.round(place.lng * 10) / 10).toFixed(1)}`;
    let spot = bucket.spots.get(spotKey);
    if (!spot) {
      spot = {
        latSum: 0,
        lngSum: 0,
        precisionKmSum: 0,
        primaries: [],
        accents: [],
        weight: 0,
      };
      bucket.spots.set(spotKey, spot);
    }
    spot.latSum += place.lat;
    spot.lngSum += place.lng;
    spot.precisionKmSum += Number.isFinite(place.precisionKm) && place.precisionKm > 0 ? place.precisionKm : 25;
    spot.primaries.push(pigment.primary);
    spot.accents.push(pigment.accent);
    spot.weight++;
  }

  const washes = new Map<string, CountryWash>();
  for (const [countryCode, bucket] of byCountry) {
    const mainColor = blendColors(bucket.primaries);
    const accentColor = chooseDominantAccent(mainColor, bucket.primaries, bucket.accents);

    const spots: CountrySpot[] = Array.from(bucket.spots.values(), (spot) => {
      const spotPrimary = blendColors(spot.primaries);
      const spotAccent = chooseDominantAccent(spotPrimary, spot.primaries, spot.accents);
      return {
        lat: Number((spot.latSum / spot.weight).toFixed(4)),
        lng: Number((spot.lngSum / spot.weight).toFixed(4)),
        precisionKm: Math.round(spot.precisionKmSum / spot.weight),
        primary: softenWash(spotPrimary),
        accent: softenWash(spotAccent),
        weight: spot.weight,
      };
    });

    spots.sort((a, b) => b.weight - a.weight || b.lat - a.lat || a.lng - b.lng);

    washes.set(countryCode, {
      countryCode,
      pinCount: bucket.pinCount,
      dominantPrimary: softenWash(mainColor),
      dominantAccent: softenWash(accentColor),
      spots,
    });
  }

  return washes;
}
