import type { Ref } from "react";
import styles from "./ui.module.css";

export type PrintProps = {
  src: string;
  alt: string;
  className?: string;
  maxHeight?: string;
  loading?: "eager" | "lazy";
  imgRef?: Ref<HTMLImageElement>;
  onLoad?: () => void;
  onError?: () => void;
};

/**
 * Square-cornered museum print frame for Keepsake Cards: white paper mat
 * (16px phone, 28px desktop), subtle hairline, --lift shadow, uncropped ratio.
 */
export function Print({
  src,
  alt,
  className,
  maxHeight = "70svh",
  loading,
  imgRef,
  onLoad,
  onError,
}: PrintProps) {
  return (
    <div className={className ? `${styles.printFrame} ${className}` : styles.printFrame}>
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading={loading}
        onLoad={onLoad}
        onError={onError}
        className={styles.printImage}
        style={{ maxHeight }}
      />
    </div>
  );
}
