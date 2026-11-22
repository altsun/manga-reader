"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { progressSession, refreshProgress, subscribeProgress } from "@/lib/client/progress";

export function ReadingSync() {
  const pathname = usePathname();
  const session = useSyncExternalStore(subscribeProgress, progressSession, () => "unknown");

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
      <form action="/api/auth/logout" method="post">
        <button type="submit" className="text-sm text-muted hover:text-foreground">
          Đăng xuất
        </button>
      </form>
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
