"use client";

import { editionLabel, uiChapterLabel } from "@/lib/ui-locale";
import { useUiLanguage } from "@/components/UiLanguage";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/upload";
import type { Chapter, ChapterLanguage } from "@/lib/types";
import { chapterLanguage, LANGUAGES } from "@/lib/languages";
import { LanguageSelect } from "@/components/LanguageSelect";
import { TransferButton } from "./TransferButton";

export function ChapterList({
  mangaSlug,
  chapters,
  translatorConfigured,
}: {
  mangaSlug: string;
  chapters: Chapter[];
  translatorConfigured: boolean;
}) {
  const { locale, t } = useUiLanguage();
  const router = useRouter();
  const [deleting, setDeleting] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChapterLanguage | "all">("all");
  const [legacyLanguage, setLegacyLanguage] = useState<ChapterLanguage>("vi");
  const legacyCount = chapters.filter((c) => chapterLanguage(c) === "und").length;
  const visible = chapters.filter((c) => filter === "all" || chapterLanguage(c) === filter);

  async function assign(language: ChapterLanguage, chapter?: Chapter) {
    setDeleting(chapter?.slug ?? "legacy");
    try {
      await api(`/api/admin/manga/${mangaSlug}/chapters${chapter ? `/${chapter.slug}` : ""}`, {
        method: "PATCH", body: { language },
      });
      router.refresh();
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  async function remove(chapter: Chapter) {
    if (!window.confirm(t(`Xoá ${uiChapterLabel(locale, chapter)}? Thư mục sẽ vào thùng rác Drive.`, `Delete ${uiChapterLabel(locale, chapter)}? The folder will move to the Drive trash.`))) return;
    setDeleting(chapter.slug);
    try {
      await api(`/api/admin/manga/${mangaSlug}/chapters/${chapter.slug}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  if (chapters.length === 0) return <p className="text-muted">{t("Chưa có chương nào.", "No chapters yet.")}</p>;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm">
        {t("Lọc ngôn ngữ", "Filter by language")}
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as ChapterLanguage | "all")}>
          <option value="all">{t("Tất cả", "All")} ({chapters.length})</option>
          {LANGUAGES.map((l) => <option key={l} value={l}>{editionLabel(locale, l)} ({chapters.filter((c) => chapterLanguage(c) === l).length})</option>)}
        </select>
      </label>
      {legacyCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
          <p className="w-full text-sm text-muted">{t(`${legacyCount} chương cũ chưa xác định ngôn ngữ. Gán ngôn ngữ giữ nguyên ảnh và đường dẫn.`, `Unspecified chapters: ${legacyCount}. Assigning a language keeps their images and URLs.`)}</p>
          <LanguageSelect value={legacyLanguage} onChange={setLegacyLanguage} disabled={deleting !== null} />
          <button className="btn-ghost" disabled={deleting !== null} onClick={() => assign(legacyLanguage)}>
            {t("Gán cho tất cả chương chưa xác định", "Assign all unspecified chapters")}
          </button>
        </div>
      )}
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {visible.toReversed().map((chapter) => (
          <li key={chapter.slug} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
            <Link href={`/manga/${mangaSlug}/${chapter.slug}`} className="min-w-0 truncate hover:text-accent">
              {uiChapterLabel(locale, chapter)} <span className="text-sm text-muted">· {t("Trang:", "Pages:")} {chapter.pageCount}</span>
            </Link>
            <div className="flex items-center gap-2">
              <TransferButton
                mangaSlug={mangaSlug}
                language={chapterLanguage(chapter)}
                chapterSlug={chapter.slug}
                configured={translatorConfigured}
                className="btn-ghost text-sm"
              >
                {t("Dịch chương này", "Translate this chapter")}
              </TransferButton>
              <select
                className="input text-sm"
                aria-label={t(`Ngôn ngữ chương ${chapter.number}`, `Language for chapter ${chapter.number}`)}
                value={chapterLanguage(chapter)}
                disabled={deleting !== null}
                onChange={(e) => assign(e.target.value as ChapterLanguage, chapter)}
              >
                {LANGUAGES.map((l) => <option key={l} value={l}>{editionLabel(locale, l)}</option>)}
              </select>
              <button
                onClick={() => remove(chapter)}
                disabled={deleting !== null}
                className="shrink-0 text-sm text-muted hover:text-accent disabled:opacity-50"
              >
                {deleting === chapter.slug ? t("Đang xử lý…", "Working…") : t("Xoá", "Delete")}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="text-muted">{t("Chưa có chương cho ngôn ngữ này.", "No chapters in this language.")}</p>}
    </div>
  );
}
