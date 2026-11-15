import { HtmlCrawler } from "./base";
import { parseChapterName } from "@/lib/slug";
import { attr, decodeEntities } from "./html";
import type { SourceChapter, SourceManga } from "./types";

/**
 * TruyenQQ — trang truyện: /<truyện>, trang chương: /<truyện>/chapter-12-5.
 * Toàn bộ danh sách chương có sẵn trong #chapter-list; ảnh nằm trong .reading-content (data-src, lazy-load).
 */
export class TruyenQQCrawler extends HtmlCrawler {
  readonly name = "TruyenQQ";
  // Trang này hay đổi tên miền (truyenqq.com.vn, truyenqqto.com, …) nên chỉ so theo tên.
  matches(url: URL) { return url.hostname.includes("truyenqq"); }

  mangaUrl(url: URL) { return new URL(`/${url.pathname.split("/")[1]}`, url.origin); }

  parseManga(html: string, url: URL): Omit<SourceManga, "url"> {
    const title = decodeEntities(html.match(/<h1[^>]*itemprop="name"[^>]*>([^<]*)</)?.[1] ?? "").trim();
    const start = html.indexOf('id="chapter-list"');
    const prefix = `${url.pathname}/chapter-`;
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
    const start = html.indexOf('class="reading-content"');
    if (start < 0) return [];
    const end = html.indexOf("</div>", html.indexOf('class="inner"', start));
    const block = html.slice(start, end < 0 ? undefined : end);
    return [...block.matchAll(/<img\b[^>]*>/gi)]
      .map(([tag]) => attr(tag, "data-src") ?? attr(tag, "src"))
      .filter((src): src is string => !!src?.trim())
      .map((src) => new URL(src.trim(), url).href);
  }
}

export const truyenqq = new TruyenQQCrawler();

/** "281-7" → 281.7 (dự phòng khi chữ trên link không có số chương). */
export function numberFromSlug(slug: string): { number: number; title: string } | null {
  const match = slug.match(/^(\d+)(?:-(\d+))?/);
  return match ? { number: Number(match[2] ? `${match[1]}.${match[2]}` : match[1]), title: "" } : null;
}
