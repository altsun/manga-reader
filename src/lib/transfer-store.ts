import "server-only";
import { neon } from "@neondatabase/serverless";
import type { ChapterLanguage } from "./types";
import {
  TRANSFER_MAX_IMAGE_REQUESTS,
  TRANSFER_MAX_MANIFEST_REQUESTS,
  TRANSFER_SESSION_IDLE_MS,
  TRANSFER_SESSION_MAX_MS,
  TRANSFER_TICKETS_PER_MINUTE,
  TRANSFER_TICKET_TTL_MS,
  hashTransferToken,
  randomTransferToken,
} from "./transfer-protocol";

export type TransferScope = {
  mangaSlug: string;
  language: ChapterLanguage;
  chapterSlug: string | null;
};

export type TransferSession = TransferScope & {
  createdAt: number;
  lastUsedAt: number;
  idleExpiresAt: number;
  hardExpiresAt: number;
};

export type SessionUse =
  | { status: "ok"; session: TransferSession }
  | { status: "invalid" | "expired" | "quota" };

export class TransferRateLimitError extends Error {
  constructor() {
    super("Bạn đã tạo quá nhiều liên kết chuyển trong một phút. Hãy đợi rồi thử lại.");
    this.name = "TransferRateLimitError";
  }
}

function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing");
  return neon(url, { fetchOptions: { cache: "no-store", signal: AbortSignal.timeout(5000) } });
}

function sessionFromRow(row: Record<string, unknown>): TransferSession {
  return {
    mangaSlug: String(row.manga_slug),
    language: row.language as ChapterLanguage,
    chapterSlug: row.chapter_slug ? String(row.chapter_slug) : null,
    createdAt: Number(row.created_at),
    lastUsedAt: Number(row.last_used),
    idleExpiresAt: Number(row.idle_expires_at),
    hardExpiresAt: Number(row.hard_expires_at),
  };
}

/**
 * Tạo mã chuyển ngắn hạn. Chỉ admin gọi được route này; giới hạn theo phút
 * nằm ở đây thay vì dựa vào bộ nhớ của một instance serverless.
 */
export async function issueTransferTicket(scope: TransferScope): Promise<{ code: string; expiresAt: number }> {
  const sql = database();
  const now = Date.now();
  const [{ count }] = await sql`
    SELECT count(*)::int AS count
    FROM transfer_tickets
    WHERE created_at_ms > ${now - 60_000}
  `;
  if (Number(count) >= TRANSFER_TICKETS_PER_MINUTE) throw new TransferRateLimitError();

  const code = randomTransferToken();
  const codeHash = hashTransferToken(code);
  const expiresAt = now + TRANSFER_TICKET_TTL_MS;
  await sql`
    INSERT INTO transfer_tickets
      (code_hash, manga_slug, language, chapter_slug, created_at_ms, expires_at_ms)
    VALUES
      (${codeHash}, ${scope.mangaSlug}, ${scope.language}, ${scope.chapterSlug}, ${now}, ${expiresAt})
  `;
  // Dọn mã đã hết hạn từ lâu, không đụng tới hàng còn hiệu lực.
  await sql`DELETE FROM transfer_tickets WHERE expires_at_ms < ${now - 24 * 60 * 60_000}`;
  return { code, expiresAt };
}

/** Đổi mã một lần thành token phiên; token gốc không được lưu trong DB. */
export async function redeemTransferTicket(code: string): Promise<{
  token: string;
  session: TransferSession;
  idleExpiresAt: number;
  hardExpiresAt: number;
} | null> {
  const sql = database();
  const now = Date.now();
  const token = randomTransferToken();
  const codeHash = hashTransferToken(code);
  const tokenHash = hashTransferToken(token);
  const idleExpiresAt = now + TRANSFER_SESSION_IDLE_MS;
  const hardExpiresAt = now + TRANSFER_SESSION_MAX_MS;
  const rows = await sql`
    WITH redeemed AS (
      UPDATE transfer_tickets
      SET redeemed_at_ms = ${now}
      WHERE code_hash = ${codeHash}
        AND redeemed_at_ms IS NULL
        AND expires_at_ms > ${now}
      RETURNING manga_slug, language, chapter_slug
    )
    INSERT INTO transfer_sessions (
      token_hash, manga_slug, language, chapter_slug,
      created_at_ms, last_used_ms, idle_expires_at_ms, hard_expires_at_ms
    )
    SELECT ${tokenHash}, manga_slug, language, chapter_slug, ${now}, ${now}, ${idleExpiresAt}, ${hardExpiresAt}
    FROM redeemed
    RETURNING manga_slug, language, chapter_slug,
      created_at_ms::float8 AS created_at,
      last_used_ms::float8 AS last_used,
      idle_expires_at_ms::float8 AS idle_expires_at,
      hard_expires_at_ms::float8 AS hard_expires_at
  `;
  if (!rows.length) return null;
  const session = sessionFromRow(rows[0] as Record<string, unknown>);
  return { token, session, idleExpiresAt, hardExpiresAt };
}

/** Kiểm tra thời hạn và tiêu một lượt hạn mức trong cùng một câu lệnh nguyên tử. */
export async function consumeTransferSession(
  rawToken: string,
  kind: "manifest" | "image",
): Promise<SessionUse> {
  const sql = database();
  const tokenHash = hashTransferToken(rawToken);
  const now = Date.now();
  const idleExpiresAt = now + TRANSFER_SESSION_IDLE_MS;
  const rows = kind === "manifest"
    ? await sql`
        UPDATE transfer_sessions
        SET last_used_ms = ${now},
            idle_expires_at_ms = ${idleExpiresAt},
            manifest_requests = manifest_requests + 1
        WHERE token_hash = ${tokenHash}
          AND revoked_at_ms IS NULL
          AND hard_expires_at_ms > ${now}
          AND idle_expires_at_ms > ${now}
          AND manifest_requests < ${TRANSFER_MAX_MANIFEST_REQUESTS}
        RETURNING manga_slug, language, chapter_slug,
          created_at_ms::float8 AS created_at,
          last_used_ms::float8 AS last_used,
          idle_expires_at_ms::float8 AS idle_expires_at,
          hard_expires_at_ms::float8 AS hard_expires_at
      `
    : await sql`
        UPDATE transfer_sessions
        SET last_used_ms = ${now},
            idle_expires_at_ms = ${idleExpiresAt},
            image_requests = image_requests + 1
        WHERE token_hash = ${tokenHash}
          AND revoked_at_ms IS NULL
          AND hard_expires_at_ms > ${now}
          AND idle_expires_at_ms > ${now}
          AND image_requests < ${TRANSFER_MAX_IMAGE_REQUESTS}
        RETURNING manga_slug, language, chapter_slug,
          created_at_ms::float8 AS created_at,
          last_used_ms::float8 AS last_used,
          idle_expires_at_ms::float8 AS idle_expires_at,
          hard_expires_at_ms::float8 AS hard_expires_at
      `;
  if (rows.length) {
    return { status: "ok", session: sessionFromRow(rows[0] as Record<string, unknown>) };
  }

  const [existing] = await sql`
    SELECT manga_slug, language, chapter_slug,
      created_at_ms::float8 AS created_at,
      last_used_ms::float8 AS last_used,
      idle_expires_at_ms::float8 AS idle_expires_at,
      hard_expires_at_ms::float8 AS hard_expires_at,
      revoked_at_ms, manifest_requests, image_requests
    FROM transfer_sessions
    WHERE token_hash = ${tokenHash}
  `;
  if (!existing || existing.revoked_at_ms !== null) return { status: "invalid" };
  if (Number(existing.hard_expires_at) <= now || Number(existing.idle_expires_at) <= now) {
    return { status: "expired" };
  }
  const used = kind === "manifest" ? Number(existing.manifest_requests) : Number(existing.image_requests);
  const limit = kind === "manifest" ? TRANSFER_MAX_MANIFEST_REQUESTS : TRANSFER_MAX_IMAGE_REQUESTS;
  return used >= limit ? { status: "quota" } : { status: "invalid" };
}
