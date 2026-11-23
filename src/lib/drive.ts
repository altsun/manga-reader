import "server-only";
import { env } from "./env";

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const FOLDER_MIME = "application/vnd.google-apps.folder";

let cachedToken: { value: string; expiresAt: number } | null = null;

/** Access token lấy từ refresh token của tài khoản chứa Drive, cache tới gần lúc hết hạn. */
export async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.driveClientId,
      client_secret: env.driveClientSecret,
      refresh_token: env.refreshToken,
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Không lấy được access token Google: ${res.status} ${await res.text()}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const send = async () => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${await getAccessToken()}`);
    return fetch(url, { ...init, headers, cache: "no-store" });
  };
  let res = await send();
  // Token cache có thể bị Google vô hiệu trước hạn (thu hồi quyền, cấp lại refresh token…) → lấy token mới, thử lại một lần.
  if (res.status === 401) {
    cachedToken = null;
    res = await send();
  }
  if (!res.ok) {
    throw new DriveError(res.status, `${init.method ?? "GET"} ${url}: ${await res.text()}`);
  }
  return res;
}

export class DriveError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(`Drive API ${status} — ${message}`);
  }
}

function escapeQuery(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export async function findFileId(name: string, parentId: string): Promise<string | null> {
  const q = `name = '${escapeQuery(name)}' and '${parentId}' in parents and trashed = false`;
  const res = await driveFetch(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(id)", pageSize: "1" })}`);
  const data = (await res.json()) as { files: { id: string }[] };
  return data.files[0]?.id ?? null;
}

export async function createFolder(name: string, parentId: string): Promise<string> {
  const res = await driveFetch(`${DRIVE}/files?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parentId] }),
  });
  return ((await res.json()) as { id: string }).id;
}

/** Đưa vào thùng rác (khôi phục được trong 30 ngày) thay vì xoá vĩnh viễn. */
export async function trashFile(id: string): Promise<void> {
  await driveFetch(`${DRIVE}/files/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trashed: true }),
  });
}

export async function getFileMeta(id: string): Promise<{ mimeType: string; parents?: string[]; trashed: boolean }> {
  const res = await driveFetch(`${DRIVE}/files/${id}?fields=mimeType,parents,trashed`);
  return res.json();
}

export async function isDriveFolderIn(id: string, parentId: string): Promise<boolean> {
  if (id === parentId || !/^[\w-]+$/.test(id)) return false;
  try {
    const meta = await getFileMeta(id);
    return meta.trashed === false && meta.mimeType === FOLDER_MIME && meta.parents?.includes(parentId) === true;
  } catch (err) {
    if (err instanceof DriveError && (err.status === 403 || err.status === 404)) return false;
    throw err;
  }
}

export async function downloadText(id: string): Promise<string> {
  const res = await driveFetch(`${DRIVE}/files/${id}?alt=media`);
  return res.text();
}

export async function downloadStream(id: string): Promise<Response> {
  return driveFetch(`${DRIVE}/files/${id}?alt=media`);
}

/** Tạo mới (nếu chưa có id) hoặc ghi đè nội dung một file JSON nhỏ. */
export async function saveJson(
  data: unknown,
  opts: { id: string | null; name: string; parentId: string },
): Promise<string> {
  const content = JSON.stringify(data, null, 2);
  if (opts.id) {
    await driveFetch(`${UPLOAD}/files/${opts.id}?uploadType=media`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: content,
    });
    return opts.id;
  }
  const boundary = `b${crypto.randomUUID()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: opts.name, parents: [opts.parentId], mimeType: "application/json" }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
  const res = await driveFetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return ((await res.json()) as { id: string }).id;
}

/**
 * Tạo resumable upload session. Trình duyệt sẽ PUT file thẳng vào URL trả về,
 * không đi qua Vercel (tránh giới hạn body 4.5MB). Header Origin bắt buộc để Drive trả CORS.
 */
export async function createUploadSession(opts: {
  name: string;
  parentId: string;
  mimeType: string;
  origin: string;
}): Promise<string> {
  const res = await driveFetch(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": opts.mimeType,
      Origin: opts.origin,
    },
    body: JSON.stringify({ name: opts.name, parents: [opts.parentId] }),
  });
  const location = res.headers.get("location");
  if (!location) throw new Error("Drive không trả về upload URL");
  return location;
}
