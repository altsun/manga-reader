"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { DEFAULT_UI_LOCALE, readUiLocale, uiText, writeUiLocale, type UiLocale } from "@/lib/ui-locale";

const UiLocaleContext = createContext<UiLocale>(DEFAULT_UI_LOCALE);
const listeners = new Set<() => void>();
const storage = () => window.localStorage;
let override: UiLocale | undefined;

function readLocale(): UiLocale {
  return override ?? readUiLocale(storage);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function chooseLocale(locale: UiLocale) {
  override = locale;
  writeUiLocale(storage, locale);
  for (const listener of listeners) listener();
}

export function UiLanguageProvider({ children }: { children: ReactNode }) {
  // Keep the pre-rendered HTML and first hydrated render identical. Do not read
  // cookies or the chapter's ?lang= query when choosing the interface language.
  const locale = useSyncExternalStore(subscribe, readLocale, () => DEFAULT_UI_LOCALE);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <UiLocaleContext.Provider value={locale}>{children}</UiLocaleContext.Provider>;
}

export function useUiLanguage() {
  const locale = useContext(UiLocaleContext);
  return { locale, t: (vi: string, en: string) => uiText(locale, vi, en) };
}

export function UiText({ vi, en }: { vi: string; en: string }) {
  return useUiLanguage().t(vi, en);
}

export function UiLanguageSelect() {
  const { locale, t } = useUiLanguage();
  return (
    <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
      <span>{t("Giao diện", "Interface")}</span>
      <select
        className="input text-sm"
        value={locale}
        onChange={(event) => chooseLocale(event.currentTarget.value === "en" ? "en" : "vi")}
      >
        <option value="vi" lang="vi">Tiếng Việt</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
  );
}
