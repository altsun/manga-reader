import { processImage } from "./process-images";
import type { Chapter, ChapterLanguage, Page } from "@/lib/types";

// Ảnh nhỏ (vài trăm KB) nên thời gian chủ yếu là độ trễ request → chạy nhiều luồng.
const CONCURRENCY = 8;
/** Số chương upload chồng nhau: đủ để lấp các slot trống ở cuối mỗi chương. */
export const CHAPTER_CONCURRENCY = 2;

/** Ảnh của một trang: file có sẵn, hoặc hàm tải ảnh về (crawl) — chỉ gọi khi tới lượt xử lý. */
export type ImageSource = Blob | (() => Promise<Blob>);

export async function api<T>(url: string, init: { method: string; body?: unknown }): Promise<T> {
  const send = async () => {
    const res = await fetch(url, {
      method: init.method,
      headers: init.body ? { "Content-Type": "application/json" } : undefined,
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Lỗi ${res.status}`);
    return data;
  };
  // Coordinate catalog writes across tabs even when Vercel sends them to different instances.
  return init.method !== "GET" && url.startsWith("/api/admin/manga") && navigator.locks
    ? navigator.locks.request("manga-index", send)
    : send();
}

function extFor(type: string) {
  return type === "image/jpeg" ? "jpg" : type.split("/")[1];
}

/** Xin upload session từ server rồi PUT file thẳng lên Drive. Tự thử lại tối đa 3 lần. */
export async function uploadToDrive(blob: Blob, mangaSlug: string, folderId: string, baseName: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { uploadUrl } = await api<{ uploadUrl: string }>("/api/admin/upload-session", {
        method: "POST",
        body: { mangaSlug, folderId, name: `${baseName}.${extFor(blob.type)}`, mimeType: blob.type },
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

/** Giới hạn số tác vụ chạy cùng lúc; tác vụ gọi trước được chạy trước. */
function createLimiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await task();
    } finally {
      // Nhường slot thẳng cho tác vụ đang chờ (không giảm active) để không bị tác vụ mới chen ngang.
      const wake = waiting.shift();
      if (wake) wake();
      else active--;
    }
  };
}

/**
 * Dùng chung cho mọi chương đang upload: khi upload nhiều chương cùng lúc, tổng số ảnh
 * đẩy lên Drive vẫn không vượt CONCURRENCY. Ảnh của chương bắt đầu trước được ưu tiên,
 * chương sau chỉ lấp các slot trống lúc chương trước sắp xong.
 */
const imageSlot = createLimiter(CONCURRENCY);
/** Ghi index là đọc-sửa-ghi không khoá trên server → chỉ cho một chương ghi tại một thời điểm. */
const indexWrite = createLimiter(1);

/**
 * Upload một chương hoàn chỉnh: tạo thư mục trên Drive → nén & upload từng ảnh → ghi vào index.
 * `images` phải là danh sách ảnh đã lọc & sắp xếp theo thứ tự đọc (xem collectImageFiles).
 */
export async function uploadChapter(opts: {
  mangaSlug: string;
  language: ChapterLanguage;
  number: number;
  title: string;
  images: ImageSource[];
  onProgress?: (done: number, total: number) => void;
}): Promise<{ pageCount: number; slug: string }> {
  const { mangaSlug, language, number, title, images, onProgress } = opts;
  const { folderId } = await api<{ folderId: string }>(`/api/admin/manga/${mangaSlug}/chapters`, {
    method: "POST",
    body: { number, language },
  });

  let done = 0;
  let failed = false;
  onProgress?.(done, images.length);

  // Mỗi file có thể bị cắt thành nhiều trang (ảnh quá dài) → kết quả là mảng các trang.
  const perFile = await Promise.all(
    images.map((source, i) =>
      imageSlot(async () => {
        // Chương đã hỏng thì nhả slot ngay cho chương khác thay vì upload nốt các ảnh còn lại.
        if (failed) return [];
        try {
          const slices = await processImage(typeof source === "function" ? await source() : source);
          const pages: Page[] = await Promise.all(
            slices.map(async (slice, j) => {
              const name = String(i + 1).padStart(3, "0") + (slices.length > 1 ? `-${j + 1}` : "");
              return { id: await uploadToDrive(slice.blob, mangaSlug, folderId, name), w: slice.w, h: slice.h };
            }),
          );
          onProgress?.(++done, images.length);
          return pages;
        } catch (err) {
          failed = true;
          throw err;
        }
      }),
    ),
  );

  const pages = perFile.flat();
  const { chapter } = await indexWrite(() =>
    api<{ chapter: Chapter }>(`/api/admin/manga/${mangaSlug}/chapters`, {
      method: "PUT",
      body: { number, language, title, folderId, pages },
    }),
  );
  return { pageCount: pages.length, slug: chapter.slug };
}
