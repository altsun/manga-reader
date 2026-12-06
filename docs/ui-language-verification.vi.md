# Kiểm chứng ngôn ngữ giao diện

[Bản tiếng Anh](ui-language-verification.md) · **Tiếng Việt**

Tùy chọn giao diện độc lập với ngôn ngữ chương, đường dẫn của chương và tiến độ đọc.
HTML từ máy chủ và lần render đầu khi trình duyệt khởi tạo đều dùng tiếng Việt.
Sau đó trình duyệt mới đọc khóa localStorage dành riêng cho giao diện. Nếu giá trị
thiếu, không hợp lệ hoặc trình duyệt chặn bộ nhớ, giao diện mặc định tiếng Việt.
Nếu không lưu được, vẫn có thể đổi trong tab đang mở. Khi trình duyệt cho phép lưu,
lựa chọn còn nguyên sau khi tải lại. URL và cách cache metadata không đổi.

Chạy `node --test tests/ui-locale.test.mjs` với Node 24. Bộ kiểm duyệt đủ 648 tổ hợp:
tám tập con của ba loại bản dịch, chín lớp yêu cầu ngôn ngữ chương và chín lớp giá
trị đã lưu. Bài kiểm thử dùng hàm chọn ngôn ngữ thật, kiểm URL và nội dung tên
chương giữ nguyên, đồng thời kiểm khóa giao diện tách biệt và trường hợp không được
dùng bộ nhớ. Kiểm tra mã nguồn xác nhận mặc định khi render từ máy chủ, không đọc
cookie hoặc query để chọn ngôn ngữ giao diện. Sửa hàm đọc cấu hình để bỏ qua lựa
chọn English sẽ khiến bộ kiểm thất bại.

Đây là kiểm chứng hữu hạn cho việc chọn và lưu tùy chọn, không phải kiểm thử
trình duyệt hoặc chứng minh mọi lượt render React. Metadata trước khi trình duyệt
khởi tạo, nội dung truyện, lỗi trả từ API và nguồn bên ngoài không được dịch.
Thông báo của lượt tải hoặc nhập đang diễn ra có thể giữ ngôn ngữ lúc bắt đầu;
nút, tiêu đề và trình đọc đổi ngay. Không cần kết nối Drive hay Neon thật.
