"use client";
import { useLanguage } from "../client";
import styles from "./TrustLanguageBar.module.css";

/**
 * Quiet localized return link and English-only body notice for static
 * trust/info pages (/about, /privacy, /terms). Reads the visitor's chosen
 * site language via useLanguage() (localStorage "language").
 */
export function TrustLanguageBar() {
  const { lang, u, picker } = useLanguage();

  return (
    <div className={styles.wrap} lang={lang}>
      <div className={styles.topRow}>
        <a href="/" className={styles.backLink}>
          <span aria-hidden="true">←</span>
          <span>{u.common.backToAtlas}</span>
        </a>
        {picker}
      </div>
      {lang !== "en" && (
        <p className={styles.notice} role="note">
          {u.common.englishOnlyNotice}
        </p>
      )}
    </div>
  );
}
