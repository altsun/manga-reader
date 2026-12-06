"use client";

import { useUiLanguage } from "@/components/UiLanguage";

import { useEffect, useState } from "react";
import { compareNames } from "@/lib/client/process-images";

const isZip = (file: File) => /\.zip$/i.test(file.name);

type ImgRef = (img: HTMLImageElement | null) => (() => void) | undefined;
const refs = new WeakMap<File, ImgRef>();

/**
 * Gắn object URL của file vào <img> và thu hồi khi ảnh bị gỡ (ref cleanup của React 19).
 * Callback cố định theo file để React không gọi lại mỗi lần render (tránh tải lại ảnh khi tiến trình cập nhật).
 */
function objectUrlRef(file: File): ImgRef {
  let ref = refs.get(file);
  if (!ref) {
    ref = (img) => {
      if (!img) return;
      const url = URL.createObjectURL(file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    };
    refs.set(file, ref);
  }
  return ref;
}

/** Lưới xem trước các file sắp upload, theo đúng thứ tự trang. Bấm ảnh để xem lớn. */
export function FilePreview({
  files,
  onRemove,
  disabled,
}: {
  files: File[];
  onRemove: (file: File) => void;
  disabled?: boolean;
}) {
  const { t } = useUiLanguage();
  const sorted = [...files].sort(compareNames);
  const images = sorted.filter((f) => !isZip(f));
  const [open, setOpen] = useState<File | null>(null);
  const openIndex = open ? images.indexOf(open) : -1;

  useEffect(() => {
    if (openIndex < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      else if (e.key === "ArrowRight" && openIndex < images.length - 1) setOpen(images[openIndex + 1]);
      else if (e.key === "ArrowLeft" && openIndex > 0) setOpen(images[openIndex - 1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openIndex, images]);

  if (files.length === 0) return null;

  return (
    <>
      <ul className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5 md:grid-cols-6">
        {sorted.map((file, i) => (
          <li key={`${file.name}-${file.size}-${file.lastModified}`} className="group relative">
            <button
              type="button"
              onClick={() => !isZip(file) && setOpen(file)}
              className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-md border border-border bg-surface-2"
              title={file.name}
            >
              {isZip(file) ? (
                <span className="px-1 text-center text-xs break-all text-muted">ZIP · {file.name}</span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- ảnh cục bộ (blob URL), không qua next/image
                <img ref={objectUrlRef(file)} alt={file.name} className="h-full w-full object-cover" />
              )}
            </button>
            <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 text-xs">{i + 1}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onRemove(file)}
                className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-sm opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                aria-label={t(`Bỏ ${file.name}`, `Remove ${file.name}`)}
              >
                ×
              </button>
            )}
          </li>
        ))}
      </ul>

      {open && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2 bg-black/90 p-4"
          onClick={() => setOpen(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- ảnh cục bộ (blob URL) */}
          <img
            key={open.name}
            ref={objectUrlRef(open)}
            alt={open.name}
            className="max-h-[85vh] max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <p className="text-sm text-muted">
            {openIndex + 1}/{images.length} · {open.name} · {t("← → để chuyển, Esc để đóng", "← → to navigate, Esc to close")}
          </p>
        </div>
      )}
    </>
  );
}
