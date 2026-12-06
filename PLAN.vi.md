# Manga Reader — Kế hoạch

[Bản tiếng Anh](PLAN.md) · **Tiếng Việt**

Đây là phác thảo kiến trúc và lộ trình, không phải danh sách tính năng hiện hành. Xem [README](README.vi.md) để cài đặt.

## Quyết định đã chốt
| Hạng mục | Lựa chọn |
|---|---|
| Hosting | Vercel (Next.js App Router + TypeScript + Tailwind) |
| Quy mô | Cá nhân |
| Tài khoản Google | OAuth client cho đăng nhập và OAuth client cho kho Drive riêng |
| Người upload | Chỉ chủ sở hữu (whitelist 1 email) |
| Kiểu đọc | Cuộn dọc liên tục trong từng chapter |
| Metadata | Cấu trúc thư mục Drive + `index.json` |

## Phác thảo kiến trúc

Trang quản trị xin phiên tải lên có thể tiếp tục, gửi ảnh thẳng lên Drive bằng PUT,
rồi xác nhận cập nhật danh mục. Trình đọc lấy trang từ Next.js và lấy ảnh qua
`/api/image/[id]`, proxy có cache cho Drive.

## Cấu trúc Drive
```
MangaReader/                 (thư mục gốc, id lưu ở env DRIVE_ROOT_FOLDER_ID)
  index.json                 (danh sách truyện + chapter + fileId từng trang)
  <manga-slug>/
    cover.webp
    <chapter-001>/
      001.webp 002.webp ...
```

### index.json (dự kiến)
```json
{
  "version": 1,
  "updatedAt": "2026-09-27T00:00:00Z",
  "mangas": [{
    "slug": "ten-truyen",
    "title": "Tên truyện",
    "description": "",
    "genres": [],
    "coverFileId": "…",
    "folderId": "…",
    "chapters": [{
      "slug": "chapter-001",
      "number": 1,
      "title": "",
      "folderId": "…",
      "createdAt": "…",
      "pages": [{ "id": "…", "w": 800, "h": 1200 }]
    }]
  }]
}
```
Lưu `w/h` để giữ chỗ cho ảnh (không bị nhảy layout khi lazy-load).

## Biến môi trường
```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REFRESH_TOKEN=        # token của tài khoản chứa Drive
DRIVE_ROOT_FOLDER_ID=
AUTH_SECRET=                 # Chuỗi ngẫu nhiên dùng để ký cookie
ADMIN_EMAIL=                 # email duy nhất được vào /admin
```

## Lộ trình

### Giai đoạn 0 — Chuẩn bị (người dùng tự làm)
- [x] Google Cloud Console → tạo project → bật **Google Drive API**
- [x] Tách OAuth client đăng nhập và OAuth client Drive; cấu hình Audience phù hợp với đối tượng được phép dùng.
- [x] Data Access: thêm scope `drive.file`, `openid`, `userinfo.email`, `userinfo.profile`
- [x] Tạo OAuth Client ID (Web application), redirect URI:
      `http://localhost:3000/api/auth/callback/google` và `https://<domain>.vercel.app/api/auth/callback/google`
- [ ] Tài khoản Vercel, liên kết repo GitHub

### Giai đoạn 1 — Khung + trình đọc
- [x] Khởi tạo Next.js, Tailwind, ESLint
- [x] Lib Drive: lấy access token từ refresh token, đọc/ghi `index.json`
- [x] `/api/image/[id]` proxy có cache CDN
- [x] Trang chủ (grid truyện), trang truyện (danh sách chapter), trang đọc (cuộn dọc,
      lazy-load, nút chapter trước/sau, preload chapter kế)
- [x] Lưu tiến độ đọc vào localStorage

### Giai đoạn 2 — Admin & upload
- [x] Đăng nhập Google (OAuth tự viết, cookie ký HMAC), chỉ cho `ADMIN_EMAIL`
- [x] Lấy refresh token lần đầu (OAuth Playground)
- [x] Tạo/sửa truyện (tiêu đề, mô tả, ảnh bìa)
- [x] Upload chapter: kéo thả ảnh hoặc `.zip` → sắp xếp natural sort → resize (max width 1600)
      → WebP → upload song song 4 luồng, retry, thanh tiến trình → commit vào `index.json`
- [x] Xoá chapter, upload lại để thay thế (thứ tự tự sắp theo số chương)

### Giai đoạn 3 — Tiện ích
- [ ] Dark mode, tuỳ chỉnh độ rộng trang đọc
- [ ] Tìm kiếm/lọc thể loại
- [ ] PWA

## Rủi ro & lưu ý
- Scope `drive.file`: app chỉ thấy file do app tạo → mọi upload phải qua trang admin
  (file kéo thả thủ công vào Drive sẽ không hiện).
- Dùng kho Drive do người vận hành có quyền quản lý. Sao lưu riêng, không đưa nội dung hoặc bản xuất dữ liệu vào Git.
- Nhiều tiến trình server có thể ghi đè nhau khi sửa `index.json`. Xem [giới hạn ghi dữ liệu](README.vi.md#giới-hạn-ghi-dữ-liệu).
