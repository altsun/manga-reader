import { processImage } from "./process-images";
import type { Page } from "@/lib/types";

const CONCURRENCY = 4;

/** Ảnh của một trang: file có sẵn, hoặc hàm tải ảnh về (crawl) — chỉ gọi khi tới lượt xử lý. */
export type ImageSource = Blob | (() => Promise<Blob>);

export async function api<T>(url: string, init: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init.method,
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Lỗi ${res.status}`);
  return data;
}

function extFor(type: string) {
  return type === "image/jpeg" ? "jpg" : type.split("/")[1];
}

/** Xin upload session từ server rồi PUT file thẳng lên Drive. Tự thử lại tối đa 3 lần. */
export async function uploadToDrive(blob: Blob, folderId: string, baseName: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { uploadUrl } = await api<{ uploadUrl: string }>("/api/admin/upload-session", {
        method: "POST",
        body: { folderId, name: `${baseName}.${extFor(blob.type)}`, mimeType: blob.type },
      });
      const res = await fetch(uploadUrl, { method: "PUT", body: blob, headers: { "Content-Type": blob.type } });
      if (!res.ok) throw new Error(`Drive trả về ${res.status}`);
      return ((await res.json()) as { id: string }).id;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastError;
}

/** Chạy các tác vụ với số luồng giới hạn, giữ nguyên thứ tự kết quả. */
export async function runPool<T, R>(items: T[], limit: number, worker: (item: T, i: number) => Promise<R>) {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Upload một chương hoàn chỉnh: tạo thư mục trên Drive → nén & upload từng ảnh → ghi vào index.
 * `images` phải là danh sách ảnh đã lọc & sắp xếp theo thứ tự đọc (xem collectImageFiles).
 */
export async function uploadChapter(opts: {
  mangaSlug: string;
  number: number;
  title: string;
  images: ImageSource[];
  onProgress?: (done: number, total: number) => void;
}): Promise<{ pageCount: number }> {
  const { mangaSlug, number, title, images, onProgress } = opts;
  const { folderId } = await api<{ folderId: string }>(`/api/admin/manga/${mangaSlug}/chapters`, {
    method: "POST",
    body: { number },
  });

  let done = 0;
  onProgress?.(done, images.length);

  // Mỗi file có thể bị cắt thành nhiều trang (ảnh quá dài) → kết quả là mảng các trang.
  const perFile = await runPool(images, CONCURRENCY, async (source, i) => {
    const slices = await processImage(typeof source === "function" ? await source() : source);
    const pages: Page[] = [];
    for (const [j, slice] of slices.entries()) {
      const name = String(i + 1).padStart(3, "0") + (slices.length > 1 ? `-${j + 1}` : "");
      pages.push({ id: await uploadToDrive(slice.blob, folderId, name), w: slice.w, h: slice.h });
    }
    onProgress?.(++done, images.length);
    return pages;
  });

  const pages = perFile.flat();
  await api(`/api/admin/manga/${mangaSlug}/chapters`, {
    method: "PUT",
    body: { number, title, folderId, pages },
  });
  return { pageCount: pages.length };
}
