export type UiLocale = "vi" | "en";
type Edition = "vi" | "en" | "und";

export const DEFAULT_UI_LOCALE: UiLocale = "vi";
export const UI_LOCALE_KEY = "manga-reader.ui-locale.v1";

export function parseUiLocale(value: unknown): UiLocale {
  return value === "en" ? "en" : DEFAULT_UI_LOCALE;
}

export function uiText(locale: UiLocale, vi: string, en: string): string {
  return locale === "en" ? en : vi;
}

const editionLabels = {
  vi: { vi: "Tiếng Việt", en: "Tiếng Anh", und: "Chưa xác định" },
  en: { vi: "Vietnamese", en: "English", und: "Unspecified" },
} as const;

export function editionLabel(locale: UiLocale, edition: Edition): string {
  return editionLabels[locale][edition];
}

export function uiChapterLabel(locale: UiLocale, { number, title }: { number: number; title: string }): string {
  const prefix = uiText(locale, "Chương", "Chapter");
  return `${prefix} ${number}${title ? `: ${title}` : ""}`;
}

type StoragePort = Pick<Storage, "getItem" | "setItem">;

export function readUiLocale(storage: () => StoragePort): UiLocale {
  try {
    return parseUiLocale(storage().getItem(UI_LOCALE_KEY));
  } catch {
    return DEFAULT_UI_LOCALE;
  }
}

export function writeUiLocale(storage: () => StoragePort, locale: UiLocale): void {
  try {
    storage().setItem(UI_LOCALE_KEY, locale);
  } catch {
    // The active tab can still switch languages without storage.
  }
}
