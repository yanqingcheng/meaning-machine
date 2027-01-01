import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import type {
  AbuseReport,
  Bundle,
  Contribution,
  Contributor,
  Entry,
  Interpretation,
  Invite,
  InterviewTurn,
  KeepsakeCard,
  MediaAttachment,
  PublicAtlasPin,
  RuntimeConfig,
  SpriteSheet,
  TelemetryDaily,
} from "../../domain/model";

type Collections = {
  contributors: Contributor;
  contributions: Contribution;
  entries: Entry;
  cards: KeepsakeCard;
  sprite_sheets: SpriteSheet;
  public_entries: PublicAtlasPin;
  invites: Invite;
  telemetry_daily: TelemetryDaily;
  config: RuntimeConfig;
  abuse_reports: AbuseReport;
  interpretations: Interpretation;
  uploads: MediaAttachment & { ownerUid: string };
  turns: { ownerUid: string; id: string; messages: InterviewTurn[] };
  usage_daily: { id: string; count: number };
  locks: { expires: number; key: string };
};
type Table = keyof Collections;
export interface Reader {
  get<T extends Table>(table: T, id: string): Promise<Collections[T] | null>;
  list<T extends Table>(
    table: T,
    field?: keyof Collections[T] & string,
    value?: string,
  ): Promise<Collections[T][]>;
}
export interface Tx extends Pick<Reader, "get"> {
  // Transactional queries must always be bounded by a field.
  list<T extends Table>(
    table: T,
    field: keyof Collections[T] & string,
    value: string,
  ): Promise<Collections[T][]>;
  put<T extends Table>(table: T, id: string, doc: Collections[T]): void;
  remove(table: Table, id: string): void;
}
export interface Store extends Reader {
  count<T extends Table>(table: T, field: keyof Collections[T] & string, value: string): Promise<number>;
  atomic<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export function memoryStore(): Store {
  const data = new Map<string, unknown>();
  const reader: Reader = {
    async get<T extends Table>(t: T, id: string) {
      return structuredClone(data.get(t + "/" + id) ?? null) as Collections[T] | null;
    },
    async list<T extends Table>(t: T, f?: keyof Collections[T] & string, v?: string) {
      return Array.from(data)
        .filter(
          ([key, doc]) => key.startsWith(t + "/") && (!f || (doc as Record<string, unknown>)[f] === v),
        )
        .map(([, x]) => structuredClone(x) as Collections[T]);
    },
  };
  let last = Promise.resolve();
  return {
    ...reader,
    async count(t, field, value) {
      return (await reader.list(t, field, value)).length;
    },
    atomic(fn) {
      const task = last.then(async () => {
        const writes: Array<() => void> = [];
        const result = await fn({
          ...reader,
          put(t, id, doc) {
            const copy = structuredClone(doc);
            writes.push(() => data.set(t + "/" + id, copy));
          },
          remove(t, id) {
            writes.push(() => data.delete(t + "/" + id));
          },
        });
        for (const write of writes) write();
        return result;
      });
      last = task.then(
        () => {},
        () => {},
      );
      return task;
    },
  };
}
function app() {
  return getApps()[0] ?? initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
}
export const identity = () => getAuth(app());
function firestoreReader(tr?: import("firebase-admin/firestore").Transaction): Reader {
  return {
    async get<T extends Table>(t: T, id: string) {
      const ref = getFirestore(app()).collection(t).doc(id);
      const snap = await (tr ? tr.get(ref) : ref.get());
      return (snap.data() as Collections[T] | undefined) ?? null;
    },
    async list<T extends Table>(t: T, f?: keyof Collections[T] & string, v?: string) {
      const ref = getFirestore(app()).collection(t);
      const query = f ? ref.where(f, "==", v) : ref;
      const result = await (tr ? tr.get(query) : query.get());
      return result.docs.map((d) => d.data() as Collections[T]);
    },
  };
}
export const firestoreStore: Store = {
  ...firestoreReader(),
  async count(t, field, value) {
    const query = getFirestore(app()).collection(t).where(field, "==", value);
    return (await query.count().get()).data().count;
  },
  atomic(fn) {
    const db = getFirestore(app());
    return db.runTransaction(async (tr) =>
      fn({
        ...firestoreReader(tr),
        put(t, id, doc) {
          tr.set(db.collection(t).doc(id), doc);
        },
        remove(t, id) {
          tr.delete(db.collection(t).doc(id));
        },
      }),
    );
  },
};
export const local = process.env.STORAGE_MODE === "memory" && process.env.NODE_ENV !== "production";
const state = globalThis as typeof globalThis & { mmStore?: Store };
export const store = local ? (state.mmStore ??= memoryStore()) : firestoreStore;
export function ensure(value: unknown, message = "Unavailable", status = 409): asserts value {
  if (!value) throw new Failure(message, status);
}
export class Failure extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export async function config(tx: Pick<Reader, "get">): Promise<RuntimeConfig> {
  return (
    (await tx.get("config", "runtime")) ?? {
      launchMode: local ? "open_guest" : "invite_only",
      dailyCardBudget: 50,
      dailySpriteSheetBudget: 50,
      dailyInterviewBudget: 500,
      interviewModel: "gemini-helium",
      invitesPerContributor: 3,
      creditUsd: 0,
    }
  );
}
export async function load(tx: Pick<Reader, "get">, id: string, uid?: string): Promise<Bundle> {
  const c = await tx.get("contributions", id);
  ensure(c && (!uid || c.ownerUid === uid), "Not found", 404);
  const entries = await Promise.all(
    c.entryIds.map(async (key) => {
      const e = await tx.get("entries", key);
      ensure(e && e.ownerUid === c.ownerUid);
      return e;
    }),
  );
  return {
    contribution: c,
    entries,
    card: c.cardId ? await tx.get("cards", c.cardId) : null,
    sheet: c.spriteSheetId ? await tx.get("sprite_sheets", c.spriteSheetId) : null,
  };
}
export function save(tx: Tx, b: Bundle) {
  const { contribution: c, entries, card, sheet } = b;
  c.updatedAt = Date.now();
  c.revision = crypto.randomUUID();
  tx.put("contributions", c.id, c);
  for (const e of entries) tx.put("entries", e.id, e);
  if (card) tx.put("cards", card.id, card);
  if (sheet) tx.put("sprite_sheets", sheet.id, sheet);
}
