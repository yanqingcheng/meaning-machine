"use client";
import { useEffect, useState } from "react";
import type { AbuseReport, Entry, ReviewState, RuntimeConfig, TelemetryDaily } from "../../domain/model";
import { api, google, Header, session, useTask } from "../client";
import { Check } from "../artwork";
type Item = {
  id: string;
  revision: string;
  name: string | null;
  review: ReviewState;
  card: string | null;
  entries: {
    text: string | null;
    when: string;
    place: string;
    sprite: string;
    photo: string | null;
    publicId: string;
    translations: Entry["translations"];
  }[];
};
type Queue = { queue: Item[]; reports: AbuseReport[] };
type Stats = {
  config: RuntimeConfig;
  googleGateAvailable: boolean;
  day: string;
  days: TelemetryDaily[];
  usage: ({ count: number } | null)[];
};
function Health({ stats, save }: { stats: Stats; save: (cfg: RuntimeConfig) => void }) {
  const [cfg, set] = useState(stats.config);
  const counts = stats.days.find((r) => r.day === stats.day)?.counts ?? {};
  const used = stats.days.reduce((v, d) => v + d.estimatedUsd, 0),
    today = stats.days.find((r) => r.day === stats.day)?.estimatedUsd ?? 0;
  const average = used / Math.max(1, stats.days.length);
  return (
    <>
      <h2>Today · UTC</h2>
      {[
        "landed",
        "started",
        "vision",
        "memories",
        "wish",
        "edited",
        "painted",
        "endorsed",
        "submitted",
        "private",
      ].map((k) => (
        <div className="bar" key={k}>
          <span>{k}</span>
          <meter
            value={counts[k] || 0}
            max={Math.max(
              1,
              ...Object.values(counts).filter((n) => n <= (counts.started || 1)),
              counts.landed || 0,
              counts[k] || 0,
            )}
          />
          {counts[k] || 0}
        </div>
      ))}
      {["edited", "endorsed"].map((k) => (
        <p key={k}>
          {k} / painted ·{" "}
          {counts.painted
            ? Math.round(((counts[k] || 0) * 100) / counts.painted) + "%"
            : "No paintings yet"}
        </p>
      ))}
      <h2>Spread</h2>
      {Object.entries(counts)
        .filter(([k]) => /^(ref|inviter|memories):/.test(k))
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => (
          <p key={k}>
            {k} · {n}
          </p>
        ))}
      <h2>Runway</h2>
      <p>
        Estimated Gemini spend today ${today.toFixed(3)} · total ${used.toFixed(2)}
      </p>
      <p>
        {average && cfg.creditUsd
          ? Math.max(0, Math.floor((cfg.creditUsd - used) / average)) +
            " days at the average active-day rate"
          : "Set a credit allowance to estimate remaining days."}
      </p>
      {(["dailyCardBudget", "dailySpriteSheetBudget", "dailyInterviewBudget"] as const).map((k, i) => (
        <label key={k}>
          {k} · {stats.usage[i]?.count || 0} / {cfg[k]}
          <progress max={cfg[k] || 1} value={stats.usage[i]?.count || 0} />
        </label>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(cfg);
        }}
      >
        <h2>Live settings</h2>
        <label>
          Launch
          <select
            value={cfg.launchMode}
            onChange={(e) => set({ ...cfg, launchMode: e.target.value as RuntimeConfig["launchMode"] })}
          >
            <option>invite_only</option>
            <option>open_guest</option>
            <option disabled={!stats.googleGateAvailable} value="google_required_for_card">
              google_required_for_card{stats.googleGateAvailable ? "" : " (after judging)"}
            </option>
          </select>
        </label>
        <label>
          Interview model
          <select
            value={cfg.interviewModel}
            onChange={(e) =>
              set({ ...cfg, interviewModel: e.target.value as RuntimeConfig["interviewModel"] })
            }
          >
            <option>gemini-helium</option>
            <option>gemini-4-neon</option>
          </select>
        </label>
        {(
          [
            "dailyCardBudget",
            "dailySpriteSheetBudget",
            "dailyInterviewBudget",
            "invitesPerContributor",
            "creditUsd",
          ] as const
        ).map((k) => (
          <label key={k}>
            {k}
            <input
              type="number"
              min={0}
              step={k === "creditUsd" ? ".01" : 1}
              value={cfg[k]}
              onChange={(e) => set({ ...cfg, [k]: +e.target.value })}
            />
          </label>
        ))}
        <button>Save settings</button>
      </form>
    </>
  );
}
export default function Admin() {
  const [health, tab] = useState(false),
    [queue, set] = useState<Queue>(),
    [stats, update] = useState<Stats>(),
    [ticket, mint] = useState(""),
    [copied, setCopied] = useState(false);
  const { run, notice, busy } = useTask(),
    [hold, check] = useState<Record<string, boolean>>({});
  const [filter, select] = useState("pending");
  async function loadQueue(status: string) {
    set(await api<Queue>("admin/queue?status=" + status));
    select(status);
  }
  async function refresh() {
    await loadQueue(filter);
    update(await api<Stats>("admin/telemetry"));
  }
  useEffect(() => {
    void run(async () => {
      if ((await session()).local) await refresh();
    });
  }, []);
  return (
    <>
      <Header />
      <main className="paper">
        <h1>Atlas desk</h1>
        {notice}
        {!queue ? (
          <button
            onClick={() =>
              run(async () => {
                await google(false);
                await refresh();
              })
            }
          >
            Owner Google sign-in
          </button>
        ) : (
          <fieldset disabled={busy}>
            <div className="row">
              <button aria-pressed={!health} onClick={() => tab(false)}>
                Review queue
              </button>
              <button aria-pressed={health} onClick={() => tab(true)}>
                Health, spread & runway
              </button>
            </div>
            {health && stats ? (
              <Health
                stats={stats}
                save={(cfg) =>
                  run(async () => {
                    await api("admin/config", cfg);
                    await refresh();
                  })
                }
              />
            ) : (
              <>
                <button
                  className="quiet"
                  onClick={() =>
                    run(async () => {
                      mint((await api<{ code: string }>("admin/invites", {})).code);
                      setCopied(false);
                    })
                  }
                >
                  Create invite
                </button>{" "}
                {ticket && (
                  <div className="row">
                    <code>{ticket}</code>
                    <button
                      className="quiet"
                      onClick={() =>
                        run(async () => {
                          await navigator.clipboard.writeText(location.origin + "/contribute?invite=" + ticket);
                          setCopied(true);
                        })
                      }
                    >
                      {copied ? "Link copied" : "Copy invite link"}
                    </button>
                  </div>
                )}
                <h2>Abuse reports · {queue.reports.length}</h2>
                {queue.reports.map((r) => (
                  <article key={r.id}>
                    <button
                      className="quiet"
                      onClick={() =>
                        run(async () => {
                          await loadQueue("approved");
                          requestAnimationFrame(() =>
                            document.getElementById("pin-" + r.publicEntryId)?.scrollIntoView(),
                          );
                        })
                      }
                    >
                      Find pin
                    </button>
                    <p>{r.reason}</p>
                    <button
                      onClick={() =>
                        run(async () => {
                          await api("admin/reports", { key: r.id });
                          await refresh();
                        })
                      }
                    >
                      Resolve
                    </button>
                  </article>
                ))}
                <h2>Submissions · {queue.queue.length}</h2>
                <label>
                  Status
                  <select
                    value={filter}
                    onChange={(e) => {
                      const value = e.target.value;
                      void run(() => loadQueue(value));
                    }}
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="held">Held</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </label>
                {queue.queue.map((item) => {
                  const status = item.review.status,
                    screen = item.review.autoScreen;
                  function action(name: string) {
                    return () =>
                      run(async () => {
                        await api("admin/review/" + item.id, {
                          revision: item.revision,
                          action: name,
                          holdPhoto: !!hold[item.id],
                        });
                        await refresh();
                      });
                  }
                  return (
                    <article key={item.id}>
                      <p className="kicker">
                        {status.replaceAll("_", " ")} · {item.name || "Anonymous"}
                      </p>
                      {screen && (
                        <p>
                          {screen.verdict} · {screen.notes} {screen.piiWarnings.join(", ")}
                        </p>
                      )}
                      {item.card && <img className="art" src={item.card} alt="Card" />}
                      {item.entries.map((e) => (
                        <section id={"pin-" + e.publicId} key={e.publicId}>
                          <img className="charm" src={e.sprite} alt="Sprite" />
                          <p className="prose" dir="auto">
                            {e.text}
                          </p>
                          <small>
                            {e.when} {e.place}
                          </small>
                          {e.photo && <img className="photo" src={e.photo} alt="Photo" />}
                          <details>
                            <summary>Translations</summary>
                            {Object.entries(e.translations).map(([k, v]) => (
                              <p key={k}>
                                {k} · {v.text}
                              </p>
                            ))}
                          </details>
                        </section>
                      ))}
                      {status === "pending_screening" && (
                        <button onClick={action("screen")}>Screen & translate</button>
                      )}
                      {(status === "pending_review" || status === "held") && (
                        <>
                          {item.entries.some((e) => e.photo) && (
                            <Check
                              checked={!!hold[item.id]}
                              set={(x) => check({ ...hold, [item.id]: x })}
                            >
                              Hold back photos
                            </Check>
                          )}
                          <div className="row">
                            <button onClick={action("approved")}>Approve & publish</button>
                            {status !== "held" && (
                              <button className="outline" onClick={action("held")}>
                                Hold
                              </button>
                            )}
                            <button className="quiet" onClick={action("rejected")}>
                              Reject
                            </button>
                          </div>
                        </>
                      )}
                      {status === "approved" && (
                        <button onClick={action("unpublished")}>Unpublish</button>
                      )}
                    </article>
                  );
                })}
              </>
            )}
          </fieldset>
        )}
      </main>
    </>
  );
}
