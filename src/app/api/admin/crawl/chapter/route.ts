import { guardAdminApi } from "@/lib/auth";
import { crawlErrorResponse, fetchChapterImages } from "@/lib/crawlers";

/** Đọc trang chương ở web nguồn → danh sách link ảnh, đã đổi sang link proxy /api/admin/crawl/image. */
export async function GET(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const url = new URL(req.url).searchParams.get("url") ?? "";
  try {
    const images = (await fetchChapterImages(url)).map(
      (src) => `/api/admin/crawl/image?${new URLSearchParams({ url: src, ref: url })}`,
    );
    return Response.json({ images });
  } catch (err) {
    return crawlErrorResponse(err);
  }
}
