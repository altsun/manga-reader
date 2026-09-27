"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/upload";
import { chapterLabel } from "@/lib/slug";
import type { Chapter } from "@/lib/types";

export function ChapterList({ mangaSlug, chapters }: { mangaSlug: string; chapters: Chapter[] }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<string | null>(null);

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
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
      {chapters.toReversed().map((chapter) => (
        <li key={chapter.slug} className="flex items-center justify-between gap-3 px-4 py-2">
          <Link href={`/manga/${mangaSlug}/${chapter.slug}`} className="min-w-0 truncate hover:text-accent">
            {chapterLabel(chapter)} <span className="text-sm text-muted">· {chapter.pages.length} trang</span>
          </Link>
          <button
            onClick={() => remove(chapter)}
            disabled={deleting !== null}
            className="shrink-0 text-sm text-muted hover:text-accent disabled:opacity-50"
          >
            {deleting === chapter.slug ? "Đang xoá…" : "Xoá"}
          </button>
        </li>
      ))}
    </ul>
  );
}
