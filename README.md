# Manga Reader

Web đọc manga cá nhân: Next.js trên Vercel, ảnh lưu trên Google Drive. Kế hoạch chi tiết xem [PLAN.md](PLAN.md).

## Chạy trên máy

1. Điền `.env.local` (mẫu ở `.env.example`): Client ID/Secret, refresh token, ID thư mục `MangaReader`.
   `AUTH_SECRET` đã được sinh sẵn.
2. `pnpm install`
3. `pnpm dev` → mở http://localhost:3000
4. Vào **/admin** → đăng nhập Google bằng `ADMIN_EMAIL` → thêm truyện → upload chương.

## Cách hoạt động

- `index.json` trong thư mục `MangaReader` trên Drive chứa danh sách truyện/chương/id ảnh.
- Upload: trình duyệt nén ảnh sang WebP (tối đa 1600px ngang, cắt ảnh quá dài),
  xin upload session từ `/api/admin/upload-session` rồi PUT thẳng lên Drive.
- Đọc: ảnh đi qua `/api/image/[id]`, được CDN của Vercel cache vĩnh viễn.
- Xoá truyện/chương chỉ chuyển thư mục vào thùng rác Drive (khôi phục được trong 30 ngày).

## Deploy lên Vercel

1. Push repo lên GitHub, import vào Vercel.
2. Thêm 6 biến môi trường như `.env.local` trong Project Settings → Environment Variables.
3. Thêm `https://<domain>.vercel.app/api/auth/callback/google` vào **Authorized redirect URIs**
   và `https://<domain>.vercel.app` vào **Authorized JavaScript origins** của OAuth Client.
