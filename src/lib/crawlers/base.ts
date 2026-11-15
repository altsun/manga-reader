import { CrawlError } from "./error";
import type { SourceFetcher, SourceManga } from "./types";

export abstract class BaseCrawler {
  abstract readonly name: string;
  abstract matches(url: URL): boolean;
  abstract fetchManga(url: URL, fetchSource: SourceFetcher, language?: string): Promise<SourceManga>;
  abstract fetchChapterImages(url: URL, fetchSource: SourceFetcher): Promise<string[]>;
}

/** Shared fetch/parse flow for sources whose chapters and images are in HTML. */
export abstract class HtmlCrawler extends BaseCrawler {
  abstract mangaUrl(url: URL): URL;
  abstract parseManga(html: string, url: URL): Omit<SourceManga, "url">;
  abstract parseChapter(html: string, url: URL): string[];

  async fetchManga(url: URL, fetchSource: SourceFetcher): Promise<SourceManga> {
    const mangaUrl = this.mangaUrl(url);
    const parsed = this.parseManga(await (await fetchSource(mangaUrl)).text(), mangaUrl);
    if (parsed.chapters.length === 0) {
      throw new CrawlError("Không tìm thấy chương nào — link sai hoặc trang nguồn đã đổi giao diện", 502);
    }
    return { url: mangaUrl.href, ...parsed, language: "vi", chapters: parsed.chapters.sort((a, b) => a.number - b.number) };
  }

  async fetchChapterImages(url: URL, fetchSource: SourceFetcher): Promise<string[]> {
    const images = this.parseChapter(await (await fetchSource(url)).text(), url);
    if (images.length === 0) throw new CrawlError("Không tìm thấy ảnh nào trong chương", 502);
    return images;
  }
}
