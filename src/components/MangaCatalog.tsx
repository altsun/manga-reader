"use client";

import Link from "next/link";
import { useState } from "react";
import { Cover } from "@/components/Cover";
import { matchesMangaTitle } from "@/lib/manga-titles";
import type { Manga } from "@/lib/types";

type CatalogManga = Pick<Manga, "slug" | "title" | "aliases" | "coverFileId"> & {
  latestNumber?: number;
  languages: string;
};

export function MangaCatalog({ mangas }: { mangas: CatalogManga[] }) {
  const [query, setQuery] = useState("");
  const filtered = mangas.filter((manga) => matchesMangaTitle(manga, query));
  return (
    <div>
      <label className="mb-6 flex flex-col gap-2">
        <span className="text-sm text-muted">Tìm truyện theo tên chính hoặc tên khác</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Nhập tên truyện…" className="input" />
      </label>
      <p role="status" className="mb-4 text-sm text-muted">
        {query.trim() ? `${filtered.length} truyện phù hợp` : `${mangas.length} truyện`}
      </p>
      {filtered.length === 0 ? (
        <p className="py-10 text-center text-muted">Không tìm thấy truyện phù hợp.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {filtered.map((manga) => {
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
                    {manga.latestNumber !== undefined ? `Chương ${manga.latestNumber}` : "Chưa có chương"}
                  </p>
                  <p className="text-xs text-muted">{manga.languages}</p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
