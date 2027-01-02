import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { locales } from "./model";
import { anchors, controls, languages, ui, words } from "./words";

function flattenStrings(value: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof value === "string") {
    out[prefix] = value;
    return out;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      Object.assign(out, flattenStrings(v, prefix ? `${prefix}.${k}` : k));
    }
  }
  return out;
}

describe("5-language localization dictionaries", () => {
  it("preserves Qing's three English anchor prompts verbatim", () => {
    const source = readFileSync("docs/INTERVIEW-TEMPLATE.md", "utf8");
    const locked = [...source.matchAll(/^> "(.*)"$/gm)].map((m) => m[1]);
    expect(locked).toHaveLength(3);
    expect([anchors.en.ideal, anchors.en.memory, anchors.en.wish_2027]).toEqual(locked);
  });

  it("maintains 100% key parity across all 5 locales in anchors, words, controls, and ui", () => {
    expect(Object.keys(languages).sort()).toEqual([...locales].sort());
    for (const dict of [anchors, words, controls, ui] as const) {
      expect(Object.keys(dict).sort()).toEqual([...locales].sort());
      const enFlat = flattenStrings(dict.en);
      const enKeys = Object.keys(enFlat).sort();
      expect(enKeys.length).toBeGreaterThan(0);
      for (const locale of locales) {
        const flat = flattenStrings(dict[locale]);
        expect(Object.keys(flat).sort()).toEqual(enKeys);
        for (const [key, text] of Object.entries(flat)) {
          expect(text.trim().length, `${locale}:${key} must be non-empty`).toBeGreaterThan(0);
          expect(text, `${locale}:${key} must not contain em dash U+2014`).not.toContain("\u2014");
        }
      }
    }
  });
});
