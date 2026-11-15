import { BaseCrawler } from "./base";
import { parseChapterName } from "@/lib/slug";
import { CrawlError } from "./error";
import { attr, decodeEntities } from "./html";
import type { SourceChapter, SourceFetcher, SourceManga } from "./types";

export class TruyenVNCrawler extends BaseCrawler {
  readonly name = "TruyenVN (truyenvn.my)";
  matches(url: URL) { return ["truyenvn.my", "www.truyenvn.my"].includes(url.hostname); }

  async fetchManga(url: URL, fetchSource: SourceFetcher): Promise<SourceManga> {
    const path = url.pathname.match(/^\/truyen-tranh\/([^/]+)/)?.[1];
    if (!path) throw new CrawlError("Link truyện TruyenVN không hợp lệ");
    const mangaUrl = new URL(`/truyen-tranh/${path.replace(/,+$/, "")}`, url.origin);
    const response = await fetchSource(mangaUrl);
    const html = await response.text();
    const title = decodeEntities(html.match(/<h1\b[^>]*>([^<]*)<\/h1>/i)?.[1] ?? "").trim();
    const storyId = html.match(/\bdataStory\s*=\s*\{\s*"story_id"\s*:\s*(\d+)/)?.[1];
    const tokenTag = [...html.matchAll(/<meta\b[^>]*>/gi)].find(([tag]) => attr(tag, "name") === "csrf-token")?.[0];
    const token = tokenTag && attr(tokenTag, "content");
    if (!title || !storyId || !token) throw new CrawlError("Không đọc được thông tin truyện TruyenVN — trang nguồn có thể đã đổi giao diện", 502);
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    const result = await fetchSource(new URL("/webapi/stories/list-chapter", mangaUrl), {
      body: new URLSearchParams({ story_id: storyId, _token: token, routeName: "story.detail" }),
      headers: { Cookie: cookies, Referer: mangaUrl.href },
    });
    const data = await result.json();
    if (typeof data?.data?.html !== "string") throw new CrawlError("Danh sách chương TruyenVN không hợp lệ", 502);
    const chapters = new Map<string, SourceChapter>();
    for (const [, tag, text] of data.data.html.matchAll(/(<a\b[^>]*>)([^<]*)<\/a>/gi)) {
      const href = attr(tag, "href");
      if (!href?.trim()) continue;
      const link = new URL(href.trim(), mangaUrl);
      if (link.origin !== mangaUrl.origin || !link.pathname.startsWith(`${mangaUrl.pathname}/chapter-`)) continue;
      const parsed = parseChapterName(decodeEntities(text).trim());
      if (parsed) chapters.set(link.href, { url: link.href, ...parsed });
    }
    if (!chapters.size) throw new CrawlError("Không tìm thấy chương nào trên TruyenVN", 502);
    return { url: mangaUrl.href, title, language: "vi", chapters: [...chapters.values()].sort((a, b) => a.number - b.number) };
  }

  async fetchChapterImages(url: URL, fetchSource: SourceFetcher) {
    const html = await (await fetchSource(url)).text();
    const images = [...html.matchAll(/<img\b[^>]*>/gi)]
      .filter(([tag]) => attr(tag, "class")?.split(/\s+/).includes("wp-manga-chapter-img"))
      .map(([tag]) => attr(tag, "data-src") || attr(tag, "src"))
      .filter((src): src is string => !!src?.trim())
      .map((src) => new URL(src.trim(), url).href);
    if (!images.length) throw new CrawlError("Không tìm thấy ảnh nào trong chương TruyenVN", 502);
    return images;
  }
}

export const truyenvn = new TruyenVNCrawler();
