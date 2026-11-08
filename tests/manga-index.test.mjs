import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

function fixture() {
  let state = { mangas: [{ slug: "book", folderId: "book-folder", coverFileId: "cover", updatedAt: "2026-01-01", chapters: [
    { number: 1, folderId: "en", language: "en" }, { number: 1, folderId: "vi", language: "vi" },
  ] }] };
  let fail = false;
  const events = [];
  const index = loadTs("src/lib/manga-index.ts", {
    "server-only": {}, "next/cache": { unstable_cache: (fn) => fn, revalidateTag() {} },
    "./env": { env: { rootFolderId: "root" } }, "./languages": loadTs("src/lib/languages.ts"),
    "./drive": {
      findFileId: async () => "index", downloadText: async () => JSON.stringify(state),
      saveJson: async (next) => { if (fail) throw new Error("save failed"); state = structuredClone(next); events.push("save"); return "index"; },
      trashFile: async (id) => { events.push(`trash:${id}`); },
    },
  });
  return { ...index, events, state: () => state, fail: (value) => { fail = value; } };
}

test("failed catalog writes preserve old files; the next write can succeed", async () => {
  const f = fixture();
  f.fail(true);
  await assert.rejects(f.updateIndex((index) => { index.mangas = []; }), /save failed/);
  assert.deepEqual(f.events, []);
  assert.equal(f.state().mangas.length, 1);
  f.fail(false);
  await f.updateIndex((index) => { index.mangas[0].chapters[0].folderId = "new-en"; });
  assert.deepEqual(f.events, ["save", "trash:en"]);
});

test("deleting manga and replacing covers clean up only after saving", async () => {
  const f = fixture();
  await f.updateIndex((index) => { index.mangas[0].coverFileId = "new-cover"; });
  assert.deepEqual(f.events, ["save", "trash:cover"]);
  f.events.length = 0;
  await f.updateIndex((index) => { index.mangas = []; });
  assert.equal(f.events[0], "save");
  assert.deepEqual(f.events, ["save", "trash:book-folder"]);
});

test("overlapping writes read the latest saved catalog", async () => {
  const f = fixture();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = f.updateIndex(async (index) => { await gate; index.mangas[0].title = "New title"; });
  const second = f.updateIndex((index) => { index.mangas[0].description = "New description"; });
  release();
  await Promise.all([first, second]);
  assert.equal(f.state().mangas[0].title, "New title");
  assert.equal(f.state().mangas[0].description, "New description");
});
