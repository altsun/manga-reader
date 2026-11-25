import type { UploadReservation } from "./catalog-upload";
import type { MangaIndex } from "./types";

/** Offline prototype: intentionally NOT wired to any route or Drive client. */
export type CatalogReference = {
  id: string;
  kind: "manga-folder" | "chapter-folder" | "cover" | "pages-json";
  parentId: string | null;
};
export type Retirement = CatalogReference & { retiredAt: string; cleanedAt: string | null };
export type CatalogState = { index: MangaIndex; retirements: Retirement[]; uploads?: UploadReservation[] };
export type CatalogSnapshot = CatalogState & { revision: string };
export interface CatalogStore {
  read(): Promise<CatalogSnapshot>;
  /** Atomically persist both catalog and retirement journal; false = definite conflict. */
  compareAndSwap(expectedRevision: string, next: CatalogState): Promise<boolean>;
}

export class CatalogConflict extends Error {
  constructor() { super("Catalog changed; reload and reconcile before retrying"); this.name = "CatalogConflict"; }
}

export function catalogReferences(index: MangaIndex): Map<string, CatalogReference> {
  const refs = new Map<string, CatalogReference>();
  function add(id: string, kind: CatalogReference["kind"], parentId: string | null) {
    if (!id || refs.has(id)) throw new Error(`Invalid or duplicate catalog reference: ${id}`);
    refs.set(id, { id, kind, parentId });
  }
  for (const manga of index.mangas) {
    add(manga.folderId, "manga-folder", null);
    if (manga.coverFileId) add(manga.coverFileId, "cover", manga.folderId);
    for (const chapter of manga.chapters) {
      add(chapter.folderId, "chapter-folder", manga.folderId);
      add(chapter.pagesFileId, "pages-json", chapter.folderId);
    }
  }
  return refs;
}

export function prepareCatalogUpdate(base: CatalogSnapshot, index: MangaIndex, operationId?: string): CatalogState {
  const before = catalogReferences(base.index);
  const after = catalogReferences(index);
  const retired = new Set(base.retirements.map((item) => item.id));
  const reserved = new Set((base.uploads ?? [])
    .filter((upload) => upload.operationId !== operationId)
    .flatMap(({ assetIds }) => assetIds));
  for (const [id, ref] of after) {
    if (!before.has(id) && reserved.has(id)) throw new Error(`Reserved reference cannot be reused: ${id}`);
    if (retired.has(id)) throw new Error(`Retired reference cannot be reused: ${id}`);
    const old = before.get(id);
    if (old && (old.kind !== ref.kind || old.parentId !== ref.parentId)) {
      throw new Error(`Reference cannot change ownership: ${id}`);
    }
  }
  const now = new Date().toISOString();
  index.updatedAt = now;
  index.mangas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const manga of index.mangas) manga.chapters.sort((a, b) => a.number - b.number);
  const removed = [...before.values()].filter(({ id }) => !after.has(id));
  const retirements = [...base.retirements, ...removed.map((ref) => ({ ...ref, retiredAt: now, cleanedAt: null }))];
  return { index, retirements, uploads: base.uploads };
}

/** Use a fresh snapshot for each operation. Never replay a callback with Drive side effects. */
export function createTransactionalCatalog(store: CatalogStore) {
  return {
    async readIndexFresh(): Promise<MangaIndex> { return (await store.read()).index; },
    async updateIndex<T>(mutate: (index: MangaIndex) => T | Promise<T>): Promise<T> {
      const base = await store.read();
      const index = structuredClone(base.index);
      const result = await mutate(index);
      const next = prepareCatalogUpdate(base, index);
      if (!await store.compareAndSwap(base.revision, next)) throw new CatalogConflict();
      // The committed journal is recoverable even if this function immediately dies.
      // No cache invalidation or external cleanup here: integration is deliberately separate.
      return result;
    },
  };
}

/**
 * Mock-only recovery primitive. No production implementation of reviewAndTrash is supplied.
 * The caller MUST verify ownership/ancestry, all live references (including page images),
 * upload reservations and a grace period; it must prevent reuse/reparenting and be idempotent.
 * A false result leaves the candidate pending. Throwing or losing the acknowledgement does too.
 * Tombstones remain even after acknowledgement: a later stale request must not reuse the ID.
 */
export async function recoverRetirement(
  store: CatalogStore,
  id: string,
  reviewAndTrash: (candidate: Retirement, index: MangaIndex) => Promise<boolean>,
): Promise<"missing" | "done" | "deferred" | "pending"> {
  const base = await store.read();
  const candidate = base.retirements.find((item) => item.id === id);
  if (!candidate) return "missing";
  if (candidate.cleanedAt) return "done";
  if (catalogReferences(base.index).has(id)) throw new Error(`Retirement still referenced: ${id}`);
  if (base.uploads?.some((upload) =>
    (upload.status === "reserved" || upload.status === "aborted") && upload.parentId === id)) return "deferred";
  if (!await reviewAndTrash(candidate, base.index)) return "deferred";
  // If another update wins here, retry recovery later, not the catalog mutation.
  const retirements = base.retirements.map((item) => item.id === id ? { ...item, cleanedAt: new Date().toISOString() } : item);
  return await store.compareAndSwap(base.revision, { index: base.index, retirements, uploads: base.uploads }) ? "done" : "pending";
}
