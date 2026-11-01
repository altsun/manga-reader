import type { Chapter, ChapterLanguage } from "./types";

export const LANGUAGE_LABELS = { vi: "Tiếng Việt", en: "Tiếng Anh", und: "Chưa xác định" } as const;
export const LANGUAGES: ChapterLanguage[] = ["vi", "en", "und"];

export function isChapterLanguage(value: unknown): value is ChapterLanguage {
  return value === "vi" || value === "en" || value === "und";
}

export function chapterLanguage(chapter: Pick<Chapter, "language">): ChapterLanguage {
  return chapter.language ?? "und";
}

export function languageChapters(chapters: Chapter[], language: ChapterLanguage): Chapter[] {
  return chapters.filter((c) => chapterLanguage(c) === language).sort((a, b) => a.number - b.number);
}

export function availableLanguages(chapters: Chapter[]): ChapterLanguage[] {
  return LANGUAGES.filter((language) => chapters.some((c) => chapterLanguage(c) === language));
}

export function selectedLanguage(chapters: Chapter[], requested: unknown): ChapterLanguage {
  return isChapterLanguage(requested) ? requested : availableLanguages(chapters)[0] ?? "vi";
}

export function variantIndex(chapters: Chapter[], number: number, language: ChapterLanguage): number {
  return chapters.findIndex((c) => c.number === number && chapterLanguage(c) === language);
}

/** Giữ URL cũ khi thay thế; tránh đụng URL của chương đã được gán lại ngôn ngữ. */
export function variantSlug(chapters: Chapter[], number: number, language: ChapterLanguage): string {
  const existing = variantIndex(chapters, number, language);
  if (existing >= 0) return chapters[existing].slug;
  const base = `chapter-${String(number).replace(".", "-")}-${language}`;
  let slug = base;
  for (let suffix = 2; chapters.some((c) => c.slug === slug); suffix++) slug = `${base}-${suffix}`;
  return slug;
}

export function assignLanguage(chapters: Chapter[], chapter: Chapter, language: ChapterLanguage): boolean {
  if (chapters.some((c) => c !== chapter && c.number === chapter.number && chapterLanguage(c) === language)) return false;
  chapter.language = language;
  return true;
}
