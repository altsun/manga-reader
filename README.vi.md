# Manga Reader

[Bản tiếng Anh](README.md) · **Tiếng Việt**

Trình đọc manga tự lưu trữ, dùng Next.js và Google Drive. Repo chứa mã nguồn và ảnh demo tự tạo, không chứa kho truyện, dữ liệu tài khoản hay thông tin đăng nhập. Xem [kiến trúc](PLAN.vi.md) và [phạm vi cấp phép](#giấy-phép-và-nội-dung).

## Chạy trên máy

1. Chạy `pnpm install --frozen-lockfile`, rồi `pnpm dev` và mở http://localhost:3000.
   Không cấu hình Drive, trang chủ hiển thị trạng thái chưa cấu hình, không có truyện mẫu tự nạp.
2. Để thử đọc và tải ảnh, tạo một kho Drive thử nghiệm do cậu quản lý và được phép dùng.
   Sao chép `.env.example` thành `.env.local`, điền thông tin OAuth của riêng cậu và đặt
   `DRIVE_ROOT_FOLDER_ID` thành ID thư mục gốc mà ứng dụng có quyền truy cập.
   Tạo `AUTH_SECRET` bằng lệnh trong `.env.example`, rồi khởi động lại.
3. Mở **/admin**, đăng nhập bằng email đã đặt trong `ADMIN_EMAIL`, tạo truyện
   giả lập và tải hai ảnh PNG trong [ảnh demo](examples/demo/README.vi.md) vào một chương.
   Không cần kết nối kho truyện có sẵn hoặc dùng crawler để thử cách đọc.

## Ngôn ngữ giao diện

Dùng mục **Giao diện** trên thanh đầu trang để chuyển giữa tiếng Việt và tiếng Anh. Trình duyệt lưu lựa chọn này cục bộ. Việc đổi giao diện không đổi ngôn ngữ chương, tên truyện, tiến độ đọc hay URL.

## Cách hoạt động

- `index.json` trong thư mục `MangaReader` trên Drive chứa danh sách truyện/chương/id ảnh.
- Upload: trình duyệt nén ảnh sang WebP (tối đa 1600px ngang, cắt ảnh quá dài),
  xin upload session từ `/api/admin/upload-session` rồi PUT thẳng lên Drive.
- Đọc: ảnh đi qua `/api/image/[id]`, được CDN của Vercel lưu cache.
- Xoá truyện/chương chỉ chuyển thư mục vào thùng rác Drive (khôi phục được trong 30 ngày).

## Tên khác và tìm kiếm

Khi tạo hoặc sửa truyện trong quản trị, nhập **Tên khác**, mỗi dòng một tên.
Ô tìm kiếm ở trang chủ tìm theo cả tên chính và tên khác, hỗ trợ nhập không dấu,
không phân biệt chữ hoa/thường. Truyện cũ vẫn dùng được mà không cần chuyển dữ liệu.

## Crawl MangaDex

Chỉ nhập nội dung mà cậu có quyền lưu trữ và phân phối. Việc truy cập qua API không kèm quyền cấp phép cho nội dung.

Trong trang quản trị của truyện, dán link `https://mangadex.org/title/<uuid>/...`
vào mục **Crawl từ web khác**, chọn **Tiếng Anh** (mặc định) hoặc **Tiếng Việt**,
lấy danh sách rồi chọn chương để tải. Lựa chọn được nhớ trong link nguồn cho lần sau.
Nguồn MangaDex dùng API công khai, lọc theo ngôn ngữ đã chọn (`en` hoặc `vi`),
đọc đủ các trang danh sách và không cần đăng nhập MangaDex. Các chương dẫn sang
website khác, không còn ảnh hoặc không có số chương sẽ không được liệt kê.
Nếu có nhiều bản dịch cùng số chương, giao diện hiện tại chỉ cho chọn bản đầu tiên
(ưu tiên bản có ngày đăng mới hơn). Lỗi giới hạn tốc độ sẽ được báo để thử lại sau.
Không phải truyện nào cũng có bản tiếng Việt.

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

## Chuyển truyện sang Manga Translator

- Chạy migration `migrations/002_transfer.sql` trên Neon.
- Đặt `DATABASE_URL` và `MANGA_TRANSLATOR_URL` (origin/path tĩnh của translator, giữ pathname nếu deploy dưới thư mục con).
- Trong **Quản lý truyện**, admin thấy nút mở project theo từng ngôn ngữ và nút **Dịch chương này** trên từng chương; người đọc thường không thấy các nút này.
- Nút tạo mã ngẫu nhiên một lần, lưu hash trong Neon, hết hạn sau 2 phút. Translator đổi mã thành phiên chỉ có quyền với đúng truyện/ngôn ngữ (và đúng chương nếu mở từ dòng chương), hết hạn sau 15 phút không hoạt động hoặc tối đa 60 phút.
- API chuyển chỉ trả CORS cho đúng origin translator, xác thực bằng bearer token trong bộ nhớ, không dùng cookie admin cross-site, không mở endpoint liệt kê catalog hoặc proxy URL tổng quát. Hạn mức mặc định: 10 mã/phút, 500 request manifest và 5000 ảnh/phiên.
- Đây là luồng một chiều: ảnh được lưu vào project của translator; reader không biết tiến độ dịch.
- **Nếu môi trường chưa có Neon hoặc biến cấu hình, các nút bị vô hiệu hóa và phần đọc/upload hiện tại không bị ảnh hưởng.**

Kiểm chứng hình thức cho giao thức quyền một lần và luồng mở tab dự phòng:

```bash
pnpm verify:formal
```

Mô hình hữu hạn kiểm tra tính dùng một lần, phạm vi bất biến, CORS/origin, hết hạn, quota, revoke và dừng khi lỗi nghiêm trọng. Đặc tả, ánh xạ mã, giả định và phần chưa được mô hình hóa nằm tại `verification/formal/transfer.spec.md`. Mô hình mở tab kiểm tra việc cô lập `opener` và phương án mở Translator trong tab hiện tại khi cửa sổ bật lên bị chặn hoặc đã đóng; đặc tả nằm tại `verification/formal/launch.spec.md`.

## Giới hạn ghi dữ liệu

Quản trị từ một trình duyệt: các tab dùng chung khoá ghi; mỗi tiến trình server cũng xếp hàng các lần sửa index.
Không sửa đồng thời từ nhiều thiết bị hoặc chạy script chuyển dữ liệu trong lúc quản trị:
Drive `index.json` chưa có giao dịch dùng chung giữa các tiến trình, nên lần ghi sau có thể đè lần trước.
Chỉ chuyển ảnh/thư mục cũ vào thùng rác sau khi lưu index thành công. Nếu dọn file thất bại,
server ghi lỗi vào log; file cũ còn trên Drive nhưng không còn trong danh mục.

## Deploy lên Vercel

Người đọc đăng nhập cùng tài khoản Google trên từng thiết bị để đồng bộ chương đọc gần nhất qua Neon Postgres. Tiến độ lưu riêng theo tài khoản, truyện và ngôn ngữ. Nút **Đọc tiếp** cập nhật khi mở trang truyện hoặc quay lại tab. Khi chưa cấu hình Neon hoặc chưa đăng nhập, tiến độ được lưu trên thiết bị. Quyền quản trị thuộc về `ADMIN_EMAIL`.

Trong Google Cloud project do tài khoản cá nhân quản lý, tạo OAuth client loại **Web application**. Thêm URI callback chính xác của website với đường dẫn `/api/auth/callback/google` và thêm `http://localhost:3000/api/auth/callback/google` nếu chạy ở máy cá nhân. Trong Google Auth Platform, đặt đối tượng người dùng là **External** và trạng thái xuất bản là **In production** để người đọc ngoài danh sách thử nghiệm có thể đăng nhập.

Đặt `GOOGLE_LOGIN_CLIENT_ID` và `GOOGLE_LOGIN_CLIENT_SECRET` theo OAuth client đăng nhập,
và đặt `ADMIN_EMAIL` thành email quản trị của bản cài đặt. Dùng bộ cấu hình OAuth Drive
và thư mục gốc riêng cho bản cài đặt; không tái sử dụng token hay kho của dự án khác.
Khi đổi tài khoản đăng nhập, tiến độ đã đồng bộ vẫn thuộc về tài khoản cũ.

1. Push repo lên GitHub, import vào Vercel.
2. Tạo cơ sở dữ liệu [Neon Postgres](https://neon.com/docs/connect/connect-from-any-app). Chạy [SQL tạo bảng tiến độ](migrations/001_reading_progress.sql) trong Neon SQL Editor trên từng nhánh dùng cho ứng dụng.
3. Thêm các biến trong `.env.example` vào Project Settings → Environment Variables. Đặt `DATABASE_URL` bằng chuỗi kết nối Neon của từng môi trường. Dùng nhánh Neon riêng cho Preview. Khi chạy ở máy cá nhân, đặt biến trong `.env.local`.
4. Thêm `https://<domain>.vercel.app/api/auth/callback/google` vào **Authorized redirect URIs**
   và `https://<domain>.vercel.app` vào **Authorized JavaScript origins** của OAuth Client.

Xem thêm: [Kiểm tra trước khi public](docs/open-source-readiness.vi.md) và [thử nghiệm catalog](experiments/catalog/README.vi.md).

## Giấy phép và nội dung

[Mã nguồn theo giấy phép MIT](LICENSE). Hai ảnh trong thư mục `examples/demo/` là hình minh họa tự tạo và cũng theo MIT.
Logo hiện tại được giữ với sự cho phép của chủ dự án. Không mặc định cấp quyền
đối với tên, logo hay dấu hiệu nhận diện cho mục đích khác.
Giấy phép này không cấp quyền đối với truyện, bản dịch, bìa, ảnh tải từ bên thứ ba
hoặc nội dung do người dùng đưa vào một bản cài đặt.
