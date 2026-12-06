"use client";

import { uiChapterLabel } from "@/lib/ui-locale";
import { useUiLanguage } from "@/components/UiLanguage";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, CHAPTER_CONCURRENCY, runPool, uploadChapter } from "@/lib/client/upload";
import type { SourceChapter, SourceManga } from "@/lib/crawlers/types";
import { chapterSlug } from "@/lib/slug";
import { languageChapters } from "@/lib/languages";
import type { Chapter, ChapterLanguage } from "@/lib/types";

type RowStatus =
  | { kind: "uploading"; done: number; total: number }
  | { kind: "done"; pageCount: number }
  | { kind: "error"; message: string };

type Row = { chapter: SourceChapter; exists: boolean; duplicate: boolean };

function mangaDexUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw);
    return ["mangadex.org", "www.mangadex.org"].includes(parsed.hostname) ? parsed : null;
  } catch {
    return null;
  }
}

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
  sourceUrls,
  chapters,
  supportedSites,
}: {
  mangaSlug: string;
  sourceUrl?: string;
  sourceUrls?: Partial<Record<ChapterLanguage, string>>;
  chapters: Chapter[];
  supportedSites: string[];
}) {
  const { locale, t } = useUiLanguage();
  const router = useRouter();
  const [url, setUrl] = useState(sourceUrl ?? "");
  const [language, setLanguage] = useState(() =>
    mangaDexUrl(sourceUrl ?? "")?.searchParams.get("language") === "vi" ? "vi" : "en",
  );
  const [source, setSource] = useState<SourceManga | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statuses, setStatuses] = useState<Record<string, RowStatus>>({});
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "ok" | "error"; text: string } | null>(null);
  const stopRef = useRef(false);
  const savedUrlRef = useRef(sourceUrl);
  const lastClickRef = useRef<number | null>(null);
  const isMangaDex = mangaDexUrl(url) !== null;
  const targetLanguage = source?.language ?? (isMangaDex && language === "en" ? "en" : "vi");
  const existingNumbers = languageChapters(chapters, targetLanguage).map((c) => c.number);

  function clearSource() {
    setSource(null);
    setSelected(new Set());
    setStatuses({});
    setMessage(null);
    lastClickRef.current = null;
  }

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
    clearSource();
    setLoading(true);
    setMessage({ tone: "info", text: t("Đang đọc trang nguồn…", "Reading the source page…") });
    try {
      const params = new URLSearchParams({ url });
      if (isMangaDex) params.set("language", language);
      const data = await api<SourceManga>(`/api/admin/crawl/manga?${params}`, { method: "GET" });
      const loadedLanguage = data.language ?? "vi";
      const loadedNumbers = languageChapters(chapters, loadedLanguage).map((c) => c.number);
      const fresh = buildRows(data.chapters, loadedNumbers).filter((r) => !r.exists && !r.duplicate);
      setSource(data);
      setUrl(data.url);
      setStatuses({});
      setSelected(new Set(fresh.map((r) => r.chapter.url)));
      lastClickRef.current = null;
      setMessage({
        tone: "info",
        text: t(`${data.title || "Truyện"} · ${data.chapters.length} chương, ${fresh.length} chương chưa có`, `${data.title || "Manga"} · chapters: ${data.chapters.length}, missing: ${fresh.length}`),
      });
      if (data.url !== savedUrlRef.current || sourceUrls?.[loadedLanguage] !== data.url) {
        savedUrlRef.current = data.url;
        api(`/api/admin/manga/${mangaSlug}`, { method: "PATCH", body: { sourceUrl: data.url, sourceLanguage: loadedLanguage } }).catch(() => {});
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
      setMessage({ tone: "info", text: t(`Đã xong ${ok + failed}/${queue.length} chương…`, `Processed ${ok + failed}/${queue.length} chapters…`) });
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
          language: targetLanguage,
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
    const stopped = stopRef.current ? t(" (đã dừng)", " (stopped)") : "";
    setMessage(
      failed > 0
        ? { tone: "error", text: t(`Xong ${ok} chương, lỗi ${failed} chương${stopped}. Bấm tải lại để thử lại.`, `Imported: ${ok}. Failed: ${failed}${stopped}. Import again to retry.`) }
        : { tone: "ok", text: t(`Đã tải ${ok} chương${stopped} ✓`, `Imported chapters: ${ok}${stopped} ✓`) },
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
          onChange={(e) => {
            setUrl(e.target.value);
            const savedLanguage = mangaDexUrl(e.target.value)?.searchParams.get("language");
            if (savedLanguage === "en" || savedLanguage === "vi") setLanguage(savedLanguage);
            clearSource();
          }}
          disabled={working || loading}
          placeholder={t("Link trang truyện, vd. https://truyenqq.com.vn/ten-truyen", "Manga source URL, e.g. https://truyenqq.com.vn/ten-truyen")}
          className="input min-w-0 flex-1"
        />
        {isMangaDex && (
          <label className="flex items-center gap-2 text-sm">
            {t("Ngôn ngữ", "Chapter language")}
            <select
              value={language}
              disabled={working || loading}
              onChange={(e) => {
                setLanguage(e.target.value);
                const saved = sourceUrls?.[e.target.value === "vi" ? "vi" : "en"];
                if (saved) setUrl(saved);
                clearSource();
              }}
              className="input"
            >
              <option value="en">{t("Tiếng Anh", "English")}</option>
              <option value="vi">{t("Tiếng Việt", "Vietnamese")}</option>
            </select>
          </label>
        )}
        <button type="submit" disabled={working || loading} className="btn-ghost">
          {loading ? t("Đang đọc…", "Reading…") : t("Lấy danh sách chương", "Load chapters")}
        </button>
      </form>
      <p className="text-sm text-muted">{t("Hỗ trợ:", "Supported sites:")} {supportedSites.join(", ")}.</p>
      {isMangaDex && (
        <p className="text-sm text-muted">
          {t("MangaDex: lấy chương theo ngôn ngữ đã chọn, không cần tài khoản. Không phải truyện nào cũng có bản tiếng Việt.", "MangaDex lists chapters in the selected language without requiring an account. Not every title has a Vietnamese edition.")}
          {t("Bản Anh và Việt được lưu riêng. Chỉ thay thế khi trùng số chương và ngôn ngữ.", "English and Vietnamese editions are stored separately. A chapter is replaced only when both number and language match.")}
        </p>
      )}

      {source && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">{t("Chọn:", "Select:")}</span>
            <button
              type="button"
              disabled={working}
              onClick={() => setSelected(new Set(missing.map((r) => r.chapter.url)))}
              className="btn-ghost"
            >
              {t("Chương chưa có", "Missing chapters")} ({missing.length})
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => setSelected(new Set(rows.filter((r) => !r.duplicate).map((r) => r.chapter.url)))}
              className="btn-ghost"
            >
              {t("Tất cả", "All")}
            </button>
            <button type="button" disabled={working} onClick={() => setSelected(new Set())} className="btn-ghost">
              {t("Bỏ chọn", "Clear selection")}
            </button>
            <span className="text-muted">{t("· giữ Shift để chọn cả đoạn", "· hold Shift to select a range")}</span>
          </div>

          <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm">
            {rows.map(({ chapter, exists, duplicate }, i) => {
              const status = statuses[chapter.url];
              const checked = selected.has(chapter.url);
              return (
                <li key={chapter.url}>
                  <label
                    onClick={(e) => {
                      if ((e.target as HTMLElement).tagName === "INPUT") return;
                      e.preventDefault();
                      if (!working && !duplicate) toggle(i, e.shiftKey);
                    }}
                    className={`flex select-none items-center justify-between gap-3 px-3 py-1.5 ${
                      duplicate ? "opacity-50" : "cursor-pointer hover:bg-background"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => toggle(i, (e.nativeEvent as MouseEvent).shiftKey)}
                        disabled={working || duplicate}
                      />
                      <span className="truncate">{uiChapterLabel(locale, chapter)}</span>
                    </span>
                    <span className="shrink-0 text-muted">
                      {status?.kind === "done" ? (
                        <span className="text-green-400">✓ {t("Trang:", "Pages:")} {status.pageCount}</span>
                      ) : status?.kind === "error" ? (
                        <span className="text-accent" title={status.message}>
                          {t("Lỗi:", "Error:")} {status.message}
                        </span>
                      ) : status?.kind === "uploading" ? (
                        <span className="text-foreground">
                          {status.total ? `${status.done}/${status.total}` : t("Đang đọc…", "Reading…")}
                        </span>
                      ) : duplicate ? (
                        t("Trùng số chương", "Duplicate chapter number")
                      ) : exists ? (
                        checked ? t("Đã có · sẽ thay thế", "Already exists · will be replaced") : t("Đã có", "Already exists")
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
            {working ? t("Đang tải…", "Importing…") : t(`Tải ${queue.length} chương`, `Import ${queue.length} chapters`)}
          </button>
          {working && (
            <button onClick={() => (stopRef.current = true)} className="btn-ghost">
              {t("Dừng sau các chương đang tải", "Stop after the current chapters")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
