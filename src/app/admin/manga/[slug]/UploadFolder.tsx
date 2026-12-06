"use client";

import { uiChapterLabel } from "@/lib/ui-locale";
import { useUiLanguage } from "@/components/UiLanguage";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { collectImageFiles, isUploadable } from "@/lib/client/process-images";
import { CHAPTER_CONCURRENCY, runPool, uploadChapter } from "@/lib/client/upload";
import { chapterSlug, parseChapterName } from "@/lib/slug";
import { LanguageSelect } from "@/components/LanguageSelect";
import { languageChapters } from "@/lib/languages";
import type { Chapter, ChapterLanguage } from "@/lib/types";

/** File kèm đường dẫn tính từ thư mục cha (phần tử đầu tiên là tên thư mục chương). */
type Entry = { path: string[]; file: File };

type Group = {
  name: string;
  number: number | null;
  title: string;
  files: File[];
};

type RowStatus =
  | { kind: "pending" }
  | { kind: "uploading"; done: number; total: number }
  | { kind: "done"; pageCount: number }
  | { kind: "error"; message: string };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** Gom file theo thư mục con cấp 1; file .zip nằm thẳng trong thư mục cha cũng tính là một chương. */
function groupEntries(entries: Entry[]): Group[] {
  const byName = new Map<string, File[]>();
  for (const { path, file } of entries) {
    if (!isUploadable(file.name)) continue;
    let name: string;
    if (path.length > 1) name = path[0];
    else if (/\.zip$/i.test(file.name)) name = file.name.replace(/\.zip$/i, "");
    else continue;
    byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  return Array.from(byName, ([name, files]) => {
    const parsed = parseChapterName(name);
    return { name, number: parsed?.number ?? null, title: parsed?.title ?? "", files };
  }).sort((a, b) =>
    a.number === null || b.number === null
      ? Number(a.number === null) - Number(b.number === null) || collator.compare(a.name, b.name)
      : a.number - b.number || collator.compare(a.name, b.name),
  );
}

async function readEntry(entry: FileSystemEntry, parent: string[]): Promise<Entry[]> {
  const path = [...parent, entry.name];
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return [{ path, file }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  // readEntries trả về từng đợt (tối đa ~100 mục) → gọi tới khi rỗng.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map((child) => readEntry(child, path)))).flat();
}

export function UploadFolder({ mangaSlug, chapters }: { mangaSlug: string; chapters: Chapter[] }) {
  const { locale, t } = useUiLanguage();
  const router = useRouter();
  const [language, setLanguage] = useState<ChapterLanguage>("vi");
  const [groups, setGroups] = useState<Group[]>([]);
  const [statuses, setStatuses] = useState<Record<string, RowStatus>>({});
  const [overwrite, setOverwrite] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "ok" | "error"; text: string } | null>(null);
  const stopRef = useRef(false);

  const existing = new Set(languageChapters(chapters, language).map((c) => chapterSlug(c.number)));
  const seen = new Set<string>();
  const rows = groups.map((group) => {
    const slug = group.number === null ? null : chapterSlug(group.number);
    const duplicate = slug !== null && seen.has(slug);
    if (slug) seen.add(slug);
    const skip =
      slug === null
        ? t("Không đọc được số chương", "Could not read the chapter number")
        : duplicate
          ? t("Trùng số chương", "Duplicate chapter number")
          : existing.has(slug) && !overwrite && statuses[group.name]?.kind !== "done"
            ? t("Đã có", "Already exists")
            : null;
    return { group, skip };
  });
  const queue = rows.filter((r) => !r.skip && statuses[r.group.name]?.kind !== "done").map((r) => r.group);

  useEffect(() => {
    if (!working) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);

  function load(entries: Entry[]) {
    const next = groupEntries(entries);
    setGroups(next);
    setStatuses({});
    setMessage(
      next.length === 0
        ? { tone: "error", text: t("Không tìm thấy thư mục con nào chứa ảnh.", "No subfolders containing images were found.") }
        : null,
    );
  }

  function onPick(fileList: FileList | null) {
    // webkitRelativePath = "Thư mục cha/Chapter 1/000.jpg" → bỏ tên thư mục cha.
    load(Array.from(fileList ?? [], (file) => ({ path: file.webkitRelativePath.split("/").slice(1), file })));
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (working) return;
    const roots = Array.from(e.dataTransfer.items, (item) => item.webkitGetAsEntry()).filter(
      (entry): entry is FileSystemEntry => entry !== null,
    );
    setMessage({ tone: "info", text: t("Đang đọc thư mục…", "Reading folders…") });
    try {
      const entries = (await Promise.all(roots.map((root) => readEntry(root, [])))).flat();
      // Thả đúng 1 thư mục → đó là thư mục cha. Thả nhiều thư mục → mỗi thư mục là một chương.
      const single = roots.length === 1 && roots[0].isDirectory;
      load(single ? entries.map(({ path, file }) => ({ path: path.slice(1), file })) : entries);
    } catch (err) {
      setMessage({ tone: "error", text: (err as Error).message });
    }
  }

  async function uploadAll() {
    stopRef.current = false;
    setWorking(true);
    let ok = 0;
    let failed = 0;
    const progress = () =>
      setMessage({ tone: "info", text: t(`Đã xong ${ok + failed}/${queue.length} chương…`, `Processed ${ok + failed}/${queue.length} chapters…`) });
    progress();
    await runPool(queue, CHAPTER_CONCURRENCY, async (group) => {
      if (stopRef.current) return;
      const setStatus = (status: RowStatus) => setStatuses((s) => ({ ...s, [group.name]: status }));
      try {
        setStatus({ kind: "uploading", done: 0, total: 0 });
        const images = await collectImageFiles(group.files);
        if (images.length === 0) throw new Error(t("Không có ảnh", "No images"));
        const { pageCount } = await uploadChapter({
          mangaSlug,
          language,
          number: group.number!,
          title: group.title,
          images,
          onProgress: (done, total) => setStatus({ kind: "uploading", done, total }),
        });
        setStatus({ kind: "done", pageCount });
        ok++;
      } catch (err) {
        // Lỗi một chương không chặn các chương sau; bấm upload lại để thử lại các chương lỗi.
        setStatus({ kind: "error", message: (err as Error).message });
        failed++;
      }
      progress();
    });
    setWorking(false);
    const stopped = stopRef.current ? t(" (đã dừng)", " (stopped)") : "";
    setMessage(
      failed > 0
        ? { tone: "error", text: t(`Xong ${ok} chương, lỗi ${failed} chương${stopped}. Bấm upload lại để thử lại.`, `Uploaded: ${ok}. Failed: ${failed}${stopped}. Upload again to retry.`) }
        : { tone: "ok", text: t(`Đã upload ${ok} chương${stopped} ✓`, `Uploaded chapters: ${ok}${stopped} ✓`) },
    );
    router.refresh();
  }

  const totalFiles = groups.reduce((sum, g) => sum + g.files.length, 0);
  const skipped = rows.filter((r) => r.skip).length;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <LanguageSelect value={language} disabled={working} onChange={(next) => {
        setLanguage(next);
        setStatuses({});
        setOverwrite(false);
        setMessage(null);
      }} />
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
          {groups.length > 0
            ? t(`${groups.length} thư mục chương · ${totalFiles} file`, `Chapter folders: ${groups.length} · files: ${totalFiles}`)
            : t("Kéo thả thư mục truyện vào đây", "Drop a manga folder here")}
        </span>
        <span className="text-sm text-muted">
          {t("hoặc bấm để chọn · mỗi thư mục con là một chương, tên dạng “Chapter 12 Tên chương”", "or click to choose · each subfolder is a chapter, named e.g. “Chapter 12 Chapter title”")}
        </span>
        <input
          type="file"
          ref={(el) => el?.setAttribute("webkitdirectory", "")}
          className="hidden"
          disabled={working}
          onChange={(e) => onPick(e.target.files)}
        />
      </label>

      {groups.length > 0 && (
        <>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
              disabled={working}
            />
            {t("Upload lại cả chương đã có (thay thế bản cũ)", "Re-upload existing chapters (replace the old editions)")}
          </label>

          <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {rows.map(({ group, skip }) => {
              const status = statuses[group.name];
              return (
                <li key={group.name} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span className="min-w-0 truncate">
                    {group.number === null ? group.name : uiChapterLabel(locale, { number: group.number, title: group.title })}
                    <span className="text-muted"> · {group.files.length} file</span>
                  </span>
                  <span className="shrink-0 text-muted">
                    {status?.kind === "done" ? (
                      <span className="text-green-400">✓ {t("Trang:", "Pages:")} {status.pageCount}</span>
                    ) : status?.kind === "error" ? (
                      <span className="text-accent" title={status.message}>
                        {t("Lỗi", "Error")}
                      </span>
                    ) : status?.kind === "uploading" ? (
                      <span className="text-foreground">
                        {status.total ? `${status.done}/${status.total}` : t("Đang đọc…", "Reading…")}
                      </span>
                    ) : (
                      (skip ?? t("Chờ", "Waiting"))
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {message && (
        <p
          className={`text-sm ${
            message.tone === "ok" ? "text-green-400" : message.tone === "error" ? "text-accent" : "text-muted"
          }`}
        >
          {message.text}
        </p>
      )}

      <div className="flex gap-2">
        <button onClick={uploadAll} disabled={working || queue.length === 0} className="btn-primary">
          {working ? t("Đang upload…", "Uploading…") : t(`Upload ${queue.length} chương`, `Upload ${queue.length} chapters`)}
        </button>
        {working && (
          <button onClick={() => (stopRef.current = true)} className="btn-ghost">
            {t("Dừng sau các chương đang upload", "Stop after the current uploads")}
          </button>
        )}
        {!working && skipped > 0 && <span className="self-center text-sm text-muted">{t(`Bỏ qua ${skipped} chương`, `Skipped chapters: ${skipped}`)}</span>}
      </div>
    </div>
  );
}
