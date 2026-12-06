"use client";

import { useUiLanguage } from "@/components/UiLanguage";

import { editionLabel } from "@/lib/ui-locale";
import { LANGUAGES } from "@/lib/languages";
import type { ChapterLanguage } from "@/lib/types";

export function LanguageSelect({ value, onChange, disabled, includeUnknown = false }: {
  value: ChapterLanguage;
  onChange: (language: ChapterLanguage) => void;
  disabled?: boolean;
  includeUnknown?: boolean;
}) {
  const { locale, t } = useUiLanguage();
  return (
    <label className="flex items-center gap-2 text-sm">
      {t("Ngôn ngữ", "Chapter language")}
      <select value={value} onChange={(e) => onChange(e.target.value as ChapterLanguage)} disabled={disabled} className="input">
        {LANGUAGES.filter((l) => includeUnknown || l !== "und").map((l) => <option key={l} value={l}>{editionLabel(locale, l)}</option>)}
      </select>
    </label>
  );
}
