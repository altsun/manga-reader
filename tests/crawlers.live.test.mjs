import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const enabled = process.env.TEST_CRAWLERS_LIVE === "1";
const samples = [
  ["TruyenQQ", "https://truyenqq.com.vn/cuong-gia-den-tu-trai-tam-than"],
  ["TruyenQQko", "https://truyenqqko.com/truyen-tranh/van-co-toi-cuong-tong-11262"],
  ["MangaDex", "https://mangadex.org/title/c16a96d3-75aa-4617-a535-4f0ffe1e95c5"],
  ["TruyenVN", "https://truyenvn.my/truyen-tranh/co-ban-nguy-hiem-ban-ben"],
];

async function liveCrawler() {
  const dependencies = {
    "server-only": {},
    "@/lib/slug": loadTs("src/lib/slug.ts"),
    "./html": loadTs("src/lib/crawlers/html.ts"),
    "./error": loadTs("src/lib/crawlers/error.ts"),
  };
  dependencies["./base"] = loadTs("src/lib/crawlers/base.ts", dependencies);
  for (const name of ["dns/promises", "http", "https", "net", "stream"]) {
    dependencies[`node:${name}`] = await import(`node:${name}`);
  }
  dependencies["./public-fetch"] = loadTs("src/lib/crawlers/public-fetch.ts", dependencies, { Headers });
  for (const name of ["truyenqq", "truyenqqko", "mangadex", "truyenvn"]) {
    dependencies[`./${name}`] = loadTs(`src/lib/crawlers/${name}.ts`, dependencies);
  }
  return loadTs("src/lib/crawlers/index.ts", dependencies, { AbortSignal });
}

for (const [name, url] of samples) {
  test(`${name}: live manga, chapters, pages and image download`, { skip: !enabled, timeout: 180_000 }, async () => {
    const crawler = await liveCrawler();
    const manga = await crawler.fetchManga(url);
    assert.ok(manga.title.trim());
    assert.ok(manga.chapters.length > 0);
    assert.ok(manga.chapters.every((chapter, i, chapters) => Number.isFinite(chapter.number) && (i === 0 || chapters[i - 1].number <= chapter.number)));
    const chapter = manga.chapters.find(chapter => chapter.number > 0) ?? manga.chapters[0];
    const images = await crawler.fetchChapterImages(chapter.url);
    assert.ok(images.length > 0);
    for (const image of images) assert.match(new URL(image).protocol, /^https?:$/);
    const response = await crawler.fetchImage(images[0], chapter.url);
    const bytes = await response.arrayBuffer();
    assert.ok(bytes.byteLength > 1000);
    console.log(JSON.stringify({ source: name, title: manga.title, url: manga.url, chapters: manga.chapters.length, chapter: chapter.url, images: images.length, contentType: response.headers.get("content-type"), imageBytes: bytes.byteLength }));
  });
}
