import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./load-ts.mjs";

const imageResponse = loadTs("src/lib/image-response.ts");
const request = new Request("https://reader.example/");
const context = { params: Promise.resolve({ id: "page" }) };
const upstream = (type) => new Response("fixture bytes", { headers: { "Content-Type": type } });

test("both image proxies block SVG and sandbox supported raster responses", async () => {
  let mediaType = "image/svg+xml; charset=utf-8";
  let metadataType = "image/png";
  let downloads = 0;
  const crawler = loadTs("src/app/api/admin/crawl/image/route.ts", {
    "@/lib/auth": { guardAdminApi: async () => null },
    "@/lib/crawlers": { fetchImage: async () => upstream(mediaType) },
    "@/lib/image-response": imageResponse,
  });
  const drive = loadTs("src/app/api/image/[id]/route.ts", {
    "@/lib/drive": {
      DriveError: Error,
      getFileMeta: async () => ({ mimeType: metadataType, parents: ["chapter"], trashed: false }),
      downloadStream: async () => {
        downloads++;
        return upstream(mediaType);
      },
    },
    "@/lib/manga-index": { getKnownFolderIds: async () => new Set(["chapter"]) },
    "@/lib/image-response": imageResponse,
  });

  assert.equal((await crawler.GET(request)).status, 415);
  assert.equal((await drive.GET(request, context)).status, 415);
  metadataType = "image/svg+xml";
  assert.equal((await drive.GET(request, context)).status, 404);
  assert.equal(downloads, 1);

  mediaType = "Image/PNG; charset=binary";
  metadataType = "image/png";
  for (const [response, cache] of [
    [await crawler.GET(request), "private, no-store"],
    [await drive.GET(request, context), "public, max-age=31536000, s-maxage=31536000, immutable"],
  ]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "image/png");
    assert.equal(response.headers.get("Content-Security-Policy"), "sandbox");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(response.headers.get("Cache-Control"), cache);
    assert.equal(await response.text(), "fixture bytes");
  }
});
