import { isUploadable } from "./process-images";

function extFor(type: string): string {
  return type === "image/jpeg" ? "jpg" : (type.split("/")[1] ?? "png");
}

/**
 * Ảnh chụp màn hình / copy từ web không có tên thật (trình duyệt đặt "image.png") → đặt tên theo thứ tự dán
 * để giữ đúng thứ tự trang khi sắp xếp theo tên. File copy từ Explorer/Finder giữ nguyên tên.
 */
function named(files: File[], startIndex: number): File[] {
  return files.map((file, i) => {
    if (file.name && !/^image\.\w+$/i.test(file.name)) return file;
    const name = `clipboard-${String(startIndex + i + 1).padStart(4, "0")}.${extFor(file.type)}`;
    return new File([file], name, { type: file.type });
  });
}

/** Lấy ảnh/zip từ sự kiện paste (Ctrl+V). */
export function filesFromPaste(e: ClipboardEvent, startIndex = 0): File[] {
  const files = Array.from(e.clipboardData?.files ?? []).filter(
    (f) => f.type.startsWith("image/") || isUploadable(f.name),
  );
  return named(files, startIndex);
}

/** Đọc ảnh từ clipboard qua nút bấm (cần HTTPS hoặc localhost, trình duyệt sẽ hỏi quyền). */
export async function readClipboardImages(startIndex = 0): Promise<File[]> {
  if (!navigator.clipboard?.read) throw new Error("Trình duyệt không hỗ trợ đọc clipboard, hãy dùng Ctrl+V.");
  const items = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (!type) continue;
    const blob = await item.getType(type);
    files.push(new File([blob], "", { type: blob.type || type }));
  }
  if (files.length === 0) throw new Error("Clipboard không có ảnh.");
  return named(files, startIndex);
}
