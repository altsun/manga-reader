import { assertAvailableAssets, CatalogConflict, createReservationLifecycle, recordReservation } from "./catalog-transaction";
import type { CatalogStore, ReservationDrive, ReservationStatus } from "./catalog-transaction";
import type { Chapter } from "./types";

type UploadRequest = {
  operationId: string;
  mangaSlug: string;
  chapter: Chapter;
  pageIds: string[];
};

export type UploadReservation = UploadRequest & {
  decisionRevision?: string;
  parentId: string;
  assetIds: string[];
  status: ReservationStatus;
};

function requestKey({ mangaSlug, chapter, pageIds }: UploadRequest) {
  return JSON.stringify([mangaSlug, chapter.slug, chapter.language, chapter.number,
    chapter.title, chapter.folderId, chapter.pagesFileId, chapter.createdAt, chapter.pageCount, pageIds]);
}

export function createCatalogUploads(store: CatalogStore, drive: ReservationDrive<UploadReservation>) {
  const { find, ...lifecycle } = createReservationLifecycle(
    store,
    drive,
    (reservation): reservation is UploadReservation => "chapter" in reservation,
    (index, upload) => {
      const parent = index.mangas.find(({ slug, folderId }) => slug === upload.mangaSlug && folderId === upload.parentId);
      if (!parent) throw new Error("Upload target changed");
      const { chapter } = upload;
      parent.chapters = parent.chapters.filter((item) =>
        item.slug !== chapter.slug || (item.language ?? "und") !== (chapter.language ?? "und"));
      parent.chapters.push(chapter);
      parent.updatedAt = new Date().toISOString();
    },
    ({ chapter }) => chapter,
  );

  async function reserve(request: UploadRequest, decisionRevision: string): Promise<UploadReservation> {
    const { operationId, mangaSlug, chapter, pageIds } = structuredClone(request);
    const assetIds = [chapter.folderId, chapter.pagesFileId, ...pageIds];
    if (!operationId.trim() || !pageIds.length || pageIds.length !== chapter.pageCount
        || assetIds.some((id) => !id.trim()) || new Set(assetIds).size !== assetIds.length) {
      throw new Error("Invalid upload manifest");
    }
    const base = await store.read();
    const existing = find(base, operationId);
    if (existing) {
      if (requestKey(existing) !== requestKey({ operationId, mangaSlug, chapter, pageIds })) {
        throw new Error("Operation ID already belongs to a different upload");
      }
      return existing;
    }
    if (base.revision !== decisionRevision) throw new CatalogConflict();
    const parent = base.index.mangas.find(({ slug }) => slug === mangaSlug);
    if (!parent) throw new Error("Upload target does not exist");
    assertAvailableAssets(base, assetIds);
    const upload: UploadReservation = {
      operationId, mangaSlug, chapter, pageIds, decisionRevision,
      parentId: parent.folderId, assetIds, status: "reserved",
    };
    if (!await store.compareAndSwap(base.revision, recordReservation(base, upload))) throw new CatalogConflict();
    return upload;
  }

  return { reserve, ...lifecycle };
}
