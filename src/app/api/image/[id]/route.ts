import { DriveError, downloadStream } from "@/lib/drive";
import { getKnownImageIds } from "@/lib/manga-index";

export async function GET(_req: Request, ctx: RouteContext<"/api/image/[id]">) {
  const { id } = await ctx.params;
  if (!(await getKnownImageIds()).has(id)) {
    return new Response("Not found", { status: 404 });
  }

  try {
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
