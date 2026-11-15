import { HtmlCrawler } from "./base";
import { parseChapterName } from "@/lib/slug";
import { attr, decodeEntities } from "./html";
import { numberFromSlug } from "./truyenqq";
import type { SourceChapter, SourceManga } from "./types";

/**
 * Các tên miền cùng giao diện TruyenQQ "cũ" (tên miền cũ đều chuyển hướng về tên miền mới nhất).
 * Khi trang đổi tên miền chỉ cần thêm vào đây.
 */
const DOMAINS = ["truyenqqko.com", "truyenqqno.com", "truyenqqviet.com", "truyenqqgo.com", "truyenqqto.com"];

/**
 * TruyenQQ (truyenqqko.com, …) — trang truyện: /truyen-tranh/<truyện>-<id>, trang chương: /truyen-tranh/<truyện>-<id>-chap-12-5.
 * Toàn bộ danh sách chương có sẵn trong .list_chapter; ảnh nằm trong .page-chapter (data-original).
 */
export class TruyenQQkoCrawler extends HtmlCrawler {
  readonly name = "TruyenQQ (truyenqqko.com)";
  matches(url: URL) { return DOMAINS.includes(url.hostname.replace(/^www\./, "")); }

  mangaUrl(url: URL) { return new URL(url.pathname.replace(/-chap-[^/]*$/, ""), url.origin); }

  parseManga(html: string, url: URL): Omit<SourceManga, "url"> {
    const title = decodeEntities(html.match(/<h1[^>]*itemprop="name"[^>]*>([^<]*)</)?.[1] ?? "").trim();
    const start = html.indexOf('class="list_chapter"');
    const prefix = `${url.pathname}-chap-`;
    const chapters = new Map<string, SourceChapter>();

    for (const [, href, text] of start < 0 ? [] : html.slice(start).matchAll(/<a\s[^>]*?href="([^"]+)"[^>]*>([^<]*)<\/a>/g)) {
      const link = new URL(decodeEntities(href), url);
      if (!link.pathname.startsWith(prefix) || chapters.has(link.href)) continue;
      const parsed = parseChapterName(decodeEntities(text).trim()) ?? numberFromSlug(link.pathname.slice(prefix.length));
      if (parsed) chapters.set(link.href, { url: link.href, ...parsed });
    }
    return { title, chapters: [...chapters.values()] };
  }

  parseChapter(html: string, url: URL) {
    const start = html.indexOf('class="chapter_content"');
    if (start < 0) return [];
    return [...html.slice(start).matchAll(/class="page-chapter"[^>]*>\s*(<img\b[^>]*>)/gi)]
      .map(([, tag]) => attr(tag, "data-original") ?? attr(tag, "src"))
      .filter((src): src is string => !!src?.trim())
      .map((src) => new URL(src.trim(), url).href);
  }
}

export const truyenqqko = new TruyenQQkoCrawler();
