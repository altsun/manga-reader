"use client";

import { useUiLanguage } from "@/components/UiLanguage";
import { availableLanguages } from "@/lib/languages";
import { editionLabel } from "@/lib/ui-locale";
import type { Chapter } from "@/lib/types";
import { TransferButton } from "./TransferButton";

export function MangaTransferActions({
  mangaSlug,
  chapters,
  configured,
}: {
  mangaSlug: string;
  chapters: Chapter[];
  configured: boolean;
}) {
  const { locale, t } = useUiLanguage();
  const languages = availableLanguages(chapters);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-4">
      {languages.map((language, index) => (
        <TransferButton
          key={language}
          mangaSlug={mangaSlug}
          language={language}
          configured={configured}
          className={index === 0 ? "btn-primary" : "btn-ghost"}
        >
          {t("Mở trong Translator", "Open in Translator")} · {editionLabel(locale, language)}
        </TransferButton>
      ))}
      {languages.length === 0 && (
        <span className="text-sm text-muted">{t("Chưa có chương để chuyển.", "No chapters available to transfer.")}</span>
      )}
      <span className="text-sm text-muted">
        {t(
          "Chỉ quản trị viên thấy nút này. Liên kết dùng một lần và tự hết hạn.",
          "Only administrators can see this control. Links are single-use and expire automatically.",
        )}
      </span>
    </div>
  );
}
