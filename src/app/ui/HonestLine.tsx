import type { ReactNode } from "react";
import type { EntryKind, GeoPrecision, SiteLocale } from "../../domain/model";
import { ui, words } from "../../domain/words";
import styles from "./ui.module.css";

export type HonestPlaceInput = {
  publicLabel?: string | null;
  precision?: GeoPrecision | null;
} | null;

export function formatHonestPlace(
  place: HonestPlaceInput | undefined,
  lang: SiteLocale,
): string {
  const label = place?.publicLabel?.trim();
  if (!label || place?.precision === "unspecified") {
    return words[lang].none;
  }
  if (place?.precision === "city") {
    return ui[lang].atlas.aroundPlace.replace("{place}", label);
  }
  if (place?.precision === "region" || place?.precision === "country") {
    return ui[lang].atlas.somewhereInPlace.replace("{place}", label);
  }
  return label;
}

export type HonestLineProps = {
  kind: EntryKind;
  lang: SiteLocale;
  time?: string | { originalText?: string | null } | null;
  place?: HonestPlaceInput;
  showNoPlace?: boolean;
  status?: string | null;
  statusHref?: string | null;
  className?: string;
};

/**
 * Formats entry metadata honestly in the site voice across all 5 languages:
 * kind, verbatim time (omitted when blank), honest place ("around X",
 * "somewhere in X", or "Nowhere specific"), and optional quiet status label.
 */
export function HonestLine({
  kind,
  lang,
  time,
  place,
  showNoPlace = true,
  status,
  statusHref,
  className,
}: HonestLineProps) {
  const timeText = typeof time === "string" ? time.trim() : time?.originalText?.trim() ?? "";
  const hasPlace = !!(place?.publicLabel?.trim() && place?.precision !== "unspecified");
  const placeText = hasPlace || showNoPlace ? formatHonestPlace(place, lang) : "";

  const items: Array<{ key: string; node: ReactNode }> = [
    { key: "kind", node: words[lang][kind] },
  ];

  if (timeText) {
    items.push({ key: "time", node: timeText });
  }
  if (placeText) {
    items.push({ key: "place", node: placeText });
  }
  if (status) {
    items.push({
      key: "status",
      node: statusHref ? (
        <a href={statusHref} className={styles.honestStatusLink}>
          {status}
        </a>
      ) : (
        status
      ),
    });
  }

  return (
    <p className={className ? `${styles.honestLine} ${className}` : styles.honestLine}>
      {items.map((item, idx) => (
        <span key={item.key} className={styles.honestPart}>
          {item.node}
          {idx < items.length - 1 && (
            <>
              {"\u2060"}
              <span className={styles.honestSep} aria-hidden="true">
                ·
              </span>
            </>
          )}
        </span>
      ))}
    </p>
  );
}
