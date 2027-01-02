"use client";
import { useId, useMemo } from "react";
import type { SiteLocale } from "../../domain/model";
import { honestTime } from "../../domain/policy";
import { ui, words } from "../../domain/words";
import styles from "./ui.module.css";

export type TimeFieldProps = {
  id?: string;
  lang: SiteLocale;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
};

/**
 * Memory time input with a live honestTime() preview in all 5 site languages,
 * showing verbatim phrasing alongside the parsed map year, range, or No year.
 */
export function TimeField({
  id,
  lang,
  value,
  onChange,
  label,
  disabled = false,
  className,
}: TimeFieldProps) {
  const autoId = useId();
  const inputId = id ?? `time-input-${autoId}`;
  const helpId = `${inputId}-preview`;
  const c = ui[lang].contribute;

  const previewText = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return c.timeBlankNote;
    const parsed = honestTime(trimmed);
    const shown = c.timeShownAs.replace("{time}", trimmed);
    if (!parsed || parsed.startYear === null || parsed.endYear === null) {
      return `${shown} ${c.timeSitsNoYear}`;
    }
    if (parsed.startYear === parsed.endYear) {
      return `${shown} ${c.timeSitsAt.replace("{year}", String(parsed.startYear))}`;
    }
    return `${shown} ${c.timeSitsRange
      .replace("{start}", String(parsed.startYear))
      .replace("{end}", String(parsed.endYear))}`;
  }, [value, c]);

  return (
    <div className={className ? `${styles.field} ${className}` : styles.field}>
      <label htmlFor={inputId} className={styles.fieldLabel}>
        {label ?? words[lang].time}
      </label>
      <input
        id={inputId}
        type="text"
        dir="auto"
        maxLength={80}
        disabled={disabled}
        placeholder={c.timePlaceholder}
        value={value}
        aria-describedby={helpId}
        className={styles.timeInput}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={helpId} aria-live="polite" className={styles.fieldHelp}>
        {previewText}
      </p>
    </div>
  );
}
