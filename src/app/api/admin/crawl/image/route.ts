import { guardAdminApi } from "@/lib/auth";
import { crawlErrorResponse, fetchImage } from "@/lib/crawlers";
import { proxyImageResponse } from "@/lib/image-response";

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
    return proxyImageResponse(res, "private, no-store");
  } catch (err) {
    return crawlErrorResponse(err);
  }
}
