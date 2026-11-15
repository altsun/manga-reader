import { BaseCrawler } from "./base";
import { CrawlError } from "./error";
import type { SourceChapter, SourceFetcher } from "./types";

const API = "https://api.mangadex.org";
const SITE = "https://mangadex.org";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

type Entity<T> = {
  id: string;
  attributes: T;
  relationships: { id: string; type: string }[];
};
type Chapter = Entity<{
  chapter: string | null;
  title: string | null;
  translatedLanguage: string;
  externalUrl: string | null;
  isUnavailable?: boolean;
  pages: number;
}>;

function idFrom(url: URL, kind: "title" | "chapter"): string {
  const id = url.pathname.match(new RegExp(`^/${kind}/(${UUID})(?:/|$)`, "i"))?.[1];
  if (!id) throw new CrawlError(`Cần link MangaDex dạng ${SITE}/${kind}/<uuid>`);
  return id;
}

async function json<T>(path: string, fetchSource: SourceFetcher): Promise<T> {
  const data = await (await fetchSource(new URL(path, API))).json();
  if (data.result !== "ok") throw new CrawlError("MangaDex trả về dữ liệu không hợp lệ", 502);
  return data as T;
}

function languageFrom(url: URL, override?: string): "en" | "vi" {
  const language = override ?? url.searchParams.get("language") ?? "en";
  if (language !== "en" && language !== "vi") {
    throw new CrawlError("Chỉ hỗ trợ MangaDex tiếng Anh (en) hoặc tiếng Việt (vi).");
  }
  return language;
}

// Lưu lựa chọn trong link nguồn để lần crawl sau và lúc tải ảnh dùng đúng ngôn ngữ.
function sourceUrl(path: string, language: "en" | "vi"): string {
  return `${SITE}${path}${language === "vi" ? "?language=vi" : ""}`;
}

export class MangaDexCrawler extends BaseCrawler {
  readonly name = "MangaDex (Anh / Việt)";
  matches(url: URL) { return url.hostname === "mangadex.org" || url.hostname === "www.mangadex.org"; }

  async fetchManga(url: URL, fetchSource: SourceFetcher, requestedLanguage?: string) {
    const language = languageFrom(url, requestedLanguage);
    const languageName = language === "vi" ? "tiếng Việt" : "tiếng Anh";
    let mangaId: string;
    if (url.pathname.startsWith("/chapter/")) {
      const chapter = await json<{ data: Chapter }>(`/chapter/${idFrom(url, "chapter")}`, fetchSource);
      const manga = chapter.data.relationships.find((r) => r.type === "manga");
      if (!manga) throw new CrawlError("Không tìm thấy truyện của chương MangaDex này", 502);
      mangaId = manga.id;
    } else {
      mangaId = idFrom(url, "title");
    }
    const manga = await json<{ data: Entity<{ title: Record<string, string> }> }>(`/manga/${mangaId}`, fetchSource);
    const chapters: SourceChapter[] = [];
    let offset = 0;
    // Không dựa vào giới hạn hiển thị hay ngôn ngữ đang chọn trên giao diện MangaDex.
    while (true) {
      const query = new URLSearchParams({
        "translatedLanguage[]": language,
        "contentRating[]": "safe",
        includeEmptyPages: "0",
        includeExternalUrl: "0",
        includeFuturePublishAt: "0",
        "order[chapter]": "asc",
        "order[publishAt]": "desc",
        limit: "100",
        offset: String(offset),
      });
      for (const rating of ["suggestive", "erotica", "pornographic"]) query.append("contentRating[]", rating);
      const feed = await json<{ data: Chapter[]; total: number }>(`/manga/${mangaId}/feed?${query}`, fetchSource);
      for (const chapter of feed.data) {
        const a = chapter.attributes;
        // Không gán chương không có số thành 0, tránh ghi đè một chương khác.
        if (a.translatedLanguage !== language || a.externalUrl || a.isUnavailable || a.pages <= 0 ||
            !a.chapter?.trim() || !/^\d+(?:\.\d+)?$/.test(a.chapter)) continue;
        const number = Number(a.chapter);
        if (!Number.isFinite(number)) continue;
        chapters.push({ url: sourceUrl(`/chapter/${chapter.id}`, language), number, title: a.title ?? "" });
      }
      offset += feed.data.length;
      if (offset >= feed.total) break;
      if (feed.data.length === 0) throw new CrawlError("MangaDex trả về danh sách chương chưa đầy đủ. Hãy thử lại.", 502);
    }
    if (!chapters.length) {
      throw new CrawlError(`Không có chương ${languageName} có ảnh trực tiếp trên MangaDex và số chương hợp lệ.`, 404);
    }
    return {
      language,
      url: sourceUrl(`/title/${mangaId}`, language),
      title: manga.data.attributes.title[language] ?? manga.data.attributes.title.en ?? Object.values(manga.data.attributes.title)[0] ?? "MangaDex",
      chapters: chapters.sort((a, b) => a.number - b.number),
    };
  }

  async fetchChapterImages(url: URL, fetchSource: SourceFetcher) {
    const language = languageFrom(url);
    const id = idFrom(url, "chapter");
    const chapter = await json<{ data: Chapter }>(`/chapter/${id}`, fetchSource);
    const a = chapter.data.attributes;
    if (a.translatedLanguage !== language) throw new CrawlError("Ngôn ngữ chương MangaDex không khớp lựa chọn.");
    if (a.externalUrl || a.isUnavailable || a.pages <= 0) {
      throw new CrawlError("Chương này không có ảnh đọc trực tiếp trên MangaDex.", 404);
    }
    // Lấy máy chủ mới ngay trước khi tải từng chương vì URL CDN có hạn sử dụng.
    const home = await json<{ baseUrl: string; chapter: { hash: string; data: string[] } }>(
      `/at-home/server/${id}?forcePort443=true`, fetchSource,
    );
    if (!home.chapter?.data?.length) throw new CrawlError("MangaDex không trả về ảnh của chương này.", 502);
    return home.chapter.data.map((file) => `${home.baseUrl}/data/${home.chapter.hash}/${file}`);
  }
}

export const mangadex = new MangaDexCrawler();
