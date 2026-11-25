import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const now = "2026-01-01T00:00:00Z";
function syntheticIndex() {
  return { version: 1, updatedAt: now, mangas: [{ slug: "book", title: "Old", description: "Old", genres: [], folderId: "book-folder", coverFileId: "cover", createdAt: now, updatedAt: now, chapters: [
    { slug: "en-1", number: 1, language: "en", title: "", folderId: "en", pagesFileId: "en-pages", pageCount: 1, createdAt: now },
    { slug: "vi-1", number: 1, language: "vi", title: "", folderId: "vi", pagesFileId: "vi-pages", pageCount: 1, createdAt: now },
  ] }] };
}
function gate() {
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  return { wait, release };
}
function replaceEn(index, id) {
  const chapter = index.mangas[0].chapters.find((c) => c.language === "en");
  chapter.folderId = id;
  chapter.pagesFileId = `${id}-pages`;
}
function deleteEn(index) {
  index.mangas[0].chapters = index.mangas[0].chapters.filter((c) => c.language !== "en");
}
function driveFixture() {
  let state = syntheticIndex();
  const events = [], trashed = new Set(), logs = [];
  let failSave = false, loseSaveAck = false, failTrash = false;
  const drive = {
    findFileId: async () => "index",
    downloadText: async () => JSON.stringify(state),
    saveJson: async (next) => {
      if (failSave) throw new Error("save failed");
      state = structuredClone(next); events.push("save");
      if (loseSaveAck) throw new Error("lost save acknowledgement");
      return "index";
    },
    trashFile: async (id) => {
      events.push(`trash:${id}`);
      if (failTrash) throw new Error("trash failed");
      trashed.add(id);
    },
  };
  const instance = () => loadTs("src/lib/manga-index.ts", {
    "server-only": {}, "next/cache": { unstable_cache: (fn) => fn, revalidateTag() {} },
    "./env": { env: { rootFolderId: "root" } }, "./languages": loadTs("src/lib/languages.ts"), "./drive": drive,
  }, { console: { error: (...args) => logs.push(args) } });
  return { a: instance(), b: instance(), state: () => state, trashed, events, logs,
    failSave: () => { failSave = true; }, loseSaveAck: () => { loseSaveAck = true; }, failTrash: () => { failTrash = true; } };
}
// Start A with a stale snapshot, let B finish including cleanup, then release A.
async function staleLast(f, mutateA, mutateB) {
  const entered = gate(), resume = gate();
  const a = f.a.updateIndex(async (index) => { entered.release(); await resume.wait; mutateA(index); });
  await entered.wait;
  try { await f.b.updateIndex(mutateB); } finally { resume.release(); }
  await a;
}

test("legacy reproducer: independent module instances lose a non-overlapping edit", async () => {
  const f = driveFixture();
  assert.notEqual(f.a.updateIndex, f.b.updateIndex);
  await staleLast(f, (i) => { i.mangas[0].title = "New title"; }, (i) => { i.mangas[0].description = "New description"; });
  assert.equal(f.state().mangas[0].title, "New title");
  assert.equal(f.state().mangas[0].description, "Old"); // defect, not desired behavior
});

test("legacy reproducer: stale edit restores reference to a replaced and trashed chapter", async () => {
  const f = driveFixture();
  await staleLast(f, (i) => { i.mangas[0].title = "New title"; }, (i) => replaceEn(i, "new-en"));
  assert.equal(f.state().mangas[0].chapters[0].folderId, "en");
  assert.ok(f.trashed.has("en"));
  assert.ok(!f.state().mangas[0].chapters.some((c) => c.folderId === "new-en"));
});

test("legacy reproducer: stale edit resurrects a deleted and trashed chapter", async () => {
  const f = driveFixture();
  await staleLast(f, (i) => { i.mangas[0].description = "edited"; }, deleteEn);
  assert.ok(f.state().mangas[0].chapters.some((c) => c.folderId === "en"));
  assert.ok(f.trashed.has("en"));
});

test("legacy reproducer: concurrent replacements leak the intermediate chapter", async () => {
  const f = driveFixture();
  await staleLast(f, (i) => replaceEn(i, "a-en"), (i) => replaceEn(i, "b-en"));
  assert.equal(f.state().mangas[0].chapters[0].folderId, "a-en");
  assert.ok(!f.trashed.has("b-en")); // committed then lost, no cleanup candidate
});

test("legacy: failure before saving does not trash old chapter", async () => {
  const f = driveFixture(); f.failSave();
  await assert.rejects(f.a.updateIndex(deleteEn), /save failed/);
  assert.equal(f.state().mangas[0].chapters.length, 2);
  assert.deepEqual(f.events, []);
});

test("legacy reproducer: lost save acknowledgement leaves removed chapter without cleanup", async () => {
  const f = driveFixture(); f.loseSaveAck();
  await assert.rejects(f.a.updateIndex(deleteEn), /lost save acknowledgement/);
  assert.equal(f.state().mangas[0].chapters.length, 1);
  assert.deepEqual(f.events, ["save"]);
  assert.ok(!f.trashed.has("en"));
});

test("legacy reproducer: failed trash after save is logged, not queued for recovery", async () => {
  const f = driveFixture(); f.failTrash();
  await f.a.updateIndex(deleteEn);
  await f.b.updateIndex((i) => { i.mangas[0].title = "next"; });
  assert.equal(f.state().mangas[0].chapters.length, 1);
  assert.deepEqual(f.events, ["save", "trash:en", "save"]);
  assert.equal(f.logs.length, 1);
  assert.ok(!f.trashed.has("en"));
});

function txFixture() {
  let state = { revision: "0", index: syntheticIndex(), retirements: [] };
  let failure = null;
  const events = [], trashed = new Set();
  // Two distinct modules, each with a separate adapter, share one atomic fake database.
  const loadCatalog = () => loadTs("src/lib/catalog-transaction.ts", {}, { structuredClone });
  const sqlModule = () => loadTs("src/lib/catalog-postgres.ts");
  const query = async (text, params) => {
    if (text.startsWith("SELECT revision::text")) return [{ revision: state.revision, state: structuredClone({ index: state.index, retirements: state.retirements }) }];
    assert.match(text, /UPDATE manga_catalog_experiment SET revision = revision \+ 1, state = \$2::jsonb WHERE singleton = true AND revision = \$1::bigint RETURNING/);
    const [revision, json] = params;
    if (state.revision !== revision) { events.push("conflict"); return []; }
    const fail = failure; failure = null;
    if (fail === "before") throw new Error("before commit");
    state = { ...JSON.parse(json), revision: String(BigInt(revision) + 1n) }; events.push("commit");
    if (fail === "after") throw new Error("lost commit acknowledgement");
    return [{ revision: state.revision }];
  };
  const make = () => {
    const m = loadCatalog(); const store = sqlModule().createPostgresCatalogStore(query);
    return { ...m.createTransactionalCatalog(store), recover: (id, fn) => m.recoverRetirement(store, id, fn), store };
  };
  const trash = async (candidate) => { events.push(`trash:${candidate.id}`); trashed.add(candidate.id); return true; };
  return { a: make(), b: make(), restart: make, state: () => state, events, trashed, trash, fail: (when) => { failure = when; } };
}
async function conflictLast(f, mutateA, mutateB) {
  const entered = gate(), resume = gate();
  const a = f.a.updateIndex(async (index) => { entered.release(); await resume.wait; return mutateA(index); });
  const rejected = assert.rejects(a, { name: "CatalogConflict" });
  await entered.wait;
  try { await f.b.updateIndex(mutateB); } finally { resume.release(); }
  await rejected;
}

test("CAS: concurrent independent edits reject stale writer; explicit fresh edit preserves both", async () => {
  const f = txFixture();
  let calls = 0;
  await conflictLast(f, (i) => { calls++; i.mangas[0].title = "New title"; }, (i) => { i.mangas[0].description = "New description"; });
  assert.equal(calls, 1); // callback may have side effects: no automatic replay
  assert.equal(f.state().index.mangas[0].title, "Old");
  await f.a.updateIndex((i) => { i.mangas[0].title = "New title"; });
  assert.equal(f.state().index.mangas[0].title, "New title");
  assert.equal(f.state().index.mangas[0].description, "New description");
});

test("CAS: stale metadata edit cannot restore replaced chapter; both languages preserved", async () => {
  const f = txFixture();
  await conflictLast(f, (i) => { i.mangas[0].title = "edit"; }, (i) => replaceEn(i, "new-en"));
  assert.deepEqual(f.state().index.mangas[0].chapters.map((c) => c.folderId), ["new-en", "vi"]);
  assert.deepEqual(f.state().retirements.map((r) => r.id), ["en", "en-pages"]);
  assert.deepEqual(f.events, ["commit", "conflict"]);
  assert.equal(f.trashed.size, 0);
});

test("CAS: stale metadata edit cannot resurrect deleted chapter", async () => {
  const f = txFixture();
  await conflictLast(f, (i) => { i.mangas[0].description = "edit"; }, deleteEn);
  assert.deepEqual(f.state().index.mangas[0].chapters.map((c) => c.folderId), ["vi"]);
  assert.deepEqual(f.state().retirements.map((r) => r.id), ["en", "en-pages"]);
});

test("CAS: two replacements do not silently lose a committed version; explicit replacement retires prior winner", async () => {
  const f = txFixture();
  await conflictLast(f, (i) => replaceEn(i, "a-en"), (i) => replaceEn(i, "b-en"));
  assert.equal(f.state().index.mangas[0].chapters[0].folderId, "b-en");
  await f.a.updateIndex((i) => replaceEn(i, "a-en"));
  assert.equal(f.state().index.mangas[0].chapters[0].folderId, "a-en");
  assert.deepEqual(f.state().retirements.map((r) => r.id), ["en", "en-pages", "b-en", "b-en-pages"]);
});

test("CAS: replace racing delete does not restore a stale chapter", async () => {
  const f = txFixture();
  await conflictLast(f, (i) => replaceEn(i, "new-en"), deleteEn);
  assert.deepEqual(f.state().index.mangas[0].chapters.map((c) => c.folderId), ["vi"]);
  assert.equal(f.trashed.size, 0);
});

test("CAS: failed commit preserves catalog and creates no retirement", async () => {
  const f = txFixture(); f.fail("before");
  await assert.rejects(f.a.updateIndex(deleteEn), /before commit/);
  assert.equal(f.state().index.mangas[0].chapters.length, 2);
  assert.deepEqual(f.state().retirements, []);
  assert.deepEqual(f.events, []);
});

test("CAS: lost commit acknowledgement persists retirement for a restarted worker", async () => {
  const f = txFixture(); f.fail("after");
  await assert.rejects(f.a.updateIndex(deleteEn), /lost commit acknowledgement/);
  assert.deepEqual(f.state().index.mangas[0].chapters.map((c) => c.folderId), ["vi"]);
  assert.equal(f.state().retirements[0].cleanedAt, null);
  assert.equal(await f.restart().recover("en", f.trash), "done");
  assert.ok(f.trashed.has("en"));
  assert.ok(f.state().retirements[0].cleanedAt);
});

test("outbox: cleanup failure is retryable from a new instance", async () => {
  const f = txFixture(); await f.a.updateIndex(deleteEn);
  await assert.rejects(f.b.recover("en", async () => { throw new Error("Drive unavailable"); }), /Drive unavailable/);
  assert.equal(f.state().retirements[0].cleanedAt, null);
  assert.equal(await f.restart().recover("en", f.trash), "done");
  assert.equal(await f.restart().recover("en", f.trash), "done");
  assert.deepEqual(f.events, ["commit", "trash:en", "commit"]);
});

test("outbox: cleanup side effect succeeded but acknowledgement failed; retry is idempotent", async () => {
  const f = txFixture(); await f.a.updateIndex(deleteEn);
  f.fail("before");
  await assert.rejects(f.b.recover("en", f.trash), /before commit/);
  assert.ok(f.trashed.has("en"));
  assert.equal(f.state().retirements[0].cleanedAt, null);
  assert.equal(await f.restart().recover("en", f.trash), "done");
  assert.equal(f.trashed.size, 1);
  assert.deepEqual(f.events, ["commit", "trash:en", "trash:en", "commit"]);
});

test("outbox: cleanup cannot overwrite newer metadata; pending status survives conflict", async () => {
  const f = txFixture(); await f.a.updateIndex(deleteEn);
  const entered = gate(), resume = gate();
  const work = f.b.recover("en", async (candidate) => { entered.release(); await resume.wait; return f.trash(candidate); });
  await entered.wait;
  try { await f.a.updateIndex((i) => { i.mangas[0].title = "new"; }); } finally { resume.release(); }
  assert.equal(await work, "pending");
  assert.equal(f.state().index.mangas[0].title, "new");
  assert.equal(f.state().retirements[0].cleanedAt, null);
  assert.equal(await f.restart().recover("en", f.trash), "done");
  assert.equal(f.state().index.mangas[0].title, "new");
});

test("outbox: retirement cannot be reused before or after cleanup", async () => {
  const f = txFixture(); const old = syntheticIndex().mangas[0].chapters[0];
  await f.a.updateIndex(deleteEn);
  const restore = (i) => { i.mangas[0].chapters.push(old); };
  await assert.rejects(f.b.updateIndex(restore), /Retired reference cannot be reused/);
  await f.b.recover("en", f.trash);
  await assert.rejects(f.restart().updateIndex(restore), /Retired reference cannot be reused/);
});

test("outbox: unsafe or unverified ownership defers cleanup", async () => {
  const f = txFixture(); await f.a.updateIndex((i) => { i.mangas = []; });
  assert.deepEqual(f.state().retirements.map((r) => r.id), ["book-folder", "cover", "en", "en-pages", "vi", "vi-pages"]);
  assert.equal(await f.b.recover("book-folder", async () => false), "deferred");
  assert.equal(f.state().retirements[0].cleanedAt, null);
  assert.equal(f.trashed.size, 0);
});

test("CAS: duplicate references and changed ownership rejected", async () => {
  const f = txFixture();
  await assert.rejects(f.a.updateIndex((i) => { i.mangas[0].coverFileId = "en"; }), /duplicate catalog reference/);
  await assert.rejects(f.a.updateIndex((i) => { i.mangas[0].coverFileId = "en-pages"; deleteEn(i); }), /cannot change ownership/);
  assert.deepEqual(f.events, []);
});

test("SQL adapter: empty or malformed database state fails closed", async () => {
  const { createPostgresCatalogStore } = loadTs("src/lib/catalog-postgres.ts");
  await assert.rejects(createPostgresCatalogStore(async () => []).read(), /not initialized/);
  await assert.rejects(createPostgresCatalogStore(async () => [{ revision: "0", state: {} }]).read(), /Invalid catalog state/);
});
