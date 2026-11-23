import { DriveError, downloadStream, getFileMeta } from "@/lib/drive";
import { proxyImageResponse, rasterImageType } from "@/lib/image-response";
import { getKnownFolderIds } from "@/lib/manga-index";

export async function GET(_req: Request, ctx: RouteContext<"/api/image/[id]">) {
  const { id } = await ctx.params;

  try {
    // Chỉ phục vụ ảnh nằm trong thư mục truyện/chương có trong index (chặn dùng proxy đọc file Drive khác).
    const [meta, folders] = await Promise.all([getFileMeta(id), getKnownFolderIds()]);
    if (meta.trashed || !rasterImageType(meta.mimeType) || !meta.parents?.some((p) => folders.has(p))) {
      return new Response("Not found", { status: 404 });
    }
    const upstream = await downloadStream(id);
    // File trên Drive không bao giờ bị sửa (sửa = upload file mới, id mới).
    return proxyImageResponse(upstream, "public, max-age=31536000, s-maxage=31536000, immutable");
  } catch (err) {
    const status = err instanceof DriveError && err.status === 404 ? 404 : 502;
    return new Response("Không tải được ảnh", { status });
  }
}
