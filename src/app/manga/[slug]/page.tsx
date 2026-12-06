import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MangaReading } from "@/components/MangaReading";
import { UiText } from "@/components/UiLanguage";
import { Cover } from "@/components/Cover";
import { getManga } from "@/lib/manga-index";

// Language selection depends on the request query; cache Drive data via getIndex instead.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/manga/[slug]">): Promise<Metadata> {
  const manga = await getManga((await params).slug);
  return { title: manga?.title ?? "Không tìm thấy" };
}

export default async function MangaPage({ params, searchParams }: PageProps<"/manga/[slug]">) {
  const manga = await getManga((await params).slug);
  if (!manga) notFound();
  return (
    <MangaReading manga={manga.slug} allChapters={manga.chapters} requestedLanguage={(await searchParams).lang}
      cover={<Cover fileId={manga.coverFileId} title={manga.title} className="w-44 shrink-0 self-center sm:self-start" />}>
      <h1 className="text-2xl font-bold">{manga.title}</h1>
      {!!manga.aliases?.length && <p className="text-sm text-muted"><UiText vi="Tên khác:" en="Alternate titles:" />{" "}{manga.aliases.join(" · ")}</p>}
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
    </MangaReading>
  );
}
