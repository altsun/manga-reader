import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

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
