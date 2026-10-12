import { DriveError, downloadStream, getFileMeta } from "@/lib/drive";
import { getKnownFolderIds } from "@/lib/manga-index";

export async function GET(_req: Request, ctx: RouteContext<"/api/image/[id]">) {
  const { id } = await ctx.params;

  try {
    // Chỉ phục vụ ảnh nằm trong thư mục truyện/chương có trong index (chặn dùng proxy đọc file Drive khác).
    const [meta, folders] = await Promise.all([getFileMeta(id), getKnownFolderIds()]);
    if (meta.trashed || !meta.mimeType.startsWith("image/") || !meta.parents?.some((p) => folders.has(p))) {
      return new Response("Not found", { status: 404 });
    }
    const upstream = await downloadStream(id);
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "image/webp",
        // File trên Drive không bao giờ bị sửa (sửa = upload file mới, id mới),
        // nên CDN của Vercel có thể cache vĩnh viễn → Drive chỉ bị gọi 1 lần mỗi ảnh.
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
      },
    });
  } catch (err) {
    const status = err instanceof DriveError && err.status === 404 ? 404 : 502;
    return new Response("Không tải được ảnh", { status });
  }
}
