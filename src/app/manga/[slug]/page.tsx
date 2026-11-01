import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContinueReading } from "@/components/ContinueReading";
import { Cover } from "@/components/Cover";
import { getManga } from "@/lib/manga-index";
import { chapterLabel } from "@/lib/slug";
import { availableLanguages, languageChapters, selectedLanguage, LANGUAGE_LABELS } from "@/lib/languages";

// Language selection depends on the request query; cache Drive data via getIndex instead.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/manga/[slug]">): Promise<Metadata> {
  const manga = await getManga((await params).slug);
  return { title: manga?.title ?? "Không tìm thấy" };
}

export default async function MangaPage({ params, searchParams }: PageProps<"/manga/[slug]">) {
  const manga = await getManga((await params).slug);
  if (!manga) notFound();
  const language = selectedLanguage(manga.chapters, (await searchParams).lang);
  const chapters = languageChapters(manga.chapters, language);

  const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short" });

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-col gap-6 sm:flex-row">
        <Cover fileId={manga.coverFileId} title={manga.title} className="w-44 shrink-0 self-center sm:self-start" />
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-bold">{manga.title}</h1>
          {!!manga.aliases?.length && <p className="text-sm text-muted">Tên khác: {manga.aliases.join(" · ")}</p>}
          {manga.genres.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {manga.genres.map((g) => (
                <span key={g} className="rounded-full bg-surface-2 px-3 py-1 text-xs text-muted">
                  {g}
                </span>
              ))}
            </div>
          )}
          {manga.description && <p className="whitespace-pre-line text-muted">{manga.description}</p>}
          <div className="mt-2">
            <ContinueReading key={language} manga={manga.slug} language={language} chapters={chapters} />
          </div>
        </div>
      </div>

      <div className="mb-3 mt-10 flex flex-wrap gap-2" aria-label="Ngôn ngữ truyện">
        {availableLanguages(manga.chapters).map((l) => (
          <Link key={l} href={`/manga/${manga.slug}?lang=${l}`} aria-current={l === language ? "page" : undefined}
            className={l === language ? "btn-primary" : "btn-ghost"}>
            {LANGUAGE_LABELS[l]} ({languageChapters(manga.chapters, l).length})
          </Link>
        ))}
      </div>
      <h2 className="mb-3 text-lg font-semibold">{LANGUAGE_LABELS[language]} · Danh sách chương ({chapters.length})</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {chapters.toReversed().map((chapter) => (
          <li key={chapter.slug}>
            <Link
              href={`/manga/${manga.slug}/${chapter.slug}`}
              className="flex items-center justify-between px-4 py-3 hover:bg-surface"
            >
              <span>{chapterLabel(chapter)}</span>
              <span className="text-sm text-muted">{dateFormat.format(new Date(chapter.createdAt))}</span>
            </Link>
          </li>
        ))}
        {chapters.length === 0 && <li className="px-4 py-6 text-center text-muted">Chưa có chương cho ngôn ngữ này.</li>}
      </ul>
    </div>
  );
}
