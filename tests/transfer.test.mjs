import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./load-ts.mjs";

const protocol = loadTs("src/lib/transfer-protocol.ts", {
  "server-only": {},
  "node:crypto": { createHash, randomBytes: (await import("node:crypto")).randomBytes },
}, { process });
const languages = loadTs("src/lib/languages.ts");

function env(values) {
  const previous = { ...process.env };
  Object.assign(process.env, values);
  return () => {
    for (const key of Object.keys(values)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  };
}

test("transfer CORS accepts only the exact configured translator origin", () => {
  const restore = env({
    MANGA_TRANSLATOR_URL: "https://user.github.io/manga-translator/",
    DATABASE_URL: "postgres://fixture",
  });
  try {
    for (const origin of ["https://user.github.io:444", "https://user.github.io.evil.example", "null", ""]) {
      const headers = new Headers(origin ? { Origin: origin } : {});
      const req = new Request("https://reader.example/api/transfer/redeem", { headers });
      assert.equal(protocol.transferCorsHeaders(req), null);
      assert.equal(protocol.requireTransferOrigin(req), false);
    }
    const allowed = new Request("https://reader.example/api/transfer/redeem", {
      headers: { Origin: "https://user.github.io" },
    });
    const cors = protocol.transferCorsHeaders(allowed);
    assert.equal(cors["Access-Control-Allow-Origin"], "https://user.github.io");
    assert.equal(cors["Access-Control-Allow-Credentials"], undefined);
    assert.equal(cors.Vary, "Origin");
    assert.equal(protocol.transferPreflight(new Request("https://reader.example", {
      method: "OPTIONS", headers: { Origin: "https://user.github.io" },
    })).status, 204);
    assert.equal(protocol.translatorLaunchUrl("abc_-", "https://reader.example"),
      "https://user.github.io/manga-translator/#readerTransfer=abc_-&reader=https%3A%2F%2Freader.example");
    assert.equal(protocol.isTransferConfigured(), true);
  } finally {
    restore();
  }
});

test("transfer tokens are opaque, hashed at rest and checked strictly", () => {
  const token = protocol.randomTransferToken();
  assert.equal(protocol.isTransferToken(token), true);
  assert.notEqual(protocol.randomTransferToken(), token);
  assert.match(protocol.hashTransferToken(token), /^[0-9a-f]{64}$/);
  assert.notEqual(protocol.hashTransferToken(token), token);
  for (const invalid of ["x".repeat(42), "x".repeat(44), `${token}.junk`, "", null]) {
    assert.equal(protocol.isTransferToken(invalid), false);
  }
  assert.equal(protocol.bearerTransferToken(new Request("https://reader.example", {
    headers: { Authorization: `Bearer ${token}` },
  })), token);
  assert.equal(protocol.bearerTransferToken(new Request("https://reader.example", {
    headers: { Authorization: `Basic ${token}` },
  })), null);
});

test("chapter fingerprints bind the stored pages file and page order", () => {
  const chapter = { slug: "chapter-1", pagesFileId: "file-1", pageCount: 2 };
  const a = [{ id: "a", w: 10, h: 20 }, { id: "b", w: 10, h: 20 }];
  const fingerprint = protocol.chapterFingerprint(chapter, a);
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(protocol.chapterFingerprint(chapter, [...a]), fingerprint);
  assert.notEqual(protocol.chapterFingerprint(chapter, [a[1], a[0]]), fingerprint);
  assert.notEqual(protocol.chapterFingerprint({ ...chapter, pagesFileId: "file-2" }, a), fingerprint);
});

const manga = {
  slug: "one-piece", title: "One Piece",
  chapters: [
    { slug: "chapter-1-vi", language: "vi", number: 1, title: "Một", pageCount: 2, pagesFileId: "f1" },
    { slug: "chapter-2-vi", language: "vi", number: 2, title: "Hai", pageCount: 1, pagesFileId: "f2" },
    { slug: "chapter-1-en", language: "en", number: 1, title: "One", pageCount: 3, pagesFileId: "f3" },
  ],
};

test("admin ticket route validates scope and emits only a one-time launch URL", async () => {
  const restore = env({
    MANGA_TRANSLATOR_URL: "https://user.github.io/manga-translator/",
    DATABASE_URL: "postgres://fixture",
  });
  try {
    let issued = null;
    const route = loadTs("src/app/api/admin/transfer-ticket/route.ts", {
      "@/lib/auth": { guardAdminApi: async () => null },
      "@/lib/languages": languages,
      "@/lib/manga-index": { readIndexFresh: async () => ({ mangas: [manga] }) },
      "@/lib/transfer-protocol": protocol,
      "@/lib/transfer-store": {
        TransferRateLimitError: class extends Error {},
        issueTransferTicket: async (scope) => {
          issued = scope;
          return { code: "A".repeat(43), expiresAt: 1234 };
        },
      },
    });
    const post = (body) => new Request("https://reader.example/api/admin/transfer-ticket", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    assert.equal((await route.POST(post({ mangaSlug: "one-piece", language: "ja" }))).status, 400);
    assert.equal((await route.POST(post({ mangaSlug: "one-piece", language: "vi", chapterSlug: "chapter-1-en" }))).status, 422);
    const res = await route.POST(post({ mangaSlug: "one-piece", language: "vi", chapterSlug: "chapter-1-vi" }));
    assert.equal(res.status, 201);
    assert.deepEqual(JSON.parse(JSON.stringify(issued)), {
      mangaSlug: "one-piece", language: "vi", chapterSlug: "chapter-1-vi",
    });
    const data = await res.json();
    assert.equal(data.url,
      `https://user.github.io/manga-translator/#readerTransfer=${"A".repeat(43)}&reader=https%3A%2F%2Freader.example`);
    assert.equal(data.expiresAt, 1234);
    assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  } finally {
    restore();
  }
});

test("redeem requires trusted origin, burns the ticket and returns no page list", async () => {
  const restore = env({
    MANGA_TRANSLATOR_URL: "https://user.github.io/manga-translator/",
    DATABASE_URL: "postgres://fixture",
  });
  try {
    let calls = 0;
    const route = loadTs("src/app/api/transfer/redeem/route.ts", {
      "@/lib/languages": languages,
      "@/lib/manga-index": { readIndexFresh: async () => ({ mangas: [manga] }) },
      "@/lib/transfer-protocol": protocol,
      "@/lib/transfer-store": {
        redeemTransferTicket: async () => {
          calls++;
          return {
            token: "T".repeat(43),
            session: { mangaSlug: "one-piece", language: "vi", chapterSlug: "chapter-1-vi" },
            hardExpiresAt: 500, idleExpiresAt: 100,
          };
        },
      },
    });
    const make = (origin) => new Request("https://reader.example/api/transfer/redeem", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ code: "A".repeat(43) }),
    });
    assert.equal((await route.POST(make("https://evil.example"))).status, 403);
    assert.equal(calls, 0);
    const res = await route.POST(make("https://user.github.io"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://user.github.io");
    const data = await res.json();
    assert.equal(data.token, "T".repeat(43));
    assert.deepEqual(data.chapters.map((chapter) => chapter.id), ["chapter-1-vi"]);
    assert.equal(data.focusChapter, "chapter-1-vi");
    assert.equal("pages" in data.chapters[0], false);
    assert.equal(data.readerUrl, "https://reader.example");
  } finally {
    restore();
  }
});

test("chapter and image routes enforce token scope and page membership", async () => {
  const restore = env({ MANGA_TRANSLATOR_URL: "https://user.github.io", DATABASE_URL: "postgres://fixture" });
  try {
    const pages = [{ id: "page-1", w: 10, h: 20 }, { id: "page-2", w: 10, h: 20 }];
    let download = 0;
    const access = {
      authorizeTransferRequest: async () => ({
        ok: true,
        session: { mangaSlug: "one-piece", language: "vi", chapterSlug: "chapter-1-vi" },
      }),
    };
    const chapterRoute = loadTs("src/app/api/transfer/chapter/route.ts", {
      "@/lib/transfer-access": access,
      "@/lib/transfer-protocol": protocol,
      "@/lib/languages": languages,
      "@/lib/manga-index": {
        readIndexFresh: async () => ({ mangas: [manga] }),
        getChapterPages: async () => pages,
      },
    });
    const req = (url) => new Request(`https://reader.example${url}`, {
      headers: { Origin: "https://user.github.io", Authorization: `Bearer ${"T".repeat(43)}` },
    });
    assert.equal((await chapterRoute.GET(req("/api/transfer/chapter?slug=chapter-2-vi"))).status, 403);
    const chapterRes = await chapterRoute.GET(req("/api/transfer/chapter?slug=chapter-1-vi"));
    assert.equal(chapterRes.status, 200);
    const chapterData = await chapterRes.json();
    assert.deepEqual(chapterData.pages.map((page) => page.id), ["page-1", "page-2"]);
    assert.match(chapterData.fingerprint, /^[0-9a-f]{64}$/);

    const imageRoute = loadTs("src/app/api/transfer/image/route.ts", {
      "@/lib/transfer-access": access,
      "@/lib/transfer-protocol": protocol,
      "@/lib/languages": languages,
      "@/lib/manga-index": {
        readIndexFresh: async () => ({ mangas: [manga] }),
        getChapterPages: async () => pages,
      },
      "@/lib/drive": {
        downloadStream: async () => {
          download++;
          return new Response("webp-bytes", { headers: { "Content-Type": "image/webp" } });
        },
      },
      "@/lib/image-response": { proxyImageResponse: (upstream, cache) => new Response(upstream.body, {
        headers: { "Content-Type": "image/webp", "Cache-Control": cache },
      }) },
    });
    assert.equal((await imageRoute.GET(req("/api/transfer/image?chapter=chapter-1-vi&page=other"))).status, 404);
    assert.equal(download, 0);
    const imageRes = await imageRoute.GET(req("/api/transfer/image?chapter=chapter-1-vi&page=page-1"));
    assert.equal(imageRes.status, 200);
    assert.equal(imageRes.headers.get("Access-Control-Allow-Origin"), "https://user.github.io");
    assert.equal(imageRes.headers.get("Cache-Control"), "no-store");
    assert.equal(await imageRes.text(), "webp-bytes");
  } finally {
    restore();
  }
});
