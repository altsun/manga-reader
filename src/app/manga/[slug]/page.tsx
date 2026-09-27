import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContinueReading } from "@/components/ContinueReading";
import { Cover } from "@/components/Cover";
import { getManga } from "@/lib/manga-index";
import { chapterLabel } from "@/lib/slug";

export const revalidate = 3600;

// Không prerender lúc build; mỗi trang được render ở lần truy cập đầu rồi cache (ISR).
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: PageProps<"/manga/[slug]">): Promise<Metadata> {
  const manga = await getManga((await params).slug);
  return { title: manga?.title ?? "Không tìm thấy" };
}

export default async function MangaPage({ params }: PageProps<"/manga/[slug]">) {
  const manga = await getManga((await params).slug);
  if (!manga) notFound();

  const dateFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short" });

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex flex-col gap-6 sm:flex-row">
        <Cover fileId={manga.coverFileId} title={manga.title} className="w-44 shrink-0 self-center sm:self-start" />
        <div className="flex flex-col gap-3">
          <h1 className="text-2xl font-bold">{manga.title}</h1>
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
            <ContinueReading manga={manga.slug} first={manga.chapters[0]} />
          </div>
        </div>
      </div>

      <h2 className="mb-3 mt-10 text-lg font-semibold">Danh sách chương ({manga.chapters.length})</h2>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {manga.chapters.toReversed().map((chapter) => (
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
        {manga.chapters.length === 0 && <li className="px-4 py-6 text-center text-muted">Chưa có chương nào.</li>}
      </ul>
    </div>
  );
}
