export type Page = {
  id: string;
  w: number;
  h: number;
};

export type ChapterLanguage = "vi" | "en" | "und";

export type Chapter = {
  /** Thiếu trường này ở dữ liệu cũ nghĩa là chưa xác định, không tự đoán ngôn ngữ. */
  language?: ChapterLanguage;
  slug: string;
  number: number;
  title: string;
  folderId: string;
  createdAt: string;
  /** File pages.json (Page[]) trong thư mục chương — tách khỏi index để index.json luôn nhỏ. */
  pagesFileId: string;
  pageCount: number;
};

export type Manga = {
  slug: string;
  title: string;
  aliases?: string[];
  description: string;
  genres: string[];
  coverFileId: string | null;
  folderId: string;
  /** Link trang truyện ở web nguồn, nhớ lại cho lần crawl sau. */
  sourceUrl?: string;
  sourceUrls?: Partial<Record<ChapterLanguage, string>>;
  createdAt: string;
  updatedAt: string;
  chapters: Chapter[];
};

export type MangaIndex = {
  version: 1;
  updatedAt: string;
  mangas: Manga[];
};
