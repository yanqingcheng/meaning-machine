import type { Metadata } from "next";
import type { EntryKind } from "../domain/model";
import { AtlasClient } from "./atlas/AtlasClient";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pickFirst(value: string | string[] | undefined): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    const trimmed = value[0].trim();
    return trimmed || null;
  }
  return null;
}

function parsePlane(raw: string | null): EntryKind {
  if (raw === "wish_2027" || raw === "ideal" || raw === "memory") return raw;
  return "memory";
}

const PLANE_METADATA: Record<EntryKind, { title: string; description: string }> = {
  memory: {
    title: "Meaning Atlas | Meaning Machine",
    description:
      "Personal visions of a good life, lived memories, and hopes for 2027 across time and place.",
  },
  wish_2027: {
    title: "2027 Hopes | Meaning Atlas",
    description:
      "A spinning globe of intentions, goals, and hopes for 2027 shared from around the world.",
  },
  ideal: {
    title: "Ideal Life | Meaning Atlas",
    description:
      "Visions of a normal ideal day, placed where they belong around the world.",
  },
};

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const params = await searchParams;
  const plane = parsePlane(pickFirst(params.plane));
  const meta = PLANE_METADATA[plane];

  return {
    title: meta.title,
    description: meta.description,
    openGraph: {
      title: meta.title,
      description: meta.description,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: meta.title,
      description: meta.description,
    },
  };
}

export default async function AtlasPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const initialPlane = parsePlane(pickFirst(params.plane));
  const initialPinId = pickFirst(params.pin);

  return <AtlasClient initialPlane={initialPlane} initialPinId={initialPinId} />;
}
