import { useId, type CSSProperties, type ReactNode } from "react";
import styles from "./handdrawn.module.css";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- Filters */

type DryBrushProps = {
  id: string;
  /** Bristle noise frequency, "x y". A low value along the stroke gives long streaks. */
  bristle: string;
  /** How far the dry edge reaches into the paint, "x y" in user units. */
  reach: string;
  /** 0..1, how much of the edge breaks up. */
  dryness?: number;
  /** Cut steepness. High gives crisp bristles, low gives pooled, uneven pigment. */
  cut?: number;
  seed?: number;
};

/**
 * Flat-bristle edge. The blurred alpha is only ever a distance field: bristle
 * noise is added to it and the sum is cut hard, so paint stays fully opaque
 * and breaks into streaks where the brush runs dry. Nothing is drawn blurred.
 */
function DryBrush({ id, bristle, reach, dryness = 0.72, cut = 9, seed = 3 }: DryBrushProps) {
  return (
    <filter id={id} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency={bristle} numOctaves="3" seed={seed} result="bristle" />
      <feGaussianBlur in="SourceAlpha" stdDeviation={reach} result="distance" />
      <feComposite in="distance" in2="bristle" operator="arithmetic" k2="1" k3="1.1" k4={-0.55} result="sum" />
      <feComponentTransfer in="sum" result="cut">
        <feFuncA type="linear" slope={cut} intercept={0.5 - cut * dryness} />
      </feComponentTransfer>
      <feComposite in="SourceGraphic" in2="cut" operator="in" />
    </filter>
  );
}

export type GouacheFilterIds = {
  /** Fine cool cotton-paper tooth over any fill. */
  paperGrainId: string;
  /** Slight hand wobble for ink lines such as coastlines. */
  inkEdgeId: string;
  /** Small dry-brush bite around a painted fill such as a country. */
  washEdgeId: string;
};

/** Collision-free filter ids. Pass them to one `<GouacheFilterDefs>` and use as `url(#id)`. */
export function useGouacheFilters(): GouacheFilterIds {
  const id = useId();
  return { paperGrainId: `${id}grain`, inkEdgeId: `${id}ink`, washEdgeId: `${id}wash` };
}

/**
 * Shared filters for larger SVG scenes. Render once inside the `<svg>`. Filters
 * re-rasterise whenever their content changes, so apply them to a `<g>`, not to
 * every path, and drop them while the scene is moving.
 */
export function GouacheFilterDefs({ ids }: { ids: GouacheFilterIds }) {
  return (
    <defs>
      <filter id={ids.paperGrainId} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="8" />
        <feColorMatrix values="0 0 0 0 0.08  0 0 0 0 0.15  0 0 0 0 0.18  0 0 0 0.45 -0.2" result="tooth" />
        <feComposite in="tooth" in2="SourceGraphic" operator="atop" />
      </filter>
      <filter id={ids.inkEdgeId} x="-2%" y="-2%" width="104%" height="104%">
        <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="5" />
        <feDisplacementMap in="SourceGraphic" scale="3" xChannelSelector="R" yChannelSelector="G" />
        {/* Displacement snaps to whole pixels; this closes the steps and keeps the line crisp. */}
        <feGaussianBlur stdDeviation="0.5" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="2.4" intercept="-0.35" />
        </feComponentTransfer>
      </filter>
      <DryBrush id={ids.washEdgeId} bristle="0.035 0.3" reach="2.4 1.2" dryness={0.62} seed={11} />
    </defs>
  );
}

/* ------------------------------------------------------------------- Wall */

export type GouacheWashWallProps = {
  children: ReactNode;
  /** "wall" bleeds off the top and left (desktop column); "banner" bleeds off three sides (phone). */
  variant?: "wall" | "banner";
  wallColor?: string;
  stripeColor?: string;
  className?: string;
};

// Painted in order: a thin wash (`under` keeps bare paper out of the middle),
// upright strokes, level strokes closing the foot, then `tone` where pigment pools.
const WALL = {
  wall: {
    viewBox: "0 0 600 720",
    under: "M-60 -60H524V634H-60Z",
    wash: "M-60 -60H530C568 0 578 90 574 190C570 300 588 400 580 500C578 560 566 596 548 612L-60 610Z",
    foot: "M-60 560C140 548 380 566 590 552L570 654C400 668 170 650 -60 664Z",
    down: "M-60 -60H170V600H-60ZM130 -60H330L322 610L120 596ZM290 -60H452L458 594L286 606ZM410 -60H506C540 -10 552 50 546 120C540 190 560 250 552 330C546 410 562 480 548 560C540 590 500 598 412 592Z",
    across: "M-60 500C120 488 360 502 566 490L584 560C400 574 160 556 -60 572ZM-60 556C140 546 380 560 560 546L548 624C400 640 170 624 -60 638Z",
    tone: "M-60 -60H500C530 0 540 80 536 300C534 420 544 520 530 590C380 610 160 596 -60 610Z",
  },
  banner: {
    viewBox: "0 0 400 480",
    under: "M-60 -60H460V424H-60Z",
    wash: "M-60 -60H460V410H-60Z",
    foot: "M-60 380C110 370 280 388 460 376V444C300 456 120 438 -60 450Z",
    down: "M-60 -60H130V400H-60ZM100 -60H230L226 408L96 398ZM200 -60H330L334 398L196 406ZM300 -60H460V400H300Z",
    across: "M-60 340C90 330 270 344 460 334V392C270 402 110 388 -60 396ZM-60 380C110 372 280 386 460 374V426C280 438 110 420 -60 432Z",
    tone: "M-60 -60H460V404C280 414 110 400 -60 410Z",
  },
} as const;

/**
 * Painted gouache wall behind the framed keepsake card, closed by one bold
 * horizontal stroke. Colours follow `--wall` and `--stripe` from `themeStyle`.
 */
export function GouacheWashWall({
  children,
  variant = "wall",
  wallColor = "var(--wall, var(--teal))",
  stripeColor = "var(--stripe, var(--vermilion))",
  className,
}: GouacheWashWallProps) {
  const id = useId();
  const art = WALL[variant];
  return (
    <div className={cx(styles.wall, variant === "banner" && styles.wallBanner, className)}>
      <svg
        className={styles.wallArt}
        viewBox={art.viewBox}
        preserveAspectRatio="none"
        style={{ color: wallColor }}
        fill="currentColor"
        aria-hidden="true"
      >
        <defs>
          <DryBrush id={`${id}down`} bristle="0.13 0.005" reach="13 16" dryness={0.69} seed={7} />
          <DryBrush id={`${id}across`} bristle="0.005 0.15" reach="36 5" dryness={0.68} seed={4} />
          <DryBrush id={`${id}light`} bristle="0.016 0.0035" reach="20 20" dryness={1.06} cut={3} seed={21} />
          <DryBrush id={`${id}deep`} bristle="0.004 0.014" reach="20 20" dryness={1.04} cut={3} seed={5} />
        </defs>
        <g opacity="0.68">
          <path d={art.under} />
          <path d={art.wash} filter={`url(#${id}down)`} />
          <path d={art.foot} filter={`url(#${id}across)`} />
        </g>
        <path d={art.down} filter={`url(#${id}down)`} />
        <path d={art.across} filter={`url(#${id}across)`} />
        <path d={art.tone} filter={`url(#${id}light)`} fill="#F4F6F7" opacity="0.16" />
        <path d={art.tone} filter={`url(#${id}deep)`} fill="#0B1C24" opacity="0.14" />
      </svg>
      <BrushBand className={styles.wallStripe} primary={stripeColor} seed={9} />
      <div className={styles.wallContent}>{children}</div>
    </div>
  );
}

/* ----------------------------------------------------------------- Swatch */

type BrushBandProps = {
  primary: string;
  accent?: string;
  seed?: number;
  className?: string;
  style?: CSSProperties;
};

/** One loaded flat brush pulled across the page, with an optional second pigment under it. */
function BrushBand({ primary, accent, seed = 2, className, style }: BrushBandProps) {
  const id = useId();
  return (
    <svg
      className={cx(styles.band, className)}
      style={style}
      viewBox="0 0 240 40"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <DryBrush id={`${id}dry`} bristle="0.008 0.42" reach="13 1.1" dryness={0.72} seed={seed} />
      </defs>
      {accent && (
        <path
          d="M84 20C130 15 190 19 237 14L234 33C190 39 140 34 92 38Z"
          style={{ fill: accent }}
          filter={`url(#${id}dry)`}
        />
      )}
      <g style={{ fill: primary }} filter={`url(#${id}dry)`}>
        <path d="M7 7C60 2 150 6 226 3L230 14C160 18 70 14 4 19Z" />
        <path d="M2 15C70 9 150 15 239 9L230 23C150 27 70 23 5 29Z" />
        <path d="M9 24C70 18 130 22 200 19L180 31C130 34 70 31 12 36Z" />
      </g>
    </svg>
  );
}

export type GouacheSwatchProps = {
  primary: string;
  accent?: string;
  /** Height in px. Width fills the parent unless `className` sets it. */
  height?: number;
  className?: string;
};

/** Dry-brush gouache band that crowns a reading card or underlines a prompt. */
export function GouacheSwatch({ primary, accent, height = 28, className }: GouacheSwatchProps) {
  return <BrushBand primary={primary} accent={accent} className={className} style={{ height }} />;
}

/* --------------------------------------------------------------- Ink rule */

export type InkRuleProps = {
  orientation?: "horizontal" | "vertical";
  /** Defaults to a quiet tint of `--ink`. */
  color?: string;
  className?: string;
};

// Filled slivers, not strokes, so the nib can press and lift along the line.
const RULES = [
  "M0 4.1C110 2.9 240 2.7 390 3.4S700 4.5 1000 3.3V3.9C820 4.6 660 5.6 470 4.8S170 3.9 0 4.6Z",
  "M0 3.3C160 4.3 300 3.1 480 2.9S800 4.2 1000 3.7V4.3C850 5.2 690 4.5 520 4.1S170 5.5 0 3.9Z",
  "M0 3.8C90 2.9 230 4 420 3.9S770 2.6 1000 3.6V4.2C780 3.7 610 4.6 430 5.2S130 4.4 0 4.3Z",
];

/** Hand-inked hairline. Neighbouring rules differ slightly so they never look stamped. */
export function InkRule({ orientation = "horizontal", color, className }: InkRuleProps) {
  const id = useId();
  const vertical = orientation === "vertical";
  const sum = [...id].reduce((n, c) => n + c.charCodeAt(0), 0);
  return (
    <svg
      className={cx(styles.rule, vertical && styles.ruleVertical, className)}
      style={color ? { color } : undefined}
      viewBox={vertical ? "0 0 8 1000" : "0 0 1000 8"}
      preserveAspectRatio="none"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={RULES[sum % RULES.length]} transform={vertical ? "matrix(0 1 1 0 0 0)" : undefined} />
    </svg>
  );
}

/* --------------------------------------------------------------- Progress */

export type PebbleProgressProps = {
  /** 1-based current step. */
  current: number;
  labels: string[];
  /** Makes completed steps clickable. */
  onStep?: (step: number) => void;
  orientation?: "vertical" | "horizontal";
  /** Visible line under the pebbles, e.g. "1 of 6 · Ideal Life". Also names the list. */
  caption?: string;
  className?: string;
};

const PEBBLES = [
  "M3.2 12.6C2.4 8.3 8.4 3.9 14.6 3.2C20.6 2.6 25.2 5.2 25.3 9.3C25.4 14 19.8 17.2 13.4 17.5C7.8 17.7 3.9 16.2 3.2 12.6Z",
  "M2.9 11.9C3 7 8.6 3 14.4 3.3C20.4 3.6 25.4 8 25.2 12.6C25 16.4 19.9 17.1 13.9 17.2C7.7 17.3 2.8 16.2 2.9 11.9Z",
  "M3 8.3C3.9 4.4 9.6 2.7 15 3.6C20.8 4.6 25.6 8.8 25 13C24.4 17 18.8 17.7 13.2 16.8C7.2 15.8 2.1 12.4 3 8.3Z",
  "M3.1 13.2C2.3 9 7 4.4 13 3.3C19 2.2 25 4 25.4 8.6C25.8 13.1 20.6 16.6 14.6 17.3C8.9 17.9 3.8 17 3.1 13.2Z",
  "M2.8 10.6C3.1 6.1 9 3.3 15.2 3.1C21.2 2.9 25.5 6 25 10.4C24.5 14.9 18.9 17.5 12.9 17.4C7.1 17.3 2.5 15 2.8 10.6Z",
  "M3.4 11.2C4 6.8 9.8 2.9 15.7 3C21.4 3.1 25.7 6.5 24.9 11C24.1 15.5 18.3 17.9 12.5 17.5C7 17.1 2.8 15.3 3.4 11.2Z",
];

/** Six ink pebbles for the contribution flow. Painted when reached, outlined when ahead. */
export function PebbleProgress({
  current,
  labels,
  onStep,
  orientation = "vertical",
  caption,
  className,
}: PebbleProgressProps) {
  const captionId = useId();
  return (
    <div className={cx(styles.progress, className)}>
      <ol
        role="list"
        className={cx(styles.pebbles, orientation === "horizontal" && styles.pebblesRow)}
        aria-labelledby={caption ? captionId : undefined}
      >
        {labels.map((label, i) => {
          const step = i + 1;
          const reached = step <= current;
          const pebble = (
            <>
              <svg width="28" height="20" viewBox="0 0 28 20" aria-hidden="true">
                {reached && <path className={styles.pebblePaint} d={PEBBLES[i % PEBBLES.length]} />}
                {step >= current && <path className={styles.pebbleInk} d={PEBBLES[i % PEBBLES.length]} />}
              </svg>
              <span className={styles.srOnly}>{label}</span>
            </>
          );
          return (
            <li key={step} aria-current={step === current ? "step" : undefined}>
              {onStep && step < current ? (
                <button type="button" className={styles.pebble} title={label} onClick={() => onStep(step)}>
                  {pebble}
                </button>
              ) : (
                <span className={styles.pebble}>{pebble}</span>
              )}
            </li>
          );
        })}
      </ol>
      {caption && (
        <p id={captionId} className={styles.progressCaption}>
          {caption}
        </p>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- Sketches */

export type HorizonSunSketchProps = {
  /** Height in px; the sketch is half again as wide. */
  size?: number;
  className?: string;
};

/** Small inked sunrise that sits beside the follow-up question. */
export function HorizonSunSketch({ size = 24, className }: HorizonSunSketchProps) {
  return (
    <svg
      width={size * 1.5}
      height={size}
      viewBox="0 0 48 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      className={cx(styles.sketch, className)}
      aria-hidden="true"
    >
      <path d="M15.3 22.6C14.9 16.9 18.9 13.1 24 13C29.3 12.9 33 17 32.7 22.4" />
      <path d="M23.9 9.3L23.7 3.2M28.6 10.1L30.5 5M19.3 10.3L17 5.4M32.7 12.8L36.6 8.9M15.2 13L11.5 9.4" />
      <path d="M35.4 16.6L40 14.5M12.5 16.9L8.2 15" strokeWidth="1.1" />
      <path d="M1.4 23.1C9 22.2 16 22.9 24.2 22.6S39 22.3 46.7 22.9" strokeWidth="1.5" />
      <path d="M12.2 26.3C18 25.7 27 26.6 36.4 25.9M19 29.3C22.4 28.9 26 29.4 29.6 29" strokeWidth="1.1" />
    </svg>
  );
}

export type BotanicalCornerProps = {
  size?: number;
  /** Which bottom corner it grows from. The caller positions it. */
  corner?: "left" | "right";
  className?: string;
};

/** Single inked sprig for a quiet bottom corner. */
export function BotanicalCorner({ size = 56, corner = "right", className }: BotanicalCornerProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx(styles.sketch, className)}
      aria-hidden="true"
    >
      <g transform={corner === "left" ? "matrix(-1 0 0 1 64 0)" : undefined}>
        <path d="M6 58.4C16 56.6 27 50.4 35.4 40.6C43 31.7 48.2 22.4 51.6 13.2" strokeWidth="1.4" />
        <path d="M51.6 13.2C49.4 9.4 50.8 5.4 54.6 2.6C56.8 6.8 55.6 10.8 51.6 13.2Z" />
        <path d="M47.8 21.6C43.2 20 41.2 15.6 42.4 10.4C47 12.4 49 16.6 47.8 21.6ZM46.4 24.4C48.4 19.8 52.8 17.8 58.2 19.2C56.2 23.6 51.8 25.8 46.4 24.4Z" />
        <path d="M40.8 33.6C35.8 32.8 32.8 28.8 33 23.2C38 24.4 41.2 28.2 40.8 33.6ZM39 36.2C41.4 31.4 46.2 29.6 52 31.4C49.4 36 44.6 38 39 36.2Z" />
        <path d="M31.6 44.4C26.4 44.2 22.8 40.6 22.4 34.8C27.8 35.4 31.4 39 31.6 44.4ZM28.8 46.8C32 42.4 37.2 41.4 42.6 44C39.2 48.2 34 49.4 28.8 46.8Z" />
        <path d="M20.8 52.6C15.8 53 11.8 50 10.4 44.6C15.6 44.4 19.8 47.4 20.8 52.6Z" />
      </g>
    </svg>
  );
}

/* ----------------------------------------------------------------- Ticket */

export type InviteTicketProps = {
  children: ReactNode;
  accentColor?: string;
  className?: string;
};

/** Notched paper ticket around an invite code and its copy or share button. */
export function InviteTicket({
  children,
  accentColor = "var(--stripe, var(--vermilion))",
  className,
}: InviteTicketProps) {
  return (
    <div className={cx(styles.ticket, className)}>
      {/* Only the middle stretches sideways, so the notched ends keep their shape. */}
      <div className={styles.ticketArt} aria-hidden="true">
        <svg className={styles.ticketEnd} viewBox="0 0 16 100" preserveAspectRatio="none">
          <path d="M16 2.4C11 2 7 2.6 2.6 2.2C2 14 2.8 24 2.3 36C10.6 37.6 11.4 61.4 2.5 64C3 76 2.1 86 2.7 97.6C7 97.2 11 98 16 97.6" />
        </svg>
        <svg className={styles.ticketMiddle} viewBox="0 0 400 100" preserveAspectRatio="none">
          <path d="M0 2.4C90 1.4 210 3.2 400 2V98C260 96.8 130 98.8 0 97.6" />
        </svg>
        <svg className={styles.ticketEnd} viewBox="0 0 16 100" preserveAspectRatio="none">
          <path d="M0 2C5 2.5 9 1.8 13.5 2.3C13.9 14 13.2 25 13.7 35.6C5.2 38 4.8 62 13.5 64.4C13 76 13.9 87 13.4 97.8C9 98.2 5 97.5 0 98" />
        </svg>
      </div>
      <div className={styles.ticketBody}>{children}</div>
      <div className={styles.ticketStub} aria-hidden="true">
        <BrushBand primary={accentColor} seed={6} className={styles.ticketDab} />
      </div>
    </div>
  );
}
