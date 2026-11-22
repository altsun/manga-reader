"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { importLocalProgress, initialProgressSession, progressSession, refreshProgress, subscribeProgress } from "@/lib/client/progress";

export function ReadingSync() {
  const pathname = usePathname();
  const session = useSyncExternalStore(subscribeProgress, progressSession, initialProgressSession);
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

  if (session.status === "unknown") return null;
  if (session.status === "ready" || session.status === "unavailable") {
    const status = message || (session.status === "unavailable" ? "Chưa kết nối được đồng bộ tiến độ." : "");
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="max-w-full truncate text-sm font-medium sm:max-w-56" title={session.email}>
          {session.email}
        </span>
        {session.isAdmin && (
          <Link href="/admin" className="whitespace-nowrap text-sm text-muted hover:text-foreground">
            Quản lý
          </Link>
        )}
        <button
          type="button"
          className="text-sm text-muted hover:text-foreground disabled:opacity-50"
          disabled={importing || session.status !== "ready"}
          onClick={importProgress}
        >
          {importing ? "Đang nhập…" : "Nhập tiến độ"}
        </button>
        <form action="/api/auth/logout" method="post" className="flex">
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
