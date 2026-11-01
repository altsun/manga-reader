"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ChapterLanguage } from "@/lib/types";

type Props = {
  manga: { slug: string; title: string };
  current: string;
  language: ChapterLanguage;
  translations: { slug: string; label: string }[];
  chapters: { slug: string; label: string }[];
  prev?: string;
  next?: string;
};

export function ChapterNav({ manga, current, language, translations, chapters, prev, next }: Props) {
  const router = useRouter();
  const base = `/manga/${manga.slug}`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4">
      <Link href={`${base}?lang=${language}`} className="truncate text-center font-semibold hover:text-accent">
        {manga.title}
      </Link>
      <div className="flex flex-wrap justify-center gap-2" aria-label="Bản dịch chương này">
        {translations.map((translation) => (
          <Link key={translation.slug} href={`${base}/${translation.slug}`}
            aria-current={translation.slug === current ? "page" : undefined}
            className={translation.slug === current ? "btn-primary text-sm" : "btn-ghost text-sm"}>
            {translation.label}
          </Link>
        ))}
      </div>
      <div className="flex items-center gap-2">
        {prev ? (
          <Link href={`${base}/${prev}`} className="btn-ghost shrink-0" aria-label="Chương trước">
            ← Trước
          </Link>
        ) : (
          <span className="btn-ghost shrink-0 opacity-40">← Trước</span>
        )}
        <select
          value={current}
          onChange={(e) => router.push(`${base}/${e.target.value}`)}
          className="input min-w-0 flex-1"
          aria-label="Chọn chương"
        >
          {chapters.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.label}
            </option>
          ))}
        </select>
        {next ? (
          <Link href={`${base}/${next}`} className="btn-primary shrink-0" aria-label="Chương sau">
            Sau →
          </Link>
        ) : (
          <span className="btn-ghost shrink-0 opacity-40">Sau →</span>
        )}
      </div>
    </div>
  );
}
