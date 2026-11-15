import "server-only";
import { truyenqq } from "./truyenqq";
import { truyenqqko } from "./truyenqqko";
import { mangadex } from "./mangadex";
import { truyenvn } from "./truyenvn";
import { CrawlError } from "./error";
import { publicFetch } from "./public-fetch";
import type { ApiCrawler, Crawler, SourceManga, SourceRequest } from "./types";

export { CrawlError } from "./error";

// truyenqqko phải đứng trước truyenqq vì truyenqq nhận mọi tên miền chứa "truyenqq".
const CRAWLERS: (Crawler | ApiCrawler)[] = [truyenqqko, truyenqq, mangadex, truyenvn];

export const SUPPORTED_SITES = CRAWLERS.map((c) => c.name);

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
// MangaDex rejects requests that impersonate a browser with a bot challenge.
const MANGADEX_USER_AGENT = "MangaReader/0.1.0";

function parseUrl(raw: string): URL {
  try {
    const url = new URL(raw.trim());
    if (url.protocol === "https:" || url.protocol === "http:") return url;
  } catch {}
  throw new CrawlError("Link không hợp lệ");
}

function resolve(raw: string): { crawler: Crawler | ApiCrawler; url: URL } {
  const url = parseUrl(raw);
  const crawler = CRAWLERS.find((c) => c.matches(url));
  if (!crawler) throw new CrawlError(`Chưa hỗ trợ ${url.hostname} (hỗ trợ: ${SUPPORTED_SITES.join(", ")})`);
  return { crawler, url };
}

async function fetchSource(url: URL, options: SourceRequest = {}): Promise<Response> {
  const referer = options.headers?.Referer;
  const isMangaDex = url.hostname === "api.mangadex.org" ||
    (referer !== undefined && mangadex.matches(new URL(referer)));
  let res: Response;
  try {
    res = await publicFetch(url, {
      "User-Agent": isMangaDex ? MANGADEX_USER_AGENT : USER_AGENT,
      "Accept-Language": "vi,en;q=0.8",
      ...options.headers,
      ...(options.body && { "Content-Type": "application/x-www-form-urlencoded" }),
    }, AbortSignal.timeout(20_000), options.body);
  } catch (err) {
    if (err instanceof CrawlError) throw err;
    throw new CrawlError(`Không kết nối được ${url.hostname}: ${(err as Error).message}`, 502);
  }
  if (res.headers.get("cf-mitigated") === "challenge") {
    throw new CrawlError(
      `${url.hostname} đang chặn server bằng Cloudflare. Hãy crawl khi chạy app trên máy cá nhân (pnpm dev).`,
      502,
    );
  }
  if (res.status === 429) {
    throw new CrawlError(`${url.hostname} đang giới hạn tốc độ. Hãy đợi một lúc rồi thử lại.`, 429);
  }
  if (!res.ok) throw new CrawlError(`${url.hostname} trả về lỗi ${res.status}`, 502);
  return res;
}

/** Nhận link trang truyện (hoặc link một chương) → tên truyện + danh sách chương. */
export async function fetchManga(raw: string, language?: string): Promise<SourceManga> {
  const { crawler, url } = resolve(raw);
  if ("fetchManga" in crawler) return crawler.fetchManga(url, fetchSource, language);
  const mangaUrl = crawler.mangaUrl(url);
  const parsed = crawler.parseManga(await (await fetchSource(mangaUrl)).text(), mangaUrl);
  if (parsed.chapters.length === 0) {
    throw new CrawlError("Không tìm thấy chương nào — link sai hoặc trang nguồn đã đổi giao diện", 502);
  }
  return { url: mangaUrl.href, ...parsed, language: "vi", chapters: parsed.chapters.sort((a, b) => a.number - b.number) };
}

export async function fetchChapterImages(raw: string): Promise<string[]> {
  const { crawler, url } = resolve(raw);
  if ("fetchChapterImages" in crawler) return crawler.fetchChapterImages(url, fetchSource);
  const images = crawler.parseChapter(await (await fetchSource(url)).text(), url);
  if (images.length === 0) throw new CrawlError("Không tìm thấy ảnh nào trong chương", 502);
  return images;
}

/** Tải ảnh theo chính sách Referer của trang nguồn. */
export async function fetchImage(rawUrl: string, rawRef: string): Promise<Response> {
  const { url: ref } = resolve(rawRef);
  // TruyenVN uses referrerpolicy="no-referrer"; its CDN rejects a source Referer.
  const res = await fetchSource(parseUrl(rawUrl), { headers: truyenvn.matches(ref) ? {} : { Referer: `${ref.origin}/` } });
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new CrawlError(`Link không phải ảnh (${type || "không rõ định dạng"})`, 502);
  return res;
}

export function crawlErrorResponse(err: unknown): Response {
  if (err instanceof CrawlError) return Response.json({ error: err.message }, { status: err.status });
  console.error(err);
  return Response.json({ error: `Lỗi khi crawl: ${(err as Error).message}` }, { status: 500 });
}
