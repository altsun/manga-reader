import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./load-ts.mjs";

const transaction = loadTs("src/lib/catalog-transaction.ts", {}, { structuredClone });
const { CatalogConflict, createTransactionalCatalog } = transaction;
const dependencies = { "./catalog-transaction": transaction };
const { createCatalogMangaCreations } = loadTs("src/lib/catalog-manga-create.ts", dependencies, { structuredClone });
const { createCatalogUploads } = loadTs("src/lib/catalog-upload.ts", dependencies, { structuredClone });

const initialRevision = "9007199254740993";
const request = {
  operationId: "create-1", parentId: "root", folderId: "folder-1",
  slug: "book", title: "Book", aliases: ["Volume"], description: "", genres: [],
};

function fixture() {
  let state = {
    revision: initialRevision,
    index: { version: 1, updatedAt: "2026-01-01T00:00:00Z", mangas: [] },
    retirements: [],
  };
  let loseAck = false;
  let beforeVerify;
  const store = {
    read: async () => structuredClone(state),
    compareAndSwap: async (revision, next) => {
      if (state.revision !== revision) return false;
      state = { ...structuredClone(next), revision: (BigInt(revision) + 1n).toString() };
      if (loseAck) {
        loseAck = false;
        throw new Error("Lost commit acknowledgement");
      }
      return true;
    },
  };
  const folders = new Map();
  const fenced = new Set();
  let creates = 0;
  const drive = {
    async stage({ operationId, parentId, manga: { folderId } }) {
      if (fenced.has(operationId)) throw new Error("Operation fenced");
      const folder = folders.get(folderId);
      if (folder) {
        if (folder.operationId !== operationId || folder.parentId !== parentId) throw new Error("Foreign folder");
        return;
      }
      folders.set(folderId, { operationId, parentId, children: [] });
      creates++;
    },
    async isComplete({ operationId, parentId, manga: { folderId } }) {
      await beforeVerify?.();
      const folder = folders.get(folderId);
      return folder?.operationId === operationId && folder.parentId === parentId && !folder.children.length;
    },
    async fenceAndTrash({ operationId, parentId, manga: { folderId } }, live) {
      fenced.add(operationId);
      const folder = folders.get(folderId);
      if (!folder) return true;
      if (folder.operationId !== operationId || folder.parentId !== parentId || folder.children.length
          || transaction.catalogReferences(live).has(folderId)) return false;
      folders.delete(folderId);
      return true;
    },
  };
  return {
    store, drive, folders, creates: () => creates,
    first: createCatalogMangaCreations(store, drive, "root"),
    second: createCatalogMangaCreations(store, drive, "root"),
    loseAck: () => { loseAck = true; },
    beforeVerify: (hook) => { beforeVerify = hook; },
  };
}

test("manga reservation rejects a managed folder as its parent", async () => {
  const { store, first, creates } = fixture();
  await first.reserve(request, initialRevision);
  await first.stage(request.operationId);
  await first.finalize(request.operationId, initialRevision);
  const revision = (await store.read()).revision;
  const nested = {
    ...request, operationId: "nested", parentId: request.folderId, folderId: "nested-folder", slug: "nested",
  };
  await assert.rejects(first.reserve(nested, revision), /configured catalog root/);
  await assert.rejects(first.stage(nested.operationId), /no active reservation/);
  assert.equal((await store.read()).revision, revision);
  assert.equal(creates(), 1);
});

test("a changed root blocks staging and finalizing a stored reservation", async () => {
  const { store, drive, first, folders, creates } = fixture();
  await first.reserve(request, initialRevision);
  const moved = createCatalogMangaCreations(store, drive, "new-root");
  await assert.rejects(moved.stage(request.operationId), /configured catalog root/);
  assert.equal(creates(), 0);

  await first.stage(request.operationId);
  await assert.rejects(moved.finalize(request.operationId, initialRevision), /configured catalog root/);
  assert.equal((await store.read()).index.mangas.length, 0);
  assert.equal(await moved.abort(request.operationId), "aborted");
  assert.equal(await moved.clean(request.operationId), true);
  assert.equal(folders.has(request.folderId), false);
});

test("competing operations reserve a slug once and create one folder", async () => {
  const { store, first, second, creates } = fixture();
  const other = { ...request, operationId: "create-2", folderId: "folder-2" };
  const clients = [first, second];
  const outcome = await Promise.allSettled(clients.map((client, i) =>
    client.reserve(i === 0 ? request : other, initialRevision)));
  const winner = outcome.findIndex(({ status }) => status === "fulfilled");
  assert.equal(outcome.filter(({ status }) => status === "fulfilled").length, 1);
  assert.ok(outcome[1 - winner].reason instanceof CatalogConflict);
  const loserRequest = winner === 0 ? other : request;
  const { value: reservation } = outcome[winner];
  await assert.rejects(
    clients[1 - winner].reserve(loserRequest, (await store.read()).revision), /slug already reserved/,
  );
  await assert.rejects(clients[1 - winner].stage(loserRequest.operationId), /no active reservation/);
  await clients[winner].stage(reservation.operationId);
  await clients[winner].finalize(reservation.operationId, initialRevision);
  await assert.rejects(
    clients[1 - winner].reserve(loserRequest, (await store.read()).revision), /slug already exists/,
  );
  assert.equal(creates(), 1);
  assert.equal((await store.read()).index.mangas.length, 1);
});

test("replay recovers the original receipt after a lost commit response", async () => {
  const { store, first, second, loseAck, creates } = fixture();
  loseAck();
  await assert.rejects(first.reserve(request, initialRevision), /Lost commit acknowledgement/);
  const reservation = await second.reserve(request, initialRevision);
  await assert.rejects(second.reserve({ ...request, title: "Changed" }, initialRevision), /different manga creation/);
  await Promise.all([first.stage(request.operationId), second.stage(request.operationId)]);
  loseAck();
  await assert.rejects(first.finalize(request.operationId, initialRevision), /Lost commit acknowledgement/);
  const revision = (await store.read()).revision;
  assert.deepEqual(await second.finalize(request.operationId, initialRevision), reservation.manga);
  assert.deepEqual((await store.read()).index.mangas, [reservation.manga]);
  assert.equal((await store.read()).revision, revision);
  assert.equal(await second.abort(request.operationId), "committed");
  assert.equal(await second.clean(request.operationId), false);
  assert.equal(creates(), 1);
});

test("a CAS race after Drive verification preserves the staged folder for reconciliation", async () => {
  const { store, first, folders, beforeVerify } = fixture();
  await first.reserve(request, initialRevision);
  await first.stage(request.operationId);
  beforeVerify(async () => {
    beforeVerify(undefined);
    await createTransactionalCatalog(store).updateIndex((index) => {
      index.mangas.push({
        slug: "other", title: "Other", description: "", genres: [], coverFileId: null,
        folderId: "other-folder", createdAt: index.updatedAt, updatedAt: index.updatedAt, chapters: [],
      });
    });
  });
  await assert.rejects(first.finalize(request.operationId, initialRevision), CatalogConflict);
  const snapshot = await store.read();
  assert.equal(snapshot.uploads[0].status, "reserved");
  assert.ok(folders.has(request.folderId));
  assert.deepEqual(snapshot.index.mangas.map(({ slug }) => slug), ["other"]);
  await first.finalize(request.operationId, snapshot.revision);
  assert.equal((await store.read()).index.mangas.length, 2);
});

test("aborted orphan cleanup defers foreign children, fences late writes and tolerates lost acknowledgement", async () => {
  const { store, drive, first, second, folders, loseAck } = fixture();
  const reservation = await first.reserve(request, initialRevision);
  await first.stage(request.operationId);
  assert.equal(await first.clean(request.operationId), false);
  assert.equal(await first.abort(request.operationId), "aborted");
  folders.get(request.folderId).children.push("foreign-child");
  assert.equal(await first.clean(request.operationId), false);
  assert.ok(folders.has(request.folderId));
  folders.get(request.folderId).children.pop();
  loseAck();
  await assert.rejects(first.clean(request.operationId), /Lost commit acknowledgement/);
  assert.equal(await second.clean(request.operationId), true);
  assert.equal(folders.has(request.folderId), false);
  await assert.rejects(drive.stage(reservation), /Operation fenced/);
  await assert.rejects(second.reserve({
    ...request, operationId: "another",
  }, (await store.read()).revision), /asset ID already in use/);
  assert.deepEqual((await store.read()).index.mangas, []);
});

test("chapter and manga creation share operation IDs and folder tombstones", async () => {
  const { store, drive, first } = fixture();
  await first.reserve(request, initialRevision);
  const uploads = createCatalogUploads(store, drive);
  const chapterUpload = {
    operationId: request.operationId, mangaSlug: "book", pageIds: ["page"],
    chapter: { folderId: request.folderId, pagesFileId: "pages", pageCount: 1 },
  };
  await assert.rejects(uploads.reserve(chapterUpload, (await store.read()).revision), /different operation/);
  await first.stage(request.operationId);
  await first.finalize(request.operationId, initialRevision);
  await assert.rejects(uploads.reserve({
    ...chapterUpload, operationId: "chapter-upload",
  }, (await store.read()).revision), /asset ID already in use/);
});
