import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAdminEmail } from "@/lib/auth";
import { SUPPORTED_SITES } from "@/lib/crawlers";
import { readIndexFresh } from "@/lib/manga-index";
import { ChapterList } from "./ChapterList";
import { CrawlChapters } from "./CrawlChapters";
import { EditManga } from "./EditManga";
import { UploadChapter } from "./UploadChapter";
import { UploadFolder } from "./UploadFolder";

export const metadata: Metadata = { title: "Quản lý truyện" };

export default async function AdminMangaPage({ params }: PageProps<"/admin/manga/[slug]">) {
  if (!(await getAdminEmail())) redirect("/admin");
  const { slug } = await params;
  const manga = (await readIndexFresh()).mangas.find((m) => m.slug === slug);
  if (!manga) notFound();

  const lastNumber = manga.chapters.at(-1)?.number ?? 0;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-8">
      <div className="flex items-center justify-between gap-4">
        <Link href="/admin" className="text-sm text-muted hover:text-foreground">
          ← Tất cả truyện
        </Link>
        <Link href={`/manga/${manga.slug}`} className="text-sm text-accent hover:underline">
          Xem trang truyện →
        </Link>
      </div>

      <EditManga manga={manga} />

      <section>
        <h2 className="mb-3 text-lg font-semibold">Upload chương</h2>
        <UploadChapter mangaSlug={manga.slug} suggestedNumber={Math.floor(lastNumber) + 1} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Upload nhiều chương từ thư mục</h2>
        <UploadFolder mangaSlug={manga.slug} existingNumbers={manga.chapters.map((c) => c.number)} />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Crawl từ web khác</h2>
        <CrawlChapters
          mangaSlug={manga.slug}
          sourceUrl={manga.sourceUrl}
          existingNumbers={manga.chapters.map((c) => c.number)}
          supportedSites={SUPPORTED_SITES}
        />
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Các chương ({manga.chapters.length})</h2>
        <ChapterList mangaSlug={manga.slug} chapters={manga.chapters} />
      </section>
    </div>
  );
}
