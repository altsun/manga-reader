import { guardAdminApi } from "@/lib/auth";
import { crawlErrorResponse, fetchManga } from "@/lib/crawlers";

/** Đọc trang truyện ở web nguồn → tên truyện + danh sách chương. */
export async function GET(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  try {
    return Response.json(await fetchManga(new URL(req.url).searchParams.get("url") ?? ""));
  } catch (err) {
    return crawlErrorResponse(err);
  }
}
