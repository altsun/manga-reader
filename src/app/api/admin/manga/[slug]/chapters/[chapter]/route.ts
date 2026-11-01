import { guardAdminApi } from "@/lib/auth";
import { trashFile } from "@/lib/drive";
import { updateIndex } from "@/lib/manga-index";
import { assignLanguage, isChapterLanguage } from "@/lib/languages";

export async function PATCH(req: Request, ctx: RouteContext<"/api/admin/manga/[slug]/chapters/[chapter]">) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug, chapter } = await ctx.params;
  const { language } = await req.json();
  if (!isChapterLanguage(language)) return Response.json({ error: "Ngôn ngữ không hợp lệ" }, { status: 400 });
  const result = await updateIndex((index) => {
    const manga = index.mangas.find((m) => m.slug === slug);
    const found = manga?.chapters.find((c) => c.slug === chapter);
    if (!manga || !found) return "missing";
    if (!assignLanguage(manga.chapters, found, language)) return "conflict";
    manga.updatedAt = new Date().toISOString();
    return "ok";
  });
  if (result === "missing") return Response.json({ error: "Không tìm thấy chương" }, { status: 404 });
  if (result === "conflict") return Response.json({ error: "Đã có bản ngôn ngữ này cùng số chương. Không thể gán đè." }, { status: 409 });
  return Response.json({ ok: true });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/admin/manga/[slug]/chapters/[chapter]">) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug, chapter } = await ctx.params;

  const removed = await updateIndex(async (index) => {
    const manga = index.mangas.find((m) => m.slug === slug);
    const i = manga?.chapters.findIndex((c) => c.slug === chapter) ?? -1;
    if (!manga || i < 0) return false;
    await trashFile(manga.chapters[i].folderId);
    manga.chapters.splice(i, 1);
    return true;
  });
  if (!removed) return Response.json({ error: "Không tìm thấy chương" }, { status: 404 });
  return Response.json({ ok: true });
}
