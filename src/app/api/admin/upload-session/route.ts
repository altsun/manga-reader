import { guardAdminApi } from "@/lib/auth";
import { createUploadSession, isDriveFolderIn } from "@/lib/drive";
import { env } from "@/lib/env";
import { readIndexFresh } from "@/lib/manga-index";

const ALLOWED_TYPES = new Set(["image/webp", "image/jpeg", "image/png", "image/gif", "image/avif"]);

export async function POST(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;

  const { mangaSlug, folderId, name, mimeType } = (await req.json().catch(() => null)) ?? {};
  if (typeof mangaSlug !== "string" || !mangaSlug || typeof folderId !== "string" || !/^[\w-]+$/.test(folderId) ||
      typeof name !== "string" || !name.trim() || !ALLOWED_TYPES.has(mimeType)) {
    return Response.json({ error: "Thiếu truyện, thư mục, tên file hoặc định dạng ảnh không hỗ trợ" }, { status: 400 });
  }

  const manga = (await readIndexFresh()).mangas.find((item) => item.slug === mangaSlug);
  if (!manga) return Response.json({ error: "Không tìm thấy truyện" }, { status: 404 });
  if (!(await isDriveFolderIn(manga.folderId, env.rootFolderId)) ||
      (folderId !== manga.folderId && !(await isDriveFolderIn(folderId, manga.folderId)))) {
    return Response.json({ error: "Thư mục upload không thuộc truyện" }, { status: 403 });
  }

  const uploadUrl = await createUploadSession({
    name,
    parentId: folderId,
    mimeType,
    origin: new URL(req.url).origin,
  });
  return Response.json({ uploadUrl });
}
