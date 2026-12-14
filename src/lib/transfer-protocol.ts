import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Chapter, Page } from "./types";

export const TRANSFER_TICKET_TTL_MS = 2 * 60_000;
export const TRANSFER_SESSION_IDLE_MS = 15 * 60_000;
export const TRANSFER_SESSION_MAX_MS = 60 * 60_000;
export const TRANSFER_TICKETS_PER_MINUTE = 10;
export const TRANSFER_MAX_MANIFEST_REQUESTS = 500;
export const TRANSFER_MAX_IMAGE_REQUESTS = 5000;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function randomTransferToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isTransferToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function hashTransferToken(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function chapterFingerprint(chapter: Pick<Chapter, "slug" | "pagesFileId" | "pageCount">, pages: Page[]): string {
  return createHash("sha256")
    .update(JSON.stringify({
      slug: chapter.slug,
      pagesFileId: chapter.pagesFileId,
      pageCount: chapter.pageCount,
      pages: pages.map((page) => ({ id: page.id, w: page.w, h: page.h })),
    }))
    .digest("hex");
}

/** URL tĩnh của translator, giữ pathname nếu deploy dưới thư mục con. */
export function configuredTranslatorUrl(): URL | null {
  const raw = process.env.MANGA_TRANSLATOR_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
      return null;
    }
    return new URL(url.href);
  } catch {
    return null;
  }
}

export function configuredTranslatorOrigin(): string | null {
  return configuredTranslatorUrl()?.origin ?? null;
}

export function translatorLaunchUrl(code: string, readerOrigin: string): string | null {
  const url = configuredTranslatorUrl();
  if (!url) return null;
  const reader = new URL(readerOrigin);
  if (reader.protocol !== "https:" && !(reader.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(reader.hostname))) {
    return null;
  }
  url.hash = `readerTransfer=${encodeURIComponent(code)}&reader=${encodeURIComponent(reader.origin)}`;
  return url.href;
}

export function isTransferConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL && configuredTranslatorUrl());
}

/** Chỉ trả CORS cho đúng origin đã cấu hình; không bao giờ dùng wildcard. */
export function transferCorsHeaders(req: Request): Record<string, string> | null {
  const allowed = configuredTranslatorOrigin();
  const origin = req.headers.get("origin");
  if (!allowed || !origin || origin !== allowed) return null;
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
}

export function requireTransferOrigin(req: Request): boolean {
  return transferCorsHeaders(req) !== null;
}

export function withTransferCors(response: Response, req: Request): Response {
  const headers = transferCorsHeaders(req);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  }
  return response;
}

export function transferPreflight(req: Request): Response {
  const headers = transferCorsHeaders(req);
  if (!headers) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers });
}

export function bearerTransferToken(req: Request): string | null {
  const authorization = req.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  return match?.[1] || null;
}
