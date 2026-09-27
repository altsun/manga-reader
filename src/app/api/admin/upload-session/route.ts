import { guardAdminApi } from "@/lib/auth";
import { createUploadSession } from "@/lib/drive";

const ALLOWED_TYPES = new Set(["image/webp", "image/jpeg", "image/png", "image/gif", "image/avif"]);

export async function POST(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;

  const { folderId, name, mimeType } = (await req.json()) as {
    folderId: string;
    name: string;
    mimeType: string;
  };
  if (!folderId || !name || !ALLOWED_TYPES.has(mimeType)) {
    return Response.json({ error: "Thiếu folderId/name hoặc định dạng ảnh không hỗ trợ" }, { status: 400 });
  }

  const uploadUrl = await createUploadSession({
    name,
    parentId: folderId,
    mimeType,
    origin: new URL(req.url).origin,
  });
  return Response.json({ uploadUrl });
}
