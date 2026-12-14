import { authorizeTransferRequest } from "@/lib/transfer-access";
import { chapterFingerprint, transferPreflight, withTransferCors } from "@/lib/transfer-protocol";
import { languageChapters } from "@/lib/languages";
import { getChapterPages, readIndexFresh } from "@/lib/manga-index";

export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return transferPreflight(req);
}

export async function GET(req: Request) {
  const access = await authorizeTransferRequest(req, "manifest");
  if (!access.ok) return access.response;
  const { session } = access;
  const slug = new URL(req.url).searchParams.get("slug") || "";
  if (!slug) return withTransferCors(Response.json({ error: "Thiếu mã chương." }, { status: 400 }), req);
  if (session.chapterSlug && session.chapterSlug !== slug) {
    return withTransferCors(Response.json({ error: "Phiên chuyển chỉ có quyền với chương đã chọn." }, { status: 403 }), req);
  }
  try {
    const manga = (await readIndexFresh()).mangas.find((item) => item.slug === session.mangaSlug);
    const chapter = manga
      ? languageChapters(manga.chapters, session.language).find((item) => item.slug === slug)
      : undefined;
    if (!chapter) {
      return withTransferCors(Response.json({ error: "Không tìm thấy chương trong phạm vi đã cấp." }, { status: 404 }), req);
    }
    const pages = await getChapterPages(chapter.pagesFileId);
    return withTransferCors(Response.json({
      chapter: {
        id: chapter.slug,
        number: chapter.number,
        title: chapter.title,
        pageCount: chapter.pageCount,
      },
      pages: pages.map((page) => ({ id: page.id, width: page.w, height: page.h, mime: "image/webp" })),
      fingerprint: chapterFingerprint(chapter, pages),
    }), req);
  } catch (err) {
    console.error("Không đọc được chương chuyển", err);
    return withTransferCors(Response.json({ error: "Không đọc được dữ liệu chương." }, { status: 503 }), req);
  }
}
