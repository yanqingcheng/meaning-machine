import countries from "world-countries";
import type { HonestPlace, EntryKind } from "./model";

export type PlaceOption = {
  label: string;
  code: string | null;
  lat: number;
  lng: number;
  km: number;
  precision: "city" | "region" | "country";
};

export type ResolvedPlaceInput = {
  publicLabel: string;
  countryCode: string | null;
  lat: number;
  lng: number;
  precision: "city" | "region" | "country";
  precisionKm: number;
};

type ExtraRow = [label: string, code: string | null, lat: number, lng: number, km: number];

const extras: ExtraRow[] = [
  // Original 10 entries (labels and coordinates preserved verbatim)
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

  // East Asia
  ["Tokyo, Japan", "JP", 35.7, 139.7, 50],
  ["Osaka, Japan", "JP", 34.7, 135.5, 35],
  ["Sapporo, Japan", "JP", 43.1, 141.3, 35],
  ["Fukuoka, Japan", "JP", 33.6, 130.4, 30],
  ["Okinawa, Japan", "JP", 26.3, 127.8, 160],
  ["Hokkaido, Japan", "JP", 43.2, 142.9, 280],
  ["Seoul, South Korea", "KR", 37.6, 127, 45],
  ["Busan, South Korea", "KR", 35.2, 129.1, 35],
  ["Jeju Island, South Korea", "KR", 33.4, 126.5, 150],
  ["Taipei, Taiwan", "TW", 25, 121.6, 30],
  ["Tainan, Taiwan", "TW", 23, 120.2, 30],
  ["Kaohsiung, Taiwan", "TW", 22.6, 120.3, 30],
  ["Hong Kong", "HK", 22.3, 114.2, 30],
  ["Beijing, China", "CN", 39.9, 116.4, 50],
  ["Chengdu, China", "CN", 30.7, 104.1, 45],
  ["Shenzhen, China", "CN", 22.5, 114.1, 40],
  ["Guangzhou, China", "CN", 23.1, 113.3, 45],
  ["Hangzhou, China", "CN", 30.3, 120.2, 40],
  ["Nanjing, China", "CN", 32.1, 118.8, 40],
  ["Xi'an, China", "CN", 34.3, 108.9, 40],
  ["Chongqing, China", "CN", 29.6, 106.5, 45],
  ["Wuhan, China", "CN", 30.6, 114.3, 45],
  ["Kunming, China", "CN", 25, 102.7, 35],
  ["Yunnan, China", "CN", 25, 101.5, 360],
  ["Ulaanbaatar, Mongolia", "MN", 47.9, 106.9, 35],

  // Southeast Asia
  ["Singapore", "SG", 1.35, 103.8, 25],
  ["Bangkok, Thailand", "TH", 13.8, 100.5, 45],
  ["Chiang Mai, Thailand", "TH", 18.8, 99, 30],
  ["Hanoi, Vietnam", "VN", 21, 105.8, 35],
  ["Ho Chi Minh City, Vietnam", "VN", 10.8, 106.7, 45],
  ["Da Nang, Vietnam", "VN", 16.1, 108.2, 30],
  ["Kuala Lumpur, Malaysia", "MY", 3.1, 101.7, 35],
  ["Penang, Malaysia", "MY", 5.4, 100.3, 30],
  ["Jakarta, Indonesia", "ID", -6.2, 106.8, 50],
  ["Yogyakarta, Indonesia", "ID", -7.8, 110.4, 30],
  ["Bali, Indonesia", "ID", -8.4, 115.2, 150],
  ["Manila, Philippines", "PH", 14.6, 121, 45],
  ["Cebu, Philippines", "PH", 10.3, 123.9, 35],
  ["Phnom Penh, Cambodia", "KH", 11.6, 104.9, 30],
  ["Yangon, Myanmar", "MM", 16.8, 96.2, 35],

  // South & Central Asia
  ["Mumbai, India", "IN", 19.1, 72.9, 45],
  ["Bengaluru, India", "IN", 13, 77.6, 40],
  ["Delhi, India", "IN", 28.6, 77.2, 50],
  ["Kolkata, India", "IN", 22.6, 88.4, 40],
  ["Chennai, India", "IN", 13.1, 80.3, 40],
  ["Hyderabad, India", "IN", 17.4, 78.5, 40],
  ["Pune, India", "IN", 18.5, 73.9, 35],
  ["Jaipur, India", "IN", 26.9, 75.8, 35],
  ["Goa, India", "IN", 15.4, 74, 150],
  ["Kerala, India", "IN", 10.5, 76.3, 250],
  ["Kathmandu, Nepal", "NP", 27.7, 85.3, 30],
  ["Himalayas", null, 28, 86, 400],
  ["Colombo, Sri Lanka", "LK", 6.9, 79.9, 30],
  ["Dhaka, Bangladesh", "BD", 23.8, 90.4, 40],
  ["Karachi, Pakistan", "PK", 24.9, 67, 45],
  ["Lahore, Pakistan", "PK", 31.5, 74.3, 40],
  ["Almaty, Kazakhstan", "KZ", 43.2, 76.9, 35],
  ["Tashkent, Uzbekistan", "UZ", 41.3, 69.2, 35],

  // Middle East & Caucasus
  ["Istanbul, Turkey", "TR", 41, 29, 45],
  ["Ankara, Turkey", "TR", 39.9, 32.9, 35],
  ["Izmir, Turkey", "TR", 38.4, 27.1, 35],
  ["Cappadocia, Turkey", "TR", 38.6, 34.8, 160],
  ["Tbilisi, Georgia", "GE", 41.7, 44.8, 30],
  ["Yerevan, Armenia", "AM", 40.2, 44.5, 30],
  ["Baku, Azerbaijan", "AZ", 40.4, 49.9, 35],
  ["Dubai, UAE", "AE", 25.2, 55.3, 40],
  ["Abu Dhabi, UAE", "AE", 24.5, 54.4, 40],
  ["Doha, Qatar", "QA", 25.3, 51.5, 30],
  ["Riyadh, Saudi Arabia", "SA", 24.7, 46.7, 45],
  ["Muscat, Oman", "OM", 23.6, 58.4, 35],
  ["Amman, Jordan", "JO", 31.9, 35.9, 30],
  ["Beirut, Lebanon", "LB", 33.9, 35.5, 25],
  ["Tel Aviv, Israel", "IL", 32.1, 34.8, 30],
  ["Jerusalem", null, 31.8, 35.2, 25],
  ["Tehran, Iran", "IR", 35.7, 51.4, 45],

  // Western & Northern Europe
  ["Edinburgh, UK", "GB", 55.9, -3.2, 30],
  ["Manchester, UK", "GB", 53.5, -2.2, 35],
  ["Bristol, UK", "GB", 51.5, -2.6, 25],
  ["Oxford, UK", "GB", 51.8, -1.3, 25],
  ["Cambridge, UK", "GB", 52.2, 0.1, 25],
  ["Glasgow, UK", "GB", 55.9, -4.3, 30],
  ["Scottish Highlands", "GB", 57.5, -4.8, 220],
  ["Cornwall, UK", "GB", 50.3, -5, 150],
  ["Dublin, Ireland", "IE", 53.3, -6.3, 30],
  ["Galway, Ireland", "IE", 53.3, -9.1, 25],
  ["Paris, France", "FR", 48.9, 2.4, 40],
  ["Lyon, France", "FR", 45.8, 4.8, 30],
  ["Marseille, France", "FR", 43.3, 5.4, 30],
  ["Bordeaux, France", "FR", 44.8, -0.6, 30],
  ["Nice, France", "FR", 43.7, 7.3, 25],
  ["Provence, France", "FR", 43.9, 5.6, 180],
  ["Brittany, France", "FR", 48.2, -2.9, 190],
  ["French Alps", "FR", 45.5, 6.4, 200],
  ["Berlin, Germany", "DE", 52.5, 13.4, 40],
  ["Munich, Germany", "DE", 48.1, 11.6, 35],
  ["Hamburg, Germany", "DE", 53.6, 10, 35],
  ["Frankfurt, Germany", "DE", 50.1, 8.7, 30],
  ["Cologne, Germany", "DE", 50.9, 7, 30],
  ["Bavaria, Germany", "DE", 48.8, 11.5, 240],
  ["Amsterdam, Netherlands", "NL", 52.4, 4.9, 30],
  ["Rotterdam, Netherlands", "NL", 51.9, 4.5, 25],
  ["Brussels, Belgium", "BE", 50.8, 4.4, 30],
  ["Antwerp, Belgium", "BE", 51.2, 4.4, 25],
  ["Zurich, Switzerland", "CH", 47.4, 8.5, 25],
  ["Geneva, Switzerland", "CH", 46.2, 6.1, 25],
  ["Swiss Alps", "CH", 46.6, 8.2, 180],
  ["Vienna, Austria", "AT", 48.2, 16.4, 35],
  ["Stockholm, Sweden", "SE", 59.3, 18.1, 35],
  ["Gothenburg, Sweden", "SE", 57.7, 12, 30],
  ["Copenhagen, Denmark", "DK", 55.7, 12.6, 30],
  ["Oslo, Norway", "NO", 59.9, 10.8, 30],
  ["Bergen, Norway", "NO", 60.4, 5.3, 25],
  ["Norwegian Fjords", "NO", 61.5, 6.5, 260],
  ["Helsinki, Finland", "FI", 60.2, 24.9, 30],
  ["Reykjavik, Iceland", "IS", 64.1, -21.9, 25],

  // Southern, Central & Eastern Europe
  ["Lisbon, Portugal", "PT", 38.7, -9.1, 30],
  ["Porto, Portugal", "PT", 41.2, -8.6, 25],
  ["Madrid, Spain", "ES", 40.4, -3.7, 40],
  ["Seville, Spain", "ES", 37.4, -6, 30],
  ["Valencia, Spain", "ES", 39.5, -0.4, 30],
  ["Bilbao, Spain", "ES", 43.3, -2.9, 25],
  ["Andalusia, Spain", "ES", 37.5, -4.6, 260],
  ["Rome, Italy", "IT", 41.9, 12.5, 40],
  ["Milan, Italy", "IT", 45.5, 9.2, 35],
  ["Florence, Italy", "IT", 43.8, 11.3, 25],
  ["Venice, Italy", "IT", 45.4, 12.3, 25],
  ["Naples, Italy", "IT", 40.8, 14.3, 30],
  ["Tuscany, Italy", "IT", 43.4, 11.1, 180],
  ["Sicily, Italy", "IT", 37.6, 14.1, 190],
  ["Athens, Greece", "GR", 38, 23.7, 35],
  ["Crete, Greece", "GR", 35.2, 24.9, 170],
  ["Prague, Czechia", "CZ", 50.1, 14.4, 30],
  ["Warsaw, Poland", "PL", 52.2, 21, 35],
  ["Krakow, Poland", "PL", 50.1, 19.9, 30],
  ["Budapest, Hungary", "HU", 47.5, 19, 35],
  ["Bucharest, Romania", "RO", 44.4, 26.1, 35],
  ["Sofia, Bulgaria", "BG", 42.7, 23.3, 30],
  ["Belgrade, Serbia", "RS", 44.8, 20.5, 30],
  ["Zagreb, Croatia", "HR", 45.8, 16, 30],
  ["Ljubljana, Slovenia", "SI", 46.1, 14.5, 25],
  ["Tallinn, Estonia", "EE", 59.4, 24.8, 25],
  ["Riga, Latvia", "LV", 57, 24.1, 25],
  ["Vilnius, Lithuania", "LT", 54.7, 25.3, 25],
  ["Kyiv, Ukraine", "UA", 50.5, 30.5, 40],
  ["Moscow, Russia", "RU", 55.8, 37.6, 50],
  ["St. Petersburg, Russia", "RU", 59.9, 30.3, 45],

  // Africa
  ["Cairo, Egypt", "EG", 30, 31.2, 45],
  ["Alexandria, Egypt", "EG", 31.2, 29.9, 35],
  ["Casablanca, Morocco", "MA", 33.6, -7.6, 35],
  ["Marrakech, Morocco", "MA", 31.6, -8, 30],
  ["Atlas Mountains", "MA", 31.5, -6.5, 320],
  ["Tunis, Tunisia", "TN", 36.8, 10.2, 30],
  ["Algiers, Algeria", "DZ", 36.8, 3.1, 35],
  ["Lagos, Nigeria", "NG", 6.5, 3.4, 45],
  ["Abuja, Nigeria", "NG", 9.1, 7.5, 35],
  ["Accra, Ghana", "GH", 5.6, -0.2, 35],
  ["Dakar, Senegal", "SN", 14.7, -17.4, 30],
  ["Abidjan, Côte d'Ivoire", "CI", 5.3, -4, 35],
  ["Addis Ababa, Ethiopia", "ET", 9, 38.7, 35],
  ["Kampala, Uganda", "UG", 0.3, 32.6, 30],
  ["Kigali, Rwanda", "RW", -1.9, 30.1, 25],
  ["Dar es Salaam, Tanzania", "TZ", -6.8, 39.3, 35],
  ["Zanzibar, Tanzania", "TZ", -6.2, 39.3, 150],
  ["Cape Town, South Africa", "ZA", -33.9, 18.4, 40],
  ["Johannesburg, South Africa", "ZA", -26.2, 28, 45],
  ["Durban, South Africa", "ZA", -29.9, 31, 35],
  ["Lusaka, Zambia", "ZM", -15.4, 28.3, 30],
  ["Harare, Zimbabwe", "ZW", -17.8, 31, 30],
  ["Windhoek, Namibia", "NA", -22.6, 17.1, 30],
  ["Antananarivo, Madagascar", "MG", -18.9, 47.5, 30],

  // North America
  ["San Francisco, USA", "US", 37.8, -122.4, 35],
  ["Los Angeles, USA", "US", 34.1, -118.2, 50],
  ["Seattle, USA", "US", 47.6, -122.3, 35],
  ["Chicago, USA", "US", 41.9, -87.6, 45],
  ["Boston, USA", "US", 42.4, -71.1, 35],
  ["Austin, USA", "US", 30.3, -97.7, 35],
  ["Washington, D.C., USA", "US", 38.9, -77, 35],
  ["Philadelphia, USA", "US", 40, -75.2, 35],
  ["Miami, USA", "US", 25.8, -80.2, 35],
  ["Atlanta, USA", "US", 33.7, -84.4, 40],
  ["New Orleans, USA", "US", 30, -90.1, 30],
  ["Denver, USA", "US", 39.7, -105, 35],
  ["Portland, USA", "US", 45.5, -122.7, 30],
  ["San Diego, USA", "US", 32.7, -117.2, 35],
  ["Minneapolis, USA", "US", 45, -93.3, 35],
  ["Detroit, USA", "US", 42.3, -83, 35],
  ["Honolulu, USA", "US", 21.3, -157.9, 30],
  ["New England, USA", "US", 43.5, -71.5, 280],
  ["Pacific Northwest", null, 46.5, -122.5, 350],
  ["California Coast, USA", "US", 36.2, -121.5, 320],
  ["American Southwest", "US", 35, -110, 400],
  ["Appalachian Mountains", "US", 37, -81, 350],
  ["Toronto, Canada", "CA", 43.7, -79.4, 40],
  ["Montreal, Canada", "CA", 45.5, -73.6, 35],
  ["Ottawa, Canada", "CA", 45.4, -75.7, 30],
  ["Calgary, Canada", "CA", 51, -114.1, 35],
  ["Quebec City, Canada", "CA", 46.8, -71.2, 30],
  ["Halifax, Canada", "CA", 44.6, -63.6, 30],
  ["Nova Scotia, Canada", "CA", 45, -63.3, 240],

  // Latin America & Caribbean
  ["Mexico City, Mexico", "MX", 19.4, -99.1, 45],
  ["Oaxaca, Mexico", "MX", 17.1, -96.7, 30],
  ["Guadalajara, Mexico", "MX", 20.7, -103.3, 35],
  ["Monterrey, Mexico", "MX", 25.7, -100.3, 35],
  ["Mérida, Mexico", "MX", 21, -89.6, 30],
  ["Yucatán, Mexico", "MX", 20.7, -89, 240],
  ["Havana, Cuba", "CU", 23.1, -82.4, 30],
  ["San Juan, Puerto Rico", "PR", 18.5, -66.1, 25],
  ["Kingston, Jamaica", "JM", 18, -76.8, 25],
  ["San José, Costa Rica", "CR", 9.9, -84.1, 25],
  ["Panama City, Panama", "PA", 9, -79.5, 30],
  ["Bogotá, Colombia", "CO", 4.7, -74.1, 40],
  ["Medellín, Colombia", "CO", 6.2, -75.6, 30],
  ["Cartagena, Colombia", "CO", 10.4, -75.5, 25],
  ["Lima, Peru", "PE", -12, -77, 40],
  ["Cusco, Peru", "PE", -13.5, -72, 25],
  ["Quito, Ecuador", "EC", -0.2, -78.5, 30],
  ["La Paz, Bolivia", "BO", -16.5, -68.1, 30],
  ["Santiago, Chile", "CL", -33.4, -70.7, 40],
  ["Valparaíso, Chile", "CL", -33, -71.6, 25],
  ["Buenos Aires, Argentina", "AR", -34.6, -58.4, 45],
  ["Córdoba, Argentina", "AR", -31.4, -64.2, 35],
  ["Mendoza, Argentina", "AR", -32.9, -68.8, 30],
  ["Montevideo, Uruguay", "UY", -34.9, -56.2, 30],
  ["Rio de Janeiro, Brazil", "BR", -22.9, -43.2, 40],
  ["Salvador, Brazil", "BR", -13, -38.5, 35],
  ["Belo Horizonte, Brazil", "BR", -19.9, -43.9, 35],
  ["Curitiba, Brazil", "BR", -25.4, -49.3, 35],
  ["Patagonia", null, -45, -70, 400],
  ["Andes", null, -18, -69, 400],
  ["Amazon Basin", null, -3.5, -62, 400],

  // Oceania
  ["Sydney, Australia", "AU", -33.9, 151.2, 45],
  ["Brisbane, Australia", "AU", -27.5, 153, 40],
  ["Perth, Australia", "AU", -32, 115.9, 40],
  ["Adelaide, Australia", "AU", -34.9, 138.6, 35],
  ["Hobart, Australia", "AU", -42.9, 147.3, 25],
  ["Tasmania, Australia", "AU", -42, 146.6, 220],
  ["Auckland, New Zealand", "NZ", -36.8, 174.8, 35],
  ["Wellington, New Zealand", "NZ", -41.3, 174.8, 25],
  ["Christchurch, New Zealand", "NZ", -43.5, 172.6, 30],
  ["South Island, New Zealand", "NZ", -43.5, 170.5, 320],
  ["Suva, Fiji", "FJ", -18.1, 178.4, 25],
  ["Tahiti, French Polynesia", "PF", -17.7, -149.4, 150],
];

const countryNameByCode = new Map<string, string>();
const countryPlaceByCode = new Map<string, PlaceOption>();
for (const c of countries) {
  if (!c.cca2 || !c.name?.common) continue;
  countryNameByCode.set(c.cca2, c.name.common);
  const [lat, lng] = c.latlng;
  if (!Number.isFinite(lat + lng)) continue;
  countryPlaceByCode.set(c.cca2, {
    label: c.name.common,
    code: c.cca2,
    lat,
    lng,
    km: Math.max(25, Number.isFinite(c.area) && c.area > 0 ? Math.round(Math.sqrt(c.area)) : 25),
    precision: "country",
  });
}

const seen = new Set<string>();
export const places: PlaceOption[] = [];

for (const [label, code, lat, lng, km] of extras) {
  if (seen.has(label)) continue;
  seen.add(label);
  places.push({
    label,
    code,
    lat,
    lng,
    km,
    precision: km > 100 ? "region" : "city",
  });
}

for (const c of countries) {
  const [lat, lng] = c.latlng;
  if (!Number.isFinite(lat + lng) || seen.has(c.name.common)) continue;
  seen.add(c.name.common);
  places.push({
    label: c.name.common,
    code: c.cca2,
    lat,
    lng,
    km: Math.max(25, Number.isFinite(c.area) && c.area > 0 ? Math.round(Math.sqrt(c.area)) : 25),
    precision: "country",
  });
}

places.sort((a, b) => a.label.localeCompare(b.label, "en"));

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[øØ]/g, "o")
    .replace(/[łŁ]/g, "l")
    .replace(/ß/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const byLabel = new Map<string, PlaceOption>();
const searchIndex = places.map((option) => {
  byLabel.set(option.label, option);
  const foldedLabel = fold(option.label);
  const foldedPrimary = fold(option.label.split(",")[0] ?? "");
  const countryName = option.code ? countryNameByCode.get(option.code) ?? "" : "";
  const foldedCountry = fold(countryName);
  const foldedAll = foldedCountry && !foldedLabel.includes(foldedCountry)
    ? foldedLabel + " " + foldedCountry
    : foldedLabel;
  return {
    option,
    foldedLabel,
    foldedPrimary,
    foldedCountry,
    foldedAll,
    codeLower: option.code?.toLowerCase() ?? "",
  };
});

export function searchPlaces(query: string, limit = 12): PlaceOption[] {
  if (limit <= 0) return [];
  if (!query.trim()) return places.slice(0, limit);
  const q = fold(query);
  if (!q) return [];
  const tokens = q.split(" ");
  const ranked: Array<{ score: number; option: PlaceOption }> = [];
  for (const item of searchIndex) {
    let score = -1;
    if (item.foldedLabel === q) score = 0;
    else if (item.foldedLabel.startsWith(q)) score = 1;
    else if (item.foldedLabel.includes(" " + q)) score = 2;
    else if (item.foldedLabel.includes(q)) score = 3;
    else if (
      (item.codeLower && item.codeLower === q) ||
      (item.foldedCountry && item.foldedCountry.startsWith(q)) ||
      tokens.every((t) => item.foldedAll.includes(t))
    )
      score = 4;
    if (score >= 0) ranked.push({ score, option: item.option });
  }
  ranked.sort((a, b) => a.score - b.score || a.option.label.localeCompare(b.option.label, "en"));
  return ranked.slice(0, limit).map((r) => r.option);
}

function relationFor(kind: EntryKind): HonestPlace["relation"] {
  return kind === "ideal" ? "imagined_here" : kind === "memory" ? "happened_here" : "wished_here";
}

function roundCoarseCoord(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function tryExactPlace(kind: EntryKind, label: string): HonestPlace | null {
  const trimmed = label.trim();
  if (!trimmed) return null;
  const p = byLabel.get(trimmed);
  if (!p) return null;
  return {
    originalText: trimmed,
    publicLabel: p.label,
    countryCode: p.code,
    lat: p.lat,
    lng: p.lng,
    precisionKm: p.km,
    precision: p.precision,
    relation: relationFor(kind),
  };
}

const COARSE_FORBIDDEN_DIGITS = /[0-9\uFF10-\uFF19]/;
const COARSE_FORBIDDEN_CONTACT = /@|https?:\/\/|www\.|mailto:/i;
const COARSE_FORBIDDEN_COORDS = /[°′″]|[(\uFF08][^)\uFF09]*[^\p{L}\s][^)\uFF09]*[)\uFF09]/u;
const COARSE_FORBIDDEN_MARKERS =
  /\b(street|road|rd\.?|avenue|ave\.?|boulevard|blvd\.?|lane|ln\.?|drive|dr\.?(?!\s+congo\b)|court|ct\.?|close|way|terrace|alley|flat|apartment|apt\.?|suite|unit|floor|house|postcode|zip\s*code)\b/i;
const COARSE_FORBIDDEN_ST = /(?<!^)\bst(?:\.(?!\w)|(?=\s*(?:,|$)))/i;

export function isCoarsePublicLabel(label: string): boolean {
  const trimmed = label.replace(/\s+/g, " ").trim();
  if (!trimmed || trimmed.length > 80) return false;
  if (byLabel.has(trimmed)) return true;
  if (COARSE_FORBIDDEN_DIGITS.test(trimmed)) return false;
  if (COARSE_FORBIDDEN_CONTACT.test(trimmed)) return false;
  if (COARSE_FORBIDDEN_COORDS.test(trimmed)) return false;
  if (COARSE_FORBIDDEN_MARKERS.test(trimmed)) return false;
  if (COARSE_FORBIDDEN_ST.test(trimmed)) return false;
  return true;
}

export function matchClosePlace(raw: string): ResolvedPlaceInput | null {
  const trimmed = raw.trim();
  if (trimmed.length < 3) return null;
  const q = fold(trimmed);
  if (q.length < 3) return null;
  const match =
    searchIndex.find((item) => item.foldedLabel === q)?.option ??
    searchIndex.find((item) => item.foldedPrimary.length >= 3 && item.foldedPrimary === q)?.option ??
    searchIndex.find((item) => item.option.precision === "country" && item.foldedCountry === q)?.option;
  if (!match) return null;
  return {
    publicLabel: match.label,
    countryCode: match.code,
    lat: match.lat,
    lng: match.lng,
    precision: match.precision,
    precisionKm: match.km,
  };
}

export function coerceHonestPlace(
  kind: EntryKind,
  originalText: string,
  resolved: ResolvedPlaceInput | null,
): HonestPlace | null {
  if (!resolved) return null;
  const publicLabel =
    typeof resolved.publicLabel === "string"
      ? resolved.publicLabel.replace(/\u2014/g, ", ").replace(/\s+/g, " ").trim()
      : "";
  if (!publicLabel || publicLabel.length > 80) return null;
  if (
    typeof resolved.lat !== "number" ||
    !Number.isFinite(resolved.lat) ||
    resolved.lat < -90 ||
    resolved.lat > 90
  ) {
    return null;
  }
  if (
    typeof resolved.lng !== "number" ||
    !Number.isFinite(resolved.lng) ||
    resolved.lng < -180 ||
    resolved.lng > 180
  ) {
    return null;
  }
  if (
    resolved.precision !== "city" &&
    resolved.precision !== "region" &&
    resolved.precision !== "country"
  ) {
    return null;
  }
  const rawCode =
    typeof resolved.countryCode === "string" ? resolved.countryCode.trim().toUpperCase() : "";
  const countryCode = rawCode && countryNameByCode.has(rawCode) ? rawCode : null;
  if (!isCoarsePublicLabel(publicLabel)) {
    const fallback = countryCode ? countryPlaceByCode.get(countryCode) : undefined;
    if (!fallback) return null;
    return {
      originalText: originalText.trim() || null,
      publicLabel: fallback.label,
      countryCode: fallback.code,
      lat: roundCoarseCoord(fallback.lat),
      lng: roundCoarseCoord(fallback.lng),
      precision: "country",
      precisionKm: fallback.km,
      relation: relationFor(kind),
    };
  }
  const minKm = resolved.precision === "region" ? 100 : 25;
  const rawKm =
    typeof resolved.precisionKm === "number" && Number.isFinite(resolved.precisionKm)
      ? Math.round(resolved.precisionKm)
      : minKm;
  const precisionKm = Math.max(minKm, Math.min(5000, rawKm));
  return {
    originalText: originalText.trim() || null,
    publicLabel,
    countryCode,
    lat: roundCoarseCoord(resolved.lat),
    lng: roundCoarseCoord(resolved.lng),
    precision: resolved.precision,
    precisionKm,
    relation: relationFor(kind),
  };
}

export function place(kind: EntryKind, label: string): HonestPlace | null {
  if (!label) return null;
  const p = byLabel.get(label);
  if (!p) throw new Error("Choose a coarse place");
  return {
    originalText: label,
    publicLabel: p.label,
    countryCode: p.code,
    lat: p.lat,
    lng: p.lng,
    precisionKm: p.km,
    precision: p.precision,
    relation: relationFor(kind),
  };
}
