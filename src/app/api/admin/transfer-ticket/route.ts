import { guardAdminApi } from "@/lib/auth";
import { chapterLanguage, isChapterLanguage, languageChapters } from "@/lib/languages";
import { readIndexFresh } from "@/lib/manga-index";
import {
  isTransferConfigured,
  translatorLaunchUrl,
} from "@/lib/transfer-protocol";
import { issueTransferTicket, TransferRateLimitError } from "@/lib/transfer-store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await guardAdminApi(req);
  if (denied) return denied;
  if (!isTransferConfigured()) {
    return Response.json(
      { error: "Chưa cấu hình DATABASE_URL hoặc MANGA_TRANSLATOR_URL cho tính năng chuyển." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    mangaSlug?: unknown;
    language?: unknown;
    chapterSlug?: unknown;
  } | null;
  if (!body || typeof body.mangaSlug !== "string" || !body.mangaSlug.trim() ||
      !isChapterLanguage(body.language) ||
      (body.chapterSlug !== undefined && body.chapterSlug !== null && typeof body.chapterSlug !== "string")) {
    return Response.json({ error: "Yêu cầu chuyển không hợp lệ." }, { status: 400 });
  }

  const mangaSlug = body.mangaSlug.trim();
  const manga = (await readIndexFresh()).mangas.find((item) => item.slug === mangaSlug);
  if (!manga) return Response.json({ error: "Không tìm thấy truyện." }, { status: 404 });
  const chapters = languageChapters(manga.chapters, body.language);
  if (!chapters.length) {
    return Response.json({ error: "Ngôn ngữ này chưa có chương để chuyển." }, { status: 422 });
  }
  const chapterSlug = typeof body.chapterSlug === "string" && body.chapterSlug ? body.chapterSlug : null;
  if (chapterSlug) {
    const chapter = chapters.find((item) => item.slug === chapterSlug);
    if (!chapter || chapterLanguage(chapter) !== body.language) {
      return Response.json({ error: "Chương không thuộc đúng truyện và ngôn ngữ." }, { status: 422 });
    }
  }

  try {
    const ticket = await issueTransferTicket({
      mangaSlug,
      language: body.language,
      chapterSlug,
    });
    const url = translatorLaunchUrl(ticket.code, new URL(req.url).origin);
    if (!url) return Response.json({ error: "URL Manga Translator không hợp lệ." }, { status: 503 });
    return Response.json(
      { url, expiresAt: ticket.expiresAt },
      { status: 201, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    if (err instanceof TransferRateLimitError) {
      return Response.json({ error: err.message }, { status: 429, headers: { "Retry-After": "60" } });
    }
    console.error("Không tạo được mã chuyển", err);
    return Response.json({ error: "Không tạo được liên kết chuyển. Thử lại sau." }, { status: 503 });
  }
}
