"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client/upload";
import type { Manga } from "@/lib/types";

export function CreateMangaForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { manga } = await api<{ manga: Manga }>("/api/admin/manga", { method: "POST", body: { title } });
      router.push(`/admin/manga/${manga.slug}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Tên truyện mới…"
        className="input"
        required
      />
      <button className="btn-primary shrink-0" disabled={busy || !title.trim()}>
        {busy ? "Đang tạo…" : "+ Thêm truyện"}
      </button>
      {error && <p className="text-sm text-accent sm:self-center">{error}</p>}
    </form>
  );
}
