"use client";
import { controls } from "../../domain/words";
import { useEffect, useState, type CSSProperties } from "react";
import {
  Header,
  Footer,
  useLanguage,
  useTask,
  api,
  session,
  hasSession,
  RequestError,
  google,
  reset,
  type PageData,
  type View,
} from "../client";
import { Artwork, Place } from "../artwork";
export default function Me() {
  const [data, set] = useState<PageData>(),
    [local, demo] = useState(true),
    [link, show] = useState(""),
    [view, edit] = useState<View | null>(null);
  const { lang, w, picker } = useLanguage(),
    { run, busy, notice } = useTask();
  const [meta, change] = useState({ where: "", when: "" });
  async function refresh() {
    demo((await session()).local);
    if (!(await hasSession())) {
      set(undefined);
      return;
    }
    const result = await api<PageData>("me").catch((error) => {
      if (error instanceof RequestError && error.status === 404) return undefined;
      throw error;
    });
    set(result);
    if (result?.bundles.length) localStorage.setItem("page", "1");
  }
  useEffect(() => {
    void run(refresh);
  }, []);
  const card = data?.bundles.flatMap((b) =>
    b.card?.selectedVersionIndex != null
      ? [{ file: b.card.versions[b.card.selectedVersionIndex], links: b.links }]
      : [],
  )[0];
  const p = card?.file.palette;
  const style = p
    ? ({
        "--paper": p.paperTint,
        "--ink": p.deepInk,
        "--muted": p.mutedTone,
        "--accent": p.accentPigment,
        "--pigment": p.primaryPigment,
      } as CSSProperties)
    : undefined;
  async function signIn() {
    await google(!!data);
    if (data) {
      await api("session", { lang, age: true, code: "", source: "direct" });
      show("");
    }
    await refresh();
  }
  return (
    <div className="personal" style={style}>
      <Header>
        {picker}
        <a href="/contribute">{w.add}</a>
      </Header>
      <main className="paper wide">
        <h1>{w.me}</h1>
        {notice}
        {!busy && !data && (
          <section>
            <p>Open your private return link to recover an existing collection, or start a new one.</p>
            <a className="cta" href="/contribute">
              {w.add}
            </a>
          </section>
        )}
        {!local && data?.user.authKind !== "google" && (
          <button className="outline" onClick={() => run(signIn)}>
            {data ? "Link Google account" : "Sign in with Google"}
          </button>
        )}
        {data && (
          <fieldset disabled={busy}>
            {card && (
              <figure>
                <img className="art" alt={w.card} src={card.links[card.file.r2Key]} />
                <figcaption>
                  <a download="keepsake.webp" href={card.links[card.file.r2Key]}>
                    {controls[lang].save} ↓
                  </a>
                </figcaption>
              </figure>
            )}
            {data.user.authKind === "anonymous" && (
              <section className="return">
                <p>{controls[lang].warn}</p>
                <button
                  className="outline"
                  onClick={() =>
                    run(async () => {
                      const { token } = await api<{ token: string }>("me/recovery", {});
                      const url = location.origin + "/me/recover/link#" + token;
                      show(url);
                      await navigator.clipboard?.writeText(url);
                    })
                  }
                >
                  {controls[lang].link}
                </button>
                {link && (
                  <input
                    aria-label="Private return link"
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                )}
              </section>
            )}
            {view ? (
              <>
                <button className="quiet" onClick={() => edit(null)}>
                  {w.back}
                </button>
                <Artwork
                  view={view}
                  lang={lang}
                  onChange={edit}
                  done={() => {
                    edit(null);
                    void run(refresh);
                  }}
                />
              </>
            ) : (
              <>
                {data.bundles.map((b) => {
                  const c = b.contribution;
                  return (
                    <section key={c.id}>
                      {b.entries.map((e) => (
                        <article className="review" key={e.id}>
                          {e.sprite.r2Key ? (
                            <img className="charm" src={b.links[e.sprite.r2Key]} alt={w.sprite} />
                          ) : (
                            <span />
                          )}
                          <div>
                            <div className="kicker">
                              {w[e.kind]} ·{" "}
                              {e.visibility === "public" ? c.phase.replaceAll("_", " ") : "Private"}
                            </div>
                            <p className="prose" dir="auto">
                              {e.rawText}
                            </p>
                            {e.media.map((m) => (
                              <img className="photo" key={m.id} alt="Memory" src={b.links[m.r2Key]} />
                            ))}
                            <small>
                              {e.time?.originalText} {e.place?.publicLabel}
                            </small>
                          </div>
                        </article>
                      ))}
                      {c.sharing.visibility === "public" ? (
                        <button
                          className="outline"
                          onClick={() =>
                            run(async () => {
                              await api("unpublish", { id: c.id, revision: c.revision });
                              await refresh();
                            })
                          }
                        >
                          {controls[lang].unpublish}
                        </button>
                      ) : (
                        <button className="outline" onClick={() => edit(b)}>
                          {!b.card && !b.sheet?.sheetR2Key
                            ? "Paint a sprite with your own key"
                            : c.phase === "prompts_ready"
                              ? controls[lang].paint
                              : controls[lang].more}
                        </button>
                      )}
                    </section>
                  );
                })}
                <details>
                  <summary>{w.more}</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget,
                        f = new FormData(form),
                        file = f.get("photo") as File;
                      void run(async () => {
                        const photo = file.size
                          ? (await api<{ id: string }>("media/upload", file)).id
                          : undefined;
                        await api("me/memories", {
                          lang,
                          items: [{ slot: "memory0", text: f.get("text"), photo, ...meta }],
                        });
                        form.reset();
                        change({ when: "", where: "" });
                        await refresh();
                      });
                    }}
                  >
                    <textarea name="text" maxLength={3000} aria-label={w.edit} />
                    <label>
                      {w.photo}
                      <input name="photo" type="file" accept="image/png,image/jpeg,image/webp" />
                    </label>
                    <Place kind="memory" lang={lang} value={meta} change={change} />
                    <button>{w.private}</button>
                  </form>
                </details>
                <details>
                  <summary>Personal invites</summary>
                  {data.invites
                    .filter((x) => !x.revoked && x.usesCount < x.maxUses)
                    .map((i) => (
                      <p key={i.code}>
                        <code>{i.code}</code>{" "}
                        <button
                          className="quiet"
                          onClick={() =>
                            run(async () =>
                              navigator.clipboard.writeText(
                                location.origin + "/contribute?invite=" + i.code,
                              ),
                            )
                          }
                        >
                          Copy invite
                        </button>
                      </p>
                    ))}
                </details>
                <details>
                  <summary>{controls[lang].data}</summary>
                  <button
                    className="outline"
                    onClick={() =>
                      run(async () => {
                        const json = await api("me/export"),
                          a = document.createElement("a");
                        a.href = URL.createObjectURL(
                          new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }),
                        );
                        a.download = "meaning-machine.json";
                        a.click();
                        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                      })
                    }
                  >
                    {controls[lang].export}
                  </button>
                  <button
                    className="quiet"
                    onClick={() => {
                      if (
                        confirm(
                          "Permanently delete your entire account, including all private memories, photos and public pins?",
                        )
                      )
                        void run(async () => {
                          await api("me/account", undefined, "DELETE");
                          await reset();
                        });
                    }}
                  >
                    {controls[lang].remove}
                  </button>
                </details>
              </>
            )}
          </fieldset>
        )}
      </main>
      <Footer />
    </div>
  );
}
