export type SourceChapter = {
  /** Link trang đọc chương ở web nguồn. */
  url: string;
  number: number;
  title: string;
};

export type SourceManga = {
  language?: "en" | "vi";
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

/** Nguồn có API công khai, không cần đọc HTML. */
export type ApiCrawler = {
  name: string;
  matches(url: URL): boolean;
  fetchManga(url: URL, fetchSource: SourceFetcher, language?: string): Promise<SourceManga>;
  fetchChapterImages(url: URL, fetchSource: SourceFetcher): Promise<string[]>;
};

export type SourceRequest = { body?: URLSearchParams; headers?: Record<string, string> };
export type SourceFetcher = (url: URL, options?: SourceRequest) => Promise<Response>;
