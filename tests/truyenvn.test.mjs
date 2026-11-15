import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const dependencies = {
  "@/lib/slug": loadTs("src/lib/slug.ts"),
  "./html": loadTs("src/lib/crawlers/html.ts"),
  "./error": loadTs("src/lib/crawlers/error.ts"),
};
dependencies["./base"] = loadTs("src/lib/crawlers/base.ts", { "./error": dependencies["./error"] });
const { truyenvn } = loadTs("src/lib/crawlers/truyenvn.ts", dependencies);
const url = new URL("https://truyenvn.my/truyen-tranh/co-ban-nguy-hiem-ban-ben");
const chapter = new URL(`${url}/chapter-1`);
const metadata = '<h1>Cô bạn &amp; bàn bên</h1><meta name="csrf-token" content="token"><script>let dataStory = {"story_id":23777}</script>';

function transport(fetch) {
  return loadTs("src/lib/crawlers/index.ts", {
    "server-only": {},
    "./truyenqq": { truyenqq: { name: "QQ", matches: () => false } },
    "./truyenqqko": { truyenqqko: { name: "QQko", matches: () => false } },
    "./mangadex": { mangadex: { name: "MD", matches: () => false } },
    "./truyenvn": { truyenvn },
    "./error": dependencies["./error"],
    "./public-fetch": { publicFetch: fetch },
  }, { AbortSignal });
}

test("TruyenVN resolves chapter/pasted links and POSTs its session to the chapter API", async () => {
  let calls = 0;
  const crawler = transport(async (request, headers, signal, body) => {
    calls++;
    if (!body) {
      assert.equal(request.href, url.href);
      const response = new Response(metadata);
      response.headers.append("Set-Cookie", "session=abc; Path=/; HttpOnly");
      response.headers.append("Set-Cookie", "csrf=def; Path=/");
      return response;
    }
    assert.equal(request.href, `${url.origin}/webapi/stories/list-chapter`);
    assert.equal(body.toString(), "story_id=23777&_token=token&routeName=story.detail");
    assert.equal(headers.Cookie, "session=abc; csrf=def");
    assert.equal(headers.Referer, url.href);
    assert.equal(headers["Content-Type"], "application/x-www-form-urlencoded");
    return Response.json({ data: { html: ["17", "16.5", "1", "1"].map(n => `<a href=" ${url}/chapter-${n}"> Chapter ${n} </a>`).join("") + '<a href="https://other.example/chapter-2">Chapter 2</a>' } });
  });
  for (const input of [chapter.href, `${url},`, `${url}/`]) {
    const manga = await crawler.fetchManga(input);
    assert.equal(manga.url, url.href);
    assert.equal(manga.title, "Cô bạn & bàn bên");
    assert.equal(manga.language, "vi");
    assert.equal(JSON.stringify(manga.chapters.map(c => c.number)), "[1,16.5,17]");
  }
  assert.equal(calls, 6);
  assert.equal(truyenvn.matches(new URL("https://truyenvn.my.evil.example")), false);
});

test("TruyenVN keeps only chapter images in reading order and downloads without Referer", async () => {
  const crawler = transport(async (request, headers) => {
    if (request.href === chapter.href) return new Response('<img src="logo.png"><img class="wp-manga-chapter-img" src="/01.jpg"><img class="lazy wp-manga-chapter-img" data-src="//cdn.example/02.jpg" src="placeholder.gif"><img class="wp-manga-chapter-img" src=" ">');
    assert.equal(request.href, "https://truyenvn.my/01.jpg");
    assert.equal(headers.Referer, undefined);
    return new Response("image", { headers: { "Content-Type": "image/jpeg" } });
  });
  const images = await crawler.fetchChapterImages(chapter.href);
  assert.equal(JSON.stringify(images), JSON.stringify(["https://truyenvn.my/01.jpg", "https://cdn.example/02.jpg"]));
  assert.equal((await crawler.fetchImage(images[0], chapter.href)).status, 200);
});

test("TruyenVN reports missing metadata, invalid feeds and empty chapters", async () => {
  await assert.rejects(truyenvn.fetchManga(url, async () => new Response("")), /thông tin/);
  for (const data of [{}, { data: { html: "" } }]) {
    await assert.rejects(truyenvn.fetchManga(url, async (request, options) => options?.body ? Response.json(data) : new Response(metadata)), /chương/);
  }
  await assert.rejects(truyenvn.fetchChapterImages(chapter, async () => new Response('<img src="logo.png">')), /ảnh/);
});

test("TruyenVN live sample including image download", { skip: !process.env.TEST_TRUYENVN_LIVE }, async () => {
  const { publicFetch } = loadTs("src/lib/crawlers/public-fetch.ts", {
    "node:dns/promises": await import("node:dns/promises"),
    "node:http": await import("node:http"),
    "node:https": await import("node:https"),
    "node:net": await import("node:net"),
    "node:stream": await import("node:stream"),
    "./error": dependencies["./error"],
  }, { Headers });
  const crawler = transport(publicFetch);
  const manga = await crawler.fetchManga(url.href);
  assert.match(manga.title, /Cô bạn nguy hiểm bàn bên/);
  assert.ok(manga.chapters.some(c => c.number === 16.5));
  const images = await crawler.fetchChapterImages(chapter.href);
  assert.equal(images.length, 19);
  assert.match(images[0], /001\.jpg$/);
  const image = await crawler.fetchImage(images[0], chapter.href);
  const bytes = await image.arrayBuffer();
  assert.ok(bytes.byteLength > 1000);
  console.log(`Live: ${manga.chapters.length} chapters, ${images.length} images, first image ${bytes.byteLength} bytes`);
});


test("HTML crawlers share the base fetch flow, sorting and empty-result errors", async () => {
  const { BaseCrawler } = dependencies["./base"];
  const { truyenqq } = loadTs("src/lib/crawlers/truyenqq.ts", dependencies);
  const { truyenqqko } = loadTs("src/lib/crawlers/truyenqqko.ts", { ...dependencies, "./truyenqq": { numberFromSlug: loadTs("src/lib/crawlers/truyenqq.ts", dependencies).numberFromSlug } });
  for (const [crawler, manga, chapter, marker, links, images] of [
    [truyenqq, "https://truyenqq.com.vn/book", "https://truyenqq.com.vn/book/chapter-2", 'id="chapter-list"', '<a href="/book/chapter-2">Chapter 2</a><a href="/book/chapter-1">Chapter 1</a>', '<div class="reading-content"><div class="inner"><img data-src="/01.jpg"></div></div>'],
    [truyenqqko, "https://truyenqqko.com/truyen-tranh/book-1", "https://truyenqqko.com/truyen-tranh/book-1-chap-2", 'class="list_chapter"', '<a href="/truyen-tranh/book-1-chap-2">Chapter 2</a><a href="/truyen-tranh/book-1-chap-1">Chapter 1</a>', '<div class="chapter_content"><div class="page-chapter"><img data-original="/01.jpg"></div></div>'],
  ]) {
    assert.ok(crawler instanceof BaseCrawler);
    const result = await crawler.fetchManga(new URL(chapter), async request => {
      assert.equal(request.href, manga);
      return new Response(`<h1 itemprop="name">Book</h1><div ${marker}>${links}</div>`);
    });
    assert.equal(result.url, manga);
    assert.equal(result.language, "vi");
    assert.equal(JSON.stringify(result.chapters.map(c => c.number)), "[1,2]");
    const pages = await crawler.fetchChapterImages(new URL(chapter), async () => new Response(images));
    assert.equal(pages[0], new URL("/01.jpg", manga).href);
    await assert.rejects(crawler.fetchManga(new URL(manga), async () => new Response("")), /chương/);
    await assert.rejects(crawler.fetchChapterImages(new URL(chapter), async () => new Response("")), /ảnh/);
  }
});
