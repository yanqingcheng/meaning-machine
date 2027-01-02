import styles from "./ui.module.css";

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

export function isShortFragment(text: string, lang?: string | null): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const isCjk =
    (typeof lang === "string" && /^(?:zh|ja)\b/i.test(lang)) || CJK_RE.test(trimmed);
  return trimmed.length <= (isCjk ? 45 : 90);
}

export type WordsProps = {
  text: string | null | undefined;
  lang?: string | null;
  as?: "p" | "div" | "blockquote";
  size?: "auto" | "lead" | "words";
  className?: string;
};

/**
 * Renders contributor prose in their own voice: serif typography, preserved
 * line breaks, mandatory lang and dir="auto", and automatic lead sizing for
 * short fragments (<= 90 Latin chars or <= 45 CJK chars).
 */
export function Words({ text, lang, as = "p", size = "auto", className }: WordsProps) {
  if (!text) return null;
  const Tag = as;
  const resolvedLang = lang && lang !== "und" ? lang : undefined;
  const lead = size === "lead" || (size === "auto" && isShortFragment(text, resolvedLang));
  const classes = [styles.words, lead ? styles.wordsLead : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Tag lang={resolvedLang} dir="auto" className={classes}>
      {text}
    </Tag>
  );
}
