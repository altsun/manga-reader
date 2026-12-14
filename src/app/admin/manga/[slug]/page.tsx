import { UiText } from "@/components/UiLanguage";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminEmail } from "@/lib/auth";
import { SUPPORTED_SITES } from "@/lib/crawlers";
import { readIndexFresh } from "@/lib/manga-index";
import { isTransferConfigured } from "@/lib/transfer-protocol";
import { ChapterList } from "./ChapterList";
import { CrawlChapters } from "./CrawlChapters";
import { EditManga } from "./EditManga";
import { MangaTransferActions } from "./MangaTransferActions";
import { UploadChapter } from "./UploadChapter";
import { UploadFolder } from "./UploadFolder";

export const metadata: Metadata = { title: "Quản lý truyện" };

export default async function AdminMangaPage({ params }: PageProps<"/admin/manga/[slug]">) {
  if (!(await getAdminEmail())) redirect("/admin");
  const { slug } = await params;
  const manga = (await readIndexFresh()).mangas.find((m) => m.slug === slug);
  if (!manga) notFound();

  const lastNumber = manga.chapters.at(-1)?.number ?? 0;
  const translatorConfigured = isTransferConfigured();

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <Link href="/admin" className="text-sm text-muted hover:text-foreground">
          <UiText vi="← Tất cả truyện" en="← All manga" />
        </Link>
        <Link href={`/manga/${manga.slug}`} className="text-sm text-accent hover:underline">
          <UiText vi="Xem trang truyện →" en="View manga →" />
        </Link>
      </div>

      <EditManga manga={manga} />

      <section>
        <h2 className="mb-3 text-lg font-semibold"><UiText vi="Upload chương" en="Upload chapter" /></h2>
        <UploadChapter mangaSlug={manga.slug} suggestedNumber={Math.floor(lastNumber) + 1} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold"><UiText vi="Upload nhiều chương từ thư mục" en="Upload chapters from a folder" /></h2>
        <UploadFolder mangaSlug={manga.slug} chapters={manga.chapters} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold"><UiText vi="Crawl từ web khác" en="Import from another site" /></h2>
        <CrawlChapters
          mangaSlug={manga.slug}
          sourceUrl={manga.sourceUrl}
          sourceUrls={manga.sourceUrls}
          chapters={manga.chapters}
          supportedSites={SUPPORTED_SITES}
        />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold"><UiText vi="Chuyển sang Manga Translator" en="Transfer to Manga Translator" /></h2>
        <MangaTransferActions
          mangaSlug={manga.slug}
          chapters={manga.chapters}
          configured={translatorConfigured}
        />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold"><UiText vi="Các chương" en="Chapters" /> ({manga.chapters.length})</h2>
        <ChapterList
          mangaSlug={manga.slug}
          chapters={manga.chapters}
          translatorConfigured={translatorConfigured}
        />
      </section>
    </div>
  );
}
