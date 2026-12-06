"use client";

import { useUiLanguage } from "@/components/UiLanguage";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Cover } from "@/components/Cover";
import { readClipboardImages } from "@/lib/client/clipboard";
import { processImage } from "@/lib/client/process-images";
import { api, uploadToDrive } from "@/lib/client/upload";
import type { Manga } from "@/lib/types";

export function EditManga({ manga }: { manga: Manga }) {
  const { t } = useUiLanguage();
  const router = useRouter();
  const [title, setTitle] = useState(manga.title);
  const [aliases, setAliases] = useState((manga.aliases ?? []).join("\n"));
  const [description, setDescription] = useState(manga.description);
  const [genres, setGenres] = useState(manga.genres.join(", "));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const endpoint = `/api/admin/manga/${manga.slug}`;

  async function run(label: string, task: () => Promise<void>) {
    setBusy(true);
    setStatus(label);
    try {
      await task();
      setStatus(t("Đã lưu ✓", "Saved ✓"));
      router.refresh();
    } catch (err) {
      setStatus(t(`Lỗi: ${(err as Error).message}`, `Error: ${(err as Error).message}`));
    } finally {
      setBusy(false);
    }
  }

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(t("Đang lưu…", "Saving…"), async () => {
      await api(endpoint, {
        method: "PATCH",
        body: {
          title,
          aliases: aliases.split("\n"),
          description,
          genres: genres
            .split(",")
            .map((g) => g.trim())
            .filter(Boolean),
        },
      });
    });
  };

  const uploadCover = (file: File) =>
    run(t("Đang upload ảnh bìa…", "Uploading cover…"), async () => {
      const [page] = await processImage(file);
      const coverFileId = await uploadToDrive(page.blob, manga.slug, manga.folderId, `cover_${Date.now()}`);
      await api(endpoint, { method: "PATCH", body: { coverFileId } });
    });

  const pasteCover = async () => {
    try {
      const [file] = await readClipboardImages();
      uploadCover(file);
    } catch (err) {
      setStatus(t(`Lỗi: ${(err as Error).message}`, `Error: ${(err as Error).message}`));
    }
  };

  const remove = () => {
    if (window.prompt(t(`Gõ "${manga.slug}" để xác nhận xoá truyện (thư mục sẽ vào thùng rác Drive):`, `Type "${manga.slug}" to confirm deletion. The folder will move to the Drive trash:`)) !== manga.slug) {
      return;
    }
    run(t("Đang xoá…", "Deleting…"), async () => {
      await api(endpoint, { method: "DELETE" });
      router.push("/admin");
    });
  };

  return (
    <section className="flex flex-col gap-6 sm:flex-row">
      <div className="flex w-40 shrink-0 flex-col gap-2 self-center sm:self-start">
        <label className="group relative cursor-pointer">
          <Cover fileId={manga.coverFileId} title={t("Chưa có ảnh bìa", "No cover image")} />
          <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/60 text-sm opacity-0 transition-opacity group-hover:opacity-100">
            {t("Đổi ảnh bìa", "Change cover")}
          </span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && uploadCover(e.target.files[0])}
          />
        </label>
        <button type="button" onClick={pasteCover} disabled={busy} className="btn-ghost text-sm">
          {t("Dán ảnh bìa", "Paste cover image")}
        </button>
      </div>

      <form onSubmit={save} className="flex flex-1 flex-col gap-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="input text-lg font-semibold" />
        <label className="flex flex-col gap-1 text-sm">
          {t("Tên khác (mỗi dòng một tên)", "Alternate titles (one per line)")}
          <textarea value={aliases} onChange={(e) => setAliases(e.target.value)} rows={3} className="input" />
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t("Mô tả", "Description")}
          rows={4}
          className="input"
        />
        <input
          value={genres}
          onChange={(e) => setGenres(e.target.value)}
          placeholder={t("Thể loại, cách nhau bằng dấu phẩy", "Genres, separated by commas")}
          className="input"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary" disabled={busy}>
            {t("Lưu thông tin", "Save details")}
          </button>
          <button type="button" onClick={remove} className="btn-ghost text-accent" disabled={busy}>
            {t("Xoá truyện", "Delete manga")}
          </button>
          <span className="text-sm text-muted">{status}</span>
        </div>
      </form>
    </section>
  );
}
