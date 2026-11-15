import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

// Compile the isolated adapter with the project's existing TypeScript dependency.
function load(file, dependencies = {}) {
  return loadTs(`src/lib/crawlers/${file}.ts`, dependencies);
}
const errors = load("error");
const base = load("base", { "./error": errors });
const { mangadex } = load("mangadex", { "./error": errors, "./base": base });
const id = "c16a96d3-75aa-4617-a535-4f0ffe1e95c5";
const url = new URL(`https://mangadex.org/title/${id}/example`);
const chapterUrl = new URL(`https://mangadex.org/chapter/${id}`);
const entry = (chapter, overrides = {}) => ({
  id, relationships: [{ type: "manga", id }],
  attributes: { chapter, title: "Extra", translatedLanguage: "en", externalUrl: null, pages: 8, ...overrides },
});
const response = (data) => Response.json({ result: "ok", ...data });

function transport(fetch) {
  return loadTs("src/lib/crawlers/index.ts", {
    "server-only": {},
    "./truyenqq": { truyenqq: { name: "TruyenQQ", matches: (url) => url.hostname === "truyenqq.com.vn" } },
    "./truyenqqko": { truyenqqko: { name: "TruyenQQko", matches: () => false } },
    "./mangadex": { mangadex },
    "./truyenvn": { truyenvn: { name: "TruyenVN", matches: () => false } },
    "./error": load("error"),
    "./public-fetch": { publicFetch: (url, headers, signal) => fetch(url, { headers, signal }) },
  }, { fetch, AbortSignal });
}

test("MangaDex metadata, feed and chapter requests identify the app instead of impersonating Chrome", async () => {
  const paths = [];
  const crawler = transport(async (request, options) => {
    paths.push(request.pathname);
    // Reproduce MangaDex's response to browser impersonation.
    if (options.headers["User-Agent"].includes("Mozilla/")) {
      return new Response("Bot challenge not passed, refresh this page.", { status: 403 });
    }
    assert.match(options.headers["User-Agent"], /^MangaReader\//);
    assert.equal(request.origin, "https://api.mangadex.org");
    if (request.pathname.endsWith("/feed")) return response({ total: 1, data: [entry("1")] });
    if (request.pathname.startsWith("/chapter/")) return response({ data: entry("1") });
    if (request.pathname.startsWith("/at-home/server/")) {
      return response({ baseUrl: "https://assigned.mangadex.network", chapter: { hash: "hash", data: ["01.jpg"] } });
    }
    return response({ data: { attributes: { title: { en: "Title" } } } });
  });
  const manga = await crawler.fetchManga(chapterUrl.href, "en");
  assert.equal(manga.chapters.length, 1);
  const images = await crawler.fetchChapterImages(manga.chapters[0].url);
  assert.equal(images[0], "https://assigned.mangadex.network/data/hash/01.jpg");
  assert.deepEqual(paths, [`/chapter/${id}`, `/manga/${id}`, `/manga/${id}/feed`, `/chapter/${id}`, `/at-home/server/${id}`]);
});

test("MangaDex image downloads keep the app identity and other sources keep their browser headers", async () => {
  const crawler = transport(async (request, options) => {
    assert.equal(request.href, "https://cdn.example/01.jpg");
    const isMangaDex = options.headers.Referer === "https://mangadex.org/";
    assert.match(options.headers["User-Agent"], isMangaDex ? /^MangaReader\// : /^Mozilla\//);
    assert.equal(options.headers.Referer, isMangaDex ? "https://mangadex.org/" : "https://truyenqq.com.vn/");
    return new Response("image", { headers: { "Content-Type": "image/jpeg" } });
  });
  assert.equal((await crawler.fetchImage("https://cdn.example/01.jpg", chapterUrl.href)).status, 200);
  assert.equal((await crawler.fetchImage("https://cdn.example/01.jpg", "https://truyenqq.com.vn/book")).status, 200);
});

test("English feed is paginated, sorted, and excludes chapters without downloadable pages", async () => {
  const offsets = [];
  const fetchSource = async (request) => {
    assert.equal(request.origin, "https://api.mangadex.org");
    if (!request.pathname.endsWith("/feed")) return response({ data: { attributes: { title: { "ja-ro": "Title" } } } });
    assert.deepEqual(request.searchParams.getAll("translatedLanguage[]"), ["en"]);
    assert.equal(request.searchParams.get("includeExternalUrl"), "0");
    assert.equal(request.searchParams.get("includeEmptyPages"), "0");
    const offset = Number(request.searchParams.get("offset"));
    offsets.push(offset);
    return response({ total: 8, data: offset === 0
      ? [entry("51.8"), entry("2", { translatedLanguage: "vi" }), entry("3", { externalUrl: "https://example.com" }), entry(null)]
      : [entry("1"), entry("4", { isUnavailable: true }), entry("5", { pages: 0 }), entry("Bonus")] });
  };
  const manga = await mangadex.fetchManga(url, fetchSource);
  assert.equal(manga.url, `https://mangadex.org/title/${id}`);
  assert.equal(manga.title, "Title");
  assert.equal(JSON.stringify(manga.chapters.map((c) => c.number)), "[1,51.8]");
  assert.deepEqual(offsets, [0, 4]);
});

test("chapter links resolve to their manga", async () => {
  const manga = await mangadex.fetchManga(chapterUrl, async (request) => {
    if (request.pathname.startsWith("/chapter/")) return response({ data: entry("1") });
    if (request.pathname.endsWith("/feed")) return response({ total: 1, data: [entry("1")] });
    return response({ data: { attributes: { title: { en: "English title" } } } });
  });
  assert.equal(manga.title, "English title");
  assert.equal(manga.chapters.length, 1);
});

test("image URLs use the assigned CDN and preserve page order", async () => {
  const images = await mangadex.fetchChapterImages(chapterUrl, async (request) => {
    if (request.pathname.startsWith("/chapter/")) return response({ data: entry("51.8") });
    assert.equal(request.pathname, `/at-home/server/${id}`);
    return response({ baseUrl: "https://assigned.mangadex.network", chapter: { hash: "hash", data: ["02.png", "01.jpg"] } });
  });
  assert.equal(JSON.stringify(images), JSON.stringify([
    "https://assigned.mangadex.network/data/hash/02.png", "https://assigned.mangadex.network/data/hash/01.jpg",
  ]));
});

test("invalid links, non-English chapters, and external chapters are rejected", async () => {
  assert.equal(mangadex.matches(new URL("https://mangadex.org.example.com")), false);
  await assert.rejects(mangadex.fetchManga(new URL("https://mangadex.org/title/invalid"), async () => assert.fail()), /uuid/);
  for (const overrides of [{ translatedLanguage: "ja" }, { externalUrl: "https://example.com" }, { pages: 0 }]) {
    await assert.rejects(mangadex.fetchChapterImages(chapterUrl, async () => response({ data: entry("1", overrides) })));
  }
});

test("empty feed and truncated pagination produce errors", async () => {
  for (const total of [0, 2]) {
    await assert.rejects(mangadex.fetchManga(url, async (request) => response(request.pathname.endsWith("/feed")
      ? { total, data: [] } : { data: { attributes: { title: { en: "Title" } } } })));
  }
});

test("Vietnamese selection filters the feed and persists in manga and chapter links", async () => {
  const fetchSource = async (request) => {
    if (!request.pathname.endsWith("/feed")) return response({ data: { attributes: { title: { vi: "Tên tiếng Việt", en: "Title" } } } });
    assert.equal(request.searchParams.get("translatedLanguage[]"), "vi");
    return response({ total: 2, data: [entry("1", { translatedLanguage: "vi" }), entry("2")] });
  };
  const manga = await mangadex.fetchManga(url, fetchSource, "vi");
  assert.equal(manga.title, "Tên tiếng Việt");
  assert.equal(manga.chapters.length, 1);
  assert.equal(manga.url, `https://mangadex.org/title/${id}?language=vi`);
  assert.equal(manga.chapters[0].url, `https://mangadex.org/chapter/${id}?language=vi`);
  const restored = await mangadex.fetchManga(new URL(manga.url), fetchSource);
  assert.equal(restored.chapters[0].url, manga.chapters[0].url);
  const images = await mangadex.fetchChapterImages(new URL(manga.chapters[0].url), async (request) =>
    response(request.pathname.startsWith("/chapter/")
      ? { data: entry("1", { translatedLanguage: "vi" }) }
      : { baseUrl: "https://assigned.mangadex.network", chapter: { hash: "hash", data: ["vi.png"] } }));
  assert.equal(images[0], "https://assigned.mangadex.network/data/hash/vi.png");
});

test("explicit English selection overrides saved Vietnamese choice", async () => {
  const manga = await mangadex.fetchManga(new URL(`${url}?language=vi`), async (request) => {
    if (!request.pathname.endsWith("/feed")) return response({ data: { attributes: { title: { en: "Title" } } } });
    assert.equal(request.searchParams.get("translatedLanguage[]"), "en");
    return response({ total: 1, data: [entry("1")] });
  }, "en");
  assert.equal(manga.url, `https://mangadex.org/title/${id}`);
  assert.equal(manga.chapters[0].url, chapterUrl.href);
});

test("Vietnamese empty feed names the language; invalid choices and mismatched chapters fail", async () => {
  await assert.rejects(mangadex.fetchManga(url, async (request) => response(request.pathname.endsWith("/feed")
    ? { total: 0, data: [] } : { data: { attributes: { title: { en: "Title" } } } }), "vi"), /tiếng Việt/);
  await assert.rejects(mangadex.fetchManga(url, async () => assert.fail(), "ja"), /Chỉ hỗ trợ/);
  await assert.rejects(mangadex.fetchChapterImages(new URL(`${chapterUrl}?language=vi`), async () => response({ data: entry("1") })), /không khớp/);
});
