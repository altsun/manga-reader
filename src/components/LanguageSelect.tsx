"use client";

import { LANGUAGE_LABELS, LANGUAGES } from "@/lib/languages";
import type { ChapterLanguage } from "@/lib/types";

export function LanguageSelect({ value, onChange, disabled, includeUnknown = false }: {
  value: ChapterLanguage;
  onChange: (language: ChapterLanguage) => void;
  disabled?: boolean;
  includeUnknown?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      Ngôn ngữ
      <select value={value} onChange={(e) => onChange(e.target.value as ChapterLanguage)} disabled={disabled} className="input">
        {LANGUAGES.filter((l) => includeUnknown || l !== "und").map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
      </select>
    </label>
  );
}
