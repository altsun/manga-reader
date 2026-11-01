import Link from "next/link";
import { MangaCatalog } from "@/components/MangaCatalog";
import { isDriveConfigured } from "@/lib/env";
import { getIndex } from "@/lib/manga-index";
import { availableLanguages, LANGUAGE_LABELS } from "@/lib/languages";

export const revalidate = 3600;

export default async function Home() {
  const { mangas } = await getIndex();

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">Tủ truyện</h1>

      {mangas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted">
          {isDriveConfigured() ? (
            <>
              Chưa có truyện nào.{" "}
              <Link href="/admin" className="text-accent hover:underline">
                Thêm truyện đầu tiên
              </Link>
            </>
          ) : (
            "Chưa cấu hình Google Drive — hãy điền .env.local (xem .env.example)."
          )}
        </div>
      ) : (
        <MangaCatalog mangas={mangas.map((manga) => ({
          slug: manga.slug,
          title: manga.title,
          aliases: manga.aliases,
          coverFileId: manga.coverFileId,
          latestNumber: manga.chapters.at(-1)?.number,
          languages: availableLanguages(manga.chapters).map((l) => LANGUAGE_LABELS[l]).join(" · "),
        }))} />
      )}
    </div>
  );
}
