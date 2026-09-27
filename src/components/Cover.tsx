import { imageUrl } from "@/lib/slug";

export function Cover({ fileId, title, className = "" }: { fileId: string | null; title: string; className?: string }) {
  return (
    <div className={`relative aspect-[3/4] overflow-hidden rounded-lg bg-surface-2 ${className}`}>
      {fileId ? (
        // Ảnh đã được tối ưu sẵn lúc upload và cache ở CDN nên không dùng next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl(fileId)} alt={title} loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center p-3 text-center text-sm text-muted">{title}</div>
      )}
    </div>
  );
}
