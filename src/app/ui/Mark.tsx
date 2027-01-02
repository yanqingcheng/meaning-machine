import styles from "./ui.module.css";

export type MarkProps = {
  size?: number;
  className?: string;
  title?: string;
};

/**
 * Original Meaning Machine brand mark: world, horizon, and rising sun.
 * Sun tint follows --mark-sun (--ochre on paper, --lamp on night).
 */
export function Mark({ size = 28, className, title }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      className={className ? `${styles.mark} ${className}` : styles.mark}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      aria-label={title}
    >
      {title && <title>{title}</title>}
      <path
        d="M8.4 19.28a4.55 4.55 0 0 1 9 -0.61Q12.9 18.53 8.4 19.28Z"
        fill="var(--mark-sun, currentColor)"
        stroke="none"
      />
      <circle cx="16" cy="16" r="13.5" />
      <path d="M3.3 20.4Q16 16.9 28.7 20.4" strokeLinecap="round" />
    </svg>
  );
}

export type HorizonArcProps = {
  size?: number;
  className?: string;
};

/**
 * Tiny horizon arc ornament placed beside Gemini's quiet follow-up note.
 */
export function HorizonArc({ size = 16, className }: HorizonArcProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
      className={className ? `${styles.horizonArc} ${className}` : styles.horizonArc}
    >
      <path d="M1.5 11.2Q8 7.4 14.5 11.2" />
    </svg>
  );
}

/**
 * Quiet horizon-and-sun end mark for closing a contributor's personal collection.
 */
export function EndMark({ className }: { className?: string }) {
  return (
    <div className={className ? `${styles.endMark} ${className}` : styles.endMark} aria-hidden="true">
      <svg width="56" height="18" viewBox="0 0 56 18" fill="none" stroke="currentColor" strokeWidth="1.3">
        <path
          d="M23.5 12.6a4.5 4.5 0 0 1 9 0Q28 11.9 23.5 12.6Z"
          fill="var(--mark-sun, currentColor)"
          stroke="none"
        />
        <path d="M4 14.2Q28 9.2 52 14.2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
