"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { getProgress, refreshProgress, subscribeProgress } from "@/lib/client/progress";
import type { ChapterLanguage } from "@/lib/types";

export function ContinueReading({ manga, language, chapters }: { manga: string; language: ChapterLanguage; chapters: { slug: string }[] }) {
  useEffect(() => {
    void refreshProgress();
  }, [manga]);

  const saved = useSyncExternalStore(
    subscribeProgress,
    () => JSON.stringify(getProgress(manga, language) ?? null),
    () => "null",
  );
  const progress = JSON.parse(saved) as ReturnType<typeof getProgress> | null;

  if (progress && chapters.some((c) => c.slug === progress.chapter)) {
    return (
      <Link href={`/manga/${manga}/${progress.chapter}`} className="btn-primary">
        Đọc tiếp chương {progress.number}
      </Link>
    );
  }
  const first = chapters[0];
  if (!first) return null;
  return (
    <Link href={`/manga/${manga}/${first.slug}`} className="btn-primary">
      Đọc từ đầu
    </Link>
  );
}
