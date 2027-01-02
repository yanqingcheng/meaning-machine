"use client";
import { usePathname } from "next/navigation";
import s from "./dashboard.module.css";
import { useEffect, useState } from "react";
import type {
  AbuseReport,
  Entry,
  ReviewState,
  RuntimeConfig,
  AdminTelemetry as Stats,
} from "../../domain/model";
import { api, google, hasSession, Header, RequestError, reset, session, useTask } from "../client";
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
const dayMs = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const usd = (amount: number) => "$" + amount.toFixed(amount && amount < 1 ? 4 : 2);
const gbp = (amount: number) => "£" + amount.toFixed(2);
const budgets = [
  ["dailyCardBudget", "Cards"],
  ["dailySpriteSheetBudget", "Sprite sheets"],
  ["dailyInterviewBudget", "Text calls"],
] as const;
const controls = [
  [
    "contributionsPaused",
    "Contributions",
    "New accounts, interviews, uploads, drafts, paintings and public submissions",
  ],
  ["generationPaused", "Generation", "Gemini calls including screening and personal keys"],
  ["publishingPaused", "Publishing", "Approvals for the public atlas"],
] as const;
type Control = (typeof controls)[number][0];

function Totals({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  return rows.length ? (
    rows.map(([label, n]) => (
      <div className={s.total} key={label}>
        <span>{label}</span>
        <span className={s.track}>
          <span style={{ width: (100 * n) / max + "%" }} />
        </span>
        <b>{n}</b>
      </div>
    ))
  ) : (
    <small className={s.empty}>No events recorded.</small>
  );
}

function Activity({ stats }: { stats: Stats }) {
  const [period, setPeriod] = useState(7);
  const days = Array.from({ length: period }, (_, i) => {
    const day = iso(Date.parse(stats.day) - (period - i - 1) * dayMs);
    return (
      stats.days.find((d) => d.day === day) ?? {
        day,
        counts: {} as Record<string, number>,
        estimatedUsd: 0,
      }
    );
  });
  const counts: Record<string, number> = {};
  for (const row of days)
    for (const [k, n] of Object.entries(row.counts)) counts[k] = (counts[k] ?? 0) + n;
  const groups = (prefix: string): [string, number][] =>
    Object.entries(counts)
      .filter(([k]) => k.startsWith(prefix))
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => [k.slice(prefix.length), n]);
  const outcomes = (counts.submitted || 0) + (counts.private || 0);
  const stages: [string, number][] = [
    ["Contribution page loads", counts.landed || 0],
    ["New starts", counts.started || 0],
    ["Vision", counts.vision || 0],
    ["Memories", counts.memories || 0],
    ["Drafts", counts.drafted || 0],
    ["Sheets painted", counts.painted || 0],
    ["Sharing decisions", outcomes],
  ];
  const series = [
    ["Contribution page loads", days.map((d) => d.counts.landed || 0)],
    ["New starts", days.map((d) => d.counts.started || 0)],
    ["Public submissions", days.map((d) => d.counts.submitted || 0)],
    ["Est. Gemini cost", days.map((d) => d.estimatedUsd)],
  ] as const;
  return (
    <section>
      <div className={s.line}>
        <h2>Activity</h2>
        <div>
          {[1, 7, 30].map((n) => (
            <button key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>
              {n === 1 ? "Today" : n + " days"}
            </button>
          ))}
        </div>
      </div>
      <small>
        {days[0].day} to {stats.day} UTC · Today is partial. Gaps count as zero recorded events.
      </small>
      <div className={s.metrics}>
        {series.map(([label, values], index) => {
          const sum = values.reduce((a, b) => a + b, 0),
            max = Math.max(...values);
          return (
            <div key={label}>
              {label}
              <strong>{index === 3 ? usd(sum) : sum}</strong>
              {period > 1 && (
                <div className={s.history} aria-hidden>
                  {values.map((v, i) => (
                    <span
                      key={i}
                      title={days[i].day + " · " + (index === 3 ? usd(v) : v)}
                      style={{ height: max ? (100 * v) / max + "%" : 0 }}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {period > 1 && (
        <details>
          <summary>Daily figures</summary>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Day</th>
                <th>Loads</th>
                <th>Starts</th>
                <th>Public</th>
                <th>Est. cost</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d, i) => (
                <tr key={d.day}>
                  <th>{d.day.slice(5)}</th>
                  {series.map(([label, values], j) => (
                    <td key={label}>{j === 3 ? usd(values[i]) : values[i]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <div className={s.columns}>
        <div>
          <h3>Contribution funnel</h3>
          <Totals rows={stages} />
          <small>
            Event counts include repeats and journeys across days. Gaps suggest where to investigate.
            They cannot measure individual exits.
          </small>
          <h3>Choices & artwork</h3>
          <Totals
            rows={[
              ["2027 wish step", counts.wish || 0],
              ["Edited prompts at paint", counts.edited || 0],
              ["Art endorsed", counts.endorsed || 0],
              ["Submitted", counts.submitted || 0],
              ["Kept private", counts.private || 0],
              ["Later memories", counts.later || 0],
            ]}
          />
          {!!counts.painted && (
            <small>
              {Math.round((100 * (counts.edited || 0)) / counts.painted)}% of sheets painted with edits.
            </small>
          )}
        </div>
        <div>
          <h3>Where starts came from</h3>
          <Totals rows={groups("ref:")} />
          <h3>Top inviters</h3>
          <Totals rows={groups("inviter:").slice(0, 10)} />
          <small>Anonymous references ranked by new starts.</small>
          <h3>Memories per draft</h3>
          <Totals
            rows={groups("memories:").map(([k, n]) => [k + " memor" + (k === "1" ? "y" : "ies"), n])}
          />
        </div>
      </div>
      <div className={s.columns}>
        <div>
          <h3>Failures & waits</h3>
          <Totals
            rows={[
              ...groups("error:"),
              ...(counts.paintErrors
                ? [["Prior paint errors", counts.paintErrors] as [string, number]]
                : []),
              ...groups("queued:").map(([k, n]): [string, number] => [k + " queued", n]),
            ]}
          />
        </div>
        <div>
          <h3>Usage</h3>
          <Totals
            rows={[
              ...groups("calls:"),
              ...groups("byok:").map(([k, n]): [string, number] => [k + " (personal key)", n]),
            ]}
          />
          <small>{counts.tokens || 0} tokens recorded</small>
        </div>
      </div>
    </section>
  );
}

function Forecast({
  label,
  used,
  limit,
  days,
  rate,
  now,
  format,
}: {
  label: string;
  used: number;
  limit: number;
  days: number;
  rate: number;
  now: number;
  format: (n: number) => string;
}) {
  const future = used + days * rate;
  const max = Math.max(limit, future, 0.0001);
  const y = (n: number) => 98 - (96 * n) / max;
  const reached = used >= limit;
  const eta = reached
    ? "Allowance reached"
    : !rate
      ? "Waiting for a completed day with spend"
      : future >= limit
        ? "Estimated to reach limit on " + iso(now + (dayMs * (limit - used)) / rate)
        : "Below limit through " + iso(now + dayMs * days - 1);
  return (
    <div>
      <h3>{label}</h3>
      <div className={s.line}>
        <b>{format(used)} estimated</b>
        <span>{format(limit)} limit</span>
      </div>
      <svg className={s.forecast} viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden>
        <path d={`M0 ${y(used)} L300 ${y(future)} V100 H0Z`} fill="var(--pigment)" opacity=".12" />
        <line x1="0" x2="300" y1={y(used)} y2={y(future)} stroke="var(--pigment)" strokeWidth="3" />
        <line
          x1="0"
          x2="300"
          y1={y(limit)}
          y2={y(limit)}
          stroke="var(--accent)"
          strokeWidth="2"
          strokeDasharray="5 4"
        />
      </svg>
      <div className={s.line}>
        <small>Now</small>
        <small>
          {rate ? format(future) + " by " + iso(now + dayMs * days) : "Projection unavailable"}
        </small>
      </div>
      <b className={future >= limit ? s.warning : undefined}>{eta}</b>
    </div>
  );
}

function Runway({ stats }: { stats: Stats }) {
  const {
    config,
    day,
    fetchedAt,
    monthlyGeminiGbp,
    projectAlertGbp,
    gbpPerUsd,
    sharedCreditGbp,
    sharedCreditAsOf,
  } = stats;
  const start = Date.parse(day);
  const reset = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth() + 1, 1);
  const sumSince = (date: string) =>
    stats.days.filter((d) => d.day >= date && d.day <= day).reduce((a, d) => a + d.estimatedUsd, 0);
  const first = stats.days.reduce((a, d) => (d.day < a ? d.day : a), day);
  const span = Math.min(7, (start - Date.parse(first)) / dayMs);
  const today = sumSince(day);
  const rate = span ? Math.max(0, sumSince(iso(start - span * dayMs)) - today) / span : 0;
  const month = sumSince(day.slice(0, 7) + "-01");
  return (
    <section id="runway">
      <h2>Spending & runway</h2>
      <p>
        Gemini estimate · {usd(today)} today · {usd(month)} this month
      </p>
      <div className={s.columns}>
        {budgets.map(([key, label], i) => {
          const count = stats.usage[i]?.count ?? 0,
            max = config[key];
          const elapsed = fetchedAt - start;
          const eta = count && elapsed > 0 ? (elapsed * max) / count : Infinity;
          return (
            <div key={key}>
              <div className={s.line}>
                <b>{label}</b>
                <span>
                  {count} / {max}
                </span>
              </div>
              <progress value={count} max={max || 1} aria-label={label} />
              <small className={count >= max || eta < dayMs ? s.warning : undefined}>
                {!max
                  ? "Disabled"
                  : count >= max
                    ? "Daily limit reached"
                    : eta < dayMs
                      ? "At today's pace, full by " +
                        new Date(start + eta).toISOString().slice(11, 16) +
                        " UTC"
                      : count
                        ? "Within today's limit at this pace"
                        : "No calls yet"}
              </small>
            </div>
          );
        })}
        <small>
          Daily limits reset at midnight UTC. Text calls include screening. Estimates assume a steady
          pace since midnight.
        </small>
      </div>
      <div className={s.columns}>
        {monthlyGeminiGbp && gbpPerUsd ? (
          <Forecast
            label="Monthly Gemini cap"
            used={month * gbpPerUsd}
            limit={monthlyGeminiGbp}
            rate={rate * gbpPerUsd}
            now={fetchedAt}
            days={(reset - fetchedAt) / dayMs}
            format={gbp}
          />
        ) : (
          <div>
            <h3>Monthly Gemini cap</h3>
            {monthlyGeminiGbp
              ? gbp(monthlyGeminiGbp) + " · Exchange rate unavailable"
              : "Cap unavailable"}
          </div>
        )}
        {config.creditUsd > 0 ? (
          <Forecast
            label="App allowance"
            used={sumSince(first)}
            limit={config.creditUsd}
            rate={rate}
            now={fetchedAt}
            days={30}
            format={usd}
          />
        ) : (
          <div>
            <h3>App allowance</h3>Set a USD allowance in <a href="#settings">live settings</a> to see a
            30-day projection against all recorded spend.
          </div>
        )}
      </div>
      <p>
        {span
          ? usd(rate) +
            " per day over " +
            span +
            " completed UTC day" +
            (span === 1 ? "" : "s") +
            " including quiet days."
          : "Projections need a completed UTC day."}{" "}
        {gbpPerUsd ? "£" + gbpPerUsd + " per USD." : ""} Dashed lines show limits. Estimates cover
        recorded Gemini usage only.
      </p>
      {projectAlertGbp != null && (
        <p>Project billing alert · {gbp(projectAlertGbp)}. Alerts do not stop spending.</p>
      )}
      {sharedCreditGbp != null && (
        <p>
          Shared credit · {gbp(sharedCreditGbp)} {sharedCreditAsOf && "as of " + sharedCreditAsOf}. Other
          projects can draw on it. Current balance unknown.
        </p>
      )}
      <small>
        Check provider consoles for actual charges, billing periods and remaining Firestore, hosting and
        R2 allowances. These are unmetered here.
      </small>
    </section>
  );
}

function Health({
  stats,
  refresh,
  pause,
  save,
}: {
  stats: Stats;
  refresh: () => void;
  pause: (control: Control, paused: boolean) => void;
  save: (cfg: RuntimeConfig) => void;
}) {
  const { config, queue } = stats;
  const today = stats.days.find((d) => d.day === stats.day)?.counts ?? {};
  const latest = Math.max(0, ...stats.days.map((d) => d.updatedAt ?? 0));
  const warnings = [
    ...controls.filter(([k]) => config[k]).map(([, name]) => name + " paused"),
    ...budgets.flatMap(([k, label], i) => {
      const count = stats.usage[i]?.count ?? 0;
      if (count >= config[k]) return [label + " unavailable on project budget"];
      if (count >= 0.8 * config[k])
        return [label + " at " + Math.floor((count * 100) / config[k]) + "% of daily limit"];
      return [];
    }),
    ...Object.entries(today)
      .filter(([k]) => k.startsWith("error:") || k.startsWith("queued:"))
      .map(([k, n]) => k.replace(":", " · ") + " × " + n + " today"),
    ...(queue.reports ? [queue.reports + " unresolved reports"] : []),
  ];
  return (
    <div className={s.desk}>
      <div className={s.line}>
        <div>
          <b>
            {config.launchMode.replaceAll("_", " ")} ·{" "}
            {stats.webhookReady ? "Webhook configured" : "Webhook off"}
          </b>
          <br />
          <small>
            Snapshot {new Date(stats.fetchedAt).toISOString().slice(0, 19).replace("T", " ")} UTC
          </small>
        </div>
        <button className="outline" onClick={refresh}>
          Refresh
        </button>
      </div>
      {warnings.length > 0 && <div className={s.warning}>{warnings.join(" · ")}</div>}
      <p>
        {queue.pending_screening} awaiting screening · {queue.pending_review} awaiting review ·{" "}
        {queue.held} held · {queue.reports} reports
      </p>
      <nav>
        <a href="#runway">Spending & runway</a>
        <a href="#pauses">Pause or resume</a>
        <a href="#settings">Live settings</a>
      </nav>
      <Activity stats={stats} />
      <small>
        {latest
          ? "Last event timestamp · " +
            new Date(latest).toISOString().slice(0, 19).replace("T", " ") +
            " UTC"
          : "Last event time unavailable"}
      </small>
      <Runway stats={stats} />
      <section id="pauses">
        <h2>Pause or resume</h2>
        <small>
          Changes affect new requests. Work in progress may finish. Private saves and withdrawals remain
          available.
        </small>
        {controls.map(([k, name, scope]) => {
          const action = (config[k] ? "Resume " : "Pause ") + name.toLowerCase();
          return (
            <div className={s.switch} key={k}>
              <div>
                <b>
                  {name} · {config[k] ? "Paused" : "Enabled"}
                </b>
                <br />
                <small>{scope}</small>
              </div>
              <button
                className={config[k] ? "" : "outline"}
                onClick={() => {
                  if (window.confirm(action + "? " + scope + ".")) pause(k, !config[k]);
                }}
              >
                {action}
              </button>
            </div>
          );
        })}
      </section>
      <Settings key={JSON.stringify(config)} stats={stats} save={save} />
    </div>
  );
}

function Settings({ stats, save }: { stats: Stats; save: (cfg: RuntimeConfig) => void }) {
  const [cfg, set] = useState(stats.config);
  return (
    <form
      id="settings"
      onSubmit={(e) => {
        e.preventDefault();
        save(cfg);
      }}
    >
      <h2>Live settings</h2>
      <div className={s.columns}>
        <label>
          Launch
          <select
            value={cfg.launchMode}
            onChange={(e) => set({ ...cfg, launchMode: e.target.value as RuntimeConfig["launchMode"] })}
          >
            <option value="invite_only">Invite only</option>
            <option value="open_guest">Open to guests</option>
            <option disabled={!stats.googleGateAvailable} value="google_required_for_card">
              Google for cards{stats.googleGateAvailable ? "" : " (after judging)"}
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
            ...budgets,
            ["invitesPerContributor", "Invites per contributor"],
            ["creditUsd", "App allowance (USD, forecast only)"],
          ] as const
        ).map(([k, label]) => (
          <label key={k}>
            {label}
            {k.startsWith("daily") ? " per day" : ""}
            <input
              required
              type="number"
              min={0}
              max={k === "invitesPerContributor" ? 25 : 100000}
              step={k === "creditUsd" ? ".01" : 1}
              value={Number.isNaN(cfg[k]) ? "" : cfg[k]}
              onChange={(e) => set({ ...cfg, [k]: e.target.valueAsNumber })}
            />
          </label>
        ))}
      </div>
      <button disabled={JSON.stringify(cfg) === JSON.stringify(stats.config)}>Save settings</button>
    </form>
  );
}
export default function Admin() {
  const path = usePathname();
  const [checkingSession, setCheckingSession] = useState(true);
  const [health, tab] = useState(path !== "/admin/review"),
    [queue, set] = useState<Queue>(),
    [stats, update] = useState<Stats>(),
    [ticket, mint] = useState(""),
    [copied, setCopied] = useState(false),
    [saved, confirmSave] = useState(""),
    [reviewNotice, setReviewNotice] = useState("");
  const { run, notice, busy } = useTask(),
    [hold, check] = useState<Record<string, boolean>>({});
  const [filter, select] = useState("pending");
  async function loadQueue(status: string) {
    set(await api<Queue>("admin/queue?status=" + status));
    select(status);
  }
  async function refresh(showHealth = health) {
    if (showHealth) update(await api<Stats>("admin/telemetry"));
    else await loadQueue(filter);
    tab(showHealth);
  }
  function apply(path: string, data: unknown) {
    void run(async () => {
      confirmSave("");
      const config = await api<RuntimeConfig>(path, data);
      update((previous) => previous && { ...previous, config });
      confirmSave("Saved at " + new Date().toISOString().slice(11, 19) + " UTC");
      await refresh(true);
    });
  }
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => confirmSave(""), 4000);
    return () => window.clearTimeout(timer);
  }, [saved]);
  useEffect(() => {
    void run(async () => {
      try {
        // Firebase restores the browser session. Only the server can grant owner access.
        if ((await session()).local || (await hasSession())) await refresh();
      } catch (error) {
        if (!(error instanceof RequestError && [401, 403].includes(error.status))) throw error;
      } finally {
        setCheckingSession(false);
      }
    });
  }, []);
  return (
    <>
      <Header />
      <main className={health ? "paper " + s.wide : "paper"}>
        <h1>Atlas desk</h1>
        {notice}
        {checkingSession ? null : !queue && !stats ? (
          <button
            disabled={busy}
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
              <button aria-pressed={!health} onClick={() => run(() => refresh(false))}>
                Review queue
              </button>
              <button aria-pressed={health} onClick={() => run(() => refresh(true))}>
                Health, spread & runway
              </button>
              <button
                type="button"
                className="outline"
                onClick={() =>
                  run(async () => {
                    mint((await api<{ code: string }>("admin/invites", {})).code);
                    setCopied(false);
                  })
                }
              >
                Create invite
              </button>
              <button className="quiet" onClick={() => run(reset)}>
                Sign out
              </button>
            </div>
            {ticket && (
              <div className={`row ${s.inviteBar}`} role="status">
                <code>{ticket}</code>
                <button
                  type="button"
                  className="quiet"
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(
                        location.origin + "/contribute?invite=" + ticket,
                      );
                      setCopied(true);
                    })
                  }
                >
                  {copied ? "Link copied" : "Copy invite link"}
                </button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    mint("");
                    setCopied(false);
                  }}
                >
                  Dismiss
                </button>
              </div>
            )}
            {health && stats ? (
              <>
                <div className={s.saved} role="status">
                  {saved}
                </div>
                <Health
                  stats={stats}
                  refresh={() => run(() => refresh(true))}
                  pause={(control, paused) => apply("admin/pause", { control, paused })}
                  save={(cfg) => apply("admin/config", cfg)}
                />
              </>
            ) : (
              queue && (
                <>
                  {reviewNotice && (
                    <div className={s.noticeBanner} role="status">
                      <p>{reviewNotice}</p>
                      <button
                        type="button"
                        className="quiet"
                        onClick={() => setReviewNotice("")}
                      >
                        Dismiss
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
                          setReviewNotice("");
                          await api("admin/review/" + item.id, {
                            revision: item.revision,
                            action: name,
                            holdPhoto: !!hold[item.id],
                          });
                          await refresh();
                          if (name === "unpublished") {
                            setReviewNotice(
                              "Unpublished. This submission is now private and has left the public queue.",
                            );
                          }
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
              )
            )}
          </fieldset>
        )}
      </main>
    </>
  );
}
