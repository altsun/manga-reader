"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { collectImageFiles, processImage } from "@/lib/client/process-images";
import { api, runPool, uploadToDrive } from "@/lib/client/upload";
import type { Page } from "@/lib/types";

const CONCURRENCY = 4;

type State =
  | { phase: "idle" }
  | { phase: "working"; message: string; done: number; total: number }
  | { phase: "done"; message: string }
  | { phase: "error"; message: string };

export function UploadChapter({ mangaSlug, suggestedNumber }: { mangaSlug: string; suggestedNumber: number }) {
  const router = useRouter();
  const [number, setNumber] = useState(String(suggestedNumber));
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [state, setState] = useState<State>({ phase: "idle" });
  const working = state.phase === "working";

  async function upload() {
    const chapterNumber = Number(number);
    try {
      setState({ phase: "working", message: "Đang đọc file…", done: 0, total: 0 });
      const images = await collectImageFiles(files);
      if (images.length === 0) throw new Error("Không tìm thấy ảnh nào (hỗ trợ jpg, png, webp, gif, avif, zip).");

      const { folderId } = await api<{ folderId: string }>(`/api/admin/manga/${mangaSlug}/chapters`, {
        method: "POST",
        body: { number: chapterNumber },
      });

      let done = 0;
      const progress = () =>
        setState({ phase: "working", message: "Đang nén & upload", done, total: images.length });
      progress();

      // Mỗi file có thể bị cắt thành nhiều trang (ảnh quá dài) → kết quả là mảng các trang.
      const perFile = await runPool(images, CONCURRENCY, async (file, i) => {
        const slices = await processImage(file);
        const pages: Page[] = [];
        for (const [j, slice] of slices.entries()) {
          const name = String(i + 1).padStart(3, "0") + (slices.length > 1 ? `-${j + 1}` : "");
          pages.push({ id: await uploadToDrive(slice.blob, folderId, name), w: slice.w, h: slice.h });
        }
        done++;
        progress();
        return pages;
      });

      setState({ phase: "working", message: "Đang lưu chương…", done, total: images.length });
      await api(`/api/admin/manga/${mangaSlug}/chapters`, {
        method: "PUT",
        body: { number: chapterNumber, title, folderId, pages: perFile.flat() },
      });

      setState({ phase: "done", message: `Đã upload chương ${chapterNumber} (${perFile.flat().length} trang) ✓` });
      setFiles([]);
      setTitle("");
      setNumber(String(Math.floor(chapterNumber) + 1));
      router.refresh();
    } catch (err) {
      setState({ phase: "error", message: (err as Error).message });
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!working) setFiles(Array.from(e.dataTransfer.files));
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="number"
          step="0.1"
          min="0"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          className="input sm:w-32"
          aria-label="Số chương"
          disabled={working}
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tên chương (không bắt buộc)"
          className="input"
          disabled={working}
        />
      </div>

      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
          dragging ? "border-accent bg-accent/10" : "border-border hover:border-muted"
        }`}
      >
        <span className="font-medium">
          {files.length > 0 ? `Đã chọn ${files.length} file` : "Kéo thả ảnh hoặc file .zip vào đây"}
        </span>
        <span className="text-sm text-muted">
          hoặc bấm để chọn · ảnh được sắp theo tên file, tự nén sang WebP
        </span>
        <input
          type="file"
          multiple
          accept="image/*,.zip"
          className="hidden"
          disabled={working}
          onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
        />
      </label>

      {state.phase === "working" && (
        <div className="flex flex-col gap-1">
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full bg-accent transition-all"
              style={{ width: state.total ? `${(state.done / state.total) * 100}%` : "5%" }}
            />
          </div>
          <p className="text-sm text-muted">
            {state.message}
            {state.total > 0 && ` — ${state.done}/${state.total}`}
          </p>
        </div>
      )}
      {state.phase === "done" && <p className="text-sm text-green-400">{state.message}</p>}
      {state.phase === "error" && <p className="text-sm text-accent">Lỗi: {state.message}</p>}

      <button
        onClick={upload}
        disabled={working || files.length === 0 || number === "" || !Number.isFinite(Number(number))}
        className="btn-primary self-start"
      >
        {working ? "Đang upload…" : "Upload chương"}
      </button>
    </div>
  );
}
