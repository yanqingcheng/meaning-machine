"use client";
import { useEffect, useRef, useState } from "react";
import { inviteCode } from "../../domain/invite";
import type { EntryKind, Phase, SiteLocale } from "../../domain/model";
import { limits } from "../../domain/policy";
import { anchors, controls } from "../../domain/words";
import { Artwork, Check } from "../artwork";
import {
  Footer,
  Header,
  RequestError,
  api,
  currentUid,
  hasSession,
  session,
  useLanguage,
  useTask,
  type PageData,
  type View,
} from "../client";
import { BotanicalCorner, GouacheSwatch, InkRule, PebbleProgress } from "../ui/HandDrawn";
import { PhotoField } from "../ui/PhotoField";
import { PlacePicker } from "../ui/PlacePicker";
import { TimeField } from "../ui/TimeField";
import { Words } from "../ui/Words";
import { FollowUpNote, WritingPage } from "../ui/WritingPage";
import s from "./contribute.module.css";

const DRAFT_STORAGE_KEY = "mm_draft_v1";
const MEMORY_SLOTS = ["memory0", "memory1", "memory2", "memory3"] as const;
const VALID_SLOTS = new Set<string>(["ideal", ...MEMORY_SLOTS, "wish_2027"]);
const RESUMABLE_PHASES = new Set<Phase>(["draft", "prompts_ready", "art_painted"]);

type Item = {
  uid: string;
  slot: string;
  text: string;
  when: string;
  where: string;
  photo?: string;
  url?: string;
  answers: string[];
  attemptId?: string;
  reply?: string;
};

type SavedDraft = {
  ownerKey?: string;
  contributionId?: string;
  step: number;
  items: Array<Omit<Item, "url" | "uid">>;
  code: string;
  activeMemorySlot?: string;
};

type ContributeCopy = {
  inviteReady: string;
  changeInvite: string;
  removeMemory: string;
  photoSavedNote: string;
  photoUploadWait: string;
  accountChanged: string;
};

class AccountChangedError extends Error {}

const contributeCopy: Record<SiteLocale, ContributeCopy> = {
  en: {
    inviteReady: "Invitation code entered",
    changeInvite: "Change",
    removeMemory: "Remove",
    photoSavedNote: "Your uploaded photo is attached. Choose a new file to replace it, or remove it.",
    photoUploadWait: "Waiting for your photo upload to finish before continuing...",
    accountChanged:
      "Your signed-in account changed, so the previous draft was cleared. Please start again.",
  },
  "zh-Hans": {
    inviteReady: "已填入邀请码",
    changeInvite: "更换",
    removeMemory: "移除",
    photoSavedNote: "已附上之前上传的照片。你可以选择新图片替换，或将其移除。",
    photoUploadWait: "请等待照片上传完成后再继续...",
    accountChanged: "当前登录的账户已更改，之前的草稿已清除。请重新开始。",
  },
  es: {
    inviteReady: "Código de invitación introducido",
    changeInvite: "Cambiar",
    removeMemory: "Quitar",
    photoSavedNote: "Tu foto subida sigue adjunta. Elige otro archivo para cambiarla o quítala.",
    photoUploadWait: "Esperando a que termine de subir tu foto antes de continuar...",
    accountChanged:
      "La cuenta iniciada cambió, así que se borró el borrador anterior. Por favor, empieza de nuevo.",
  },
  ja: {
    inviteReady: "招待コードを入力しました",
    changeInvite: "変更",
    removeMemory: "削除",
    photoSavedNote: "アップロード済みの写真が添付されています。差し替えや削除もできます。",
    photoUploadWait: "写真のアップロードが終わってから次へ進めます...",
    accountChanged:
      "ログイン中のアカウントが変わったため、前の下書きを消去しました。最初からやり直してください。",
  },
  fr: {
    inviteReady: "Code d’invitation saisi",
    changeInvite: "Modifier",
    removeMemory: "Retirer",
    photoSavedNote: "Votre photo importée reste jointe. Choisissez un autre fichier pour la remplacer ou retirez-la.",
    photoUploadWait: "Attendez la fin de l’envoi de votre photo avant de continuer...",
    accountChanged:
      "Le compte connecté a changé, le brouillon précédent a donc été effacé. Veuillez recommencer.",
  },
};

const blank = (slot: string): Item => ({
  uid: crypto.randomUUID(),
  slot,
  text: "",
  when: "",
  where: "",
  answers: [],
});

const defaultItems = (): Item[] => [blank("ideal"), blank("memory0"), blank("wish_2027")];

const kind = (i: Item): EntryKind =>
  i.slot.startsWith("memory") ? "memory" : i.slot === "ideal" ? "ideal" : "wish_2027";

const filled = (i: Item) => !!(i.photo || i.text.trim() || i.answers.length);

function splitFirstSentence(text: string, lang: SiteLocale): [string, string] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    try {
      const seg = new Intl.Segmenter(lang, { granularity: "sentence" });
      for (const part of seg.segment(text)) {
        const end = part.index + part.segment.length;
        return [text.slice(0, end), text.slice(end)];
      }
    } catch {
      // Fall through to safe regex fallback.
    }
  }
  const match = text.match(/^[\s\S]*?[.!?。！？](?:\s+|$)/);
  if (match) {
    const end = match[0].length;
    return [text.slice(0, end), text.slice(end)];
  }
  return [text, ""];
}

function parseSavedDraft(raw: string | null): SavedDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedDraft>;
    if (typeof parsed !== "object" || !parsed || !Array.isArray(parsed.items)) return null;
    const seen = new Set<string>();
    const items: Array<Omit<Item, "url" | "uid">> = [];
    for (const entry of parsed.items) {
      if (!entry || typeof entry !== "object" || typeof entry.slot !== "string") continue;
      if (!VALID_SLOTS.has(entry.slot) || seen.has(entry.slot)) continue;
      seen.add(entry.slot);
      items.push({
        slot: entry.slot,
        text: typeof entry.text === "string" ? entry.text.slice(0, 3000) : "",
        when: typeof entry.when === "string" ? entry.when.slice(0, 80) : "",
        where: typeof entry.where === "string" ? entry.where.slice(0, 100) : "",
        photo: typeof entry.photo === "string" && entry.photo ? entry.photo : undefined,
        answers: Array.isArray(entry.answers)
          ? entry.answers.filter((a): a is string => typeof a === "string")
          : [],
        attemptId: typeof entry.attemptId === "string" && entry.attemptId ? entry.attemptId : undefined,
        reply: typeof entry.reply === "string" && entry.reply ? entry.reply : undefined,
      });
    }
    const emptySlot = (slot: string): Omit<Item, "url" | "uid"> => ({
      slot,
      text: "",
      when: "",
      where: "",
      answers: [],
    });
    if (!seen.has("ideal")) items.unshift(emptySlot("ideal"));
    if (!items.some((x) => x.slot.startsWith("memory"))) items.splice(1, 0, emptySlot("memory0"));
    if (!seen.has("wish_2027")) items.push(emptySlot("wish_2027"));
    const step =
      typeof parsed.step === "number" && Number.isInteger(parsed.step)
        ? Math.max(0, Math.min(5, parsed.step))
        : 0;
    return {
      ownerKey: typeof parsed.ownerKey === "string" && parsed.ownerKey ? parsed.ownerKey : undefined,
      contributionId:
        typeof parsed.contributionId === "string" && parsed.contributionId
          ? parsed.contributionId
          : undefined,
      step,
      items,
      code: typeof parsed.code === "string" ? parsed.code : "",
      activeMemorySlot:
        typeof parsed.activeMemorySlot === "string" ? parsed.activeMemorySlot : undefined,
    };
  } catch {
    return null;
  }
}

function hydrateItems(savedItems: Array<Omit<Item, "url" | "uid">>): Item[] {
  return savedItems.map((entry) => ({
    ...entry,
    uid: crypto.randomUUID(),
  }));
}

function clearSavedDraft() {
  try {
    sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function nextMemorySlot(items: Item[]): string | null {
  const used = new Set(items.map((i) => i.slot));
  return MEMORY_SLOTS.find((slot) => !used.has(slot)) ?? null;
}

export default function Contribute() {
  const { lang, w, u, picker } = useLanguage();
  const { run, busy, error, clearError } = useTask();
  const c4 = contributeCopy[lang];
  const ctrl = controls[lang];

  const [step, go] = useState(0);
  const [items, setItems] = useState<Item[]>(defaultItems);
  const [activeMemorySlot, setActiveMemorySlot] = useState<string>("memory0");
  const [view, show] = useState<View | null>(null);
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const draftOwnerRef = useRef<string | null>(null);
  const [accountError, setAccountError] = useState("");
  const [contributionId, setContributionId] = useState<string | null>(null);
  const [age, confirm] = useState(false);
  const [code, enter] = useState("");
  const [inviteFromUrl, setInviteFromUrl] = useState(false);
  const [editingInvite, setEditingInvite] = useState(false);
  const [mode, gate] = useState("");

  // Non-blocking follow-up & photo upload states (never disable the whole step!)
  const [askingSlot, setAskingSlot] = useState<string | null>(null);
  const [askError, setAskError] = useState<Record<string, string>>({});
  const [pendingAdvance, setPendingAdvance] = useState<number | null>(null);
  const pendingAdvanceRef = useRef<{ from: number; to: number } | null>(null);
  const [uploadingIds, setUploadingIds] = useState<Set<string>>(() => new Set());
  const uploadSeqRef = useRef<Record<string, number>>({});
  const [photoError, setPhotoError] = useState<Record<string, string>>({});

  const headingRef = useRef<HTMLHeadingElement>(null);
  const prevNavStepRef = useRef<number>(0);
  const hasActiveUploadsRef = useRef(false);
  const hydratedRef = useRef(false);
  const draftEpochRef = useRef(0);
  const recorded = useRef(new Set<string>());

  function setDraftOwner(uid: string | null) {
    draftOwnerRef.current = uid;
    setOwnerKey(uid);
  }

  function resetLocalDraft() {
    draftEpochRef.current += 1;
    clearSavedDraft();
    pendingAdvanceRef.current = null;
    setPendingAdvance(null);
    setAskingSlot(null);
    setAskError({});
    uploadSeqRef.current = {};
    setUploadingIds(new Set());
    setPhotoError({});
    setContributionId(null);
    show(null);
    setItems(defaultItems());
    setActiveMemorySlot("memory0");
    setDraftOwner(null);
    go(0);
  }

  async function assertDraftOwner() {
    const liveUid = await currentUid();
    if (draftOwnerRef.current && liveUid !== draftOwnerRef.current) {
      resetLocalDraft();
      setAccountError(c4.accountChanged);
      throw new AccountChangedError(c4.accountChanged);
    }
  }

  function milestone(event: string) {
    if (recorded.current.has(event)) return;
    recorded.current.add(event);
    void api(event === "landed" ? "landed" : "progress", { event }).catch(() =>
      recorded.current.delete(event),
    );
  }

  useEffect(() => {
    const urlInvite = inviteCode(location.href, location.origin);
    if (urlInvite) {
      enter(urlInvite);
      setInviteFromUrl(true);
      setEditingInvite(false);
    }

    let saved: SavedDraft | null = null;
    try {
      saved = parseSavedDraft(sessionStorage.getItem(DRAFT_STORAGE_KEY));
    } catch {
      saved = null;
    }

    void run(async () => {
      const [sInfo, active] = await Promise.all([session(), hasSession().catch(() => false)]);
      gate(sInfo.mode);

      let meData: PageData | null = null;
      if (active) {
        meData = await api<PageData>("me").catch((err) => {
          if (err instanceof RequestError && err.status === 404) return null;
          throw err;
        });
      }

      const currentOwnerKey = meData?.user.uid ?? null;
      setDraftOwner(currentOwnerKey);

      if (saved) {
        if (!currentOwnerKey || !saved.ownerKey || saved.ownerKey !== currentOwnerKey) {
          clearSavedDraft();
        } else if (saved.contributionId) {
          const savedContributionId = saved.contributionId;
          const bundle = meData?.bundles.find(
            (b) =>
              b.contribution.id === savedContributionId &&
              RESUMABLE_PHASES.has(b.contribution.phase),
          );
          if (bundle) {
            setContributionId(bundle.contribution.id);
            show(bundle);
            go(5);
          } else {
            clearSavedDraft();
          }
        } else {
          const restored = hydrateItems(saved.items);
          setItems(restored);
          const memories = restored.filter((x) => x.slot.startsWith("memory"));
          if (saved.activeMemorySlot && memories.some((m) => m.slot === saved.activeMemorySlot)) {
            setActiveMemorySlot(saved.activeMemorySlot);
          } else if (memories[0]) {
            setActiveMemorySlot(memories[0].slot);
          }
          if (!urlInvite && saved.code) {
            enter(saved.code);
          }
          if (saved.step >= 1) {
            go(Math.min(4, saved.step));
          }
        }
      }

      hydratedRef.current = true;
      milestone("landed");
    });
  }, []);

  useEffect(() => {
    if (!hydratedRef.current || !ownerKey || view) return;
    try {
      const payload: SavedDraft = {
        ownerKey,
        ...(contributionId ? { contributionId } : {}),
        step: Math.min(step, 4),
        items: items.map(({ url: _url, uid: _uid, ...rest }) => rest),
        code,
        activeMemorySlot,
      };
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode restrictions cleanly.
    }
  }, [step, items, code, activeMemorySlot, view, ownerKey, contributionId]);

  useEffect(() => {
    const memories = items.filter((i) => kind(i) === "memory");
    if (memories.length > 0 && !memories.some((m) => m.slot === activeMemorySlot)) {
      setActiveMemorySlot(memories[memories.length - 1].slot);
    }
  }, [items, activeMemorySlot]);

  const updateBySlot = (slot: string, updater: (item: Item) => Item) =>
    setItems((old) => old.map((x) => (x.slot === slot ? updater(x) : x)));

  const update = (item: Item, patch: Partial<Item>) =>
    updateBySlot(item.slot, (x) => ({ ...x, ...patch }));

  const currentKind: EntryKind | null =
    step === 1 ? "ideal" : step === 2 ? "memory" : step === 3 ? "wish_2027" : null;
  const current = currentKind ? items.filter((i) => kind(i) === currentKind) : [];
  const shown = items.filter(filled);

  const activeItem =
    step === 2
      ? current.find((i) => i.slot === activeMemorySlot) ?? current[0]
      : current[0];

  const stepLabels = [
    u.contribute.steps.vision,
    u.contribute.steps.memories,
    u.contribute.steps.wish,
    u.contribute.steps.context,
    u.contribute.steps.paint,
    u.contribute.steps.share,
  ];
  const stepNo =
    view && view.sheet?.status === "ready" && (!view.card || view.card.status === "ready")
      ? 6
      : Math.max(1, Math.min(6, step));
  const navStep = step === 0 && !view ? 0 : stepNo;

  useEffect(() => {
    if (navStep < 1 || navStep > 6) {
      prevNavStepRef.current = navStep;
      return;
    }
    if (prevNavStepRef.current === navStep) return;
    prevNavStepRef.current = navStep;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
    headingRef.current?.focus({ preventScroll: true });
  }, [navStep]);

  function commitAdvance(fromStep: number, targetStep: number, snapshot: Item[]) {
    if (fromStep === 1) milestone("vision");
    if (fromStep === 2) milestone("memories");
    if (fromStep === 3) {
      const wishItem = snapshot.find((i) => i.slot === "wish_2027");
      if (wishItem && filled(wishItem)) milestone("wish");
    }
    go(targetStep);
  }

  async function askFollowUp(item: Item) {
    const submittedText = item.text;
    if (!submittedText.trim() || askingSlot !== null) return;
    const epoch = draftEpochRef.current;
    const attemptId = item.attemptId ?? crypto.randomUUID();
    const slot = item.slot;
    setAskingSlot(slot);
    setAskError((prev) => ({ ...prev, [slot]: "" }));

    let succeeded = false;
    try {
      await assertDraftOwner();
      const x = await api<{ reply: string }>("interview/turn", {
        attemptId,
        slot,
        text: submittedText,
        lang,
      });
      if (draftEpochRef.current !== epoch) return;
      succeeded = true;
      updateBySlot(slot, (latest) => {
        const extra = latest.text.startsWith(submittedText)
          ? latest.text.slice(submittedText.length).trimStart()
          : latest.text === submittedText
            ? ""
            : latest.text;
        return {
          ...latest,
          attemptId,
          answers: [...latest.answers, submittedText],
          reply: x.reply,
          text: extra,
        };
      });
    } catch (e) {
      if (e instanceof AccountChangedError || draftEpochRef.current !== epoch) return;
      const msg = e instanceof Error ? e.message : u.common.retry;
      setAskError((prev) => ({ ...prev, [slot]: msg }));
    } finally {
      if (draftEpochRef.current === epoch) {
        setAskingSlot(null);
        const queued = pendingAdvanceRef.current;
        if (queued !== null) {
          pendingAdvanceRef.current = null;
          setPendingAdvance(null);
          // Only advance if the user's words are safely preserved and no Step 2 upload is in flight
          if (
            !(queued.from === 2 && hasActiveUploadsRef.current) &&
            (succeeded || submittedText.trim())
          ) {
            commitAdvance(queued.from, queued.to, items);
          }
        }
      }
    }
  }

  function handleNextFromWriting() {
    if (step === 2 && hasActiveUploads) return;
    if (askingSlot !== null) {
      pendingAdvanceRef.current = { from: step, to: step + 1 };
      setPendingAdvance(step + 1);
      return;
    }
    commitAdvance(step, step + 1, items);
  }

  function skipWishStep() {
    const wishItem = items.find((i) => i.slot === "wish_2027");
    if (wishItem && filled(wishItem)) {
      if (wishItem.attemptId) {
        void api("interview/turn", { slot: wishItem.slot, attemptId: wishItem.attemptId }, "DELETE").catch(
          () => {},
        );
      }
      updateBySlot("wish_2027", () => blank("wish_2027"));
    }
    go(4);
  }

  function clearPhotoUpload(uid: string) {
    uploadSeqRef.current[uid] = (uploadSeqRef.current[uid] ?? 0) + 1;
    setUploadingIds((prev) => {
      if (!prev.has(uid)) return prev;
      const next = new Set(prev);
      next.delete(uid);
      return next;
    });
    setPhotoError((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  }

  async function uploadPhoto(item: Item, file: File) {
    const epoch = draftEpochRef.current;
    const uid = item.uid;
    const seq = (uploadSeqRef.current[uid] ?? 0) + 1;
    uploadSeqRef.current[uid] = seq;
    setUploadingIds((prev) => {
      const next = new Set(prev);
      next.add(uid);
      return next;
    });
    setPhotoError((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
    try {
      await assertDraftOwner();
      const x = await api<{ id: string; url: string }>("media/upload", file);
      if (draftEpochRef.current !== epoch || uploadSeqRef.current[uid] !== seq) return;
      setItems((old) =>
        old.some((candidate) => candidate.uid === uid)
          ? old.map((candidate) =>
              candidate.uid === uid ? { ...candidate, photo: x.id, url: x.url } : candidate,
            )
          : old,
      );
    } catch (e) {
      if (
        e instanceof AccountChangedError ||
        draftEpochRef.current !== epoch ||
        uploadSeqRef.current[uid] !== seq
      )
        return;
      const msg = e instanceof Error ? e.message : u.common.retry;
      setPhotoError((prev) => ({ ...prev, [uid]: msg }));
    } finally {
      if (draftEpochRef.current === epoch && uploadSeqRef.current[uid] === seq) {
        setUploadingIds((prev) => {
          if (!prev.has(uid)) return prev;
          const next = new Set(prev);
          next.delete(uid);
          return next;
        });
      }
    }
  }

  async function removeMemory(item: Item) {
    const memories = items.filter((i) => kind(i) === "memory");
    if (memories.length <= 1) return;
    clearPhotoUpload(item.uid);
    setAskError((prev) => {
      if (!prev[item.slot]) return prev;
      const next = { ...prev };
      delete next[item.slot];
      return next;
    });
    if (item.attemptId) {
      try {
        await api("interview/turn", { slot: item.slot, attemptId: item.attemptId }, "DELETE");
      } catch {
        // Still remove locally if cleanup fails so user is never trapped.
      }
    }
    setItems((old) => {
      const remainingMemories = old.filter((i) => kind(i) === "memory");
      if (remainingMemories.length <= 1) return old;
      return old.filter((i) => i.uid !== item.uid);
    });
  }

  function addMemory() {
    const slot = nextMemorySlot(items);
    if (!slot) return;
    const wishIndex = items.findIndex((i) => i.slot === "wish_2027");
    const nextItem = blank(slot);
    setItems((old) =>
      wishIndex >= 0
        ? [...old.slice(0, wishIndex), nextItem, ...old.slice(wishIndex)]
        : [...old, nextItem],
    );
    setActiveMemorySlot(slot);
  }

  const promptSplit = currentKind ? splitFirstSentence(anchors[lang][currentKind], lang) : null;
  const isLongLead = !!promptSplit && promptSplit[0].length > 70;
  const validUrlInvite = inviteFromUrl && !!inviteCode(code, typeof location === "undefined" ? "https://example.com" : location.origin);
  const canAskActive =
    !!activeItem &&
    currentKind !== null &&
    activeItem.answers.length < limits[currentKind];
  const isAskingThisStep = askingSlot !== null;
  const memoryItems = items.filter((i) => kind(i) === "memory");
  const hasActiveUploads = step === 2 && current.some((item) => uploadingIds.has(item.uid));
  hasActiveUploadsRef.current = hasActiveUploads;

  const displayError = accountError || error;
  const taskErrorBanner = displayError ? (
    <div role="alert" data-inline="true" className={s.inlineAlert}>
      <p className={s.inlineError}>{displayError}</p>
      <button
        type="button"
        className={`quiet ${s.dismissBtn}`}
        onClick={() => {
          setAccountError("");
          clearError();
        }}
      >
        {u.common.close}
      </button>
    </div>
  ) : null;

  return (
    <div data-room="paper" className={s.page}>
      <div className={s.headerWrap}>
        <Header lang={lang}>
          {picker}
          <a href="/me">{w.me}</a>
        </Header>
      </div>

      <main className={s.main}>
        {step === 0 && !view && (
          <section className={s.opening}>
            <div className={s.openingHeader}>
              <GouacheSwatch
                primary="var(--teal)"
                accent="var(--ochre)"
                height={26}
                className={s.promptSwatch}
              />
              <h1 lang={lang} className={s.openingHeading}>
                {u.contribute.heading}
              </h1>
            </div>

            <p lang={lang} className={s.openingIntro}>
              {ctrl.intro}
            </p>

            <fieldset disabled={busy} className={s.fieldsetReset}>
              {mode === "invite_only" &&
                (validUrlInvite && !editingInvite ? (
                  <div className={s.inviteConfirm}>
                    <span>{c4.inviteReady}</span>
                    <span className={s.inviteCodeTag}>{code}</span>
                    <button
                      type="button"
                      className={`quiet ${s.inviteChangeBtn}`}
                      onClick={() => setEditingInvite(true)}
                    >
                      {c4.changeInvite}
                    </button>
                  </div>
                ) : (
                  <label>
                    {ctrl.invite}
                    <input
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={code}
                      onChange={(e) => {
                        const value = e.target.value.trim();
                        enter(inviteCode(value, location.origin) || value);
                      }}
                    />
                  </label>
                ))}

              <Check checked={age} set={confirm}>
                {w.adult}
              </Check>

              <p className={s.openingLinks}>
                <a href="/privacy">{u.common.privacy}</a> · <a href="/terms">{u.common.terms}</a>
              </p>

              {taskErrorBanner}

              <button
                type="button"
                className={s.primaryBtn}
                disabled={!age || !mode}
                onClick={() =>
                  run(async () => {
                    const invite = inviteCode(code, location.origin);
                    if (code && !invite) throw Error(ctrl.invalidInvite);
                    const ref = document.referrer;
                    const source = code
                      ? "invite"
                      : !ref
                        ? "direct"
                        : /google|bing/.test(ref)
                          ? "search"
                          : /twitter|x\.com|facebook|instagram/.test(ref)
                            ? "social"
                            : "other";
                    setAccountError("");
                    await api("session", { age, lang, code: invite, source });
                    const meData = await api<PageData>("me").catch(() => null);
                    const nextUid = meData?.user.uid ?? (await currentUid());
                    if (nextUid) setDraftOwner(nextUid);
                    go(1);
                  })
                }
              >
                {busy ? u.common.working : w.start}
              </button>
            </fieldset>
          </section>
        )}

        {(step > 0 || view) && (
          <div className={view ? `${s.shell} ${s.shellWide}` : s.shell}>
            <div className={s.mobileProgress}>
              <PebbleProgress
                orientation="horizontal"
                current={stepNo}
                labels={stepLabels}
                caption={`${stepNo} / 6 · ${stepLabels[stepNo - 1]}`}
                onStep={(target) => {
                  if (!view && target < step && askingSlot === null) go(target);
                }}
              />
            </div>

            <aside className={s.desktopRail}>
              <PebbleProgress
                orientation="vertical"
                current={stepNo}
                labels={stepLabels}
                caption={`${stepNo} / 6 · ${stepLabels[stepNo - 1]}`}
                onStep={(target) => {
                  if (!view && target < step && askingSlot === null) go(target);
                }}
              />
            </aside>

            <div className={view ? s.centerColWide : s.centerCol}>
              {!view && step >= 1 && step <= 3 && currentKind && promptSplit && activeItem && (
                <>
                  <div className={s.promptBlock}>
                    <GouacheSwatch
                      primary="var(--teal)"
                      accent="var(--ochre)"
                      height={26}
                      className={s.promptSwatch}
                    />
                    <h1
                      ref={headingRef}
                      tabIndex={-1}
                      lang={lang}
                      className={
                        isLongLead
                          ? `${s.promptHeading} ${s.promptLead} ${s.promptLeadLong}`
                          : `${s.promptHeading} ${s.promptLead}`
                      }
                    >
                      {promptSplit[0]}
                    </h1>
                    {promptSplit[1] && (
                      <p lang={lang} className={s.promptBody}>
                        {promptSplit[1]}
                      </p>
                    )}
                  </div>

                  <InkRule orientation="horizontal" className={s.promptRule} />

                  <div className={s.workspace}>
                    {step === 2 ? (
                      <>
                        <div className={s.memoryStack}>
                          {current.map((item, idx) => {
                            const isOpen = item.slot === activeItem.slot;
                            const label =
                              current.length > 1 ? `${w.memory} ${idx + 1}` : w.memory;
                            if (!isOpen) {
                              const previewText = [...item.answers, item.text]
                                .filter((part) => part.trim())
                                .join(" ");
                              return (
                                <div key={item.uid} className={s.foldedMemory}>
                                  <button
                                    type="button"
                                    className={s.foldedTrigger}
                                    onClick={() => setActiveMemorySlot(item.slot)}
                                  >
                                    {item.url && (
                                      <img
                                        src={item.url}
                                        alt={u.common.uploadedAlt}
                                        className={s.foldedThumb}
                                      />
                                    )}
                                    <span className={s.foldedMeta}>
                                      <span className={s.foldedLabel}>{label}</span>
                                      <span dir="auto" className={s.foldedPreview}>
                                        {previewText || (item.photo ? u.common.photograph : "")}
                                      </span>
                                    </span>
                                  </button>
                                  {current.length > 1 && (
                                    <button
                                      type="button"
                                      className={`quiet ${s.removeBtn}`}
                                      disabled={askingSlot === item.slot}
                                      onClick={() => void removeMemory(item)}
                                    >
                                      {c4.removeMemory}
                                    </button>
                                  )}
                                </div>
                              );
                            }

                            return (
                              <section key={item.uid} className={s.workspace}>
                                {current.length > 1 && (
                                  <div className={s.activeMemoryHead}>
                                    <h2 className={s.memoryTitle}>{label}</h2>
                                    <button
                                      type="button"
                                      className={`quiet ${s.removeBtn}`}
                                      disabled={askingSlot === item.slot}
                                      onClick={() => void removeMemory(item)}
                                    >
                                      {c4.removeMemory}
                                    </button>
                                  </div>
                                )}

                                {item.answers.length > 0 && (
                                  <div className={s.priorAnswers}>
                                    {item.answers.map((answer, j) => (
                                      <Words
                                        key={j}
                                        text={answer}
                                        size="words"
                                        className={s.priorAnswer}
                                      />
                                    ))}
                                  </div>
                                )}

                                {item.reply && <FollowUpNote text={item.reply} siteLocale={lang} />}

                                <WritingPage
                                  key={item.uid}
                                  value={item.text}
                                  onChange={(text) => update(item, { text })}
                                  siteLocale={lang}
                                  ariaLabel={`${w.edit} · ${label}`}
                                  placeholder={u.contribute.writingPlaceholder}
                                  autoFocusDesktop
                                  className={s.writingField}
                                />

                                <div className={s.photoAttachWrap}>
                                  {item.photo && !item.url && (
                                    <div className={s.restoredPhotoRow}>
                                      <p className={s.restoredPhotoNote}>{c4.photoSavedNote}</p>
                                      <button
                                        type="button"
                                        className={`quiet ${s.removeBtn}`}
                                        onClick={() => {
                                          clearPhotoUpload(item.uid);
                                          update(item, { photo: undefined, url: undefined });
                                        }}
                                      >
                                        {u.contribute.removePhoto}
                                      </button>
                                    </div>
                                  )}
                                  <PhotoField
                                    lang={lang}
                                    previewUrl={item.url}
                                    busy={uploadingIds.has(item.uid)}
                                    error={photoError[item.uid]}
                                    onSelect={(file) => uploadPhoto(item, file)}
                                    onRemove={
                                      item.photo || item.url
                                        ? () => {
                                            clearPhotoUpload(item.uid);
                                            update(item, { photo: undefined, url: undefined });
                                          }
                                        : undefined
                                    }
                                  />
                                </div>
                              </section>
                            );
                          })}
                        </div>

                        {current.length < 4 && (
                          <div className={s.addMemoryRow}>
                            <button
                              type="button"
                              className="outline"
                              disabled={!current.every(filled) || isAskingThisStep}
                              onClick={addMemory}
                            >
                              {w.more} ({current.length}/4)
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {activeItem.answers.length > 0 && (
                          <div className={s.priorAnswers}>
                            {activeItem.answers.map((answer, j) => (
                              <Words
                                key={j}
                                text={answer}
                                size="words"
                                className={s.priorAnswer}
                              />
                            ))}
                          </div>
                        )}

                        {activeItem.reply && (
                          <FollowUpNote text={activeItem.reply} siteLocale={lang} />
                        )}

                        <WritingPage
                          key={activeItem.uid}
                          value={activeItem.text}
                          onChange={(text) => update(activeItem, { text })}
                          siteLocale={lang}
                          ariaLabel={w[currentKind]}
                          placeholder={u.contribute.writingPlaceholder}
                          autoFocusDesktop
                          className={s.writingField}
                        />
                      </>
                    )}
                  </div>

                  <div className={s.stepFooter}>
                    {(taskErrorBanner || askError[activeItem.slot] || hasActiveUploads) && (
                      <div className={s.inlineNotices}>
                        {taskErrorBanner}
                        {askError[activeItem.slot] && (
                          <div role="alert" data-inline="true" className={s.inlineAlert}>
                            <p className={s.inlineError}>{askError[activeItem.slot]}</p>
                            <button
                              type="button"
                              className={`quiet ${s.dismissBtn}`}
                              onClick={() =>
                                setAskError((prev) => {
                                  const next = { ...prev };
                                  delete next[activeItem.slot];
                                  return next;
                                })
                              }
                            >
                              {u.common.close}
                            </button>
                          </div>
                        )}
                        {hasActiveUploads && (
                          <p role="status" aria-live="polite" className={s.inlineStatus}>
                            {c4.photoUploadWait}
                          </p>
                        )}
                      </div>
                    )}
                    <InkRule orientation="horizontal" />
                    <div className={s.footerRow}>
                      {step > 1 ? (
                        <button
                          type="button"
                          className={`quiet ${s.quietAction}`}
                          disabled={isAskingThisStep}
                          onClick={() => go(step - 1)}
                        >
                          {w.back}
                        </button>
                      ) : (
                        <span />
                      )}

                      <div className={s.footerRight}>
                        {canAskActive && (
                          <button
                            type="button"
                            className={`quiet ${s.quietAction}`}
                            disabled={!activeItem.text.trim() || isAskingThisStep}
                            onClick={() => void askFollowUp(activeItem)}
                          >
                            {askingSlot === activeItem.slot ? u.common.working : w.ask}
                          </button>
                        )}

                        {step === 3 && (
                          <button
                            type="button"
                            className="outline"
                            disabled={isAskingThisStep}
                            onClick={skipWishStep}
                          >
                            {w.skip}
                          </button>
                        )}

                        <button
                          type="button"
                          className={s.primaryBtn}
                          disabled={
                            pendingAdvance !== null ||
                            hasActiveUploads ||
                            (step !== 3 && !current.every(filled))
                          }
                          onClick={handleNextFromWriting}
                        >
                          {pendingAdvance !== null
                            ? u.common.working
                            : `${w.next}${step === 1 ? ` · ${w.memory}` : ""} →`}
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {!view && step === 4 && (
                <fieldset disabled={busy} className={s.fieldsetReset}>
                  <header className={s.contextHeader}>
                    <h1 ref={headingRef} tabIndex={-1} className={s.contextTitle}>
                      {ctrl.time}
                    </h1>
                    <p className={s.contextSubtitle}>{ctrl.optional}</p>
                  </header>

                  {shown.map((item, idx) => {
                    const entryKind = kind(item);
                    const memIndex =
                      entryKind === "memory" && memoryItems.length > 1
                        ? memoryItems.findIndex((m) => m.slot === item.slot) + 1
                        : null;
                    const label = memIndex ? `${w.memory} ${memIndex}` : w[entryKind];
                    const fullText = [...item.answers, item.text]
                      .filter((part) => part.trim())
                      .join("\n\n");
                    return (
                      <div key={item.uid}>
                        {idx > 0 && <InkRule orientation="horizontal" />}
                        <article className={s.contextRow}>
                          <div className={s.contextPreviewHead}>
                            {item.url && (
                              <img
                                src={item.url}
                                alt={u.common.uploadedAlt}
                                className={s.foldedThumb}
                              />
                            )}
                            <div className={s.contextPreviewText}>
                              <h2 className={s.contextKind}>{label}</h2>
                              {fullText && (
                                <Words
                                  text={fullText}
                                  size="words"
                                  className={s.contextExcerpt}
                                />
                              )}
                            </div>
                          </div>

                          <div className={s.contextFields}>
                            <PlacePicker
                              kind={entryKind}
                              lang={lang}
                              value={item.where}
                              onChange={(where) => update(item, { where })}
                            />
                            {entryKind === "memory" && (
                              <TimeField
                                lang={lang}
                                value={item.when}
                                onChange={(when) => update(item, { when })}
                              />
                            )}
                          </div>
                        </article>
                      </div>
                    );
                  })}

                  <div className={s.stepFooter}>
                    {taskErrorBanner && <div className={s.inlineNotices}>{taskErrorBanner}</div>}
                    <InkRule orientation="horizontal" />
                    <div className={s.footerRow}>
                      <button
                        type="button"
                        className={`quiet ${s.quietAction}`}
                        onClick={() => go(3)}
                      >
                        {w.back}
                      </button>

                      <div className={s.footerRight}>
                        <button
                          type="button"
                          className={s.primaryBtn}
                          onClick={() =>
                            run(async () => {
                              const epoch = draftEpochRef.current;
                              await assertDraftOwner();
                              const b = await api<View>("draft", {
                                lang,
                                items: shown.map(
                                  ({ slot, text, where, when, photo, attemptId }) => ({
                                    attemptId,
                                    slot,
                                    text,
                                    where,
                                    when,
                                    photo,
                                  }),
                                ),
                              });
                              if (draftEpochRef.current !== epoch) return;
                              const nextOwner = draftOwnerRef.current ?? b.contribution.ownerUid;
                              setDraftOwner(nextOwner);
                              setContributionId(b.contribution.id);
                              try {
                                const payload: SavedDraft = {
                                  ownerKey: nextOwner,
                                  contributionId: b.contribution.id,
                                  step: 5,
                                  items: items.map(({ url: _url, uid: _uid, ...rest }) => rest),
                                  code,
                                  activeMemorySlot,
                                };
                                sessionStorage.setItem(
                                  DRAFT_STORAGE_KEY,
                                  JSON.stringify(payload),
                                );
                              } catch {
                                // Ignore storage errors cleanly.
                              }
                              show(b);
                              go(5);
                            })
                          }
                        >
                          {busy ? u.common.working : `${w.next} →`}
                        </button>
                      </div>
                    </div>
                  </div>
                </fieldset>
              )}

              {view && (
                <>
                  <h1 ref={headingRef} tabIndex={-1} className={s.srOnly}>
                    {stepLabels[stepNo - 1]}
                  </h1>
                  <Artwork
                    view={view}
                    lang={lang}
                    onChange={show}
                    done={() => {
                      setContributionId(null);
                      clearSavedDraft();
                      localStorage.setItem("page", "1");
                      location.assign("/me");
                    }}
                  />
                </>
              )}
            </div>

            {!view && (
              <div className={s.rightMargin} aria-hidden="true">
                <BotanicalCorner size={64} corner="right" className={s.botanical} />
              </div>
            )}
          </div>
        )}
      </main>

      <Footer lang={lang} />
    </div>
  );
}
