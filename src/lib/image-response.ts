const rasterTypes = new Set(["image/webp", "image/jpeg", "image/png", "image/gif", "image/avif"]);

export function rasterImageType(value: string | null): string | undefined {
  const type = value?.split(";", 1)[0].trim().toLowerCase();
  return type && rasterTypes.has(type) ? type : undefined;
}

export function proxyImageResponse(upstream: Response, cacheControl: string): Response {
  const type = rasterImageType(upstream.headers.get("content-type"));
  if (!type) {
    void upstream.body?.cancel().catch(() => {});
    return Response.json({ error: "Định dạng ảnh không hỗ trợ" }, { status: 415 });
  }
  return new Response(upstream.body, {
    headers: {
      "Content-Type": type,
      "Cache-Control": cacheControl,
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
