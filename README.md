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

## Tên khác và tìm kiếm

Khi tạo hoặc sửa truyện trong quản trị, nhập **Tên khác**, mỗi dòng một tên.
Ô tìm kiếm ở trang chủ tìm theo cả tên chính và tên khác, hỗ trợ nhập không dấu,
không phân biệt chữ hoa/thường. Truyện cũ vẫn dùng được mà không cần chuyển dữ liệu.

## Crawl MangaDex

Trong trang quản trị của truyện, dán link `https://mangadex.org/title/<uuid>/...`
vào mục **Crawl từ web khác**, chọn **Tiếng Anh** (mặc định) hoặc **Tiếng Việt**,
lấy danh sách rồi chọn chương để tải. Lựa chọn được nhớ trong link nguồn cho lần sau.
Nguồn MangaDex dùng API công khai, lọc theo ngôn ngữ đã chọn (`en` hoặc `vi`),
đọc đủ các trang danh sách và không cần đăng nhập MangaDex. Các chương dẫn sang
website khác, không còn ảnh hoặc không có số chương sẽ không được liệt kê.
Nếu có nhiều bản dịch cùng số chương, giao diện hiện tại chỉ cho chọn bản đầu tiên
(ưu tiên bản có ngày đăng mới hơn). Lỗi giới hạn tốc độ sẽ được báo để thử lại sau.
Không phải truyện nào cũng có bản tiếng Việt.

## Kết quả thử Scrapling với TruyenQQ (13/11/2026)

Trên máy cá nhân, Scrapling Fetcher lấy được danh sách chương, URL ảnh và tải
ảnh mẫu thành công từ cả `truyenqq.com.vn` và `truyenqqko.com`.

Thử trực tiếp bằng Python Function trên Vercel, vùng `iad1`, IP egress quan sát
được `35.172.150.70`:

| Nguồn | Scrapling Fetcher (HTTP) | Chế độ trình duyệt |
|---|---|---|
| `truyenqq.com.vn` | HTTP 403, `cf-mitigated: challenge`, tiêu đề `Just a moment...`; không lấy được chương | StealthySession, Chromium 153, `solve_cloudflare=True`: CAPTCHA vẫn còn, Vercel timeout sau 120 giây |
| `truyenqqko.com` | Lấy được 263 chương, 121 URL ảnh trong chương mẫu; tải ảnh đầu thành công (HTTP 200, JPEG, 369575 byte) | Chưa thử |

Scrapling chưa giải quyết được việc crawl `truyenqq.com.vn` từ Vercel trong
phép thử này. Kết quả của `truyenqqko.com` chỉ xác nhận một truyện và một chương
mẫu, chưa kiểm tra tải hàng loạt hoặc độ ổn định lâu dài.

Bản thử HTTP: deployment `dpl_HTcoutLpJxcgT7LoZ6kCduPWFjtb`.
Bản thử Chromium: deployment `dpl_CMutui76GvezvkV3Mpwycuk75HYZ`.
Các bản thử chỉ deploy preview, không thay production hoặc ghi Drive.
Mã thử nghiệm đã được gỡ; crawler hiện tại không thay đổi.

## Nhiều ngôn ngữ trong cùng truyện

- Upload một chương hoặc cả thư mục: chọn **Tiếng Việt** hoặc **Tiếng Anh** trước khi tải.
- Mỗi cặp **số chương + ngôn ngữ** được lưu riêng. Tải lại chỉ thay thế đúng bản ngôn ngữ đó.
- Trang truyện cho chọn ngôn ngữ. Trong trang đọc có thể đổi bản dịch của cùng chương;
  chương trước/sau và tiến độ đọc được tách theo ngôn ngữ.
- Link nguồn crawl được nhớ riêng cho mỗi ngôn ngữ.
- Chương cũ giữ nguyên ảnh và URL, hiển thị **Chưa xác định**. Trong trang quản trị,
  gán ngôn ngữ từng chương hoặc gán tất cả chương chưa xác định cùng lúc. Nếu trùng
  số chương ở ngôn ngữ đích, ứng dụng từ chối thay đổi để tránh ghi đè.

Kiểm tra: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`.

## Giới hạn ghi dữ liệu

Quản trị từ một trình duyệt: các tab dùng chung khoá ghi; mỗi tiến trình server cũng xếp hàng các lần sửa index.
Không sửa đồng thời từ nhiều thiết bị hoặc chạy script chuyển dữ liệu trong lúc quản trị:
Drive `index.json` chưa có giao dịch dùng chung giữa các tiến trình, nên lần ghi sau có thể đè lần trước.
Chỉ chuyển ảnh/thư mục cũ vào thùng rác sau khi lưu index thành công. Nếu dọn file thất bại,
server ghi lỗi vào log; file cũ còn trên Drive nhưng không còn trong danh mục.

## Deploy lên Vercel

Người đọc đăng nhập cùng tài khoản Google trên từng thiết bị để đồng bộ chương đọc gần nhất qua Neon Postgres. Tiến độ lưu riêng theo tài khoản, truyện và ngôn ngữ. Nút **Đọc tiếp** cập nhật khi mở trang truyện hoặc quay lại tab. Khi chưa cấu hình Neon hoặc chưa đăng nhập, tiến độ được lưu trên thiết bị. Quyền quản trị thuộc về `ADMIN_EMAIL`.

Trong Google Cloud project do tài khoản cá nhân quản lý, tạo OAuth client loại **Web application**. Thêm URI callback chính xác của website với đường dẫn `/api/auth/callback/google` và thêm `http://localhost:3000/api/auth/callback/google` nếu chạy ở máy cá nhân. Trong Google Auth Platform, đặt đối tượng người dùng là **External** và trạng thái xuất bản là **In production** để người đọc ngoài danh sách thử nghiệm có thể đăng nhập.

Đặt `GOOGLE_LOGIN_CLIENT_ID` và `GOOGLE_LOGIN_CLIENT_SECRET` theo OAuth client mới, rồi đặt `ADMIN_EMAIL` thành email Google cá nhân. Giữ nguyên các giá trị hiện có của `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` và `DRIVE_ROOT_FOLDER_ID` để tiếp tục dùng kho Drive tổ chức. Khi đổi sang tài khoản Google khác, tiến độ đọc đã đồng bộ vẫn thuộc về tài khoản cũ.

1. Push repo lên GitHub, import vào Vercel.
2. Tạo cơ sở dữ liệu [Neon Postgres](https://neon.com/docs/connect/connect-from-any-app). Chạy [SQL tạo bảng tiến độ](migrations/001_reading_progress.sql) trong Neon SQL Editor trên từng nhánh dùng cho ứng dụng.
3. Thêm các biến trong `.env.example` vào Project Settings → Environment Variables. Đặt `DATABASE_URL` bằng chuỗi kết nối Neon của từng môi trường. Dùng nhánh Neon riêng cho Preview. Khi chạy ở máy cá nhân, đặt biến trong `.env.local`.
4. Thêm `https://<domain>.vercel.app/api/auth/callback/google` vào **Authorized redirect URIs**
   và `https://<domain>.vercel.app` vào **Authorized JavaScript origins** của OAuth Client.
