import type { UploadReservation } from "./catalog-upload";
import type { MangaCreationReservation } from "./catalog-manga-create";
import type { MangaIndex } from "./types";

/** Offline prototype: intentionally NOT wired to any route or Drive client. */
export type CatalogReference = {
  id: string;
  kind: "manga-folder" | "chapter-folder" | "cover" | "pages-json";
  parentId: string | null;
};
export type Retirement = CatalogReference & { retiredAt: string; cleanedAt: string | null };
type Reservation = UploadReservation | MangaCreationReservation;
export type ReservationStatus = "reserved" | "committed" | "aborted" | "cleaned";
export type CatalogState = { index: MangaIndex; retirements: Retirement[]; uploads?: Reservation[] };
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

export interface ReservationDrive<T> {
  /** Stage idempotently by operation ID and reject writes after fencing. */
  stage(reservation: T): Promise<void>;
  /** Verify the staged manifest, including ownership and ancestry. */
  isComplete(reservation: T): Promise<boolean>;
  /**
   * Fence further writes and atomically verify and trash only this operation's assets.
   * Include live page references and folder descendants. False leaves cleanup pending.
   */
  fenceAndTrash(reservation: T, live: MangaIndex): Promise<boolean>;
}

export function recordReservation(state: CatalogState, reservation: Reservation): CatalogState {
  return {
    index: state.index,
    retirements: state.retirements,
    uploads: [...(state.uploads ?? []).filter(({ operationId }) => operationId !== reservation.operationId), reservation],
  };
}

export function assertAvailableAssets(base: CatalogSnapshot, assetIds: string[]) {
  const unavailable = new Set([
    ...catalogReferences(base.index).keys(),
    ...base.retirements.map(({ id }) => id),
    ...(base.uploads ?? []).flatMap((reservation) => reservation.assetIds),
  ]);
  if (assetIds.some((id) => unavailable.has(id))) throw new Error("Reserved asset ID already in use");
}

export function createReservationLifecycle<T extends Reservation, Receipt>(
  store: CatalogStore,
  drive: ReservationDrive<T>,
  matches: (reservation: Reservation) => reservation is T,
  apply: (index: MangaIndex, reservation: T) => void,
  receipt: (reservation: T) => Receipt,
) {
  function find(base: CatalogSnapshot, operationId: string): T | undefined {
    const reservation = base.uploads?.find((item) => item.operationId === operationId);
    if (!reservation) return undefined;
    if (!matches(reservation)) throw new Error("Operation ID already belongs to a different operation");
    return reservation;
  }

  async function stage(operationId: string): Promise<void> {
    const reservation = find(await store.read(), operationId);
    if (reservation?.status === "committed") return;
    if (reservation?.status !== "reserved") throw new Error("Operation has no active reservation");
    await drive.stage(reservation);
  }

  async function finalize(operationId: string, expectedRevision: string): Promise<Receipt> {
    const base = await store.read();
    const reservation = find(base, operationId);
    if (reservation?.status === "committed") return receipt(reservation);
    if (reservation?.status !== "reserved") throw new Error("Operation has no active reservation");
    const decisionRevision = reservation.decisionRevision;
    const reservationOnly = decisionRevision !== undefined && expectedRevision === decisionRevision
      && base.revision === (BigInt(decisionRevision) + BigInt(1)).toString();
    if (!reservationOnly && base.revision !== expectedRevision) throw new CatalogConflict();
    if (!await drive.isComplete(reservation)) throw new Error("Staged reservation is incomplete");

    const index = structuredClone(base.index);
    apply(index, reservation);
    const next = recordReservation(prepareCatalogUpdate(base, index, operationId), {
      ...reservation, status: "committed",
    });
    if (await store.compareAndSwap(base.revision, next)) return receipt(reservation);
    const latest = find(await store.read(), operationId);
    if (latest?.status === "committed") return receipt(latest);
    throw new CatalogConflict();
  }

  async function abort(operationId: string): Promise<ReservationStatus> {
    const base = await store.read();
    const reservation = find(base, operationId);
    if (!reservation) throw new Error("Unknown operation ID");
    if (reservation.status !== "reserved") return reservation.status;
    const next = recordReservation(base, { ...reservation, status: "aborted" });
    if (!await store.compareAndSwap(base.revision, next)) throw new CatalogConflict();
    return "aborted";
  }

  async function clean(operationId: string): Promise<boolean> {
    const base = await store.read();
    const reservation = find(base, operationId);
    if (reservation?.status === "cleaned") return true;
    if (reservation?.status !== "aborted") return false;
    const live = catalogReferences(base.index);
    if (reservation.assetIds.some((id) => live.has(id))) return false;
    if (!await drive.fenceAndTrash(reservation, base.index)) return false;
    return store.compareAndSwap(base.revision, recordReservation(base, { ...reservation, status: "cleaned" }));
  }

  return { find, stage, finalize, abort, clean };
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
