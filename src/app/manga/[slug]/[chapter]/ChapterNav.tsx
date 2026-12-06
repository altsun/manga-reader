"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUiLanguage } from "@/components/UiLanguage";
import { editionLabel, uiChapterLabel } from "@/lib/ui-locale";
import type { ChapterLanguage } from "@/lib/types";

type Props = {
  manga: { slug: string; title: string };
  current: string;
  language: ChapterLanguage;
  translations: { slug: string; language: ChapterLanguage }[];
  chapters: { slug: string; number: number; title: string }[];
  prev?: string;
  next?: string;
};

export function ChapterNav({ manga, current, language, translations, chapters, prev, next }: Props) {
  const { locale, t } = useUiLanguage();
  const router = useRouter();
  const base = `/manga/${manga.slug}`;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4">
      <Link href={`${base}?lang=${language}`} className="truncate text-center font-semibold hover:text-accent">
        {manga.title}
      </Link>
      <div className="flex flex-wrap justify-center gap-2" aria-label={t("Bản dịch chương này", "Chapter translations")}>
        {translations.map((translation) => (
          <Link key={translation.slug} href={`${base}/${translation.slug}`}
            aria-current={translation.slug === current ? "page" : undefined}
            className={translation.slug === current ? "btn-primary text-sm" : "btn-ghost text-sm"}>
            {editionLabel(locale, translation.language)}
          </Link>
        ))}
      </div>
      <div className="flex items-center gap-2">
        {prev ? (
          <Link href={`${base}/${prev}`} className="btn-ghost shrink-0" aria-label={t("Chương trước", "Previous chapter")}>
            {t("← Trước", "← Previous")}
          </Link>
        ) : (
          <span className="btn-ghost shrink-0 opacity-40">{t("← Trước", "← Previous")}</span>
        )}
        <select
          value={current}
          onChange={(e) => router.push(`${base}/${e.target.value}`)}
          className="input min-w-0 flex-1"
          aria-label={t("Chọn chương", "Select chapter")}
        >
          {chapters.map((c) => (
            <option key={c.slug} value={c.slug}>
              {uiChapterLabel(locale, c)}
            </option>
          ))}
        </select>
        {next ? (
          <Link href={`${base}/${next}`} className="btn-primary shrink-0" aria-label={t("Chương sau", "Next chapter")}>
            {t("Sau →", "Next →")}
          </Link>
        ) : (
          <span className="btn-ghost shrink-0 opacity-40">{t("Sau →", "Next →")}</span>
        )}
      </div>
    </div>
  );
}

export function ChapterImage({ pageNumber, ...image }: {
  pageNumber: number;
  src: string;
  width: number;
  height: number;
  loading: "eager" | "lazy";
  decoding: "async";
  className: string;
}) {
  const { t } = useUiLanguage();
  // eslint-disable-next-line @next/next/no-img-element -- already optimized images from the Drive proxy.
  return <img {...image} alt={t(`Trang ${pageNumber}`, `Page ${pageNumber}`)} />;
}
