"use client";
import { useId, useRef, useState } from "react";
import type { SiteLocale } from "../../domain/model";
import { ui, words } from "../../domain/words";
import { Icon } from "./Icon";
import styles from "./ui.module.css";

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export type PhotoFieldProps = {
  lang: SiteLocale;
  previewUrl?: string | null;
  busy?: boolean;
  disabled?: boolean;
  error?: string | null;
  onSelect: (file: File) => void | Promise<void>;
  onRemove?: () => void;
  className?: string;
};

/**
 * Accessible photo picker and drag-and-drop field with client-side MIME and
 * 8 MB guard, uncropped preview (<= 240px high), Replace/Remove controls,
 * and an EXIF-stripping privacy note.
 */
export function PhotoField({
  lang,
  previewUrl,
  busy = false,
  disabled = false,
  error,
  onSelect,
  onRemove,
  className,
}: PhotoFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState("");

  const w = words[lang];
  const c = ui[lang].contribute;
  const common = ui[lang].common;
  const shownError = localError || error || "";

  function handleFile(file: File | undefined) {
    if (!file || disabled || busy) return;
    if (!ALLOWED_TYPES.has(file.type)) {
      setLocalError(c.photoInvalidType);
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setLocalError(c.photoTooLarge);
      return;
    }
    setLocalError("");
    void onSelect(file);
  }

  const zoneClasses = [
    styles.photoZone,
    dragging ? styles.photoZoneDragging : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={zoneClasses}
      onDragEnter={(e) => {
        if (disabled || busy) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (disabled || busy) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragging(false);
        if (disabled || busy) return;
        const file = e.dataTransfer?.files?.[0];
        handleFile(file);
      }}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || busy}
        className={styles.srOnly}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          handleFile(file);
        }}
      />

      {dragging && <p className={styles.photoDropBanner}>{c.photoDropActive}</p>}

      {previewUrl && (
        <img src={previewUrl} alt={common.uploadedAlt} className={styles.photoPreview} />
      )}

      <div className={styles.photoActions}>
        <button
          type="button"
          className="outline"
          disabled={disabled || busy}
          onClick={() => inputRef.current?.click()}
        >
          <Icon name="photo" size={18} />
          <span>{busy ? c.photoAdding : previewUrl ? c.photoReplace : w.photo}</span>
        </button>

        {!previewUrl && !busy && (
          <span className={styles.photoDropHint}>{c.photoDropHint}</span>
        )}

        {previewUrl && onRemove && (
          <button
            type="button"
            className="quiet"
            disabled={disabled || busy}
            onClick={() => {
              setLocalError("");
              onRemove();
            }}
          >
            {c.removePhoto}
          </button>
        )}
      </div>

      {shownError && (
        <p role="alert" data-inline="true" className={styles.fieldError}>
          {shownError}
        </p>
      )}

      <p className={styles.fieldHelp}>{c.exifNote}</p>
    </div>
  );
}
