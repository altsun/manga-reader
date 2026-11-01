"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/upload";
import { chapterLabel } from "@/lib/slug";
import type { Chapter, ChapterLanguage } from "@/lib/types";
import { chapterLanguage, LANGUAGES, LANGUAGE_LABELS } from "@/lib/languages";
import { LanguageSelect } from "@/components/LanguageSelect";

export function ChapterList({ mangaSlug, chapters }: { mangaSlug: string; chapters: Chapter[] }) {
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
    if (!window.confirm(`Xoá ${chapterLabel(chapter)}? Thư mục sẽ vào thùng rác Drive.`)) return;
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

  if (chapters.length === 0) return <p className="text-muted">Chưa có chương nào.</p>;

  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm">
        Lọc ngôn ngữ
        <select className="input" value={filter} onChange={(e) => setFilter(e.target.value as ChapterLanguage | "all")}>
          <option value="all">Tất cả ({chapters.length})</option>
          {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]} ({chapters.filter((c) => chapterLanguage(c) === l).length})</option>)}
        </select>
      </label>
      {legacyCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3">
          <p className="w-full text-sm text-muted">{legacyCount} chương cũ chưa xác định ngôn ngữ. Gán ngôn ngữ giữ nguyên ảnh và đường dẫn.</p>
          <LanguageSelect value={legacyLanguage} onChange={setLegacyLanguage} disabled={deleting !== null} />
          <button className="btn-ghost" disabled={deleting !== null} onClick={() => assign(legacyLanguage)}>
            Gán cho tất cả chương chưa xác định
          </button>
        </div>
      )}
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {visible.toReversed().map((chapter) => (
          <li key={chapter.slug} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
            <Link href={`/manga/${mangaSlug}/${chapter.slug}`} className="min-w-0 truncate hover:text-accent">
              {chapterLabel(chapter)} <span className="text-sm text-muted">· {chapter.pageCount} trang</span>
            </Link>
            <div className="flex items-center gap-2">
              <select
                className="input text-sm"
                aria-label={`Ngôn ngữ chương ${chapter.number}`}
                value={chapterLanguage(chapter)}
                disabled={deleting !== null}
                onChange={(e) => assign(e.target.value as ChapterLanguage, chapter)}
              >
                {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABELS[l]}</option>)}
              </select>
              <button
                onClick={() => remove(chapter)}
                disabled={deleting !== null}
                className="shrink-0 text-sm text-muted hover:text-accent disabled:opacity-50"
              >
                {deleting === chapter.slug ? "Đang xử lý…" : "Xoá"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="text-muted">Chưa có chương cho ngôn ngữ này.</p>}
    </div>
  );
}
