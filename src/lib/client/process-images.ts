import { unzip } from "fflate";

export type ProcessedPage = { blob: Blob; w: number; h: number; name: string };

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const MAX_WIDTH = 1600;
// WebP giới hạn 16383px mỗi chiều; ảnh dài kiểu webtoon sẽ được cắt thành nhiều trang.
const MAX_SLICE_HEIGHT = 8000;
const QUALITY = 0.85;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Thứ tự trang khi upload: sắp theo tên tự nhiên. */
export const compareNames = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);

function mimeFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return `image/${ext}`;
}

/** File có thể dùng làm trang truyện: ảnh hoặc .zip chứa ảnh. */
export function isUploadable(name: string): boolean {
  const base = name.split("/").pop() ?? name;
  return !base.startsWith(".") && (IMAGE_EXT.test(base) || /\.zip$/i.test(base));
}

/** Giải nén các file .zip, lọc lấy ảnh và sắp xếp theo tên tự nhiên (1, 2, 10 thay vì 1, 10, 2). */
export async function collectImageFiles(files: File[]): Promise<File[]> {
  const images: File[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const buffer = new Uint8Array(await file.arrayBuffer());
      const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
        unzip(buffer, (err, data) => (err ? reject(err) : resolve(data)));
      });
      for (const [path, data] of Object.entries(entries)) {
        const base = path.split("/").pop() ?? path;
        if (!IMAGE_EXT.test(base) || path.includes("__MACOSX") || base.startsWith(".")) continue;
        images.push(new File([data as BlobPart], path, { type: mimeFromName(base) }));
      }
    } else if (IMAGE_EXT.test(file.name)) {
      images.push(file);
    }
  }
  return images.sort(compareNames);
}

async function encode(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> {
  const toBlob = (type: string) =>
    canvas instanceof OffscreenCanvas
      ? canvas.convertToBlob({ type, quality: QUALITY })
      : new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Không mã hoá được ảnh"))), type, QUALITY),
        );
  const webp = await toBlob("image/webp");
  // Safari cũ không mã hoá được WebP (trả về PNG) → dùng JPEG cho nhẹ.
  return webp.type === "image/webp" ? webp : toBlob("image/jpeg");
}

function makeCanvas(w: number, h: number) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

/** Vẽ ảnh bằng thẻ <img>: trình duyệt vẫn hiển thị được phần đã có của file bị cắt cụt. */
async function decodeWithImgTag(file: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Không đọc được ảnh"));
      img.src = url;
    });
    const canvas = makeCanvas(img.naturalWidth, img.naturalHeight);
    (canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).drawImage(img, 0, 0);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * createImageBitmap từ chối ảnh không trọn vẹn, nhưng web nguồn đôi khi có JPEG bị cắt cụt (thiếu marker
 * kết thúc FFD9). Khi đó thêm FFD9 để bộ giải mã vẽ phần dữ liệu đang có (JPEG progressive thì phần cuối
 * chỉ bị mờ), không được nữa thì vẽ qua thẻ <img> — giống cách web nguồn đang hiển thị.
 */
async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (err) {
    try {
      return await createImageBitmap(new Blob([file, new Uint8Array([0xff, 0xd9])], { type: file.type }));
    } catch {}
    try {
      return await decodeWithImgTag(file);
    } catch {}
    throw err;
  }
}

/** Resize về tối đa 1600px chiều ngang, chuyển WebP, cắt ảnh quá dài. Một file có thể thành nhiều trang. */
export async function processImage(file: Blob): Promise<Omit<ProcessedPage, "name">[]> {
  const bitmap = await decode(file);
  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    const w = Math.round(bitmap.width * scale);
    const totalH = Math.round(bitmap.height * scale);
    const slices = Math.ceil(totalH / MAX_SLICE_HEIGHT);
    const result: Omit<ProcessedPage, "name">[] = [];

    for (let i = 0; i < slices; i++) {
      const top = Math.round((totalH / slices) * i);
      const h = Math.round((totalH / slices) * (i + 1)) - top;
      const canvas = makeCanvas(w, h);
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, top / scale, bitmap.width, h / scale, 0, 0, w, h);
      result.push({ blob: await encode(canvas), w, h });
    }
    return result;
  } finally {
    bitmap.close();
  }
}
