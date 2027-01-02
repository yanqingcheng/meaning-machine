"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { SiteLocale } from "../../domain/model";
import { ui } from "../../domain/words";
import { HorizonSunSketch, InkRule } from "./HandDrawn";
import styles from "./ui.module.css";

export type WritingPageProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  lang?: string;
  siteLocale?: SiteLocale;
  ariaLabel: string;
  placeholder?: string;
  maxLength?: number;
  minRows?: number;
  autoFocusDesktop?: boolean;
  disabled?: boolean;
  className?: string;
};

/**
 * Clean margin-hairline auto-growing serif textarea for writing answers.
 * Shows no box border, supports an optional quiet placeholder cue, and reveals
 * remaining character count only in the final 300 characters.
 */
export function WritingPage({
  id,
  value,
  onChange,
  lang,
  siteLocale = "en",
  ariaLabel,
  placeholder,
  maxLength = 3000,
  minRows = 6,
  autoFocusDesktop = false,
  disabled = false,
  className,
}: WritingPageProps) {
  const autoId = useId();
  const areaId = id ?? `writing-page-${autoId}`;
  const countId = `${areaId}-count`;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, minRows]);

  useEffect(() => {
    if (!autoFocusDesktop || disabled) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
      textareaRef.current?.focus();
    }
  }, [autoFocusDesktop, disabled]);

  const remaining = Math.max(0, maxLength - value.length);
  const showCount = remaining <= 300;
  const resolvedLang = lang && lang !== "und" ? lang : undefined;

  return (
    <div className={className ? `${styles.writingWrap} ${className}` : styles.writingWrap}>
      <div style={{ display: "flex", alignItems: "stretch", gap: "var(--s2)" }}>
        <InkRule
          orientation="vertical"
          color={focused ? "var(--ink)" : "color-mix(in srgb, var(--ink) 50%, transparent)"}
        />
        <textarea
          ref={textareaRef}
          id={areaId}
          lang={resolvedLang}
          dir="auto"
          aria-label={ariaLabel}
          placeholder={placeholder}
          aria-describedby={showCount ? countId : undefined}
          rows={minRows}
          maxLength={maxLength}
          disabled={disabled}
          value={value}
          className={styles.writingArea}
          style={{ borderInlineStart: "none", paddingInlineStart: "var(--s2)" }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
      {showCount && (
        <p
          id={countId}
          aria-live="polite"
          className={
            remaining <= 50 ? `${styles.charCount} ${styles.charCountWarn}` : styles.charCount
          }
        >
          {ui[siteLocale].contribute.charsRemaining.replace("{count}", String(remaining))}
        </p>
      )}
    </div>
  );
}

export type FollowUpNoteProps = {
  text: string;
  lang?: string;
  siteLocale?: SiteLocale;
  className?: string;
};

/**
 * Quiet margin note for an optional Gemini follow-up question in site sans
 * voice with the inked sunrise sketch beside it (never a chat bubble).
 */
export function FollowUpNote({
  text,
  lang,
  siteLocale = "en",
  className,
}: FollowUpNoteProps) {
  if (!text) return null;
  const resolvedLang = lang && lang !== "und" ? lang : undefined;

  return (
    <aside
      aria-label={ui[siteLocale].contribute.followUpLabel}
      className={className ? `${styles.followUp} ${className}` : styles.followUp}
    >
      <HorizonSunSketch size={20} className={styles.followUpIcon} />
      <p lang={resolvedLang} dir="auto" className={styles.followUpText}>
        {text}
      </p>
    </aside>
  );
}
