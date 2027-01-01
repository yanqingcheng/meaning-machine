"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { geoEqualEarth, geoGraticule10, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import world from "world-atlas/countries-110m.json";
import { locales, type EntryKind, type PublicAtlasPin as Pin, type SiteLocale } from "../domain/model";
import { languages } from "../domain/words";
import { api, Header, useLanguage, useTask } from "./client";
const map = world as unknown as Topology<{
  countries: GeometryCollection<Record<string, unknown>>;
  land: GeometryCollection<Record<string, unknown>>;
}>;
const projection = geoEqualEarth().fitExtent(
  [
    [12, 14],
    [1188, 595],
  ],
  { type: "Sphere" },
);
const path = geoPath(projection);
const land = path(feature(map, map.objects.land))!,
  lines = path(mesh(map, map.objects.countries, (a, b) => a !== b))!,
  grid = path(geoGraticule10())!,
  globe = path({ type: "Sphere" })!;
function layout(pins: Pin[], width: number) {
  const placed: { x: number; y: number; pin: Pin; cx: number; cy: number }[] = [];
  const min = (1200 * 46) / width;
  for (const pin of pins) {
    if (!pin.place) continue;
    const [cx, cy] = projection([pin.place.lng, pin.place.lat])!;
    let x = cx,
      y = cy;
    for (let i = 1; i <= 360 && placed.some((p) => Math.hypot(p.x - x, p.y - y) < min); i++) {
      const angle = i * 2.4,
        d = min * Math.sqrt(i) * 0.63;
      x = Math.max(25, Math.min(1175, cx + d * Math.cos(angle)));
      y = Math.max(25, Math.min(580, cy + d * Math.sin(angle)));
    }
    placed.push({ x, y, cx, cy, pin });
  }
  return placed;
}
export default function Atlas() {
  const { w, picker } = useLanguage(),
    [plane, setPlane] = useState<EntryKind>("memory"),
    [all, set] = useState<Pin[]>([]),
    [active, open] = useState<Pin | null>(null),
    [returning, back] = useState(false);
  const [year, slide] = useState(2027),
    [width, resize] = useState(1100),
    mapRef = useRef<HTMLDivElement>(null),
    modal = useRef<HTMLDialogElement>(null);
  const [translation, translate] = useState<SiteLocale | "">(""),
    { run, notice, busy } = useTask(),
    [reported, report] = useState(false);
  useEffect(() => {
    back(!!localStorage.getItem("page"));
    void run(async () => set(await api<Pin[]>("atlas/snapshot")));
    const el = mapRef.current!,
      observer = new ResizeObserver(() => resize(el.clientWidth || 1100));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    translate("");
    report(false);
    if (active) modal.current?.showModal();
    else modal.current?.close();
  }, [active]);
  const pins = useMemo(
    () =>
      all.filter(
        (p) =>
          p.kind === plane && (plane !== "memory" || !p.time?.startYear || p.time.startYear <= year),
      ),
    [all, plane, year],
  );
  const placed = useMemo(() => layout(pins, width), [pins, width]);
  const earliest = Math.min(2000, ...all.map((p) => p.time?.startYear ?? 2027));
  const others = all.filter(
    (p) => p.publicGroupId === active?.publicGroupId && p.kind === "memory" && p.id !== active.id,
  );
  return (
    <main className="atlas">
      <Header>
        {picker}
        <a className="cta" href={returning ? "/me" : "/contribute"}>
          {returning ? w.me : "+ " + w.add}
        </a>
      </Header>
      <div className="atlasTitle">
        <p className="kicker">A world in our own words</p>
        <h1>Meaning Atlas</h1>
        <nav className="switch">
          {(["memory", "wish_2027", "ideal"] as const).map((k) => (
            <button key={k} aria-pressed={plane === k} onClick={() => setPlane(k)}>
              {w[k]}
            </button>
          ))}
        </nav>
      </div>
      <div className="viewport">
        <div className="map" ref={mapRef}>
          <svg viewBox="0 0 1200 610" aria-label="Equal Earth">
            <defs>
              <linearGradient id="ink" x2=".25" y2="1">
                <stop stopColor="#285265" />
                <stop offset=".6" stopColor="#183b49" />
                <stop offset="1" stopColor="#183340" />
              </linearGradient>
            </defs>
            <path d={globe} fill="#0b202e" stroke="#436674" />
            <path d={land} fill="url(#ink)" stroke="#56808b" strokeWidth=".8" />
            <path d={lines} stroke="#50717a" strokeWidth=".45" fill="none" />
            <path d={grid} stroke="#92bcc4" opacity=".18" strokeWidth=".55" fill="none" />
            {placed.map((p) => (
              <line key={p.pin.id} x1={p.cx} y1={p.cy} x2={p.x} y2={p.y} stroke="#ecce9a" />
            ))}
          </svg>
          {placed.map(({ pin, x, y }) => (
            <button
              className="pin"
              key={pin.id}
              title={pin.place?.publicLabel}
              style={{ left: x / 12 + "%", top: y / 6.1 + "%" }}
              onClick={() => open(pin)}
            >
              <img src={pin.spriteUrl} alt={pin.place!.publicLabel} />
            </button>
          ))}
        </div>
      </div>
      <div className="atlasControls">
        {plane === "memory" && (
          <label>
            {earliest}
            <input
              aria-label="Through year"
              type="range"
              min={earliest}
              max={2027}
              value={year}
              onChange={(e) => slide(+e.target.value)}
            />
            ≤ {year}
          </label>
        )}
        <button
          className="outline"
          disabled={!pins.length}
          onClick={() => open(pins[Math.floor(Math.random() * pins.length)])}
        >
          ✧ {w.wander}
        </button>
        {pins
          .filter((p) => !p.place)
          .map((p) => (
            <button className="unplaced" key={p.id} onClick={() => open(p)}>
              <img alt={w.none} src={p.spriteUrl} />
            </button>
          ))}
      </div>
      {!busy && !pins.length && <p className="center">No entries here yet.</p>}
      {notice}
      <footer>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        <a href="/me">{w.me}</a>
      </footer>
      <dialog ref={modal} onClose={() => open(null)}>
        {active && (
          <>
            <button className="close" aria-label="Close" onClick={() => open(null)}>
              ×
            </button>
            <img className="charm" src={active.spriteUrl} alt="" />
            <p className="kicker">
              {w[active.kind]} · {active.time?.originalText}
            </p>
            <h2>{active.place?.publicLabel || w.none}</h2>
            <p className="prose" dir="auto" lang={active.originalLanguage}>
              {active.originalText}
            </p>
            <small>{active.displayName || "Anonymous"}</small>
            <select
              aria-label="Translation"
              value={translation}
              onChange={(e) => translate(e.target.value as SiteLocale | "")}
            >
              <option value="">{w.original}</option>
              {locales.map((l) => (
                <option key={l} disabled={!active.translations[l]} value={l}>
                  {languages[l]}
                </option>
              ))}
            </select>
            {translation && (
              <blockquote lang={translation}>{active.translations[translation]}</blockquote>
            )}
            {active.cardImageUrl && <img className="art" src={active.cardImageUrl} alt={w.card} />}
            {active.photoUrl && <img className="art" src={active.photoUrl} alt="Photograph" />}
            {others.map((o) => (
              <button className="outline" key={o.id} onClick={() => open(o)}>
                ↝ {o.place?.publicLabel || w.memory} {o.time?.originalText}
              </button>
            ))}
            <details key={active.id}>
              <summary>{w.report}</summary>
              {reported ? (
                "Received"
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = new FormData(e.currentTarget).get("reason");
                    void run(async () => {
                      await api("atlas/report", { publicEntryId: active.id, reason });
                      report(true);
                    });
                  }}
                >
                  <textarea name="reason" required maxLength={600} />
                  <button disabled={busy}>{w.report}</button>
                  {notice}
                </form>
              )}
            </details>
          </>
        )}
      </dialog>
    </main>
  );
}
