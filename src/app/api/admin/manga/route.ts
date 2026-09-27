import { guardAdminApi } from "@/lib/auth";
import { createFolder } from "@/lib/drive";
import { env } from "@/lib/env";
import { updateIndex } from "@/lib/manga-index";
import { slugify } from "@/lib/slug";
import type { Manga } from "@/lib/types";

/** Tạo truyện mới: tạo thư mục trên Drive và thêm vào index. */
export async function POST(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;

  const body = (await req.json()) as { title?: string; description?: string; genres?: string[] };
  const title = body.title?.trim();
  if (!title) return Response.json({ error: "Thiếu tên truyện" }, { status: 400 });
  const slug = slugify(title);
  if (!slug) return Response.json({ error: "Tên truyện không hợp lệ" }, { status: 400 });

  try {
    const manga = await updateIndex(async (index) => {
      if (index.mangas.some((m) => m.slug === slug)) throw new Error(`Đã có truyện với slug "${slug}"`);
      const now = new Date().toISOString();
      const created: Manga = {
        slug,
        title,
        description: body.description?.trim() ?? "",
        genres: body.genres ?? [],
        coverFileId: null,
        folderId: await createFolder(slug, env.rootFolderId),
        createdAt: now,
        updatedAt: now,
        chapters: [],
      };
      index.mangas.push(created);
      return created;
    });
    return Response.json({ manga });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 409 });
  }
}
