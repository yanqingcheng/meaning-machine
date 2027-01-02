"use client";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { locales, type EntryKind, type PublicAtlasPin, type SiteLocale } from "../../domain/model";
import { pinPigment } from "../../domain/globe";
import { languages, ui, words } from "../../domain/words";
import { api } from "../client";
import { GouacheSwatch } from "../ui/HandDrawn";
import { HonestLine } from "../ui/HonestLine";
import { Icon } from "../ui/Icon";
import { Print } from "../ui/Print";
import { Words } from "../ui/Words";
import styles from "./atlas.module.css";

const KIND_ORDER: Record<EntryKind, number> = {
  ideal: 0,
  memory: 1,
  wish_2027: 2,
};

export type ReadingSheetProps = {
  pin: PublicAtlasPin;
  allPins: PublicAtlasPin[];
  lang: SiteLocale;
  preferredTranslation: SiteLocale | "";
  onPreferredTranslationChange: (locale: SiteLocale | "") => void;
  onClose: () => void;
  onSelectPin: (pin: PublicAtlasPin) => void;
  onWander: () => void;
  onCopyLink: () => Promise<void>;
  copiedLink: boolean;
  canWander: boolean;
};

export function ReadingSheet({
  pin,
  allPins,
  lang,
  preferredTranslation,
  onPreferredTranslationChange,
  onClose,
  onSelectPin,
  onWander,
  onCopyLink,
  copiedLink,
  canWander,
}: ReadingSheetProps) {
  const u = ui[lang];
  const w = words[lang];
  const pigment = useMemo(() => pinPigment(pin), [pin]);

  const reportFieldId = useId();
  const [spriteBroken, setSpriteBroken] = useState(false);
  const [isMobileSheet, setIsMobileSheet] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportSent, setReportSent] = useState(false);
  const [reportError, setReportError] = useState("");
  const panelRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const reportEpochRef = useRef(0);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 59.99rem)");
    const sync = () => setIsMobileSheet(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Save triggering element on open, focus the sheet container, and restore focus on close
  useEffect(() => {
    const active = document.activeElement;
    previousFocusRef.current = active instanceof HTMLElement ? active : null;
    panelRef.current?.focus({ preventScroll: true });

    return () => {
      const target = previousFocusRef.current;
      if (
        target &&
        target.isConnected &&
        target.tabIndex >= 0 &&
        target.getAttribute("aria-hidden") !== "true"
      ) {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      panelRef.current &&
      !panelRef.current.contains(active)
    ) {
      previousFocusRef.current = active;
    }

    reportEpochRef.current += 1;
    setSpriteBroken(false);
    setReportBusy(false);
    setReportSent(false);
    setReportError("");
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    panelRef.current?.focus({ preventScroll: true });
  }, [pin.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === "Tab" && isMobileSheet && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => {
          if (el.getAttribute("aria-hidden") === "true") return false;
          const details = el.closest("details");
          if (details && !details.open && el.tagName !== "SUMMARY") return false;
          return el.offsetParent !== null || el === document.activeElement;
        });

        if (focusables.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const current = document.activeElement;

        if (e.shiftKey) {
          if (
            current === first ||
            current === panelRef.current ||
            !panelRef.current.contains(current)
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (current === last || !panelRef.current.contains(current)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, isMobileSheet]);

  const availableTranslations = useMemo(
    () =>
      locales.filter((loc) => {
        const text = pin.translations?.[loc]?.trim();
        return Boolean(text);
      }),
    [pin.translations],
  );

  const activeTranslation: SiteLocale | "" =
    preferredTranslation && pin.translations?.[preferredTranslation]?.trim()
      ? preferredTranslation
      : "";

  const contributorOthers = useMemo(() => {
    const matches = allPins.filter(
      (p) =>
        p.publicGroupId === pin.publicGroupId &&
        p.id !== pin.id &&
        Boolean(p.spriteUrl && p.spriteUrl.trim()),
    );
    matches.sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        (a.time?.startYear ?? 9999) - (b.time?.startYear ?? 9999) ||
        a.publishedAt - b.publishedAt,
    );
    return matches;
  }, [allPins, pin.id, pin.publicGroupId]);

  async function handleReportSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const reason = String(new FormData(form).get("reason") ?? "").trim();
    if (!reason) return;
    const submittedPinId = pin.id;
    const epoch = reportEpochRef.current;
    setReportBusy(true);
    setReportError("");
    try {
      await api("atlas/report", { publicEntryId: submittedPinId, reason });
      if (reportEpochRef.current !== epoch) return;
      setReportSent(true);
      form.reset();
    } catch (err) {
      if (reportEpochRef.current !== epoch) return;
      setReportError(err instanceof Error ? err.message : u.common.retry);
    } finally {
      if (reportEpochRef.current === epoch) {
        setReportBusy(false);
      }
    }
  }

  return (
    <>
      <div className={styles.sheetBackdrop} onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        className={styles.sheetPanel}
        tabIndex={-1}
        role={isMobileSheet ? "dialog" : "region"}
        aria-modal={isMobileSheet ? true : undefined}
        aria-label={pin.place?.publicLabel || w[pin.kind]}
      >
        <div className={styles.sheetSwatch} aria-hidden="true">
          <GouacheSwatch primary={pigment.primary} accent={pigment.accent} height={28} />
        </div>

        <button
          type="button"
          className={styles.sheetClose}
          aria-label={u.common.close}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>

        <div ref={scrollRef} className={styles.sheetScroll}>
          {!spriteBroken && pin.spriteUrl && (
            <div className={styles.sheetSpriteWrap}>
              <img
                src={pin.spriteUrl}
                alt=""
                className={styles.sheetSprite}
                onError={() => setSpriteBroken(true)}
              />
            </div>
          )}

          <div className={styles.sheetMeta}>
            <HonestLine
              kind={pin.kind}
              lang={lang}
              time={pin.time}
              place={pin.place}
              showNoPlace={true}
            />
          </div>

          <Words
            text={pin.originalText}
            lang={pin.originalLanguage}
            className={styles.sheetWords}
          />

          {availableTranslations.length > 0 && (
            <div className={styles.translationBox}>
              <div className={styles.translationBar}>
                <span className={styles.translationLabel}>{u.atlas.translationLabel}</span>
                {activeTranslation && (
                  <button
                    type="button"
                    className={styles.langPill}
                    onClick={() => onPreferredTranslationChange("")}
                  >
                    {u.atlas.showOriginal}
                  </button>
                )}
                {availableTranslations.map((loc) => {
                  const isSelected = activeTranslation === loc;
                  return (
                    <button
                      key={loc}
                      type="button"
                      className={isSelected ? `${styles.langPill} ${styles.langPillActive}` : styles.langPill}
                      aria-pressed={isSelected}
                      onClick={() => onPreferredTranslationChange(isSelected ? "" : loc)}
                    >
                      {languages[loc]}
                    </button>
                  );
                })}
              </div>
              {activeTranslation && pin.translations[activeTranslation] && (
                <blockquote className={styles.translationQuote} lang={activeTranslation} dir="auto">
                  {pin.translations[activeTranslation]}
                </blockquote>
              )}
            </div>
          )}

          <p className={styles.sheetAttribution}>{pin.displayName || u.common.anonymous}</p>

          {(pin.cardImageUrl || pin.photoUrl) && (
            <div className={styles.sheetMedia}>
              {pin.cardImageUrl && (
                <Print
                  src={pin.cardImageUrl}
                  alt={w.card}
                  maxHeight="22rem"
                  className={styles.sheetPrint}
                />
              )}
              {pin.photoUrl && (
                <img
                  src={pin.photoUrl}
                  alt={u.common.photograph}
                  className={styles.sheetPhoto}
                  loading="lazy"
                />
              )}
            </div>
          )}

          {contributorOthers.length > 0 && (
            <section className={styles.moreSection} aria-label={u.atlas.moreFromContributor}>
              <h3 className={styles.moreHeading}>{u.atlas.moreFromContributor}</h3>
              <div className={styles.moreRow}>
                {contributorOthers.map((other) => {
                  const detail = [
                    w[other.kind],
                    other.place?.publicLabel || null,
                    other.time?.originalText || null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <button
                      key={other.id}
                      type="button"
                      className={styles.moreChip}
                      onClick={() => onSelectPin(other)}
                    >
                      <img src={other.spriteUrl} alt="" className={styles.moreChipImg} />
                      <span className={styles.moreChipText}>{detail}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <footer className={styles.sheetFooter}>
            <div className={styles.sheetActionRow}>
              <button
                type="button"
                className={styles.sheetActionBtn}
                onClick={onWander}
                disabled={!canWander}
              >
                <Icon name="wander" size={17} />
                <span>{w.wander}</span>
              </button>
              <button
                type="button"
                className={styles.sheetActionBtn}
                onClick={() => void onCopyLink()}
              >
                <Icon name={copiedLink ? "check" : "link"} size={17} />
                <span>{copiedLink ? u.atlas.linkCopied : u.common.copyLink}</span>
              </button>
            </div>

            <details key={pin.id} className={styles.reportDetails}>
              <summary className={styles.reportSummary}>
                <Icon name="flag" size={15} />
                <span>{w.report}</span>
              </summary>
              {reportSent ? (
                <p className={styles.reportNote} role="status">
                  {u.atlas.reportReceived}
                </p>
              ) : (
                <form className={styles.reportForm} onSubmit={(e) => void handleReportSubmit(e)}>
                  <label htmlFor={reportFieldId} className={styles.srOnly}>
                    {w.report}
                  </label>
                  <textarea
                    id={reportFieldId}
                    name="reason"
                    required
                    maxLength={600}
                    placeholder={u.atlas.reportPlaceholder}
                    className={styles.reportTextarea}
                  />
                  {reportError && (
                    <p className={styles.reportError} role="alert" data-inline="true">
                      {reportError}
                    </p>
                  )}
                  <div>
                    <button type="submit" className={styles.sheetActionBtn} disabled={reportBusy}>
                      {reportBusy ? u.common.working : u.atlas.reportSubmit}
                    </button>
                  </div>
                </form>
              )}
            </details>
          </footer>
        </div>
      </aside>
    </>
  );
}
