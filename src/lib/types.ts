export type Page = {
  id: string;
  w: number;
  h: number;
};

export type Chapter = {
  slug: string;
  number: number;
  title: string;
  folderId: string;
  createdAt: string;
  pages: Page[];
};

export type Manga = {
  slug: string;
  title: string;
  description: string;
  genres: string[];
  coverFileId: string | null;
  folderId: string;
  /** Link trang truyện ở web nguồn, nhớ lại cho lần crawl sau. */
  sourceUrl?: string;
  createdAt: string;
  updatedAt: string;
  chapters: Chapter[];
};

export type MangaIndex = {
  version: 1;
  updatedAt: string;
  mangas: Manga[];
};
