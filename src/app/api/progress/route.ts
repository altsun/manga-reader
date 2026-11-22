import { getAccount, isAdminEmail, isSameOrigin } from "@/lib/auth";
import { chapterLanguage, isChapterLanguage } from "@/lib/languages";
import { getManga } from "@/lib/manga-index";
import { isProgressStoreConfigured, readProgress, writeProgress } from "@/lib/progress-store";
import type { ProgressUpdate } from "@/lib/reading-progress";

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  const account = await getAccount();
  const enabled = isProgressStoreConfigured();
  if (!account) return json({ account: null });
  const legacyAdmin = isAdminEmail(account.email);
  const session = { account: account.sub, email: account.email, legacyAdmin };
  if (!enabled) return json(session);
  try {
    return json({ ...session, entries: await readProgress(account.sub) });
  } catch {
    return json(session, 503);
  }
}

const id = /^[\w-]{1,200}$/;
const revision = /^[0-9a-f]{32}$/;

export async function PUT(req: Request) {
  if (!isSameOrigin(req)) return json({}, 403);
  const account = await getAccount();
  if (!account) return json({}, 401);
  if (!isProgressStoreConfigured()) return json({}, 503);

  const update = (await req.json().catch(() => null)) as ProgressUpdate | null;
  if (
    !update || typeof update.manga !== "string" || !id.test(update.manga) ||
    typeof update.chapter !== "string" || !id.test(update.chapter) ||
    (update.language !== undefined && !isChapterLanguage(update.language)) ||
    typeof update.revision !== "string" || !revision.test(update.revision) ||
    (update.base !== null && (typeof update.base !== "string" || !revision.test(update.base))) ||
    (update.language === undefined && update.base !== null)
  ) return json({}, 400);
  // A session change in another tab must never send an old account's queue to the new account.
  if (update.account !== account.sub) return json({}, 409);

  try {
    const manga = await getManga(update.manga);
    const chapter = manga?.chapters.find((item) => item.slug === update.chapter);
    if (!chapter) return json({}, 422);
    const language = chapterLanguage(chapter);
    if (update.language !== undefined && update.language !== language) return json({}, 422);
    const key = `${update.manga}:${language}`;
    const progress = await writeProgress(account.sub, update.manga, language, update.base, {
      chapter: chapter.slug,
      number: chapter.number,
      at: Date.now(),
      revision: update.revision,
    });
    return json({ key, progress });
  } catch {
    return json({}, 503);
  }
}
