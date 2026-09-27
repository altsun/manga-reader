"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getProgress } from "@/lib/client/progress";

const subscribe = () => () => {};

export function ContinueReading({ manga, first }: { manga: string; first?: { slug: string } }) {
  const saved = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(getProgress(manga) ?? null),
    () => "null",
  );
  const progress = JSON.parse(saved) as ReturnType<typeof getProgress> | null;

  if (progress) {
    return (
      <Link href={`/manga/${manga}/${progress.chapter}`} className="btn-primary">
        Đọc tiếp chương {progress.number}
      </Link>
    );
  }
  if (!first) return null;
  return (
    <Link href={`/manga/${manga}/${first.slug}`} className="btn-primary">
      Đọc từ đầu
    </Link>
  );
}
