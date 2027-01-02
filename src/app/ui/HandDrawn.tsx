"use client";
import { useId, type CSSProperties, type ReactNode } from "react";
import styles from "./handdrawn.module.css";

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** `useId` reduced to characters that are always safe inside `url(#...)`. */
const useSvgId = () => "g" + useId().replace(/[^a-zA-Z0-9_-]/g, "");

/* ---------------------------------------------------------------- Filters */

type DryBrushProps = {
  id: string;
  /** Bristle noise frequency, "x y". A low value along the stroke gives long streaks. */
  bristle: string;
  /** How far the dry edge reaches into the paint, "x y" in user units. */
  reach: string;
  /** 0..1, how much of the edge breaks up. */
  dryness?: number;
  seed?: number;
};

/**
 * Flat-bristle edge. The blurred alpha is only ever a distance field: bristle
 * noise is added to it and the sum is cut hard, so paint stays fully opaque
 * and breaks into streaks where the brush runs dry. Nothing is drawn blurred.
 */
function DryBrush({ id, bristle, reach, dryness = 0.72, seed = 3 }: DryBrushProps) {
  return (
    <filter id={id} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency={bristle} numOctaves="2" seed={seed} result="bristle" />
      <feGaussianBlur in="SourceAlpha" stdDeviation={reach} result="distance" />
      <feComposite in="distance" in2="bristle" operator="arithmetic" k2="1" k3="1.1" k4={-0.55} result="sum" />
      <feComponentTransfer in="sum" result="cut">
        <feFuncA type="linear" slope="9" intercept={0.5 - 9 * dryness} />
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
  const id = useSvgId();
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
// upright strokes, then level strokes closing the foot.
// At the open corner the level strokes end inside the upright ones, so the two
// bristle directions never cross into a comb.
const WALL = {
  wall: {
    viewBox: "0 0 600 720",
    under: "M-60 -60H524V634H-60Z",
    wash: "M-60 -60H530C568 0 578 90 574 190C570 300 588 400 582 500C580 560 572 590 552 606L-60 610Z",
    foot: "M-60 560C140 548 380 566 562 530C590 552 590 622 556 648C400 668 170 650 -60 664Z",
    down: "M-60 -60H170V600H-60ZM130 -60H330L322 610L120 596ZM290 -60H452L458 594L286 606ZM410 -60H506C540 -10 552 50 546 120C540 190 560 250 552 330C546 410 562 480 554 544C548 584 506 600 412 592Z",
    across: "M-60 500C120 488 330 502 500 486C520 510 514 544 490 562C340 572 160 556 -60 572ZM-60 556C140 546 380 560 544 524C562 552 556 600 524 620C400 640 170 624 -60 638Z",
  },
  banner: {
    viewBox: "0 0 400 480",
    under: "M-60 -60H460V424H-60Z",
    wash: "M-60 -60H460V410H-60Z",
    foot: "M-60 380C110 370 280 388 460 376V444C300 456 120 438 -60 450Z",
    down: "M-60 -60H130V400H-60ZM100 -60H230L226 408L96 398ZM200 -60H330L334 398L196 406ZM300 -60H460V400H300Z",
    across: "M-60 340C90 330 270 344 460 334V392C270 402 110 388 -60 396ZM-60 380C110 372 280 386 460 374V426C280 438 110 420 -60 432Z",
  },
} as const;

// Second-coat strokes, thinner or thicker than the coat below. They sit in the
// 600 x 720 space and stretch to the variant; gradients fade them along the pull.
const COATS = {
  light: [
    "M-20 90C10 86 50 92 88 88C96 230 82 360 92 500L-20 504Z",
    "M128 -20H226C232 90 218 180 224 330C190 336 160 328 130 334C136 200 122 90 128 -20Z",
    "M330 -20H438C432 40 442 90 436 150L326 146Z",
    "M468 30C490 26 508 32 524 28C530 180 518 300 526 450L472 456C464 300 476 170 468 30Z",
  ],
  deep: [
    "M62 -20H150C144 120 156 250 146 430L68 424C74 260 56 130 62 -20Z",
    "M-20 -20H34C40 80 28 160 36 270L-20 266Z",
    "M232 -20H322C316 30 328 90 320 140L236 144Z",
    "M500 150C520 146 534 152 546 148C552 270 538 380 544 500L494 496C502 380 492 270 500 150Z",
  ],
} as const;
const COAT_INK = { light: "#F4F6F7", deep: "#0B1C24" } as const;
const TONES = ["light", "deep"] as const;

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
  const id = useSvgId();
  const art = WALL[variant];
  const [, , width, height] = art.viewBox.split(" ").map(Number);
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
          <DryBrush id={`${id}across`} bristle="0.012 0.13" reach="16 5" dryness={0.68} seed={4} />
          {TONES.map((tone) => (
            <linearGradient key={tone} id={id + tone} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor={COAT_INK[tone]} stopOpacity="0" />
              <stop offset="0.4" stopColor={COAT_INK[tone]} stopOpacity="0.12" />
              <stop offset="1" stopColor={COAT_INK[tone]} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        <g opacity="0.68">
          <path d={art.under} />
          <path d={art.wash} filter={`url(#${id}down)`} />
          <path d={art.foot} filter={`url(#${id}across)`} />
        </g>
        <g filter={`url(#${id}down)`}>
          <path d={art.down} />
          <g transform={`scale(${width / 600} ${height / 720})`}>
            {TONES.map((tone) => COATS[tone].map((d) => <path key={d} d={d} fill={`url(#${id + tone})`} />))}
          </g>
        </g>
        <path d={art.across} filter={`url(#${id}across)`} />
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
  const id = useSvgId();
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
  // The svg is taken out of flow, so its viewBox never sets the height of the row it divides.
  return (
    <span
      className={cx(styles.rule, vertical && styles.ruleVertical, className)}
      style={color ? { color } : undefined}
      aria-hidden="true"
    >
      <svg viewBox={vertical ? "0 0 8 1000" : "0 0 1000 8"} preserveAspectRatio="none" fill="currentColor">
        <path d={RULES[sum % RULES.length]} transform={vertical ? "matrix(0 1 1 0 0 0)" : undefined} />
      </svg>
    </span>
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
  "M3.4 12.6C2.7 8.1 7.5 3.4 12.5 2.7C17.3 2 21 4.8 21 9.1C21.1 14.1 16.6 17.5 11.5 17.8C7 18 3.9 16.5 3.4 12.6Z",
  "M3.1 11.9C3.2 6.7 7.7 2.5 12.3 2.8C17.1 3.1 21.1 7.8 21 12.6C20.8 16.7 16.7 17.4 11.9 17.5C7 17.6 3 16.5 3.1 11.9Z",
  "M3.2 8.1C3.9 3.9 8.5 2.1 12.8 3.1C17.4 4.2 21.3 8.6 20.8 13.1C20.3 17.3 15.8 18 11.4 17.1C6.6 16 2.5 12.4 3.2 8.1Z",
  "M3.3 13.3C2.6 8.8 6.4 3.9 11.2 2.8C16 1.6 20.8 3.5 21.1 8.4C21.4 13.2 17.3 16.9 12.5 17.6C7.9 18.3 3.8 17.3 3.3 13.3Z",
  "M3 10.5C3.3 5.7 8 2.8 13 2.6C17.8 2.4 21.2 5.6 20.8 10.3C20.4 15.1 15.9 17.8 11.1 17.7C6.5 17.6 2.8 15.2 3 10.5Z",
  "M3.5 11.2C4 6.5 8.6 2.4 13.4 2.5C17.9 2.6 21.4 6.2 20.7 10.9C20.1 15.7 15.4 18.3 10.8 17.8C6.4 17.4 3 15.5 3.5 11.2Z",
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
              <svg width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">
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
          <path d="M0 2.4C90 1.4 210 3.2 400 2V98C260 96.8 130 98.8 0 97.6Z" stroke="none" />
          <path d="M0 2.4C90 1.4 210 3.2 400 2M0 97.6C130 98.8 260 96.8 400 98" fill="none" />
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
