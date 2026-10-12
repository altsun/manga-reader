"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, CHAPTER_CONCURRENCY, runPool, uploadChapter } from "@/lib/client/upload";
import type { SourceChapter, SourceManga } from "@/lib/crawlers/types";
import { chapterLabel, chapterSlug } from "@/lib/slug";

type RowStatus =
  | { kind: "uploading"; done: number; total: number }
  | { kind: "done"; pageCount: number }
  | { kind: "error"; message: string };

type Row = { chapter: SourceChapter; exists: boolean; duplicate: boolean };

function buildRows(chapters: SourceChapter[], existingNumbers: number[]): Row[] {
  const existing = new Set(existingNumbers.map(chapterSlug));
  const seen = new Set<string>();
  return chapters.map((chapter) => {
    const slug = chapterSlug(chapter.number);
    // Web nguồn đôi khi có 2 link cùng số chương → chỉ cho chọn link đầu.
    const duplicate = seen.has(slug);
    seen.add(slug);
    return { chapter, exists: existing.has(slug), duplicate };
  });
}

/** Tải ảnh qua proxy của server, thử lại tối đa 3 lần. */
async function download(url: string): Promise<Blob> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? `Lỗi ${res.status}`);
      }
      return await res.blob();
    } catch (err) {
      if (attempt >= 2) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

export function CrawlChapters({
  mangaSlug,
  sourceUrl,
  existingNumbers,
  supportedSites,
}: {
  mangaSlug: string;
  sourceUrl?: string;
  existingNumbers: number[];
  supportedSites: string[];
}) {
  const router = useRouter();
  const [url, setUrl] = useState(sourceUrl ?? "");
  const [source, setSource] = useState<SourceManga | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statuses, setStatuses] = useState<Record<string, RowStatus>>({});
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "ok" | "error"; text: string } | null>(null);
  const stopRef = useRef(false);
  const savedUrlRef = useRef(sourceUrl);
  const lastClickRef = useRef<number | null>(null);

  const rows = buildRows(source?.chapters ?? [], existingNumbers);
  const queue = rows.filter((r) => selected.has(r.chapter.url) && statuses[r.chapter.url]?.kind !== "done");
  const missing = rows.filter((r) => !r.exists && !r.duplicate);

  useEffect(() => {
    if (!working) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [working]);

  async function loadList(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMessage({ tone: "info", text: "Đang đọc trang nguồn…" });
    try {
      const data = await api<SourceManga>(`/api/admin/crawl/manga?${new URLSearchParams({ url })}`, { method: "GET" });
      const fresh = buildRows(data.chapters, existingNumbers).filter((r) => !r.exists && !r.duplicate);
      setSource(data);
      setUrl(data.url);
      setStatuses({});
      setSelected(new Set(fresh.map((r) => r.chapter.url)));
      lastClickRef.current = null;
      setMessage({
        tone: "info",
        text: `${data.title || "Truyện"} · ${data.chapters.length} chương, ${fresh.length} chương chưa có`,
      });
      if (data.url !== savedUrlRef.current) {
        savedUrlRef.current = data.url;
        api(`/api/admin/manga/${mangaSlug}`, { method: "PATCH", body: { sourceUrl: data.url } }).catch(() => {});
      }
    } catch (err) {
      setSource(null);
      setMessage({ tone: "error", text: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }

  /** Bấm để chọn/bỏ một chương; giữ Shift để áp dụng cho cả đoạn từ lần bấm trước. */
  function toggle(index: number, shift: boolean) {
    const target = !selected.has(rows[index].chapter.url);
    const anchor = shift && lastClickRef.current !== null ? lastClickRef.current : index;
    const next = new Set(selected);
    for (let i = Math.min(anchor, index); i <= Math.max(anchor, index); i++) {
      if (rows[i].duplicate) continue;
      if (target) next.add(rows[i].chapter.url);
      else next.delete(rows[i].chapter.url);
    }
    lastClickRef.current = index;
    setSelected(next);
  }

  async function crawlAll() {
    stopRef.current = false;
    setWorking(true);
    let ok = 0;
    let failed = 0;
    const progress = () =>
      setMessage({ tone: "info", text: `Đã xong ${ok + failed}/${queue.length} chương…` });
    progress();
    await runPool(queue, CHAPTER_CONCURRENCY, async ({ chapter }) => {
      if (stopRef.current) return;
      const setStatus = (status: RowStatus) => setStatuses((s) => ({ ...s, [chapter.url]: status }));
      try {
        setStatus({ kind: "uploading", done: 0, total: 0 });
        const { images } = await api<{ images: string[] }>(
          `/api/admin/crawl/chapter?${new URLSearchParams({ url: chapter.url })}`,
          { method: "GET" },
        );
        const { pageCount } = await uploadChapter({
          mangaSlug,
          number: chapter.number,
          title: chapter.title,
          images: images.map((src) => () => download(src)),
          onProgress: (done, total) => setStatus({ kind: "uploading", done, total }),
        });
        setStatus({ kind: "done", pageCount });
        ok++;
      } catch (err) {
        // Lỗi một chương không chặn các chương sau; bấm tải lại để thử lại các chương lỗi.
        setStatus({ kind: "error", message: (err as Error).message });
        failed++;
      }
      progress();
    });
    setWorking(false);
    const stopped = stopRef.current ? " (đã dừng)" : "";
    setMessage(
      failed > 0
        ? { tone: "error", text: `Xong ${ok} chương, lỗi ${failed} chương${stopped}. Bấm tải lại để thử lại.` }
        : { tone: "ok", text: `Đã tải ${ok} chương${stopped} ✓` },
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <form onSubmit={loadList} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="url"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={working}
          placeholder="Link trang truyện, vd. https://truyenqq.com.vn/ten-truyen"
          className="input min-w-0 flex-1"
        />
        <button type="submit" disabled={working || loading} className="btn-ghost">
          {loading ? "Đang đọc…" : "Lấy danh sách chương"}
        </button>
      </form>
      <p className="text-sm text-muted">Hỗ trợ: {supportedSites.join(", ")}.</p>

      {source && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Chọn:</span>
            <button
              type="button"
              disabled={working}
              onClick={() => setSelected(new Set(missing.map((r) => r.chapter.url)))}
              className="btn-ghost"
            >
              Chương chưa có ({missing.length})
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => setSelected(new Set(rows.filter((r) => !r.duplicate).map((r) => r.chapter.url)))}
              className="btn-ghost"
            >
              Tất cả
            </button>
            <button type="button" disabled={working} onClick={() => setSelected(new Set())} className="btn-ghost">
              Bỏ chọn
            </button>
            <span className="text-muted">· giữ Shift để chọn cả đoạn</span>
          </div>

          <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {rows.map(({ chapter, exists, duplicate }, i) => {
              const status = statuses[chapter.url];
              const checked = selected.has(chapter.url);
              return (
                <li key={chapter.url}>
                  <label
                    onClick={(e) => {
                      e.preventDefault();
                      if (!working && !duplicate) toggle(i, e.shiftKey);
                    }}
                    className={`flex select-none items-center justify-between gap-3 px-3 py-1.5 ${
                      duplicate ? "opacity-50" : "cursor-pointer hover:bg-background"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {/* Chỉ để hiển thị: click do label xử lý (cần biết phím Shift). Để ô tự nhận click thì
                          preventDefault sẽ khiến trình duyệt khôi phục dấu tích cũ sau khi React đã vẽ lại. */}
                      <input
                        type="checkbox"
                        checked={checked}
                        readOnly
                        tabIndex={-1}
                        disabled={working || duplicate}
                        className="pointer-events-none"
                      />
                      <span className="truncate">{chapterLabel(chapter)}</span>
                    </span>
                    <span className="shrink-0 text-muted">
                      {status?.kind === "done" ? (
                        <span className="text-green-400">✓ {status.pageCount} trang</span>
                      ) : status?.kind === "error" ? (
                        <span className="text-accent" title={status.message}>
                          Lỗi: {status.message}
                        </span>
                      ) : status?.kind === "uploading" ? (
                        <span className="text-foreground">
                          {status.total ? `${status.done}/${status.total}` : "Đang đọc…"}
                        </span>
                      ) : duplicate ? (
                        "Trùng số chương"
                      ) : exists ? (
                        checked ? "Đã có · sẽ thay thế" : "Đã có"
                      ) : null}
                    </span>
                  </label>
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

      {source && (
        <div className="flex gap-2">
          <button onClick={crawlAll} disabled={working || queue.length === 0} className="btn-primary">
            {working ? "Đang tải…" : `Tải ${queue.length} chương`}
          </button>
          {working && (
            <button onClick={() => (stopRef.current = true)} className="btn-ghost">
              Dừng sau các chương đang tải
            </button>
          )}
        </div>
      )}
    </div>
  );
}
