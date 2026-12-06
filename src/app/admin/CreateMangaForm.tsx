"use client";

import { useUiLanguage } from "@/components/UiLanguage";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/upload";
import type { Manga } from "@/lib/types";

export function CreateMangaForm() {
  const { t } = useUiLanguage();
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [aliases, setAliases] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { manga } = await api<{ manga: Manga }>("/api/admin/manga", {
        method: "POST", body: { title, aliases: aliases.split("\n") },
      });
      router.push(`/admin/manga/${manga.slug}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("Tên truyện mới…", "New manga title…")}
        className="input"
        required
      />
      <label className="flex flex-col gap-1 text-sm">
        {t("Tên khác (mỗi dòng một tên)", "Alternate titles (one per line)")}
        <textarea value={aliases} onChange={(e) => setAliases(e.target.value)} rows={2} className="input" />
      </label>
      <button className="btn-primary shrink-0" disabled={busy || !title.trim()}>
        {busy ? t("Đang tạo…", "Creating…") : t("+ Thêm truyện", "+ Add manga")}
      </button>
      {error && <p className="text-sm text-accent sm:self-center">{error}</p>}
    </form>
  );
}
