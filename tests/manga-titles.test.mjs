import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const titles = loadTs("src/lib/manga-titles.ts");

test("search matches main and alternate titles, accents, case and partial input", () => {
  const manga = { title: "Đảo Hải Tặc", aliases: ["One Piece", "ワンピース"] };
  for (const query of ["dao hai", "  ĐẢO   HẢI  ", "piece", "ONE PIECE", "ワン", "", "   "]) {
    assert.equal(titles.matchesMangaTitle(manga, query), true, query);
  }
  assert.equal(titles.matchesMangaTitle(manga, "Naruto"), false);
  assert.equal(titles.matchesMangaTitle({ title: "Truyện cũ" }, "truyen cu"), true);
});

test("aliases are trimmed and deduplicated while preserving different accented names", () => {
  assert.equal(JSON.stringify(titles.cleanAliases([" ", " One Piece ", "one piece", "Đảo", "Dao", "TITLE"], "Title")),
    JSON.stringify(["One Piece", "Đảo", "Dao"]));
});

function fixture() {
  const state = { mangas: [] };
  let writes = 0;
  const deps = {
    "@/lib/auth": { guardAdminApi: async () => null },
    "@/lib/drive": { createFolder: async () => "folder", trashFile: async () => {} },
    "@/lib/env": { env: { rootFolderId: "root" } },
    "@/lib/manga-index": { updateIndex: async (fn) => { writes++; return fn(state); } },
    "@/lib/slug": loadTs("src/lib/slug.ts"),
    "@/lib/languages": loadTs("src/lib/languages.ts"),
    "@/lib/manga-titles": titles,
  };
  const create = loadTs("src/app/api/admin/manga/route.ts", deps).POST;
  const patch = loadTs("src/app/api/admin/manga/[slug]/route.ts", deps).PATCH;
  const request = (method, body) => new Request("https://reader.test/api", { method, body: JSON.stringify(body) });
  return { state, writes: () => writes,
    create: (body) => create(request("POST", body)),
    patch: (body) => patch(request("PATCH", body), { params: Promise.resolve({ slug: "book" }) }),
  };
}

test("API persists aliases, preserves them on unrelated updates, and supports clearing", async () => {
  const f = fixture();
  assert.equal((await f.create({ title: "Book", aliases: [" Other ", "other", "Book", ""] })).status, 200);
  const manga = f.state.mangas[0];
  assert.equal(JSON.stringify(manga.aliases), '["Other"]');
  assert.equal((await f.patch({ description: "Updated" })).status, 200);
  assert.equal(JSON.stringify(manga.aliases), '["Other"]');
  assert.equal((await f.patch({ title: "Other" })).status, 200);
  assert.equal(manga.slug, "book");
  assert.equal(manga.aliases.length, 0);
  await f.patch({ aliases: ["Another"] });
  assert.equal(titles.matchesMangaTitle(manga, "another"), true);
  await f.patch({ aliases: [] });
  assert.equal(manga.aliases.length, 0);
});

test("invalid aliases return 400 before any writes", async () => {
  const f = fixture();
  for (const aliases of [null, "Other", [123], {}]) {
    assert.equal((await f.create({ title: "Book", aliases })).status, 400);
    assert.equal((await f.patch({ aliases })).status, 400);
  }
  assert.equal(f.writes(), 0);
});

test("legacy API clients can create and update without aliases", async () => {
  const f = fixture();
  assert.equal((await f.create({ title: "Book" })).status, 200);
  delete f.state.mangas[0].aliases;
  assert.equal((await f.patch({ title: "New title" })).status, 200);
  assert.equal(titles.matchesMangaTitle(f.state.mangas[0], "new title"), true);
});

test("malformed metadata cannot be saved into the reader catalog", async () => {
  const f = fixture();
  for (const body of [null, [], { title: 123 }, { title: "Book", genres: "Action" }, { title: "Book", genres: [42] }, { title: "Book", description: {} }]) {
    assert.equal((await f.create(body)).status, 400);
    assert.equal((await f.patch(body)).status, 400);
  }
  assert.equal(f.writes(), 0);
});
