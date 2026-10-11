export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function chapterSlug(number: number): string {
  return `chapter-${String(number).replace(".", "-")}`;
}

const CHAPTER_WORD = /(?:chapter|chap|ch|chương|chuong|tập|tap|episode|ep)[\s._-]*(\d+(?:[.,]\d+)?)/i;

/** "Chapter 138 Dungeon Crisis!!" → { number: 138, title: "Dungeon Crisis!!" } */
export function parseChapterName(name: string): { number: number; title: string } | null {
  const match = name.match(CHAPTER_WORD) ?? name.match(/(\d+(?:[.,]\d+)?)/);
  if (!match || match.index === undefined) return null;
  const number = Number(match[1].replace(",", "."));
  if (!Number.isFinite(number)) return null;
  const title = name
    .slice(match.index + match[0].length)
    .replace(/^[\s\-–—:._)\]]+/, "")
    .trim();
  return { number, title };
}

export function chapterLabel(chapter: { number: number; title: string }): string {
  return chapter.title ? `Chương ${chapter.number}: ${chapter.title}` : `Chương ${chapter.number}`;
}

export function imageUrl(id: string): string {
  return `/api/image/${id}`;
}
