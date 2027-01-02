import sharp from "sharp";
import type { CardPalette, PublicAtlasPin, EntryKind } from "../../domain/model";
import { grid, honestTime } from "../../domain/policy";
import { place } from "../../domain/places";
import { publish, put, publicUrl, snapshotKey, read } from ".";
const charms = [
  '<path fill="#e68b58" d="M17 41h56q1 42-27 42T17 41"/><path stroke="#df7345" stroke-width="7" fill="none" d="M70 45Q97 43 86 61L69 65"/><ellipse cx="45" cy="41" rx="28" ry="7" fill="#fff1d2"/><ellipse cx="45" cy="43" rx="22" ry="4" fill="#623640"/><path stroke="#88aaaa" stroke-width="3" fill="none" d="M38 32q-9-7 0-16M52 31q-7-10 2-18"/>',
  '<path fill="#75b9a6" d="M10 20Q60 23 51 56Q12 61 10 20M88 9Q49 14 52 45Q90 48 88 9"/><path stroke="#366555" stroke-width="4" fill="none" d="M35 35L52 55V87M52 45L70 25"/><path fill="#edaa4b" d="M24 65H78L69 91H33Z"/>',
  '<path fill="#e18451" d="M13 45L48 10L87 45Z"/><path fill="#ffe0a2" d="M20 44H80V85H20Z"/><path fill="#387a83" d="M34 55H49V85H34ZM60 55H71V68H60Z"/>',
];
const svg = (w: number, h: number, body: string) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`,
    ),
  )
    .webp({ lossless: true })
    .toBuffer();
export function demoPainting(card: boolean, n: number) {
  if (card)
    return svg(
      768,
      1024,
      `<path fill="#f8f5ed" d="M0 0H768V1024H0Z"/><circle fill="#f2ad61" cx="480" cy="308" r="142"/><path fill="#80b5b0" d="M50 644Q200 48 720 689V941H50Z"/><path fill="#31565a" d="M50 864Q480 452 720 530V972H50Z"/><g transform="translate(290 430) scale(4)">${charms[2]}</g><g transform="translate(94 610) scale(3)">${charms[1]}</g>`,
    );
  const [cols, rows] = grid(n).split("x").map(Number);
  return svg(
    cols * 320,
    rows * 320,
    '<rect width="100%" height="100%" fill="white"/>' +
      Array.from(
        { length: n },
        (_, i) =>
          `<g transform="translate(${(i % cols) * 320 + 10} ${Math.floor(i / cols) * 320 + 10}) scale(3)">${charms[i % 3]}</g>`,
      ).join(""),
  );
}
const examples: [EntryKind, string, string, string][] = [
  [
    "memory",
    "Kyoto, Japan",
    "The last train had gone. We bought two cans of hot coffee and walked home beside the river.",
    "summer 2018",
  ],
  [
    "wish_2027",
    "Nairobi, Kenya",
    "I hope the seedlings take this year. I want shade on the walk to school.",
    "",
  ],
  [
    "ideal",
    "Vancouver, Canada",
    "I wake before the ferry. Through the open window I can hear my sister making breakfast.",
    "",
  ],
];
const examplePalettes: CardPalette[] = [
  // Kyoto: warm persimmon-terracotta + cerulean-indigo
  {
    paperTint: "#fff1ec",
    deepInk: "#684b40",
    mutedTone: "#85675c",
    primaryPigment: "#d96d43",
    accentPigment: "#2d5a7b",
    isDarkDominant: false,
  },
  // Nairobi: matte sage-jade + warm ochre
  {
    paperTint: "#e9f9f4",
    deepInk: "#35584f",
    mutedTone: "#54776d",
    primaryPigment: "#3c8d7a",
    accentPigment: "#e2a03f",
    isDarkDominant: false,
  },
  // Vancouver: pacific cerulean-teal + terracotta roof
  {
    paperTint: "#e8f9fd",
    deepInk: "#365962",
    mutedTone: "#52757f",
    primaryPigment: "#2e6e7d",
    accentPigment: "#df7d4a",
    isDarkDominant: false,
  },
];
export async function seed() {
  if (await read(snapshotKey).catch(() => null)) return;
  const pins: PublicAtlasPin[] = [];
  for (const [i, [kind, label, originalText, when]] of examples.entries()) {
    const key = "public/sample" + i + ".webp",
      p = place(kind, label)!,
      samplePalette = examplePalettes[i];
    await put(key, await svg(200, 200, `<g transform="scale(2)">${charms[i]}</g>`));
    pins.push({
      id: "sample" + i,
      publicGroupId: "example" + i,
      kind,
      originalText,
      originalLanguage: "en",
      translations: {},
      displayName: "Example",
      publishedAt: 0,
      place: {
        publicLabel: label,
        lat: p.lat!,
        lng: p.lng!,
        precision: p.precision,
        precisionKm: p.precisionKm!,
        countryCode: p.countryCode,
      },
      time: honestTime(when),
      spriteUrl: publicUrl(key),
      spritePalette: samplePalette,
      photoUrl: null,
      cardImageUrl: null,
      cardThumbUrl: null,
      cardPalette: samplePalette,
    });
  }
  await publish(pins);
}
