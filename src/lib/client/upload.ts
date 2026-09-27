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
