import styles from "./ui.module.css";

export type IconName =
  | "plus"
  | "minus"
  | "world"
  | "close"
  | "link"
  | "photo"
  | "flag"
  | "chevronLeft"
  | "chevronRight"
  | "more"
  | "download"
  | "wander"
  | "share"
  | "check"
  | "search";

export type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
};

export function Icon({ name, size = 20, className, label }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `${styles.icon} ${className}` : styles.icon}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      {name === "plus" && <path d="M10 4.2v11.6M4.2 10h11.6" />}
      {name === "minus" && <path d="M4.2 10h11.6" />}
      {name === "world" && (
        <>
          <circle cx="10" cy="10" r="7.2" />
          <ellipse cx="10" cy="10" rx="3.2" ry="7.2" />
          <path d="M3.2 10h13.6" />
        </>
      )}
      {name === "close" && <path d="M5.2 5.2l9.6 9.6M14.8 5.2l-9.6 9.6" />}
      {name === "link" && (
        <>
          <path d="M8.4 11.6l3.2-3.2" />
          <path d="M11 6.2l1.6-1.6a2.8 2.8 0 0 1 4 4L15 10.2" />
          <path d="M9 13.8l-1.6 1.6a2.8 2.8 0 0 1-4-4L5 9.8" />
        </>
      )}
      {name === "photo" && (
        <>
          <rect x="2.8" y="4" width="14.4" height="12" rx="1.4" />
          <circle cx="7" cy="8" r="1.2" />
          <path d="M3.4 14l4.1-4.1 3.1 3.1 2.2-2.2 3.8 3.2" />
        </>
      )}
      {name === "flag" && (
        <>
          <path d="M5 17V3.6" />
          <path d="M5 4.2h9.4l-1.6 3.2 1.6 3.2H5" />
        </>
      )}
      {name === "chevronLeft" && <path d="M12.2 4.8L7 10l5.2 5.2" />}
      {name === "chevronRight" && <path d="M7.8 4.8L13 10l-5.2 5.2" />}
      {name === "more" && (
        <>
          <circle cx="5" cy="10" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" />
          <circle cx="15" cy="10" r="1.1" fill="currentColor" stroke="none" />
        </>
      )}
      {name === "download" && (
        <>
          <path d="M10 3.5v9.2" />
          <path d="M6.4 9.5L10 13.1l3.6-3.6" />
          <path d="M4 16h12" />
        </>
      )}
      {name === "wander" && (
        <>
          <path d="M3.5 14.5c1.8-2.5 4.2-2.5 6.2-4.6 1.8-1.9 3.2-4 6.5-4.4" strokeDasharray="1.8 3.2" />
          <circle cx="16.4" cy="5.5" r="1.3" fill="currentColor" stroke="none" />
        </>
      )}
      {name === "share" && (
        <>
          <path d="M10 12.6V3.6" />
          <path d="M6.6 6.8L10 3.4l3.4 3.4" />
          <path d="M4.2 10.6v4.6a1 1 0 0 0 1 1h9.6a1 1 0 0 0 1-1v-4.6" />
        </>
      )}
      {name === "check" && <path d="M4.5 10.4l3.6 3.6 7.4-7.8" />}
      {name === "search" && (
        <>
          <circle cx="8.8" cy="8.8" r="5.3" />
          <path d="M12.8 12.8l3.7 3.7" />
        </>
      )}
    </svg>
  );
}
