import "server-only";
import { revalidateTag, unstable_cache } from "next/cache";
import { downloadText, findFileId, saveJson } from "./drive";
import { env, isDriveConfigured } from "./env";
import type { Chapter, Manga, MangaIndex } from "./types";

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

/** Đọc-sửa-ghi index trong một bước. */
export async function updateIndex<T>(mutate: (index: MangaIndex) => T | Promise<T>): Promise<T> {
  const index = await readIndexFresh();
  const result = await mutate(index);
  await writeIndex(index);
  return result;
}

/** Bản cache cho trang đọc; được làm mới ngay sau mỗi lần ghi. */
export const getIndex = unstable_cache(
  async (): Promise<MangaIndex> => {
    if (!isDriveConfigured()) return emptyIndex();
    return readIndexFresh();
  },
  [INDEX_TAG],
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
  const i = manga.chapters.findIndex((c) => c.slug === chapterSlug);
  if (i < 0) return undefined;
  return { manga, chapter: manga.chapters[i], prev: manga.chapters[i - 1], next: manga.chapters[i + 1] };
}

/** Tập id ảnh hợp lệ — proxy ảnh chỉ phục vụ file có trong index. */
export async function getKnownImageIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const manga of (await getIndex()).mangas) {
    if (manga.coverFileId) ids.add(manga.coverFileId);
    for (const chapter of manga.chapters) for (const page of chapter.pages) ids.add(page.id);
  }
  return ids;
}
