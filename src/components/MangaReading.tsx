"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { getProgress, latestReadLanguage, refreshProgress, subscribeProgress } from "@/lib/client/progress";
import { availableLanguages, languageChapters, selectedLanguage } from "@/lib/languages";
import { useUiLanguage } from "@/components/UiLanguage";
import { editionLabel, uiChapterLabel } from "@/lib/ui-locale";
import type { Chapter } from "@/lib/types";

const dateFormats = {
  vi: new Intl.DateTimeFormat("vi-VN", { dateStyle: "short" }),
  en: new Intl.DateTimeFormat("en-GB", { dateStyle: "short" }),
};

type Props = {
  manga: string;
  allChapters: Chapter[];
  requestedLanguage?: string | string[];
  cover: ReactNode;
  children: ReactNode;
};

export function MangaReading({ manga, allChapters, requestedLanguage, cover, children }: Props) {
  const { locale, t } = useUiLanguage();
  useEffect(() => {
    void refreshProgress();
  }, [manga]);

  const defaultLanguage = selectedLanguage(allChapters, requestedLanguage);
  const saved = useSyncExternalStore(
    subscribeProgress,
    () => {
      const language = selectedLanguage(allChapters, requestedLanguage ?? latestReadLanguage(manga, allChapters));
      return JSON.stringify({ language, progress: getProgress(manga, language) });
    },
    () => JSON.stringify({ language: defaultLanguage }),
  );
  const { language, progress } = JSON.parse(saved) as {
    language: typeof defaultLanguage;
    progress?: ReturnType<typeof getProgress>;
  };
  const chapters = languageChapters(allChapters, language);
  const resume = progress && chapters.some((chapter) => chapter.slug === progress.chapter) ? progress : undefined;
  const startChapter = resume?.chapter ?? chapters[0]?.slug;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-col gap-6 sm:flex-row">
        {cover}
        <div className="flex flex-col gap-3">
          {children}
          <div className="mt-2">
            {startChapter && (
              <Link href={`/manga/${manga}/${startChapter}`} className="btn-primary">
                {resume ? t(`Đọc tiếp chương ${resume.number}`, `Resume at chapter ${resume.number}`) : t("Đọc từ đầu", "Read from the beginning")}
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="mb-3 mt-10 flex flex-wrap gap-2" aria-label={t("Ngôn ngữ truyện", "Chapter language")}>
        {availableLanguages(allChapters).map((l) => (
          <Link key={l} href={`/manga/${manga}?lang=${l}`} aria-current={l === language ? "page" : undefined}
            className={l === language ? "btn-primary" : "btn-ghost"}>
            {editionLabel(locale, l)} ({languageChapters(allChapters, l).length})
          </Link>
        ))}
      </div>
      <h2 className="mb-3 text-lg font-semibold">{editionLabel(locale, language)} · {t("Danh sách chương", "Chapters")} ({chapters.length})</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {chapters.toReversed().map((chapter) => (
          <li key={chapter.slug}>
            <Link
              href={`/manga/${manga}/${chapter.slug}`}
              className="flex items-center justify-between px-4 py-3 hover:bg-surface"
            >
              <span>{uiChapterLabel(locale, chapter)}</span>
              <span className="text-sm text-muted">{dateFormats[locale].format(new Date(chapter.createdAt))}</span>
            </Link>
          </li>
        ))}
        {chapters.length === 0 && <li className="px-4 py-6 text-center text-muted">{t("Chưa có chương cho ngôn ngữ này.", "No chapters in this language.")}</li>}
      </ul>
    </div>
  );
}
