"use client";
import { inviteCode } from "../../domain/invite";
import { controls } from "../../domain/words";
import { useEffect, useRef, useState } from "react";
import { Footer, Header, api, session, useLanguage, useTask, type View } from "../client";
import { Check, Place, Artwork } from "../artwork";
import { anchors } from "../../domain/words";
import { limits } from "../../domain/policy";
import type { EntryKind } from "../../domain/model";
type Item = {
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
const blank = (slot: string): Item => ({ slot, text: "", when: "", where: "", answers: [] });
const kind = (i: Item): EntryKind =>
  i.slot.startsWith("memory") ? "memory" : i.slot === "ideal" ? "ideal" : "wish_2027";
const filled = (i: Item) => !!(i.photo || i.text.trim() || i.answers.length);
export default function Contribute() {
  const { lang, w, picker } = useLanguage(),
    { run, busy, notice } = useTask();
  const [step, go] = useState(0),
    [items, set] = useState([blank("ideal"), blank("memory0"), blank("wish_2027")]),
    [view, show] = useState<View | null>(null);
  const [age, confirm] = useState(false),
    [code, enter] = useState(""),
    [mode, gate] = useState("");
  const recorded = useRef(new Set<string>());
  function milestone(event: string) {
    if (recorded.current.has(event)) return;
    recorded.current.add(event);
    void api(event === "landed" ? "landed" : "progress", { event }).catch(() =>
      recorded.current.delete(event),
    );
  }
  useEffect(() => {
    enter(inviteCode(location.href, location.origin));
    void run(async () => {
      gate((await session()).mode);
      milestone("landed");
    });
  }, []);
  const update = (item: Item, patch: Partial<Item>) =>
    set((old) => old.map((x) => (x.slot === item.slot ? { ...x, ...patch } : x)));
  const current = items.filter((i) => kind(i) === ["", "ideal", "memory", "wish_2027"][step]),
    shown = items.filter(filled);
  const stepNo = view?.sheet?.status === "ready" && view.card?.status === "ready" ? 6 : step;
  return (
    <>
      <Header>
        {picker}
        <a href="/me">{w.me}</a>
      </Header>
      <main className="paper">
        {step > 0 && (
          <>
            <p className="kicker">{stepNo} / 6</p>
            <progress value={stepNo} max={6} />
          </>
        )}
        {step < 5 && (
          <fieldset disabled={busy}>
            {step === 0 && (
              <>
                <h1>{lang === "en" ? "What does a good life mean to you?" : w.ideal}</h1>
                <p>{controls[lang].intro}</p>
                {mode === "invite_only" && (
                  <label>
                    {controls[lang].invite}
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
                )}
                <Check checked={age} set={confirm}>
                  {w.adult}
                </Check>
                <p>
                  <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
                </p>
                <button
                  disabled={!age || !mode}
                  onClick={() =>
                    run(async () => {
                      const invite = inviteCode(code, location.origin);
                      if (code && !invite) throw Error(controls[lang].invalidInvite);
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
                      await api("session", { age, lang, code: invite, source });
                      go(1);
                    })
                  }
                >
                  {w.start}
                </button>
              </>
            )}
            {step >= 1 && step <= 3 && (
              <>
                <h2>{w[kind(current[0])]}</h2>
                <p className="prose">{anchors[lang][kind(current[0])]}</p>
                {current.map((item, i) => (
                  <section key={item.slot}>
                    {item.answers.map((a, j) => (
                      <p key={j} dir="auto">
                        {a}
                      </p>
                    ))}
                    {item.reply && <p className="prose">{item.reply}</p>}
                    <textarea
                      aria-label={w.edit + " " + (i + 1)}
                      dir="auto"
                      rows={5}
                      maxLength={3000}
                      value={item.text}
                      onChange={(e) => update(item, { text: e.target.value })}
                    />
                    {step === 2 && (
                      <>
                        <label>
                          {w.photo}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file)
                                void run(async () => {
                                  const x = await api<{ id: string; url: string }>("media/upload", file);
                                  update(item, { photo: x.id, url: x.url });
                                });
                            }}
                          />
                        </label>
                        {item.url && <img className="photo" alt="Private upload" src={item.url} />}
                      </>
                    )}
                    {item.answers.length < limits[kind(item)] && (
                      <button
                        className="quiet"
                        disabled={!item.text.trim()}
                        onClick={() =>
                          run(async () => {
                            const attemptId = item.attemptId ?? crypto.randomUUID();
                            const x = await api<{ reply: string }>("interview/turn", {
                              attemptId,
                              slot: item.slot,
                              text: item.text,
                              lang,
                            });
                            update(item, {
                              attemptId,
                              answers: [...item.answers, item.text],
                              reply: x.reply,
                              text: "",
                            });
                          })
                        }
                      >
                        {w.ask}
                      </button>
                    )}
                  </section>
                ))}
                <div className="row">
                  {step === 2 && current.length < 4 && (
                    <button
                      className="outline"
                      disabled={!current.every(filled)}
                      onClick={() =>
                        set([...items.slice(0, -1), blank("memory" + current.length), items.at(-1)!])
                      }
                    >
                      {w.more} ({current.length}/4)
                    </button>
                  )}
                  {step === 2 && current.length > 1 && (
                    <button
                      className="quiet"
                      onClick={() =>
                        run(async () => {
                          const last = current.at(-1)!;
                          if (last.attemptId)
                            await api(
                              "interview/turn",
                              { slot: last.slot, attemptId: last.attemptId },
                              "DELETE",
                            );
                          set(items.filter((i) => i !== last));
                        })
                      }
                    >
                      {controls[lang].removeLast}
                    </button>
                  )}
                  {step === 3 && !filled(current[0]) && (
                    <button className="quiet" onClick={() => go(4)}>
                      {w.skip}
                    </button>
                  )}
                  <button
                    disabled={step !== 3 && !current.every(filled)}
                    onClick={() => {
                      if (step === 1) milestone("vision");
                      if (step === 2) milestone("memories");
                      if (step === 3 && filled(current[0])) milestone("wish");
                      go(step + 1);
                    }}
                  >
                    {w.next} {step === 1 ? "· " + w.memory : ""} →
                  </button>
                </div>
              </>
            )}
            {step === 4 && (
              <>
                <h2>{controls[lang].time}</h2>
                <p>{controls[lang].optional}</p>
                {shown.map((i) => (
                  <article key={i.slot}>
                    <h3>{w[kind(i)]}</h3>
                    {[...i.answers, i.text].map((answer, index) =>
                      answer ? (
                        <p className="verbatim" dir="auto" key={index}>
                          {answer}
                        </p>
                      ) : null,
                    )}
                    <Place
                      kind={kind(i)}
                      lang={lang}
                      value={{ when: i.when, where: i.where }}
                      change={(x) => update(i, x)}
                    />
                  </article>
                ))}
                <button
                  onClick={() =>
                    run(async () => {
                      const b = await api<View>("draft", {
                        lang,
                        items: shown.map(({ slot, text, where, when, photo, attemptId }) => ({
                          attemptId,
                          slot,
                          text,
                          where,
                          when,
                          photo,
                        })),
                      });
                      show(b);
                      go(5);
                    })
                  }
                >
                  {w.next} →
                </button>
              </>
            )}
            {step > 1 && (
              <button className="quiet" onClick={() => go(step - 1)}>
                {w.back}
              </button>
            )}
          </fieldset>
        )}
        {notice}
        {view && (
          <Artwork
            view={view}
            lang={lang}
            onChange={show}
            done={() => {
              localStorage.setItem("page", "1");
              location.assign("/me");
            }}
          />
        )}
      </main>
      <Footer />
    </>
  );
}
