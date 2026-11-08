import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";
import { downloadText, findFileId, saveJson, trashFile } from "./drive";
import { env, isDriveConfigured } from "./env";
import type { Chapter, Manga, MangaIndex, Page } from "./types";
import { chapterLanguage, languageChapters } from "./languages";

const INDEX_NAME = "index.json";
const INDEX_TAG = "manga-index";

function emptyIndex(): MangaIndex {
  return { version: 1, updatedAt: new Date(0).toISOString(), mangas: [] };
}

let indexFileId: string | null = null;

async function locateIndex(): Promise<string | null> {
  if (!indexFileId) indexFileId = await findFileId(INDEX_NAME, env.rootFolderId);
  return indexFileId;
}

/** Đọc index.json trực tiếp từ Drive (không cache) — dùng trước khi ghi. */
export async function readIndexFresh(): Promise<MangaIndex> {
  const id = await locateIndex();
  if (!id) return emptyIndex();
  return JSON.parse(await downloadText(id)) as MangaIndex;
}

export async function writeIndex(index: MangaIndex): Promise<void> {
  index.updatedAt = new Date().toISOString();
  index.mangas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const manga of index.mangas) manga.chapters.sort((a, b) => a.number - b.number);
  indexFileId = await saveJson(index, {
    id: await locateIndex(),
    name: INDEX_NAME,
    parentId: env.rootFolderId,
  });
  // expire: 0 → request kế tiếp đọc lại index mới, không phục vụ bản cũ.
  revalidateTag(INDEX_TAG, { expire: 0 });
}

let pendingWrite: Promise<unknown> = Promise.resolve();

function storedIds(index: MangaIndex): Set<string> {
  return new Set(index.mangas.flatMap((m) => [m.folderId, ...(m.coverFileId ? [m.coverFileId] : []), ...m.chapters.map((c) => c.folderId)]));
}

/** Đọc-sửa-ghi index trong một bước. */
export async function updateIndex<T>(mutate: (index: MangaIndex) => T | Promise<T>): Promise<T> {
  // shortcut: this queue covers one server process; multiple admin devices need a shared transactional store.
  const write = pendingWrite.then(async () => {
    const index = await readIndexFresh();
    const previous = index.mangas.map((m) => ({ folderId: m.folderId, files: [m.coverFileId, ...m.chapters.map((c) => c.folderId)] }));
    const result = await mutate(index);
    await writeIndex(index);
    const current = storedIds(index);
    // Never trash live files before the catalog has been saved successfully.
    const removed = previous.flatMap((m) => current.has(m.folderId) ? m.files : [m.folderId]);
    await Promise.all([...new Set(removed)].filter((id): id is string => !!id && !current.has(id)).map((id) =>
      trashFile(id).catch((err) => console.error("Drive cleanup failed", id, err)),
    ));
    return result;
  });
  pendingWrite = write.catch(() => {});
  return write;
}

/** Bản cache cho trang đọc; được làm mới ngay sau mỗi lần ghi. */
export const getIndex = unstable_cache(
  async (): Promise<MangaIndex> => {
    if (!isDriveConfigured()) return emptyIndex();
    return readIndexFresh();
  },
  // Đổi khoá khi đổi cấu trúc index để không đọc nhầm bản cache cũ (Data Cache giữ qua các lần deploy).
  [INDEX_TAG, "v3"],
  { tags: [INDEX_TAG], revalidate: 3600 },
);

export async function getManga(slug: string): Promise<Manga | undefined> {
  return (await getIndex()).mangas.find((m) => m.slug === slug);
}

export async function getChapter(
  mangaSlug: string,
  chapterSlug: string,
): Promise<{ manga: Manga; chapter: Chapter; prev?: Chapter; next?: Chapter } | undefined> {
  const manga = await getManga(mangaSlug);
  if (!manga) return undefined;
  const chapter = manga.chapters.find((c) => c.slug === chapterSlug);
  if (!chapter) return undefined;
  const chapters = languageChapters(manga.chapters, chapterLanguage(chapter));
  const i = chapters.findIndex((c) => c.slug === chapterSlug);
  if (i < 0) return undefined;
  return { manga, chapter, prev: chapters[i - 1], next: chapters[i + 1] };
}

/**
 * Danh sách trang của một chương. pages.json không bao giờ bị sửa (upload lại chương = thư mục
 * và file mới, id mới) nên cache vĩnh viễn theo id.
 */
export const getChapterPages = unstable_cache(
  async (pagesFileId: string): Promise<Page[]> => JSON.parse(await downloadText(pagesFileId)) as Page[],
  ["chapter-pages"],
  { revalidate: false },
);

/** Thư mục chứa ảnh hợp lệ (thư mục truyện cho ảnh bìa, thư mục chương cho trang) — proxy ảnh chỉ phục vụ ảnh nằm trong đây. */
export async function getKnownFolderIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const manga of (await getIndex()).mangas) {
    ids.add(manga.folderId);
    for (const chapter of manga.chapters) ids.add(chapter.folderId);
  }
  return ids;
}
