"use client";
import { useMemo } from "react";
import type { PublicAtlasPin, SiteLocale } from "../../domain/model";
import { pinPigment } from "../../domain/globe";
import { ui } from "../../domain/words";
import styles from "./atlas.module.css";

export type TimeStop =
  | { kind: "all"; label: string }
  | { kind: "year"; year: number; endYear: number; label: string }
  | { kind: "undated"; label: string };

const ALL_TIME_LABEL: Record<SiteLocale, string> = {
  en: "All time",
  "zh-Hans": "全部时间",
  es: "Todo el tiempo",
  ja: "すべての時代",
  fr: "Toutes les époques",
};

const DECADE_SUFFIX: Record<SiteLocale, (decade: number) => string> = {
  en: (d) => `${d}s`,
  "zh-Hans": (d) => `${d}年代`,
  es: (d) => `años ${d}`,
  ja: (d) => `${d}年代`,
  fr: (d) => `années ${d}`,
};

export function buildTimeStops(pins: PublicAtlasPin[], lang: SiteLocale): TimeStop[] {
  const datedYears = new Set<number>();
  let hasUndated = false;

  for (const pin of pins) {
    const y = pin.time?.startYear;
    if (typeof y === "number" && Number.isFinite(y)) {
      datedYears.add(Math.trunc(y));
    } else {
      hasUndated = true;
    }
  }

  const sortedYears = Array.from(datedYears).sort((a, b) => a - b);
  const stops: TimeStop[] = [{ kind: "all", label: ALL_TIME_LABEL[lang] }];

  if (sortedYears.length > 18) {
    const decades = new Set<number>();
    for (const y of sortedYears) {
      decades.add(Math.floor(y / 10) * 10);
    }
    const sortedDecades = Array.from(decades).sort((a, b) => a - b);
    for (const d of sortedDecades) {
      stops.push({
        kind: "year",
        year: d,
        endYear: d + 9,
        label: DECADE_SUFFIX[lang](d),
      });
    }
  } else {
    for (const y of sortedYears) {
      stops.push({
        kind: "year",
        year: y,
        endYear: y,
        label: String(y),
      });
    }
  }

  if (hasUndated) {
    stops.push({
      kind: "undated",
      label: ui[lang].contribute.timeNoYear,
    });
  }

  return stops;
}

export function filterMemoriesByStop(pins: PublicAtlasPin[], stop: TimeStop): PublicAtlasPin[] {
  if (stop.kind === "all") return pins;
  if (stop.kind === "undated") {
    return pins.filter((p) => typeof p.time?.startYear !== "number" || !Number.isFinite(p.time.startYear));
  }
  return pins.filter(
    (p) => typeof p.time?.startYear === "number" && Number.isFinite(p.time.startYear) && p.time.startYear <= stop.endYear,
  );
}

type PigmentDot = {
  id: string;
  color: string;
  pct: number;
  dy: number;
  active: boolean;
};

function hashJitter(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export type TimeRibbonProps = {
  pins: PublicAtlasPin[];
  lang: SiteLocale;
  stops: TimeStop[];
  stopIndex: number;
  hidden?: boolean;
  onChangeIndex: (index: number) => void;
};

export function TimeRibbon({
  pins,
  lang,
  stops,
  stopIndex,
  hidden = false,
  onChangeIndex,
}: TimeRibbonProps) {
  const safeIndex = Math.min(Math.max(0, stopIndex), Math.max(0, stops.length - 1));
  const currentStop = stops[safeIndex] ?? stops[0];

  const dots = useMemo<PigmentDot[]>(() => {
    if (stops.length <= 1 || pins.length === 0) return [];
    const maxIdx = stops.length - 1;
    const undatedIdx = stops.findIndex((s) => s.kind === "undated");
    const sampled = pins.slice(0, 64);

    return sampled.map((pin) => {
      const y = pin.time?.startYear;
      let targetIdx = undatedIdx >= 0 ? undatedIdx : maxIdx;
      if (typeof y === "number" && Number.isFinite(y)) {
        const matchIdx = stops.findIndex((s) => s.kind === "year" && y >= s.year && y <= s.endYear);
        if (matchIdx >= 0) targetIdx = matchIdx;
      }

      const jitter = (hashJitter(pin.id) - 0.5) * 3.2;
      const pct = Math.min(98, Math.max(2, (targetIdx / maxIdx) * 100 + jitter));
      const dy = (hashJitter(pin.id + "y") - 0.5) * 4;

      let active = true;
      if (currentStop.kind === "undated") {
        active = typeof y !== "number" || !Number.isFinite(y);
      } else if (currentStop.kind === "year") {
        active = typeof y === "number" && Number.isFinite(y) && y <= currentStop.endYear;
      }

      return {
        id: pin.id,
        color: pinPigment(pin).primary,
        pct,
        dy,
        active,
      };
    });
  }, [pins, stops, currentStop]);

  if (stops.length <= 1) return null;

  const firstYearStop = stops.find((s) => s.kind === "year");
  const rightEdge = stops[stops.length - 1].label;
  const leftEdge =
    firstYearStop && firstYearStop.label !== rightEdge ? firstYearStop.label : "";
  const statusText =
    currentStop.kind === "year"
      ? `${ui[lang].atlas.throughYear}: ${currentStop.label}`
      : currentStop.label;

  return (
    <div className={styles.ribbonWrap}>
      <div className={styles.ribbonRow}>
        <span className={styles.ribbonEdge}>{leftEdge}</span>
        <div className={styles.ribbonTrackBox}>
          <div className={styles.ribbonLine} aria-hidden="true" />
          <div className={styles.ribbonDots} aria-hidden="true">
            {dots.map((dot) => (
              <span
                key={dot.id}
                className={dot.active ? styles.ribbonDot : `${styles.ribbonDot} ${styles.ribbonDotMuted}`}
                style={{
                  left: `${dot.pct.toFixed(2)}%`,
                  marginTop: `${dot.dy.toFixed(1)}px`,
                  backgroundColor: dot.color,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            className={styles.ribbonInput}
            style={{ width: "100%" }}
            aria-label={ui[lang].atlas.throughYear}
            aria-valuetext={statusText}
            min={0}
            max={stops.length - 1}
            step={1}
            value={safeIndex}
            disabled={hidden}
            tabIndex={hidden ? -1 : undefined}
            onChange={(e) => onChangeIndex(Number(e.target.value))}
          />
        </div>
        <span className={styles.ribbonEdge}>{rightEdge}</span>
      </div>
      <p className={styles.ribbonStatus} aria-live={hidden ? "off" : "polite"}>
        {statusText}
      </p>
    </div>
  );
}
