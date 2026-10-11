import { guardAdminApi } from "@/lib/auth";
import { crawlErrorResponse, fetchImage } from "@/lib/crawlers";

/**
 * Proxy ảnh từ web nguồn: trình duyệt không tự tải được vì CDN chặn hotlink (cần Referer)
 * và không bật CORS. Chỉ admin dùng được.
 */
export async function GET(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const params = new URL(req.url).searchParams;
  try {
    const res = await fetchImage(params.get("url") ?? "", params.get("ref") ?? "");
    return new Response(res.body, {
      headers: { "Content-Type": res.headers.get("content-type")!, "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return crawlErrorResponse(err);
  }
}
