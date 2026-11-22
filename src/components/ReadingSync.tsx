"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { importLocalProgress, progressSession, refreshProgress, subscribeProgress } from "@/lib/client/progress";

export function ReadingSync() {
  const pathname = usePathname();
  const session = useSyncExternalStore(subscribeProgress, progressSession, () => "unknown");
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState("");

  async function importProgress() {
    setImporting(true);
    setMessage("");
    try {
      const { imported, skipped } = await importLocalProgress();
      setMessage(imported || skipped
        ? `Đã nhập ${imported} mục, bỏ qua ${skipped} mục.`
        : "Không có tiến độ khách trên trình duyệt này.");
    } catch {
      setMessage("Chưa nhập xong. Tiến độ trên trình duyệt vẫn còn, bạn có thể thử lại.");
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    const refresh = () => { void refreshProgress(); };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  if (session === "unknown") return null;
  if (session === "ready" || session === "unavailable") {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          className="text-sm text-muted hover:text-foreground disabled:opacity-50"
          disabled={importing || session !== "ready"}
          onClick={importProgress}
        >
          {importing ? "Đang nhập…" : "Nhập tiến độ từ trình duyệt"}
        </button>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="text-sm text-muted hover:text-foreground">
            Đăng xuất
          </button>
        </form>
        <p role="status" className="basis-full text-xs text-muted empty:hidden">
          {message || (session === "unavailable" ? "Chưa kết nối được đồng bộ tiến độ." : "")}
        </p>
      </div>
    );
  }

  return (
    <a
      href={`/api/auth/login?returnTo=${encodeURIComponent(pathname)}`}
      className="text-sm text-muted hover:text-foreground"
      onClick={(event) => {
        const { pathname, search } = window.location;
        event.currentTarget.search = new URLSearchParams({ returnTo: pathname + search }).toString();
      }}
    >
      Đăng nhập Google
    </a>
  );
}
