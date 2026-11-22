import "server-only";
import { neon } from "@neondatabase/serverless";
import type { SyncedProgress } from "./reading-progress";

export function isProgressStoreConfigured() {
  return Boolean(process.env.DATABASE_URL);
}

function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is missing");
  return neon(url, { fetchOptions: { cache: "no-store", signal: AbortSignal.timeout(5000) } });
}

export async function readProgress(account: string): Promise<Record<string, SyncedProgress>> {
  const sql = database();
  const rows = await sql`
    SELECT manga_slug || ':' || language AS key, chapter, number, read_at_ms::float8 AS at, revision
    FROM reading_progress
    WHERE account_sub = ${account}
  `;
  return Object.fromEntries(rows.map(({ key, ...progress }) => [key, progress as SyncedProgress]));
}

export async function writeProgress(
  account: string,
  manga: string,
  language: string,
  base: string | null,
  progress: SyncedProgress,
): Promise<SyncedProgress> {
  const sql = database();
  const [saved] = await sql`
    INSERT INTO reading_progress (account_sub, manga_slug, language, chapter, number, read_at_ms, revision)
    VALUES (${account}, ${manga}, ${language}, ${progress.chapter}, ${progress.number}, ${progress.at}, ${progress.revision})
    ON CONFLICT (account_sub, manga_slug, language) DO UPDATE
    SET chapter = EXCLUDED.chapter, number = EXCLUDED.number,
        read_at_ms = EXCLUDED.read_at_ms, revision = EXCLUDED.revision
    WHERE reading_progress.revision = ${base}
      AND reading_progress.revision <> EXCLUDED.revision
    RETURNING chapter, number, read_at_ms::float8 AS at, revision
  `;
  if (saved) return saved as SyncedProgress;

  // A separate statement can see a concurrent insert that won the conflict.
  const [current] = await sql`
    SELECT chapter, number, read_at_ms::float8 AS at, revision
    FROM reading_progress
    WHERE account_sub = ${account} AND manga_slug = ${manga} AND language = ${language}
  `;
  if (!current) throw new Error("Progress row disappeared");
  return current as SyncedProgress;
}
