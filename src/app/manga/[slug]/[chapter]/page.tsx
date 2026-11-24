import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getChapter, getChapterPages } from "@/lib/manga-index";
import { chapterLabel, imageUrl } from "@/lib/slug";
import { ChapterNav } from "./ChapterNav";
import { ReaderEffects } from "./ReaderEffects";
import { chapterLanguage, languageChapters, LANGUAGE_LABELS } from "@/lib/languages";

export const revalidate = 3600;

// Không prerender lúc build; mỗi trang được render ở lần truy cập đầu rồi cache (ISR).
export function generateStaticParams() {
  return [];
}

type Props = PageProps<"/manga/[slug]/[chapter]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, chapter } = await params;
  const data = await getChapter(slug, chapter);
  return { title: data ? `${data.manga.title} — ${chapterLabel(data.chapter)} (${LANGUAGE_LABELS[chapterLanguage(data.chapter)]})` : "Không tìm thấy" };
}

export default async function ChapterPage({ params }: Props) {
  const { slug, chapter: chapterSlug } = await params;
  const data = await getChapter(slug, chapterSlug);
  if (!data) notFound();
  const { manga, chapter, prev, next } = data;
  const language = chapterLanguage(chapter);
  const [pages, nextPages] = await Promise.all([
    getChapterPages(chapter.pagesFileId),
    // The next chapter is a preload only; keep the current chapter readable if it fails.
    next ? getChapterPages(next.pagesFileId).catch(() => {
      console.warn("Could not preload next chapter images");
      return [];
    }) : [],
  ]);

  const nav = (
    <ChapterNav
      manga={{ slug: manga.slug, title: manga.title }}
      current={chapter.slug}
      language={language}
      translations={manga.chapters.filter((c) => c.number === chapter.number).map((c) => ({ slug: c.slug, label: LANGUAGE_LABELS[chapterLanguage(c)] }))}
      chapters={languageChapters(manga.chapters, language).map((c) => ({ slug: c.slug, label: chapterLabel(c) }))}
      prev={prev?.slug}
      next={next?.slug}
    />
  );

  return (
    <div className="pb-10">
      {nav}
      {/* Cuộn dọc liên tục: không khoảng cách giữa các trang, width/height giữ chỗ để không nhảy layout. */}
      <div className="mx-auto flex max-w-3xl flex-col">
        {pages.map((page, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={page.id}
            src={imageUrl(page.id)}
            width={page.w}
            height={page.h}
            alt={`Trang ${i + 1}`}
            loading={i < 3 ? "eager" : "lazy"}
            decoding="async"
            className="block h-auto w-full bg-surface"
          />
        ))}
      </div>
      {nav}
      <ReaderEffects
        manga={manga.slug}
        chapter={chapter.slug}
        number={chapter.number}
        language={language}
        prevHref={prev && `/manga/${manga.slug}/${prev.slug}`}
        nextHref={next && `/manga/${manga.slug}/${next.slug}`}
        preloadImages={nextPages.slice(0, 3).map((p) => imageUrl(p.id))}
      />
    </div>
  );
}
