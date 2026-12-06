import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  DEFAULT_UI_LOCALE, UI_LOCALE_KEY, editionLabel, parseUiLocale,
  readUiLocale, uiChapterLabel, uiText, writeUiLocale,
} from "../src/lib/ui-locale.ts";
import { availableLanguages, languageChapters, selectedLanguage } from "../src/lib/languages.ts";

const values = [undefined, null, "", "vi", "en", "und", "EN", "en-US", ["en"]];
const variants = ["vi", "en", "und"].map((language) => ({
  slug: `chapter-1-${language}`, language, number: 1, title: "Original title",
}));

test("finite locale matrix preserves the selected edition, slugs, and title content", () => {
  let checked = 0;
  for (let subset = 0; subset < 8; subset++) {
    const chapters = variants.filter((_, i) => (subset & (1 << i)) !== 0);
    for (const request of values) {
      for (const stored of values) {
        const locale = readUiLocale(() => ({ getItem: () => stored }));
        assert.equal(locale, stored === "en" ? "en" : "vi");
        const editions = variants.filter((c) => chapters.includes(c)).map((c) => c.language);
        const expected = request === "vi" || request === "en" || request === "und"
          ? request : editions[0] ?? "vi";
        assert.deepEqual(availableLanguages(chapters), editions);
        assert.equal(selectedLanguage(chapters, request), expected);
        assert.deepEqual(languageChapters(chapters, expected).map((c) => c.slug),
          chapters.filter((c) => c.language === expected).map((c) => c.slug));
        assert.ok(editionLabel(locale, expected));
        assert.equal(uiChapterLabel(locale, variants[0]),
          locale === "en" ? "Chapter 1: Original title" : "Chương 1: Original title");
        checked++;
      }
    }
  }
  assert.equal(checked, 648);
});

test("interface persistence is separate and safe when storage is blocked", () => {
  const storage = new Map([["reading-progress", "keep"], ["lang", "unchanged"]]);
  const port = () => ({
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  });
  assert.equal(readUiLocale(port), DEFAULT_UI_LOCALE);
  for (const locale of ["en", "vi", "en"]) {
    writeUiLocale(port, locale);
    assert.equal(readUiLocale(port), locale);
    assert.equal(storage.get(UI_LOCALE_KEY), locale);
    assert.equal(storage.get("reading-progress"), "keep");
    assert.equal(storage.get("lang"), "unchanged");
  }
  const denied = () => { throw new Error("storage blocked"); };
  assert.equal(readUiLocale(denied), DEFAULT_UI_LOCALE);
  assert.doesNotThrow(() => writeUiLocale(denied, "en"));
});

test("server and hydrated first render use Vietnamese; translation pairs differ", () => {
  assert.equal(DEFAULT_UI_LOCALE, "vi");
  assert.equal(parseUiLocale(undefined), DEFAULT_UI_LOCALE);
  assert.equal(uiText("vi", "Tủ truyện", "Manga library"), "Tủ truyện");
  assert.equal(uiText("en", "Tủ truyện", "Manga library"), "Manga library");
  const src = readFileSync(new URL("../src/components/UiLanguage.tsx", import.meta.url), "utf8");
  assert.match(src, /useSyncExternalStore\(subscribe, readLocale, \(\) => DEFAULT_UI_LOCALE\)/);
  assert.doesNotMatch(src, /next\/headers|useSearchParams|document\.cookie/);
});
