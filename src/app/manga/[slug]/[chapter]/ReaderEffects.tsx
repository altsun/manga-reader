"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { saveProgress } from "@/lib/client/progress";
import type { ChapterLanguage } from "@/lib/types";

type Props = {
  manga: string;
  chapter: string;
  number: number;
  language: ChapterLanguage;
  prevHref?: string;
  nextHref?: string;
  preloadImages: string[];
};

/** Lưu tiến độ đọc, phím tắt ←/→ chuyển chương, tải trước vài trang đầu của chương sau. */
export function ReaderEffects({ manga, chapter, number, language, prevHref, nextHref, preloadImages }: Props) {
  const router = useRouter();

  useEffect(() => {
    saveProgress(manga, chapter, number, language);
  }, [manga, chapter, number, language]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" && prevHref) router.push(prevHref);
      if (e.key === "ArrowRight" && nextHref) router.push(nextHref);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, prevHref, nextHref]);

  useEffect(() => {
    // Đợi trang hiện tại tải xong mới tải trước chương sau để không tranh băng thông.
    const run = () => preloadImages.forEach((src) => (new Image().src = src));
    if (document.readyState === "complete") {
      const t = setTimeout(run, 2000);
      return () => clearTimeout(t);
    }
    window.addEventListener("load", run, { once: true });
    return () => window.removeEventListener("load", run);
  }, [preloadImages]);

  return null;
}
