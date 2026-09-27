const KEY = "mr:progress";

export type Progress = { chapter: string; number: number; at: number };

function readAll(): Record<string, Progress> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function getProgress(manga: string): Progress | undefined {
  return readAll()[manga];
}

export function saveProgress(manga: string, chapter: string, number: number) {
  try {
    const all = readAll();
    all[manga] = { chapter, number, at: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // localStorage bị chặn (chế độ ẩn danh…) — bỏ qua.
  }
}
