import { assertAvailableAssets, CatalogConflict, createReservationLifecycle, recordReservation } from "./catalog-transaction";
import type { CatalogStore, ReservationDrive, ReservationStatus } from "./catalog-transaction";
import type { Manga, MangaIndex } from "./types";

type MangaCreationRequest = {
  operationId: string;
  parentId: string;
  folderId: string;
  slug: string;
  title: string;
  aliases?: string[];
  description: string;
  genres: string[];
};

export type MangaCreationReservation = {
  kind: "manga-create";
  operationId: string;
  parentId: string;
  assetIds: string[];
  decisionRevision: string;
  status: ReservationStatus;
  manga: Manga;
};

function requestKey(parentId: string, manga: Omit<Manga, "createdAt" | "updatedAt" | "coverFileId" | "chapters">) {
  return JSON.stringify([parentId, manga.folderId, manga.slug, manga.title, manga.aliases, manga.description, manga.genres]);
}

function assertSlugAvailable(index: MangaIndex, slug: string) {
  if (index.mangas.some((manga) => manga.slug === slug)) throw new Error(`Manga slug already exists: ${slug}`);
}

export function createCatalogMangaCreations(
  store: CatalogStore,
  drive: ReservationDrive<MangaCreationReservation>,
  catalogRootId: string,
) {
  if (!catalogRootId.trim()) throw new Error("Catalog root ID is required");
  function assertCatalogRoot(parentId: string) {
    if (parentId !== catalogRootId) throw new Error("Manga parent must be the configured catalog root");
  }

  const { find, ...lifecycle } = createReservationLifecycle<MangaCreationReservation, Manga>(
    store,
    {
      async stage(reservation) {
        assertCatalogRoot(reservation.parentId);
        await drive.stage(reservation);
      },
      async isComplete(reservation) {
        assertCatalogRoot(reservation.parentId);
        return drive.isComplete(reservation);
      },
      // An aborted reservation can still be cleaned up under its original parent.
      fenceAndTrash: (reservation, live) => drive.fenceAndTrash(reservation, live),
    },
    (reservation): reservation is MangaCreationReservation => "kind" in reservation && reservation.kind === "manga-create",
    (index, { manga }) => {
      assertSlugAvailable(index, manga.slug);
      index.mangas.push(manga);
    },
    ({ manga }) => manga,
  );

  async function reserve(request: MangaCreationRequest, decisionRevision: string): Promise<MangaCreationReservation> {
    const { operationId, parentId, folderId, slug, title, aliases, description, genres } = structuredClone(request);
    if ([operationId, parentId, folderId, slug, title].some((value) => !value.trim()) || parentId === folderId) {
      throw new Error("Invalid manga creation manifest");
    }
    assertCatalogRoot(parentId);
    const metadata = { folderId, slug, title, aliases, description, genres };
    const base = await store.read();
    const existing = find(base, operationId);
    if (existing) {
      if (requestKey(existing.parentId, existing.manga) !== requestKey(parentId, metadata)) {
        throw new Error("Operation ID already belongs to a different manga creation");
      }
      return existing;
    }
    if (base.revision !== decisionRevision) throw new CatalogConflict();
    assertSlugAvailable(base.index, slug);
    if (base.uploads?.some((reservation) => "manga" in reservation
      && reservation.status === "reserved" && reservation.manga.slug === slug)) {
      throw new Error(`Manga slug already reserved: ${slug}`);
    }
    const assetIds = [folderId];
    assertAvailableAssets(base, assetIds);
    const now = new Date().toISOString();
    const reservation: MangaCreationReservation = {
      kind: "manga-create", operationId, parentId, assetIds, decisionRevision, status: "reserved",
      manga: { ...metadata, coverFileId: null, chapters: [], createdAt: now, updatedAt: now },
    };
    if (!await store.compareAndSwap(base.revision, recordReservation(base, reservation))) throw new CatalogConflict();
    return reservation;
  }

  return { reserve, ...lifecycle };
}
