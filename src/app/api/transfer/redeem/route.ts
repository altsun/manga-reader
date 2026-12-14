import { isChapterLanguage, languageChapters } from "@/lib/languages";
import { readIndexFresh } from "@/lib/manga-index";
import {
  isTransferConfigured,
  isTransferToken,
  requireTransferOrigin,
  transferPreflight,
  withTransferCors,
} from "@/lib/transfer-protocol";
import { redeemTransferTicket } from "@/lib/transfer-store";

export const dynamic = "force-dynamic";

export function OPTIONS(req: Request) {
  return transferPreflight(req);
}

export async function POST(req: Request) {
  if (!requireTransferOrigin(req)) return new Response("Origin không được phép", { status: 403 });
  if (!isTransferConfigured()) {
    return withTransferCors(Response.json({ error: "Tính năng chuyển chưa được cấu hình." }, { status: 503 }), req);
  }
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (!body || !isTransferToken(body.code)) {
    return withTransferCors(Response.json({ error: "Mã chuyển không hợp lệ hoặc đã hết hạn." }, { status: 404 }), req);
  }

  let redeemed;
  try {
    redeemed = await redeemTransferTicket(body.code);
  } catch (err) {
    console.error("Không đổi được mã chuyển", err);
    return withTransferCors(Response.json({ error: "Không kết nối được dịch vụ chuyển." }, { status: 503 }), req);
  }
  if (!redeemed) {
    return withTransferCors(Response.json({ error: "Mã chuyển không hợp lệ, đã dùng hoặc đã hết hạn." }, { status: 410 }), req);
  }

  try {
    const { session } = redeemed;
    const manga = (await readIndexFresh()).mangas.find((item) => item.slug === session.mangaSlug);
    if (!manga || !isChapterLanguage(session.language)) {
      return withTransferCors(Response.json({ error: "Truyện không còn tồn tại." }, { status: 404 }), req);
    }
    const allowed = languageChapters(manga.chapters, session.language)
      .filter((chapter) => !session.chapterSlug || chapter.slug === session.chapterSlug);
    const chapters = allowed.map((chapter) => ({
      id: chapter.slug,
      number: chapter.number,
      title: chapter.title,
      pageCount: chapter.pageCount,
    }));
    return withTransferCors(Response.json({
      token: redeemed.token,
      readerUrl: new URL(req.url).origin,
      manga: { slug: manga.slug, title: manga.title },
      language: session.language,
      focusChapter: session.chapterSlug,
      chapters,
      expiresAt: redeemed.hardExpiresAt,
      idleExpiresAt: redeemed.idleExpiresAt,
    }), req);
  } catch (err) {
    console.error("Không đọc được truyện chuyển", err);
    return withTransferCors(Response.json({ error: "Không đọc được dữ liệu truyện." }, { status: 503 }), req);
  }
}
