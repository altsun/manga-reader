# Ranh giới bản mã nguồn mở

[Bản tiếng Anh](open-source-readiness.md) · **Tiếng Việt**

- Phạm vi MIT: code và hai trang demo được tạo trong đợt dọn này.
  Logo hiện tại được giữ với sự cho phép của chủ dự án, không đổi nội dung.
  Giữ nguyên provenance nhúng của ảnh thương hiệu; không đưa dữ liệu đó vào demo.
  Không cấp quyền đối với kho Drive, catalog thật, ảnh truyện/bản dịch,
  tiến độ đọc, tài khoản OAuth, dữ liệu người dùng hay dịch vụ đang chạy.
- Hai trang demo ở ngoài `public/`. Chỉ upload thủ công vào thư mục Drive
  thử nghiệm thuộc quyền của người chạy. Không nhập dữ liệu production.
- Chưa đổi visibility. Trước khi quyết định public, cần kiểm tra các bản
  ghi lịch sử, PR, refs và Actions (cả log và artifact), các phiên bản ảnh
  khác nếu có và thông tin tổ chức từng xuất hiện trong lịch sử.
  Commit dọn hiện tại không xoá lịch sử cũ hoặc thay đổi quyền của Drive.
- Cấu hình Preview nên dùng OAuth, Drive và DB tách khỏi production.
  Việc public mã nguồn không cần đổi quyền phục vụ của deployment hiện có.

## Kiểm chứng tài sản thay thế

Kiểm toàn bộ chunk của hai tệp PNG demo:
PNG signature đúng; chỉ có IHDR/IDAT/IEND, CRC hợp lệ; 8-bit RGB, không
interlace, không khối metadata; giải nén đủ số dòng và pixel theo khai
báo. Hai trang 384×512 khác byte và chỉ hiện diện dưới `examples/demo/`.
`public/logo.png` và `src/app/icon.png` giữ đúng Git blob từ nhánh gốc;
kiểm chứng bằng định danh nội dung cho thấy không thay đổi ảnh. Sửa CRC hoặc
chèn một chunk text có CRC đúng đều bị bộ kiểm tra từ chối.

Đây là kiểm chứng hữu hạn cho dữ liệu ảnh và đường dẫn của bản dọn,
không chứng minh khả năng cấp phép ảnh từ lịch sử, build Next.js/CI,
tải ảnh thực lên Drive hoặc an toàn khi public toàn bộ repo.
