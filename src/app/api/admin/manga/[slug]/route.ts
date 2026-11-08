import { guardAdminApi } from "@/lib/auth";
import { updateIndex } from "@/lib/manga-index";
import { isChapterLanguage } from "@/lib/languages";
import { cleanAliases, isAliasList } from "@/lib/manga-titles";

type Ctx = RouteContext<"/api/admin/manga/[slug]">;

/** Sửa thông tin truyện (tên, mô tả, thể loại, ảnh bìa, link nguồn crawl). */
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json().catch(() => null)) as {
    title?: string;
    aliases?: unknown;
    description?: string;
    genres?: string[];
    coverFileId?: string;
    sourceUrl?: string;
    sourceLanguage?: unknown;
  } | null;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      [body.title, body.description, body.coverFileId, body.sourceUrl].some((value) => value !== undefined && typeof value !== "string") ||
      (body.genres !== undefined && !isAliasList(body.genres))) {
    return Response.json({ error: "Thông tin truyện không hợp lệ" }, { status: 400 });
  }
  if (body.aliases !== undefined && !isAliasList(body.aliases)) {
    return Response.json({ error: "Tên khác phải là danh sách chuỗi" }, { status: 400 });
  }
  const aliases = body.aliases;
  if (body.sourceLanguage !== undefined && !isChapterLanguage(body.sourceLanguage)) {
    return Response.json({ error: "Ngôn ngữ nguồn không hợp lệ" }, { status: 400 });
  }

  const result = await updateIndex(async (index) => {
    const manga = index.mangas.find((m) => m.slug === slug);
    if (!manga) return null;
    if (body.title?.trim()) manga.title = body.title.trim();
    if (aliases !== undefined) manga.aliases = cleanAliases(aliases, manga.title);
    else if (body.title !== undefined && manga.aliases) manga.aliases = cleanAliases(manga.aliases, manga.title);
    if (body.description !== undefined) manga.description = body.description.trim();
    if (body.genres) manga.genres = body.genres;
    if (body.coverFileId) {
      manga.coverFileId = body.coverFileId;
    }
    if (body.sourceUrl !== undefined) {
      manga.sourceUrl = body.sourceUrl.trim() || undefined;
      if (isChapterLanguage(body.sourceLanguage)) {
        manga.sourceUrls = { ...manga.sourceUrls, [body.sourceLanguage]: manga.sourceUrl };
      }
    }
    // Chỉ lưu link nguồn thì không tính là cập nhật truyện (index sắp theo updatedAt).
    if (Object.keys(body).some((key) => key !== "sourceUrl" && key !== "sourceLanguage")) manga.updatedAt = new Date().toISOString();
    return manga;
  });
  if (!result) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
  return Response.json({ manga: result });
}

/** Xoá truyện: chuyển thư mục vào thùng rác Drive và gỡ khỏi index. */
export async function DELETE(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;

  const removed = await updateIndex(async (index) => {
    const i = index.mangas.findIndex((m) => m.slug === slug);
    if (i < 0) return false;
    index.mangas.splice(i, 1);
    return true;
  });
  if (!removed) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
  return Response.json({ ok: true });
}
