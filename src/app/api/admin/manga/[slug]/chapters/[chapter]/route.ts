import { guardAdminApi } from "@/lib/auth";
import { trashFile } from "@/lib/drive";
import { updateIndex } from "@/lib/manga-index";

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
