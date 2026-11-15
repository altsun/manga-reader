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

export type SourceRequest = { body?: URLSearchParams; headers?: Record<string, string> };
export type SourceFetcher = (url: URL, options?: SourceRequest) => Promise<Response>;
