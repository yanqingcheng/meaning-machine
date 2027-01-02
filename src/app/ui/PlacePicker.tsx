"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { locales, type EntryKind, type SiteLocale } from "../../domain/model";
import { places, searchPlaces, type PlaceOption } from "../../domain/places";
import { ui, words } from "../../domain/words";
import { Icon } from "./Icon";
import styles from "./ui.module.css";

function foldQuery(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function makeRegionNames(lang: SiteLocale): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([lang], { type: "region" });
  } catch {
    return null;
  }
}

type LocalizedPlace = {
  option: PlaceOption;
  displayLabel: string;
  secondaryLabel: string | null;
  foldedDisplay: string;
  foldedRegion: string;
  foldedAllRegions: string[];
  foldedSearch: string;
};

type ComboboxChoice = {
  key: string;
  value: string;
  displayLabel: string;
  inputDisplay: string;
  secondaryLabel: string | null;
};

export type PlacePickerProps = {
  id?: string;
  kind: EntryKind;
  lang: SiteLocale;
  value: string;
  onChange: (label: string) => void;
  label?: string;
  disabled?: boolean;
  className?: string;
};

/**
 * Accessible ARIA combobox backed by the global coarse places gazetteer with
 * freeform place entry. Supports accent- and case-insensitive search in English
 * and localized country names, keeps "Nowhere specific" first with equal weight,
 * and allows committing either a fast gazetteer match or any typed place string.
 */
export function PlacePicker({
  id,
  kind,
  lang,
  value,
  onChange,
  label,
  disabled = false,
  className,
}: PlacePickerProps) {
  const autoId = useId();
  const inputId = id ?? `place-input-${autoId}`;
  const listId = `place-list-${autoId}`;
  const hintId = `${inputId}-hint`;
  const w = words[lang];
  const c = ui[lang].contribute;
  const fieldLabel =
    label ?? (kind === "ideal" ? w.where : kind === "wish_2027" ? w.hope : w.place);

  const localizedIndex = useMemo<LocalizedPlace[]>(() => {
    const names = makeRegionNames(lang);
    const allNames = locales
      .map((loc) => makeRegionNames(loc))
      .filter((dn): dn is Intl.DisplayNames => dn !== null);

    return places.map((option) => {
      const regionName = names && option.code ? (names.of(option.code) ?? "") : "";
      const allRegionSet = new Set<string>();
      if (regionName) {
        const foldedCurrent = foldQuery(regionName);
        if (foldedCurrent) allRegionSet.add(foldedCurrent);
      }
      if (option.code) {
        for (const dn of allNames) {
          const localized = dn.of(option.code);
          if (localized) {
            const folded = foldQuery(localized);
            if (folded) allRegionSet.add(folded);
          }
        }
      }
      const foldedAllRegions = [...allRegionSet];
      const isLocalizedCountry =
        lang !== "en" &&
        option.precision === "country" &&
        !!regionName &&
        regionName !== option.label;
      const showCountryMeta =
        lang !== "en" &&
        option.precision !== "country" &&
        !!regionName &&
        !option.label.includes(regionName);
      const displayLabel = isLocalizedCountry ? regionName : option.label;

      return {
        option,
        displayLabel,
        secondaryLabel: isLocalizedCountry
          ? option.label
          : showCountryMeta
            ? regionName
            : null,
        foldedDisplay: foldQuery(displayLabel),
        foldedRegion: foldQuery(regionName),
        foldedAllRegions,
        foldedSearch: foldQuery(`${displayLabel} ${option.label} ${foldedAllRegions.join(" ")}`),
      };
    });
  }, [lang]);

  const byExactLabel = useMemo(() => {
    const map = new Map<string, LocalizedPlace>();
    for (const item of localizedIndex) map.set(item.option.label, item);
    return map;
  }, [localizedIndex]);

  const findExactLocalizedMatch = useMemo(() => {
    return (trimmed: string): LocalizedPlace | null => {
      const direct = byExactLabel.get(trimmed);
      if (direct) return direct;
      const folded = foldQuery(trimmed);
      if (!folded) return null;
      for (const item of localizedIndex) {
        if (
          item.foldedDisplay === folded ||
          foldQuery(item.option.label) === folded ||
          (item.option.precision === "country" && item.foldedAllRegions.includes(folded))
        ) {
          return item;
        }
      }
      return null;
    };
  }, [byExactLabel, localizedIndex]);

  const committedDisplay = value ? (byExactLabel.get(value)?.displayLabel ?? value) : "";

  const [query, setQuery] = useState(committedDisplay);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) setQuery(committedDisplay);
  }, [committedDisplay, open]);

  const matchedPlaces = useMemo<LocalizedPlace[]>(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      return searchPlaces("", 12)
        .map((opt) => byExactLabel.get(opt.label))
        .filter((item): item is LocalizedPlace => !!item);
    }

    const folded = foldQuery(trimmed);
    const tokens = folded ? folded.split(/\s+/).filter(Boolean) : [];
    const ranked = new Map<string, { score: number; baseRank: number; item: LocalizedPlace }>();
    const addCandidate = (item: LocalizedPlace, score: number, baseRank: number) => {
      const prev = ranked.get(item.option.label);
      if (!prev || score < prev.score || (score === prev.score && baseRank < prev.baseRank)) {
        ranked.set(item.option.label, { score, baseRank, item });
      }
    };

    const baseMatches = searchPlaces(trimmed, places.length);
    baseMatches.forEach((opt, idx) => {
      const item = byExactLabel.get(opt.label);
      if (!item) return;
      const foldedLabel = foldQuery(opt.label);
      let score = 4;
      if (folded && foldedLabel === folded) score = 0;
      else if (folded && foldedLabel.startsWith(folded)) score = 1;
      else if (folded && foldedLabel.includes(" " + folded)) score = 2;
      else if (folded && foldedLabel.includes(folded)) score = 3;
      addCandidate(item, score, idx);
    });

    if (folded) {
      for (const item of localizedIndex) {
        const isCountry = item.option.precision === "country";
        let score = -1;
        if (
          item.foldedDisplay === folded ||
          (isCountry && item.foldedAllRegions.includes(folded))
        ) {
          score = 0;
        } else if (
          item.foldedDisplay.startsWith(folded) ||
          (isCountry && item.foldedAllRegions.some((r) => r.startsWith(folded)))
        ) {
          score = 1;
        } else if (
          item.foldedDisplay.includes(" " + folded) ||
          (item.foldedRegion && item.foldedRegion === folded) ||
          item.foldedAllRegions.includes(folded)
        ) {
          score = 2;
        } else if (
          item.foldedDisplay.includes(folded) ||
          (isCountry && item.foldedAllRegions.some((r) => r.includes(folded)))
        ) {
          score = 3;
        } else if (item.foldedAllRegions.some((r) => r.startsWith(folded))) {
          score = 4;
        } else if (tokens.length > 0 && tokens.every((t) => item.foldedSearch.includes(t))) {
          score = 5;
        }
        if (score >= 0) addCandidate(item, score, places.length);
      }
    }

    return [...ranked.values()]
      .sort(
        (a, b) =>
          a.score - b.score ||
          a.baseRank - b.baseRank ||
          a.item.displayLabel.localeCompare(b.item.displayLabel, lang),
      )
      .slice(0, 16)
      .map((entry) => entry.item);
  }, [query, byExactLabel, localizedIndex, lang]);

  const choices = useMemo<ComboboxChoice[]>(() => {
    const list: ComboboxChoice[] = [
      {
        key: "__none__",
        value: "",
        displayLabel: w.none,
        inputDisplay: "",
        secondaryLabel: null,
      },
    ];
    for (const item of matchedPlaces) {
      list.push({
        key: `opt:${item.option.label}`,
        value: item.option.label,
        displayLabel: item.displayLabel,
        inputDisplay: item.displayLabel,
        secondaryLabel: item.secondaryLabel,
      });
    }
    const trimmed = query.trim();
    if (trimmed && !findExactLocalizedMatch(trimmed)) {
      list.push({
        key: `free:${trimmed}`,
        value: trimmed,
        displayLabel: c.placeUseTyped.replace("{place}", trimmed),
        inputDisplay: trimmed,
        secondaryLabel: c.placeRoughMeta,
      });
    }
    return list;
  }, [matchedPlaces, query, findExactLocalizedMatch, w.none, c.placeUseTyped, c.placeRoughMeta]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [query]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.children[activeIndex] as HTMLElement | undefined;
    activeEl?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  function commit(choice: ComboboxChoice) {
    if (choice.value !== value) onChange(choice.value);
    setQuery(choice.inputDisplay);
    setOpen(false);
    setActiveIndex(-1);
  }

  function commitFreeform(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (value !== "") onChange("");
      setQuery("");
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    const exact = findExactLocalizedMatch(trimmed);
    const nextValue = exact ? exact.option.label : trimmed;
    const nextDisplay = exact ? exact.displayLabel : trimmed;
    if (nextValue !== value) onChange(nextValue);
    setQuery(nextDisplay);
    setOpen(false);
    setActiveIndex(-1);
  }

  function closeAndRestore() {
    setOpen(false);
    setQuery(committedDisplay);
    setActiveIndex(-1);
  }

  const activeOptionId =
    open && activeIndex >= 0 && choices[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined;

  return (
    <div
      ref={rootRef}
      className={className ? `${styles.field} ${className}` : styles.field}
      onBlur={(e) => {
        if (!disabled && !rootRef.current?.contains(e.relatedTarget as Node | null)) {
          commitFreeform(query);
        }
      }}
    >
      <label htmlFor={inputId} className={styles.fieldLabel}>
        {fieldLabel}
      </label>
      <div className={styles.comboRoot}>
        <div className={styles.comboInputRow}>
          <Icon name="search" size={18} className={styles.comboIcon} />
          <input
            id={inputId}
            type="text"
            dir="auto"
            maxLength={100}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            aria-describedby={hintId}
            autoComplete="off"
            disabled={disabled}
            placeholder={c.placeSearchPlaceholder}
            value={query}
            className={styles.comboInput}
            onFocus={() => {
              if (!disabled) setOpen(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(-1);
              if (!open) setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (!open) {
                  setOpen(true);
                  setActiveIndex(0);
                } else {
                  setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % choices.length));
                }
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (!open) {
                  setOpen(true);
                  setActiveIndex(choices.length - 1);
                } else {
                  setActiveIndex((prev) => (prev <= 0 ? choices.length - 1 : prev - 1));
                }
              } else if (e.key === "Home" && open) {
                e.preventDefault();
                setActiveIndex(0);
              } else if (e.key === "End" && open) {
                e.preventDefault();
                setActiveIndex(choices.length - 1);
              } else if (e.key === "Enter") {
                if (open && activeIndex >= 0 && choices[activeIndex]) {
                  e.preventDefault();
                  commit(choices[activeIndex]);
                } else if (open) {
                  e.preventDefault();
                  commitFreeform(query);
                } else {
                  commitFreeform(query);
                }
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                closeAndRestore();
              }
            }}
          />
          {(value || query) && !disabled && (
            <button
              type="button"
              className={styles.comboClear}
              aria-label={ui[lang].common.clear}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange("");
                setQuery("");
                setOpen(false);
                setActiveIndex(-1);
              }}
            >
              <Icon name="close" size={16} />
            </button>
          )}
        </div>

        {open && !disabled && (
          <ul ref={listRef} id={listId} role="listbox" className={styles.comboList}>
            {choices.map((choice, idx) => {
              const selected = choice.value === value;
              const active = idx === activeIndex;
              return (
                <li
                  key={choice.key}
                  id={`${listId}-opt-${idx}`}
                  role="option"
                  aria-selected={selected}
                  className={
                    active
                      ? `${styles.comboOption} ${styles.comboOptionActive}`
                      : styles.comboOption
                  }
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commit(choice)}
                >
                  <span>{choice.displayLabel}</span>
                  {choice.secondaryLabel && (
                    <span className={styles.comboOptionMeta}>{choice.secondaryLabel}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p id={hintId} className={styles.fieldHelp}>
        {c.placeFreeformHint}
      </p>
    </div>
  );
}
