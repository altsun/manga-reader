export type SourceChapter = {
  /** Link trang đọc chương ở web nguồn. */
  url: string;
  number: number;
  title: string;
};

export type SourceManga = {
  /** Link trang truyện đã chuẩn hoá. */
  url: string;
  title: string;
  /** Sắp tăng dần theo số chương. */
  chapters: SourceChapter[];
};

/** Bộ đọc HTML cho một web truyện. Thêm web mới = viết thêm một Crawler rồi đăng ký trong index.ts. */
export type Crawler = {
  name: string;
  matches(url: URL): boolean;
  /** Chuẩn hoá link (trang truyện hoặc link một chương) về link trang truyện. */
  mangaUrl(url: URL): URL;
  parseManga(html: string, url: URL): Omit<SourceManga, "url">;
  /** URL ảnh của chương, theo thứ tự đọc. */
  parseChapter(html: string, url: URL): string[];
};
