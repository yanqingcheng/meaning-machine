import { sheetRatio } from "../../domain/policy";
import { GoogleGenAI, Modality } from "@google/genai";
import { z } from "zod";
import {
  checkVoice,
  draftInstruction,
  fallbackFollowUp,
  interview,
  MAX_SUBJECT_CHARS,
  placeResolveInstruction,
  prompt,
  repairInstruction,
  screenInstruction,
  style,
} from "../../domain/prompts";
import { matchClosePlace, type ResolvedPlaceInput } from "../../domain/places";
import type { EntryKind, InterviewTurn, RuntimeConfig } from "../../domain/model";
import { ensure, local } from "../store";
import { demoPainting } from "../media/demo";
import { textAllowance } from "../auth/budget";
import { track } from "../telemetry";

export const imageModel = "gemini-nano-banana-3";

export function isMock() {
  return process.env.GEMINI_MODE === "mock" && local;
}

function ai(key?: string) {
  const apiKey = key || process.env.GEMINI_API_KEY;
  ensure(apiKey, "Gemini is not configured", 503);
  return new GoogleGenAI({ apiKey, httpOptions: { timeout: 45000, retryOptions: { attempts: 1 } } });
}

type Model = RuntimeConfig["interviewModel"];

export async function generate(
  systemInstruction: string,
  input: unknown,
  model: Model = "gemini-helium",
  json = true,
  key?: string,
  images: Buffer[] = [],
) {
  if (!key) await textAllowance();
  const result = await ai(key).models.generateContent({
    model,
    contents: [
      { text: JSON.stringify(input) },
      ...images.map((data) => ({
        inlineData: { mimeType: "image/webp", data: data.toString("base64") },
      })),
    ],
    config: {
      systemInstruction,
      responseMimeType: json ? "application/json" : "text/plain",
      // The follow-up budget includes thinking tokens before the visible reply.
      maxOutputTokens: json ? 16384 : 2048,
    },
  });
  if (!key && result.usageMetadata?.totalTokenCount)
    await trackTokens(result.usageMetadata.totalTokenCount);
  ensure(result.text, "No response", 502);
  return result.text;
}

async function trackTokens(tokens: number) {
  await track([], 0, undefined, tokens);
}

export async function follow(
  kind: EntryKind,
  turn: number,
  messages: InterviewTurn[],
  model: Model,
) {
  if (isMock()) {
    await textAllowance();
    return fallbackFollowUp(kind, turn, messages);
  }
  const reply = await generate(interview(kind, turn), messages, model, false);
  const checked = checkVoice(reply);
  if (checked.ok) return checked.text;

  try {
    const repaired = await generate(
      repairInstruction(kind, turn, checked.reason),
      { messages, rejectedDraft: reply },
      model,
      false,
    );
    const rechecked = checkVoice(repaired);
    if (rechecked.ok) return rechecked.text;
  } catch {
    // Fall back to an approved high-level question rather than leaving the contributor in silence.
  }

  return fallbackFollowUp(kind, turn, messages);
}

export const subject = z.string().trim().min(1).max(MAX_SUBJECT_CHARS);

export async function draft(
  items: { text: string; kind: EntryKind; when: string; where: string }[],
  images: Buffer[],
) {
  if (isMock()) {
    await textAllowance();
    return {
      scene: items
        .map((i) => i.text || "A memory in a photograph")
        .join(". ")
        .slice(0, MAX_SUBJECT_CHARS),
      sprites: items.map((i) => i.text.slice(0, 300) || "A photograph"),
      languages: items.map(() => "und"),
    };
  }
  const result = await generate(
    draftInstruction,
    items,
    "gemini-helium",
    true,
    undefined,
    images,
  );
  return z
    .object({
      scene: subject,
      sprites: z.array(subject).length(items.length),
      languages: z.array(z.string().regex(/^[a-zA-Z0-9-]{2,35}$/)).length(items.length),
    })
    .parse(JSON.parse(result));
}

export async function screenSubjects(subjects: string[], key?: string) {
  if (isMock()) return;
  const result = await generate(screenInstruction, subjects, "gemini-helium", true, key);
  ensure(JSON.parse(result).safe === true, "Please use a plain description of the scene", 422);
}

const resolvedPlaceSchema = z.object({
  publicLabel: z.string(),
  countryCode: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  lat: z.number(),
  lng: z.number(),
  precision: z.enum(["city", "region", "country"]),
  precisionKm: z.number(),
});

function mockResolvePlace(raw: string): ResolvedPlaceInput | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (/\bbarnet\b|north london/.test(lower)) {
    return {
      publicLabel: "North London, UK",
      countryCode: "GB",
      lat: 51.653,
      lng: -0.201,
      precision: "city",
      precisionKm: 25,
    };
  }
  if (/\bbath\b/.test(lower)) {
    return {
      publicLabel: "Bath, UK",
      countryCode: "GB",
      lat: 51.381,
      lng: -2.359,
      precision: "city",
      precisionKm: 25,
    };
  }
  if (/\bvermont\b/.test(lower)) {
    return {
      publicLabel: "Vermont, USA",
      countryCode: "US",
      lat: 44.558,
      lng: -72.577,
      precision: "region",
      precisionKm: 160,
    };
  }
  if (/\bdevon\b/.test(lower)) {
    return {
      publicLabel: "Devon, UK",
      countryCode: "GB",
      lat: 50.715,
      lng: -3.533,
      precision: "region",
      precisionKm: 120,
    };
  }
  if (/箱根|\bhakone\b/.test(lower)) {
    return {
      publicLabel: "Hakone, Japan",
      countryCode: "JP",
      lat: 35.232,
      lng: 139.106,
      precision: "city",
      precisionKm: 25,
    };
  }
  return matchClosePlace(trimmed);
}

export async function resolvePlaces(inputs: string[]): Promise<(ResolvedPlaceInput | null)[]> {
  if (inputs.length === 0) return [];
  if (isMock()) {
    await textAllowance();
    return inputs.map(mockResolvePlace);
  }
  const result = await generate(placeResolveInstruction, inputs, "gemini-helium", true);
  const parsed = z
    .object({
      places: z.array(resolvedPlaceSchema.nullable()).length(inputs.length),
    })
    .parse(JSON.parse(result));
  return parsed.places;
}

export async function paint(subjects: string[], card: boolean, key?: string) {
  const contents = prompt(subjects, card);
  if (isMock()) return demoPainting(card, subjects.length);
  const result = await ai(key).models.generateContent({
    model: imageModel,
    contents,
    config: {
      systemInstruction: style,
      responseModalities: [Modality.IMAGE],
      imageConfig: {
        imageSize: "1K",
        aspectRatio: card ? "3:4" : sheetRatio(subjects.length),
      },
    },
  });
  const data = result.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
  ensure(data, "Painting unavailable", 502);
  return Buffer.from(data, "base64");
}

export async function embed(text: string) {
  if (isMock()) return [text.length];
  await textAllowance();
  return (await ai().models.embedContent({ model: "gemini-embedding-2", contents: text }))
    .embeddings?.[0]?.values;
}
