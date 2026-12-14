"use client";

import { useState, type ReactNode } from "react";
import { useUiLanguage } from "@/components/UiLanguage";
import { launchTransfer } from "@/lib/client/transfer-launch";
import type { ChapterLanguage } from "@/lib/types";

type Props = {
  mangaSlug: string;
  language: ChapterLanguage;
  chapterSlug?: string;
  configured: boolean;
  className?: string;
  children: ReactNode;
};

/** Tạo liên kết chuyển ngay lúc bấm để mã một lần không nằm sẵn trong HTML quản trị. */
export function TransferButton({
  mangaSlug,
  language,
  chapterSlug,
  configured,
  className = "btn-ghost",
  children,
}: Props) {
  const { t } = useUiLanguage();
  const [busy, setBusy] = useState(false);

  async function openTranslator() {
    if (!configured || busy) return;
    setBusy(true);
    try {
      await launchTransfer(window, async () => {
        const res = await fetch("/api/admin/transfer-ticket", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mangaSlug, language, ...(chapterSlug ? { chapterSlug } : {}) }),
        });
        const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !data.url) {
          throw new Error(data.error || t(
            `Không tạo được liên kết (${res.status}).`,
            `Could not create the transfer link (${res.status}).`,
          ));
        }
        return data.url;
      }, {
        openingTitle: t("Đang mở Manga Translator…", "Opening Manga Translator…"),
        fallbackError: t(
          "Không tạo được liên kết chuyển.",
          "Could not create the transfer link.",
        ),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={className}
      disabled={!configured || busy}
      title={configured
        ? t(
            "Mở tab Manga Translator với quyền ngắn hạn, chỉ dùng một lần",
            "Open Manga Translator with a short-lived, single-use grant",
          )
        : t(
            "Chưa cấu hình DATABASE_URL và MANGA_TRANSLATOR_URL trên máy chủ",
            "DATABASE_URL and MANGA_TRANSLATOR_URL are not configured on the server",
          )}
      onClick={openTranslator}
    >
      {busy ? t("Đang tạo liên kết…", "Creating link…") : children}
    </button>
  );
}
