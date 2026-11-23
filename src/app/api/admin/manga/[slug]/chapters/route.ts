import { guardAdminApi } from "@/lib/auth";
import { createFolder, isDriveFolderIn, saveJson } from "@/lib/drive";
import { env } from "@/lib/env";
import { readIndexFresh, updateIndex } from "@/lib/manga-index";
import { chapterSlug } from "@/lib/slug";
import type { Chapter, Page } from "@/lib/types";
import { chapterLanguage, isChapterLanguage, variantIndex, variantSlug } from "@/lib/languages";

type Ctx = RouteContext<"/api/admin/manga/[slug]/chapters">;

/** Gán ngôn ngữ cho toàn bộ chương cũ, giữ nguyên thư mục và URL. */
export async function PATCH(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { language } = (await req.json().catch(() => null)) ?? {};
  if (language !== "en" && language !== "vi") return Response.json({ error: "Chọn tiếng Anh hoặc tiếng Việt" }, { status: 400 });
  const result = await updateIndex((index) => {
    const manga = index.mangas.find((m) => m.slug === slug);
    if (!manga) return "missing";
    const legacy = manga.chapters.filter((c) => chapterLanguage(c) === "und");
    if (legacy.some((c) => variantIndex(manga.chapters, c.number, language) >= 0)) return "conflict";
    for (const chapter of legacy) chapter.language = language;
    manga.updatedAt = new Date().toISOString();
    return "ok";
  });
  if (result === "missing") return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
  if (result === "conflict") return Response.json({ error: "Có chương trùng số ở ngôn ngữ đích. Hãy gán từng chương; chưa thay đổi dữ liệu." }, { status: 409 });
  return Response.json({ ok: true });
}

/**
 * Bước 1 của upload chapter: tạo thư mục mới trên Drive (chưa ghi vào index).
 * Luôn tạo thư mục mới kể cả khi upload lại chapter cũ, để bản cũ vẫn đọc được
 * cho tới khi bản mới upload xong.
 */
export async function POST(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const { number, language = "und" } = (await req.json().catch(() => null)) ?? {};
  if (!isChapterLanguage(language)) return Response.json({ error: "Ngôn ngữ không hợp lệ" }, { status: 400 });
  if (!Number.isFinite(number) || number < 0) {
    return Response.json({ error: "Số chương không hợp lệ" }, { status: 400 });
  }

  const manga = (await readIndexFresh()).mangas.find((m) => m.slug === slug);
  if (!manga) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });

  const name = `${chapterSlug(number)}_${language}_${Date.now()}`;
  const folderId = await createFolder(name, manga.folderId);
  return Response.json({ folderId, slug: variantSlug(manga.chapters, number, language) });
}

/** Bước 2: sau khi upload hết ảnh, lưu pages.json vào thư mục chương rồi ghi chapter vào index (thay thế bản cũ nếu có). */
export async function PUT(req: Request, ctx: Ctx) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  const { slug } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { number: number; language?: unknown; title?: string; folderId: string; pages: Page[] } | null;
  if (!body) return Response.json({ error: "Dữ liệu chương không hợp lệ" }, { status: 400 });
  const language = body.language === undefined ? "und" : body.language;
  if (!isChapterLanguage(language) || !Number.isFinite(body.number) || body.number < 0) {
    return Response.json({ error: "Ngôn ngữ hoặc số chương không hợp lệ" }, { status: 400 });
  }
  if (typeof body.folderId !== "string" || !/^[\w-]+$/.test(body.folderId) ||
      (body.title !== undefined && typeof body.title !== "string") ||
      !Array.isArray(body.pages) || body.pages.length === 0 || body.pages.some((page) =>
        !page || typeof page.id !== "string" || !/^[\w-]+$/.test(page.id) ||
        !Number.isSafeInteger(page.w) || page.w <= 0 || !Number.isSafeInteger(page.h) || page.h <= 0)) {
    return Response.json({ error: "Thiếu folderId hoặc danh sách trang" }, { status: 400 });
  }

  const pages = body.pages.map(({ id, w, h }) => ({ id, w, h }));
  try {
    const chapter = await updateIndex(async (index) => {
      const manga = index.mangas.find((m) => m.slug === slug);
      if (!manga) throw Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
      if (!(await isDriveFolderIn(manga.folderId, env.rootFolderId)) ||
          !(await isDriveFolderIn(body.folderId, manga.folderId))) {
        throw Response.json({ error: "Thư mục chương không thuộc truyện" }, { status: 403 });
      }

      const pagesFileId = await saveJson(pages, { id: null, name: "pages.json", parentId: body.folderId });
      const created: Chapter = {
        slug: variantSlug(manga.chapters, body.number, language),
        language,
        number: body.number,
        title: body.title?.trim() ?? "",
        folderId: body.folderId,
        createdAt: new Date().toISOString(),
        pagesFileId,
        pageCount: pages.length,
      };
      const existing = variantIndex(manga.chapters, created.number, language);
      if (existing >= 0) {
        manga.chapters[existing] = created;
      } else {
        manga.chapters.push(created);
      }
      manga.updatedAt = created.createdAt;
      return created;
    });
    return Response.json({ chapter });
  } catch (err) {
    if (err instanceof Response) return err;
    throw err;
  }
}
