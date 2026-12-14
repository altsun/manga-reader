import { downloadStream } from "@/lib/drive";
import { proxyImageResponse } from "@/lib/image-response";
import { languageChapters } from "@/lib/languages";
import { getChapterPages, readIndexFresh } from "@/lib/manga-index";
import { authorizeTransferRequest } from "@/lib/transfer-access";
import { transferPreflight, withTransferCors } from "@/lib/transfer-protocol";

export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return transferPreflight(req);
}

export async function GET(req: Request) {
  const access = await authorizeTransferRequest(req, "image");
  if (!access.ok) return access.response;
  const { session } = access;
  const params = new URL(req.url).searchParams;
  const chapterSlug = params.get("chapter") || "";
  const pageId = params.get("page") || "";
  if (!chapterSlug || !pageId) {
    return withTransferCors(Response.json({ error: "Thiếu chương hoặc trang ảnh." }, { status: 400 }), req);
  }
  if (session.chapterSlug && session.chapterSlug !== chapterSlug) {
    return withTransferCors(Response.json({ error: "Phiên chuyển chỉ có quyền với chương đã chọn." }, { status: 403 }), req);
  }
  try {
    const manga = (await readIndexFresh()).mangas.find((item) => item.slug === session.mangaSlug);
    const chapter = manga
      ? languageChapters(manga.chapters, session.language).find((item) => item.slug === chapterSlug)
      : undefined;
    if (!chapter) {
      return withTransferCors(Response.json({ error: "Không tìm thấy chương trong phạm vi đã cấp." }, { status: 404 }), req);
    }
    const pages = await getChapterPages(chapter.pagesFileId);
    if (!pages.some((page) => page.id === pageId)) {
      return withTransferCors(Response.json({ error: "Trang không thuộc chương đã cấp." }, { status: 404 }), req);
    }
    const upstream = await downloadStream(pageId);
    return withTransferCors(proxyImageResponse(upstream, "private, no-store"), req);
  } catch (err) {
    console.error("Không tải được ảnh chuyển", err);
    return withTransferCors(Response.json({ error: "Không tải được ảnh." }, { status: 502 }), req);
  }
}
