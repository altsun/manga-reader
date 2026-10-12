import { guardAdminApi } from "@/lib/auth";
import { createFolder, saveJson, trashFile } from "@/lib/drive";
import { readIndexFresh, updateIndex } from "@/lib/manga-index";
import { chapterSlug } from "@/lib/slug";
import type { Chapter, Page } from "@/lib/types";

type Ctx = RouteContext<"/api/admin/manga/[slug]/chapters">;

/**
 * Bước 1 của upload chapter: tạo thư mục mới trên Drive (chưa ghi vào index).
 * Luôn tạo thư mục mới kể cả khi upload lại chapter cũ, để bản cũ vẫn đọc được
 * cho tới khi bản mới upload xong.
 */
export async function POST(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { number } = (await req.json()) as { number: number };
  if (!Number.isFinite(number) || number < 0) {
    return Response.json({ error: "Số chương không hợp lệ" }, { status: 400 });
  }

  const manga = (await readIndexFresh()).mangas.find((m) => m.slug === slug);
  if (!manga) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });

  const name = `${chapterSlug(number)}_${Date.now()}`;
  const folderId = await createFolder(name, manga.folderId);
  return Response.json({ folderId, slug: chapterSlug(number) });
}

/** Bước 2: sau khi upload hết ảnh, lưu pages.json vào thư mục chương rồi ghi chapter vào index (thay thế bản cũ nếu có). */
export async function PUT(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json()) as { number: number; title?: string; folderId: string; pages: Page[] };
  if (!body.folderId || !Array.isArray(body.pages) || body.pages.length === 0) {
    return Response.json({ error: "Thiếu folderId hoặc danh sách trang" }, { status: 400 });
  }

  const pages = body.pages.map(({ id, w, h }) => ({ id, w, h }));
  const pagesFileId = await saveJson(pages, { id: null, name: "pages.json", parentId: body.folderId });

  const chapter = await updateIndex(async (index) => {
    const manga = index.mangas.find((m) => m.slug === slug);
    if (!manga) return null;
    const created: Chapter = {
      slug: chapterSlug(body.number),
      number: body.number,
      title: body.title?.trim() ?? "",
      folderId: body.folderId,
      createdAt: new Date().toISOString(),
      pagesFileId,
      pageCount: pages.length,
    };
    const existing = manga.chapters.findIndex((c) => c.slug === created.slug);
    if (existing >= 0) {
      const old = manga.chapters[existing];
      if (old.folderId !== created.folderId) await trashFile(old.folderId).catch(() => {});
      manga.chapters[existing] = created;
    } else {
      manga.chapters.push(created);
    }
    manga.updatedAt = created.createdAt;
    return created;
  });
  if (!chapter) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
  return Response.json({ chapter });
}
