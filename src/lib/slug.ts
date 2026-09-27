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

export function chapterLabel(chapter: { number: number; title: string }): string {
  return chapter.title ? `Chương ${chapter.number}: ${chapter.title}` : `Chương ${chapter.number}`;
}

export function imageUrl(id: string): string {
  return `/api/image/${id}`;
}
