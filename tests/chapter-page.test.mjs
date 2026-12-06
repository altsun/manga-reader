import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTs } from "./load-ts.mjs";

const current = { slug: "chapter-1-vi", language: "vi", number: 1, pagesFileId: "required" };
const next = { slug: "chapter-2-vi", language: "vi", number: 2, pagesFileId: "optional" };
const params = Promise.resolve({ slug: "example", chapter: current.slug });
const failure = new Error("simulated Drive error");

function fixture(rejectedId) {
  const reads = [];
  const h = (type, props) => ({ type, ...props });
  const chapter = loadTs("src/app/manga/[slug]/[chapter]/page.tsx", {
    "react/jsx-runtime": { jsx: h, jsxs: h },
    "next/navigation": { notFound: () => assert.fail("current chapter should exist") },
    "@/lib/manga-index": {
      getChapter: async () => ({
        manga: { slug: "example", title: "Example", chapters: [current, next] },
        chapter: current, next,
      }),
      getChapterPages: async id => {
        reads.push(id);
        if (id === rejectedId) throw failure;
        return [{ id: id + "-image", w: 100, h: 200 }];
      },
    },
    "@/lib/slug": { chapterLabel: chapter => String(chapter.number), imageUrl: id => "/image/" + id },
    "@/lib/languages": {
      chapterLanguage: chapter => chapter.language,
      languageChapters: chapters => chapters,
      LANGUAGE_LABELS: { vi: "Tiếng Việt" },
    },
    "./ChapterNav": { ChapterNav: "ChapterNav", ChapterImage: "img" },
    "./ReaderEffects": { ReaderEffects: "ReaderEffects" },
  }, { console: { warn() {} } });
  return { page: chapter.default, reads };
}

test("a failed next-chapter preload does not block the current chapter or next link", async () => {
  const { page, reads } = fixture("optional");
  const view = await page({ params });
  assert.deepEqual(reads, ["required", "optional"]);
  const [nav, images, , effects] = view.children;
  assert.equal(nav.next, next.slug);
  assert.equal(images.children[0].src, "/image/required-image");
  assert.equal(effects.nextHref, "/manga/example/" + next.slug);
  assert.equal(effects.preloadImages.length, 0);
});

test("successful next-chapter reads still preload and current chapter failures still surface", async () => {
  const { page } = fixture();
  const view = await page({ params });
  assert.equal(view.children.at(-1).preloadImages[0], "/image/optional-image");
  await assert.rejects(fixture("required").page({ params }), error => error === failure);
});
