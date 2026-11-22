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
    const status = message || (session === "unavailable" ? "Chưa kết nối được đồng bộ tiến độ." : "");
    return (
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="text-sm text-muted hover:text-foreground disabled:opacity-50"
          disabled={importing || session !== "ready"}
          onClick={importProgress}
        >
          {importing ? "Đang nhập…" : "Nhập tiến độ"}
        </button>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="whitespace-nowrap text-sm text-muted hover:text-foreground">
            Đăng xuất
          </button>
        </form>
        <div
          hidden={!status}
          className="absolute inset-x-4 top-full mt-2 max-w-sm rounded-md border border-border bg-background px-3 py-2 shadow-lg sm:left-auto"
        >
          <div className="flex items-start gap-3">
            <p role="status" className="flex-1 text-sm text-foreground">{status}</p>
            {message && (
              <button type="button" onClick={() => setMessage("")} className="text-sm text-muted hover:text-foreground">
                Đóng
              </button>
            )}
          </div>
        </div>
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
