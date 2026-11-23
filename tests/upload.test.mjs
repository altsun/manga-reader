import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

test("upload and finalization check the destination against the manga's live Drive hierarchy", async () => {
  const folder = (parent) => ({ mimeType: "application/vnd.google-apps.folder", parents: [parent], trashed: false });
  const folders = {
    book: folder("root"),
    chapter: folder("book"),
    foreign: folder("other"),
    trashed: { ...folder("book"), trashed: true },
    shortcut: { ...folder("book"), mimeType: "application/vnd.google-apps.shortcut" },
    movedBook: folder("outside"),
  };
  const env = { rootFolderId: "root" };
  const drive = loadTs("src/lib/drive.ts", { "server-only": {}, "./env": { env } }, {
    Headers,
    fetch: async (url) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "test-token", expires_in: 3600 });
      }
      const id = new URL(url).pathname.split("/").at(-1);
      return id in folders ? Response.json(folders[id]) : new Response(null, { status: 404 });
    },
  });
  const uploads = [];
  const manifests = [];
  const index = { mangas: [
    { slug: "book", folderId: "book", chapters: [] },
    { slug: "moved", folderId: "movedBook", chapters: [] },
  ] };
  let indexWrites = 0;
  const common = {
    "@/lib/auth": { guardAdminApi: async () => null },
    "@/lib/env": { env },
    "@/lib/drive": {
      ...drive,
      createUploadSession: async ({ parentId }) => { uploads.push(parentId); return "https://example.test/upload"; },
      saveJson: async (_pages, { parentId }) => { manifests.push(parentId); return "manifest"; },
    },
    "@/lib/manga-index": {
      readIndexFresh: async () => index,
      updateIndex: async (mutate) => {
        const result = await mutate(index);
        indexWrites++;
        return result;
      },
    },
  };
  const { POST } = loadTs("src/app/api/admin/upload-session/route.ts", common);
  const slug = loadTs("src/lib/slug.ts");
  const languages = loadTs("src/lib/languages.ts", { "./slug": slug });
  const { PUT } = loadTs("src/app/api/admin/manga/[slug]/chapters/route.ts", {
    ...common, "@/lib/slug": slug, "@/lib/languages": languages,
  });
  const upload = (mangaSlug, folderId) => POST(new Request("https://example.test", {
    method: "POST", body: JSON.stringify({ mangaSlug, folderId, name: "page.webp", mimeType: "image/webp" }),
  }));
  const finalize = (mangaSlug, folderId) => PUT(new Request("https://example.test", {
    method: "PUT", body: JSON.stringify({ folderId, number: 1, pages: [{ id: "page", w: 1, h: 1 }] }),
  }), { params: Promise.resolve({ slug: mangaSlug }) });

  for (const id of ["foreign", "trashed", "shortcut", "missing"]) {
    assert.equal((await upload("book", id)).status, 403, id);
    assert.equal((await finalize("book", id)).status, 403, id);
  }
  assert.equal((await upload("moved", "movedBook")).status, 403);
  assert.equal((await finalize("moved", "chapter")).status, 403);
  assert.equal((await upload("missing", "chapter")).status, 404);
  assert.equal((await finalize("missing", "chapter")).status, 404);
  assert.equal((await finalize("book", "book")).status, 403);
  assert.deepEqual(uploads, []);
  assert.deepEqual(manifests, []);
  assert.equal(indexWrites, 0);

  assert.equal((await upload("book", "book")).status, 200);
  assert.equal((await upload("book", "chapter")).status, 200);
  assert.equal((await finalize("book", "chapter")).status, 200);
  assert.deepEqual(uploads, ["book", "chapter"]);
  assert.deepEqual(manifests, ["chapter"]);
  assert.equal(indexWrites, 1);
  assert.equal(index.mangas[0].chapters[0].folderId, "chapter");
});

test("catalog API writes use the shared browser lock while image sessions and reads do not", async () => {
  const locks = [];
  const { api } = loadTs("src/lib/client/upload.ts", { "./process-images": {} }, {
    navigator: { locks: { request: async (name, send) => { locks.push(name); return send(); } } },
    fetch: async () => Response.json({ ok: true }),
  });
  await api("/api/admin/manga/book", { method: "PATCH", body: { title: "Updated" } });
  await api("/api/admin/manga/book/chapters", { method: "PUT", body: {} });
  await api("/api/admin/upload-session", { method: "POST", body: {} });
  await api("/api/admin/crawl/manga", { method: "GET" });
  assert.deepEqual(locks, ["manga-index", "manga-index"]);
});

test("image encoding works when OffscreenCanvas is unavailable", async () => {
  let closed = false;
  const { processImage } = loadTs("src/lib/client/process-images.ts", { fflate: {} }, {
    Blob,
    createImageBitmap: async () => ({ width: 100, height: 200, close: () => { closed = true; } }),
    document: { createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toBlob: (done, type) => done(new Blob(["image"], { type })),
    }) },
  });
  const pages = await processImage(new Blob(["image"]));
  assert.equal(pages.length, 1);
  assert.equal(pages[0].blob.type, "image/webp");
  assert.equal(closed, true);
});
