import type { ChapterLanguage } from "../types";

const KEY = "mr:progress";

export type Progress = { chapter: string; number: number; at: number };

function readAll(): Record<string, Progress> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function getProgress(manga: string, language: ChapterLanguage = "und"): Progress | undefined {
  const all = readAll();
  return all[`${manga}:${language}`] ?? all[manga];
}

export function saveProgress(manga: string, chapter: string, number: number, language: ChapterLanguage = "und") {
  try {
    const all = readAll();
    all[`${manga}:${language}`] = { chapter, number, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // localStorage bị chặn (chế độ ẩn danh…) — bỏ qua.
  }
}
