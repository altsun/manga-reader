import { CatalogConflict, catalogReferences, prepareCatalogUpdate } from "./catalog-transaction";
import type { CatalogSnapshot, CatalogState, CatalogStore } from "./catalog-transaction";
import type { Chapter, MangaIndex } from "./types";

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
  status: "reserved" | "committed" | "aborted" | "cleaned";
};

interface StagedDrive {
  /** Stage assets idempotently by operation ID. Reject writes after the operation is fenced. */
  stage(upload: UploadReservation): Promise<void>;
  /** Verify immutable ownership, ancestry, and exact pages.json contents for this manifest. */
  isComplete(upload: UploadReservation): Promise<boolean>;
  /**
   * Fence further writes for the operation and atomically verify and trash only its assets.
   * Include live page references and folder descendants in the check. False leaves cleanup pending.
   */
  fenceAndTrash(upload: UploadReservation, live: MangaIndex): Promise<boolean>;
}

function stateWithUpload(base: CatalogSnapshot, upload: UploadReservation): CatalogState {
  return {
    index: base.index,
    retirements: base.retirements,
    uploads: [...(base.uploads ?? []).filter((item) => item.operationId !== upload.operationId), upload],
  };
}

function requestKey({ mangaSlug, chapter, pageIds }: UploadRequest) {
  return JSON.stringify([mangaSlug, chapter.slug, chapter.language, chapter.number,
    chapter.title, chapter.folderId, chapter.pagesFileId, chapter.createdAt, chapter.pageCount, pageIds]);
}

export function createCatalogUploads(store: CatalogStore, drive: StagedDrive) {
  function find(base: CatalogSnapshot, operationId: string) {
    return base.uploads?.find((upload) => upload.operationId === operationId);
  }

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
    const unavailable = new Set([
      ...catalogReferences(base.index).keys(),
      ...base.retirements.map(({ id }) => id),
      ...(base.uploads ?? []).flatMap((upload) => upload.assetIds),
    ]);
    if (assetIds.some((id) => unavailable.has(id))) throw new Error("Upload asset ID already in use");
    const upload: UploadReservation = {
      operationId, mangaSlug, chapter, pageIds, decisionRevision,
      parentId: parent.folderId, assetIds, status: "reserved",
    };
    if (!await store.compareAndSwap(base.revision, stateWithUpload(base, upload))) throw new CatalogConflict();
    return upload;
  }

  async function stage(operationId: string): Promise<void> {
    const upload = find(await store.read(), operationId);
    if (upload?.status === "committed") return;
    if (upload?.status !== "reserved") throw new Error("Operation has no active reservation");
    await drive.stage(upload);
  }

  async function finalize(operationId: string, expectedRevision: string): Promise<Chapter> {
    const base = await store.read();
    const upload = find(base, operationId);
    if (upload?.status === "committed") return upload.chapter;
    if (upload?.status !== "reserved") throw new Error("Operation has no active reservation");
    // PostgreSQL advances the revision by one when the reservation itself commits.
    const reservationOnly = upload.decisionRevision !== undefined
      && expectedRevision === upload.decisionRevision
      && base.revision === (BigInt(upload.decisionRevision) + BigInt(1)).toString();
    if (!reservationOnly && base.revision !== expectedRevision) throw new CatalogConflict();
    if (!await drive.isComplete(upload)) throw new Error("Staged upload is incomplete");

    const index = structuredClone(base.index);
    const parent = index.mangas.find(({ slug, folderId }) => slug === upload.mangaSlug && folderId === upload.parentId);
    if (!parent) throw new Error("Upload target changed");
    const { chapter } = upload;
    parent.chapters = parent.chapters.filter((item) =>
      item.slug !== chapter.slug || (item.language ?? "und") !== (chapter.language ?? "und"));
    parent.chapters.push(chapter);
    parent.updatedAt = new Date().toISOString();
    const next = prepareCatalogUpdate(base, index, operationId);
    next.uploads = stateWithUpload(base, { ...upload, status: "committed" }).uploads;
    if (await store.compareAndSwap(base.revision, next)) return chapter;
    const latest = find(await store.read(), operationId);
    if (latest?.status === "committed") return latest.chapter;
    throw new CatalogConflict();
  }

  async function abort(operationId: string): Promise<UploadReservation["status"]> {
    const base = await store.read();
    const upload = find(base, operationId);
    if (!upload) throw new Error("Unknown operation ID");
    if (upload.status !== "reserved") return upload.status;
    const next = stateWithUpload(base, { ...upload, status: "aborted" });
    if (!await store.compareAndSwap(base.revision, next)) throw new CatalogConflict();
    return "aborted";
  }

  async function clean(operationId: string): Promise<boolean> {
    const base = await store.read();
    const upload = find(base, operationId);
    if (upload?.status === "cleaned") return true;
    if (upload?.status !== "aborted") return false;
    const live = catalogReferences(base.index);
    if (upload.assetIds.some((id) => live.has(id))) return false;
    if (!await drive.fenceAndTrash(upload, base.index)) return false;
    return store.compareAndSwap(base.revision, stateWithUpload(base, { ...upload, status: "cleaned" }));
  }

  return { reserve, stage, finalize, abort, clean };
}
