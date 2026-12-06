import Link from "next/link";
import { MangaCatalog } from "@/components/MangaCatalog";
import { isDriveConfigured } from "@/lib/env";
import { getIndex } from "@/lib/manga-index";
import { UiText } from "@/components/UiLanguage";
import { availableLanguages } from "@/lib/languages";

export const revalidate = 3600;

export default async function Home() {
  const { mangas } = await getIndex();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold"><UiText vi="Tủ truyện" en="Manga library" /></h1>

      {mangas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted">
          {isDriveConfigured() ? (
            <>
              <UiText vi="Chưa có truyện nào." en="No manga yet." />{" "}
              <Link href="/admin" className="text-accent hover:underline">
                <UiText vi="Thêm truyện đầu tiên" en="Add your first manga" />
              </Link>
            </>
          ) : (
            <UiText vi="Chưa cấu hình Google Drive — hãy điền .env.local (xem .env.example)."
              en="Google Drive is not configured. Fill in .env.local using .env.example." />
          )}
        </div>
      ) : (
        <MangaCatalog mangas={mangas.map((manga) => ({
          slug: manga.slug,
          title: manga.title,
          aliases: manga.aliases,
          coverFileId: manga.coverFileId,
          latestNumber: manga.chapters.at(-1)?.number,
          languages: availableLanguages(manga.chapters),
        }))} />
      )}
    </div>
  );
}
