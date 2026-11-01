import { guardAdminApi } from "@/lib/auth";
import { crawlErrorResponse, fetchManga } from "@/lib/crawlers";

/** Đọc trang truyện ở web nguồn → tên truyện + danh sách chương. */
export async function GET(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  try {
    const params = new URL(req.url).searchParams;
    return Response.json(await fetchManga(params.get("url") ?? "", params.get("language") ?? undefined));
  } catch (err) {
    return crawlErrorResponse(err);
  }
}
