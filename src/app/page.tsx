import Link from "next/link";
import { Cover } from "@/components/Cover";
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
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {mangas.map((manga) => {
            const latest = manga.chapters.at(-1);
            return (
              <li key={manga.slug}>
                <Link href={`/manga/${manga.slug}`} className="group block">
                  <Cover
                    fileId={manga.coverFileId}
                    title={manga.title}
                    className="transition-transform group-hover:-translate-y-1"
                  />
                  <h2 className="mt-2 line-clamp-2 font-medium group-hover:text-accent">{manga.title}</h2>
                  <p className="text-sm text-muted">
                    {latest ? `Chương ${latest.number}` : "Chưa có chương"}
                  </p>
                  <p className="text-xs text-muted">{availableLanguages(manga.chapters).map((l) => LANGUAGE_LABELS[l]).join(" · ")}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
