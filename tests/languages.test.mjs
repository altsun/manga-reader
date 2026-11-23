import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, timingSafeEqual, webcrypto } from "node:crypto";
import { loadTs } from "./load-ts.mjs";

const languages = loadTs("src/lib/languages.ts");
const slug = loadTs("src/lib/slug.ts");
const chapter = (number, language, extra = {}) => ({
  number, language, slug: `chapter-${number}-${language ?? "legacy"}`, title: "", folderId: `folder-${number}-${language}`,
  pagesFileId: "pages", pageCount: 1, createdAt: "2026-01-01", ...extra,
});

test("legacy chapters stay unclassified; variants and sorting are language-specific", () => {
  const chapters = [chapter(2, "en"), chapter(1, "vi"), chapter(1), chapter(1, "en")];
  assert.equal(languages.chapterLanguage(chapters[2]), "und");
  assert.equal(JSON.stringify(languages.languageChapters(chapters, "en").map((c) => c.number)), "[1,2]");
  assert.equal(languages.variantIndex(chapters, 1, "en"), 3);
  assert.equal(languages.variantIndex(chapters, 1, "vi"), 1);
  assert.equal(languages.variantIndex(chapters, 1, "und"), 2);
});

test("reclassification preserves old URLs, rejects conflicts and avoids future slug collisions", () => {
  const legacy = chapter(1, undefined, { slug: "chapter-1" });
  const en = chapter(2, "en");
  const chapters = [legacy, en];
  assert.equal(languages.assignLanguage(chapters, legacy, "en"), true);
  assert.equal(legacy.slug, "chapter-1");
  assert.equal(languages.variantSlug(chapters, 1, "en"), "chapter-1");
  assert.equal(languages.assignLanguage(chapters, en, "vi"), true);
  assert.equal(languages.variantSlug(chapters, 2, "en"), "chapter-2-en-2");
  const conflict = chapter(1, "vi");
  chapters.push(conflict);
  assert.equal(languages.assignLanguage(chapters, conflict, "en"), false);
  assert.equal(conflict.language, "vi");
});

function apiFixture(initial = []) {
  const state = { mangas: [{ slug: "book", folderId: "book-folder", chapters: initial }] };
  const trashed = [];
  const deps = {
    "@/lib/auth": { guardAdminApi: async () => null },
    "@/lib/env": { env: { rootFolderId: "root" } },
    "@/lib/drive": {
      createFolder: async () => "new-folder", saveJson: async () => "new-pages", trashFile: async (id) => trashed.push(id),
      isDriveFolderIn: async (id, parent) => parent === "root" ? id === "book-folder" : parent === "book-folder" && id !== parent,
    },
    "@/lib/manga-index": { readIndexFresh: async () => state, updateIndex: async (mutate) => mutate(state) },
    "@/lib/slug": slug,
    "@/lib/languages": languages,
  };
  const route = loadTs("src/app/api/admin/manga/[slug]/chapters/route.ts", deps);
  const itemRoute = loadTs("src/app/api/admin/manga/[slug]/chapters/[chapter]/route.ts", {
    "@/lib/auth": deps["@/lib/auth"], "@/lib/drive": deps["@/lib/drive"],
    "@/lib/manga-index": deps["@/lib/manga-index"], "@/lib/languages": languages,
  });
  const request = (method, data) => new Request("https://reader.test/api", { method, body: JSON.stringify(data) });
  const context = (slug) => ({ params: Promise.resolve({ slug: "book", chapter: slug }) });
  const put = (language, folderId) => route.PUT(request("PUT", { number: 1, language, folderId, pages: [{ id: "img", w: 10, h: 10 }] }), context());
  return { state, trashed, route, itemRoute, request, context, put };
}

test("upload API keeps English/Vietnamese copies and only replaces the selected variant", async () => {
  const fixture = apiFixture();
  const { put, state, trashed } = fixture;
  assert.equal((await put("en", "en-old")).status, 200);
  assert.equal((await put("vi", "vi-old")).status, 200);
  assert.equal(state.mangas[0].chapters.length, 2);
  assert.equal(trashed.length, 0);
  const enSlug = state.mangas[0].chapters.find((c) => c.language === "en").slug;
  const result = await (await put("en", "en-new")).json();
  assert.equal(result.chapter.slug, enSlug);
  assert.equal(state.mangas[0].chapters.length, 2);
  assert.deepEqual(trashed, []); // Cleanup belongs to updateIndex, after the catalog save.
  assert.equal(state.mangas[0].chapters.find((c) => c.language === "vi").folderId, "vi-old");
});

test("deleting and assigning language affect exactly the selected variant", async () => {
  const en = chapter(1, "en");
  const vi = chapter(1, "vi");
  const f = apiFixture([en, vi]);
  const conflict = await f.itemRoute.PATCH(f.request("PATCH", { language: "en" }), f.context(vi.slug));
  assert.equal(conflict.status, 409);
  assert.equal(vi.language, "vi");
  const removed = await f.itemRoute.DELETE(new Request("https://reader.test", { method: "DELETE" }), f.context(en.slug));
  assert.equal(removed.status, 200);
  assert.equal(f.state.mangas[0].chapters.length, 1);
  assert.equal(f.state.mangas[0].chapters[0].language, "vi");
  assert.deepEqual(f.trashed, []);
});

test("bulk legacy assignment is atomic on conflicts and preserves folder IDs and URLs", async () => {
  const old = chapter(1);
  const old2 = chapter(2);
  const f = apiFixture([old, old2, chapter(2, "en")]);
  assert.equal((await f.route.PATCH(f.request("PATCH", { language: "en" }), f.context())).status, 409);
  assert.equal(old.language, undefined);
  assert.equal(old2.language, undefined);
  assert.equal((await f.route.PATCH(f.request("PATCH", { language: "vi" }), f.context())).status, 200);
  assert.equal(old.language, "vi");
  assert.equal(old.slug, "chapter-1-legacy");
  assert.equal(old.folderId, "folder-1-undefined");
  assert.deepEqual(f.trashed, []);
});

test("invalid upload language/number is rejected before creating or replacing a chapter", async () => {
  const f = apiFixture();
  assert.equal((await f.put("invalid", "folder")).status, 400);
  assert.equal((await f.put(null, "folder")).status, 400);
  assert.equal((await f.route.POST(f.request("POST", { number: -1, language: "en" }), f.context())).status, 400);
  assert.equal(f.state.mangas[0].chapters.length, 0);
});

test("malformed pages and JSON are rejected before publishing a chapter", async () => {
  const f = apiFixture();
  for (const pages of [[null], [{ id: "img", w: 0, h: 10 }], [{ id: "img", w: 10, h: -1 }],
    [{ id: "img", w: "10", h: 10 }], [{ id: "../index", w: 10, h: 10 }], []]) {
    assert.equal((await f.route.PUT(f.request("PUT", { number: 1, language: "en", folderId: "folder", pages }), f.context())).status, 400);
  }
  for (const body of ["null", "{"]) {
    assert.equal((await f.route.PUT(new Request("https://reader.test", { method: "PUT", body }), f.context())).status, 400);
  }
  assert.equal(f.state.mangas[0].chapters.length, 0);
});

test("reader navigation stays in the current language and old chapter URLs resolve", async () => {
  const chapters = [chapter(1, "en"), chapter(1, "vi"), chapter(2, "en"), chapter(3, "vi"), chapter(3, "en"), chapter(9)];
  const index = loadTs("src/lib/manga-index.ts", {
    "server-only": {},
    "next/cache": { unstable_cache: (fn) => fn, revalidateTag() {} },
    "./drive": { findFileId: async () => "index", downloadText: async () => JSON.stringify({ mangas: [{ slug: "book", chapters }] }) },
    "./env": { env: { rootFolderId: "root" }, isDriveConfigured: () => true },
    "./languages": languages,
  });
  const data = await index.getChapter("book", "chapter-2-en");
  assert.equal(data.prev.slug, "chapter-1-en");
  assert.equal(data.next.slug, "chapter-3-en");
  const old = await index.getChapter("book", "chapter-9-legacy");
  assert.ok(old);
  assert.equal(old.prev, undefined);
  assert.equal(old.next, undefined);
});

function progressDevice(fetch, storage = new Map(), online = true) {
  const navigator = { onLine: online };
  const progress = loadTs("src/lib/client/progress.ts", {
    "../reading-progress": loadTs("src/lib/reading-progress.ts"),
    "../languages": languages,
  }, {
    document: { cookie: "" },
    localStorage: {
      get length() { return storage.size; },
      key: (index) => [...storage.keys()][index],
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
    window: new EventTarget(), Event, crypto: webcrypto, navigator, fetch, AbortSignal,
  });
  return { progress, navigator };
}

test("reading progress is separate by language and keeps the legacy fallback", async () => {
  const storage = new Map([["mr:progress", JSON.stringify({ book: { chapter: "chapter-1", number: 1 } })]]);
  const { progress } = progressDevice(async () => Response.json({ account: null }), storage);
  assert.equal(progress.getProgress("book", "und").chapter, "chapter-1");
  progress.saveProgress("book", "chapter-2-en", 2, "en");
  progress.saveProgress("book", "chapter-8-vi", 8, "vi");
  assert.equal(progress.getProgress("book", "en").number, 2);
  assert.equal(progress.getProgress("book", "vi").number, 8);
  assert.equal(progress.getProgress("book", "und").number, 1);
  await progress.refreshProgress();
});

test("the latest available reading language follows repeat visits to the same chapter", async () => {
  const en = chapter(19, "en");
  const vi = chapter(8, "vi");
  const { progress } = progressDevice(async () => Response.json({ account: null }));
  progress.saveProgress("book", en.slug, en.number, "en");
  progress.saveProgress("book", vi.slug, vi.number, "vi");
  assert.equal(progress.latestReadLanguage("book", [en, vi]), "vi");
  progress.saveProgress("book", en.slug, en.number, "en");
  assert.equal(progress.latestReadLanguage("book", [en, vi]), "en");
  assert.equal(progress.latestReadLanguage("book", [vi]), "vi");
  assert.equal(progress.latestReadLanguage("other-book", [en, vi]), undefined);
  await progress.refreshProgress();
});

test("reading progress syncs across devices and discards stale offline retries", async () => {
  let account = null;
  const accounts = new Map();
  const entriesFor = (sub) => {
    if (!accounts.has(sub)) accounts.set(sub, {});
    return accounts.get(sub);
  };
  const chapters = [chapter(1, "en"), chapter(2, "en"), chapter(3, "en"), chapter(1, "vi")];
  const route = loadTs("src/app/api/progress/route.ts", {
    "@/lib/auth": { getAccount: async () => account, isAdminEmail: () => false, isSameOrigin: () => true },
    "@/lib/languages": languages,
    "@/lib/manga-index": { getManga: async (manga) => manga === "book" ? { chapters } : undefined },
    "@/lib/progress-store": {
      isProgressStoreConfigured: () => true,
      readProgress: async (sub) => entriesFor(sub),
      writeProgress: async (sub, manga, language, base, progress) => {
        const key = `${manga}:${language}`;
        const entries = entriesFor(sub);
        if (!entries[key] || entries[key].revision === base) entries[key] = progress;
        return entries[key];
      },
    },
  });
  const fetch = (path, options) => options?.method === "PUT"
    ? route.PUT(new Request("https://reader.example" + path, options))
    : route.GET();
  const phone = progressDevice(fetch).progress;
  const laptop = progressDevice((...args) => {
    if (!laptop.navigator.onLine) throw new Error("offline");
    return fetch(...args);
  });

  await phone.refreshProgress();
  phone.saveProgress("book", "chapter-1-en", 1, "en");
  await phone.refreshProgress();
  assert.equal(phone.getProgress("book", "en").number, 1);
  assert.equal(accounts.size, 0);

  account = { sub: "reader-a", email: "reader@example.com" };
  await phone.refreshProgress();
  assert.equal(phone.getProgress("book", "en"), undefined);
  const firstImport = await phone.importLocalProgress();
  assert.equal(firstImport.imported, 1);
  assert.equal(firstImport.skipped, 0);
  await laptop.progress.refreshProgress();
  assert.equal(laptop.progress.getProgress("book", "en").number, 1);

  laptop.navigator.onLine = false;
  laptop.progress.saveProgress("book", "chapter-2-en", 2, "en");
  await laptop.progress.refreshProgress();
  assert.equal(laptop.progress.getProgress("book", "en").number, 2);

  phone.saveProgress("book", "chapter-3-en", 3, "en");
  await phone.refreshProgress();
  laptop.navigator.onLine = true;
  await laptop.progress.refreshProgress();
  assert.equal(laptop.progress.getProgress("book", "en").number, 3);

  const oldStorage = new Map([["mr:progress", JSON.stringify({
    book: { chapter: "chapter-1-vi", number: 1 },
    "book:en": { chapter: "chapter-2-en", number: 2 },
  })]]);
  const oldDevice = progressDevice(fetch, oldStorage).progress;
  await oldDevice.refreshProgress();
  const legacyImport = await oldDevice.importLocalProgress();
  assert.equal(legacyImport.imported, 1);
  assert.equal(legacyImport.skipped, 1);
  assert.ok(oldStorage.has("mr:progress"));
  assert.equal(oldDevice.getProgress("book", "vi").chapter, "chapter-1-vi");
  assert.equal(oldDevice.getProgress("book", "en").chapter, "chapter-3-en");
  assert.equal((await phone.importLocalProgress()).imported, 0);
  assert.equal(entriesFor("reader-a")["book:en"].number, 3);

  laptop.progress.saveProgress("book", "chapter-1-en", 1, "en");
  await laptop.progress.refreshProgress();
  await phone.refreshProgress();
  assert.equal(phone.getProgress("book", "en").number, 1);
  assert.equal(phone.getProgress("book", "vi").chapter, "chapter-1-vi");

  laptop.navigator.onLine = false;
  laptop.progress.saveProgress("book", "chapter-2-en", 2, "en");
  await laptop.progress.refreshProgress();
  laptop.navigator.onLine = true;
  await laptop.progress.refreshProgress();
  await phone.refreshProgress();
  assert.equal(phone.getProgress("book", "en").number, 2);

  laptop.navigator.onLine = false;
  laptop.progress.saveProgress("book", "chapter-3-en", 3, "en");
  await laptop.progress.refreshProgress();
  account = { sub: "reader-b", email: "another@example.com" };
  laptop.navigator.onLine = true;
  await laptop.progress.refreshProgress();
  assert.equal(laptop.progress.getProgress("book", "en"), undefined);
  assert.equal(Object.keys(entriesFor("reader-b")).length, 0);

  const response = await fetch("/api/progress", {
    method: "PUT",
    body: JSON.stringify({ account: "reader-a", manga: "book", chapter: "chapter-3-en", revision: "a".repeat(32), base: null }),
  });
  assert.equal(response.status, 409);
  assert.equal(Object.keys(entriesFor("reader-b")).length, 0);

  laptop.progress.saveProgress("book", "chapter-1-en", 1, "en");
  await laptop.progress.refreshProgress();
  account = { sub: "reader-a", email: "reader@example.com" };
  await laptop.progress.refreshProgress();
  assert.equal(laptop.progress.getProgress("book", "en").number, 3);
  assert.equal(entriesFor("reader-b")["book:en"].number, 1);

  account = null;
  await phone.refreshProgress();
  assert.equal(phone.getProgress("book", "en").number, 1);
});

test("reader sessions cannot access admin APIs", async () => {
  let token;
  const auth = loadTs("src/lib/auth.ts", {
    "server-only": {},
    "node:crypto": { createHmac, timingSafeEqual },
    "next/headers": { cookies: async () => ({ get: () => ({ value: token }) }) },
    "./env": { env: { authSecret: "test-secret", adminEmail: "admin@example.com" } },
  }, { Buffer });
  const request = new Request("https://reader.example/api/admin/manga");
  token = auth.createSessionToken({ email: "reader@example.com", sub: "reader" });
  assert.equal((await auth.getAccount()).sub, "reader");
  assert.equal((await auth.guardAdminApi(request)).status, 401);
  token = auth.createSessionToken({ email: "admin@example.com", sub: "admin" });
  assert.equal(await auth.getAdminEmail(), "admin@example.com");
  assert.equal(await auth.guardAdminApi(request), null);
});

test("Google callback signs in a verified reader and returns to their manga", async () => {
  const cookies = new Map([["state", "state-value"], ["return", "/manga/book?lang=en"]]);
  const route = loadTs("src/app/api/auth/callback/google/route.ts", {
    "next/headers": { cookies: async () => ({
      get: (key) => ({ value: cookies.get(key) }),
      set: (key, value) => cookies.set(key, value),
      delete: (key) => cookies.delete(key),
    }) },
    "@/lib/auth": {
      createSessionToken: (account) => JSON.stringify(account), isAdminEmail: () => false,
      loginReturnPath: (value) => value, RETURN_COOKIE: "return", SESSION_COOKIE: "session",
      SESSION_MAX_AGE: 3600, STATE_COOKIE: "state",
    },
    "@/lib/env": { env: { loginClientId: "login-client", loginClientSecret: "login-secret" } },
    "@/lib/reading-progress": loadTs("src/lib/reading-progress.ts"),
  }, {
    Buffer, process, fetch: async (_url, { body }) => {
      assert.equal(body.get("client_id"), "login-client");
      assert.equal(body.get("client_secret"), "login-secret");
      const payload = Buffer.from(JSON.stringify({
        iss: "https://accounts.google.com", aud: "login-client", sub: "reader-a",
        exp: Math.floor(Date.now() / 1000) + 60, email: "reader@example.com", email_verified: true,
      })).toString("base64url");
      return Response.json({ id_token: `header.${payload}.signature` });
    },
  });
  const response = await route.GET(new Request("https://reader.example/api/auth/callback/google?state=state-value&code=test"));
  assert.equal(response.headers.get("location"), "https://reader.example/manga/book?lang=en");
  assert.deepEqual(JSON.parse(cookies.get("session")), { sub: "reader-a", email: "reader@example.com" });
  assert.equal(cookies.has("state"), false);
});
