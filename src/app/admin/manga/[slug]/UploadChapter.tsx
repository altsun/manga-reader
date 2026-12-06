"use client";

import { useUiLanguage } from "@/components/UiLanguage";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { filesFromPaste, readClipboardImages } from "@/lib/client/clipboard";
import { collectImageFiles } from "@/lib/client/process-images";
import { uploadChapter } from "@/lib/client/upload";
import { LanguageSelect } from "@/components/LanguageSelect";
import type { ChapterLanguage } from "@/lib/types";
import { FilePreview } from "./FilePreview";

type State =
  | { phase: "idle" }
  | { phase: "working"; message: string; done: number; total: number }
  | { phase: "done"; message: string; href: string }
  | { phase: "error"; message: string };

export function UploadChapter({ mangaSlug, suggestedNumber }: { mangaSlug: string; suggestedNumber: number }) {
  const { t } = useUiLanguage();
  const router = useRouter();
  const [language, setLanguage] = useState<ChapterLanguage>("vi");
  const [number, setNumber] = useState(String(suggestedNumber));
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [state, setState] = useState<State>({ phase: "idle" });
  const working = state.phase === "working";
  // Đếm số ảnh đã dán để đặt tên clipboard-0001, 0002… đúng thứ tự dán.
  const pastedRef = useRef(0);

  function addPasted(pasted: File[]) {
    if (pasted.length === 0) return;
    pastedRef.current += pasted.length;
    setFiles((prev) => [...prev, ...pasted]);
    setState({ phase: "idle" });
  }

  function clearFiles() {
    setFiles([]);
    pastedRef.current = 0;
  }

  useEffect(() => {
    if (working) return;
    const onPaste = (e: ClipboardEvent) => {
      const pasted = filesFromPaste(e, pastedRef.current);
      if (pasted.length === 0) return; // dán chữ vào ô input như bình thường
      e.preventDefault();
      addPasted(pasted);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [working]);

  async function pasteFromButton() {
    try {
      addPasted(await readClipboardImages(pastedRef.current));
    } catch (err) {
      setState({ phase: "error", message: (err as Error).message });
    }
  }

  async function upload() {
    const chapterNumber = Number(number);
    try {
      setState({ phase: "working", message: t("Đang đọc file…", "Reading files…"), done: 0, total: 0 });
      const images = await collectImageFiles(files);
      if (images.length === 0) throw new Error(t("Không tìm thấy ảnh nào (hỗ trợ jpg, png, webp, gif, avif, zip).", "No images found (supports jpg, png, webp, gif, avif, zip)."));

      const { pageCount, slug } = await uploadChapter({
        mangaSlug,
        language,
        number: chapterNumber,
        title,
        images,
        onProgress: (done, total) => setState({ phase: "working", message: t("Đang nén & upload", "Compressing and uploading"), done, total }),
      });

      setState({
        phase: "done",
        message: t(`Đã upload chương ${chapterNumber} (${pageCount} trang) ✓`, `Chapter ${chapterNumber} uploaded (${pageCount} pages) ✓`),
        href: `/manga/${mangaSlug}/${slug}`,
      });
      clearFiles();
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
    if (working) return;
    clearFiles();
    setFiles(Array.from(e.dataTransfer.files));
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <LanguageSelect value={language} onChange={setLanguage} disabled={working} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="number"
          step="0.1"
          min="0"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          className="input sm:w-32"
          aria-label={t("Số chương", "Chapter number")}
          disabled={working}
        />
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("Tên chương (không bắt buộc)", "Chapter title (optional)")}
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
          {files.length > 0 ? t(`Đã chọn ${files.length} file`, `Selected files: ${files.length}`) : t("Kéo thả ảnh hoặc file .zip vào đây", "Drop images or a ZIP file here")}
        </span>
        <span className="text-sm text-muted">
          {t("hoặc bấm để chọn · Ctrl+V để dán ảnh từ clipboard · ảnh được sắp theo tên file, tự nén sang WebP", "or click to choose · Ctrl+V to paste images · files are sorted by name and converted to WebP")}
        </span>
        <input
          type="file"
          multiple
          accept="image/*,.zip"
          className="hidden"
          disabled={working}
          onChange={(e) => {
            clearFiles();
            setFiles(Array.from(e.target.files ?? []));
          }}
        />
      </label>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={pasteFromButton} disabled={working} className="btn-ghost">
          {t("Dán ảnh từ clipboard", "Paste images from clipboard")}
        </button>
        {files.length > 0 && (
          <button type="button" onClick={clearFiles} disabled={working} className="btn-ghost">
            {t("Xoá danh sách", "Clear selection")}
          </button>
        )}
      </div>

      <FilePreview
        files={files}
        disabled={working}
        onRemove={(file) => setFiles((prev) => prev.filter((f) => f !== file))}
      />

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
      {state.phase === "done" && (
        <p className="text-sm text-green-400">
          {state.message}{" "}
          <Link href={state.href} target="_blank" className="text-accent hover:underline">
            {t("Xem chương vừa upload →", "View uploaded chapter →")}
          </Link>
        </p>
      )}
      {state.phase === "error" && <p className="text-sm text-accent">{t("Lỗi:", "Error:")} {state.message}</p>}

      <button
        onClick={upload}
        disabled={working || files.length === 0 || number === "" || !Number.isFinite(Number(number))}
        className="btn-primary self-start"
      >
        {working ? t("Đang upload…", "Uploading…") : t("Upload chương", "Upload chapter")}
      </button>
    </div>
  );
}
