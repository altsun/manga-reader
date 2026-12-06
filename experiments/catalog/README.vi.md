# Thử nghiệm tính nhất quán của danh mục (chưa dùng để deploy)

[Bản tiếng Anh](README.md) · **Tiếng Việt**

Commit nền: `56010fe5380cdb12280dd00bf2106bedd48fd7da`.
Không đổi route chạy thật hay biến môi trường production. Không có nhập dữ liệu thật,
migration production, lịch chạy hoặc thao tác dọn Drive thật. Không thêm dependency.
`schema.sql` được đặt ngoài thư mục migrations có chủ đích.

## Chạy cục bộ không cần thông tin đăng nhập

Cài sẵn các dependency phát triển của repo rồi chạy:

```sh
pnpm test
```

Bảy test legacy ghi nhận hành vi hiện tại, kể cả lỗi; chúng không mô tả hành vi mong muốn.
Mười bốn test CAS/outbox tải hai module TypeScript độc lập, dùng lớp giả lập truy vấn
nguyên tử trong bộ nhớ và thao tác chuyển vào thùng rác giả lập. Chúng không chạy SQL
trong PostgreSQL. Ba test catalog ban đầu vẫn chạy.

## Kiểm thử tích hợp với PostgreSQL dùng một lần

GitHub Actions khởi động một PostgreSQL 17 riêng với thông tin đăng nhập giả lập.
Workflow chạy bộ test ngoại tuyến, test tích hợp PostgreSQL, lint và build Next.js.
Để chỉ chạy test SQL trên máy, dùng container Docker dùng một lần và psql 16 trở lên:

~~~sh
docker run --rm --name manga-catalog-test \
  -p 127.0.0.1:55432:5432 \
  -e POSTGRES_DB=manga_catalog_test \
  -e POSTGRES_USER=manga_catalog_test \
  -e POSTGRES_PASSWORD=manga_catalog_test_only postgres:17
~~~

Khi PostgreSQL nhận kết nối, mở terminal khác và chạy:

~~~sh
pnpm test:catalog:postgres
~~~

Dừng container khi xong. Bộ test không dùng `DATABASE_URL` hay thông tin PostgreSQL
thừa hưởng từ môi trường, và không có chế độ cơ sở dữ liệu hosted. Tham số được truyền
qua giao thức PostgreSQL; mỗi ca có schema dùng một lần. Các ca kiểm hai bên ghi độc lập
tranh cùng revision bigint, lưu nguyên tử danh mục thắng và nhật ký thu hồi, rollback,
mất phản hồi giả lập sau commit thật, và từ chối đọc khi chưa khởi tạo. Bộ test cũng
kiểm đặt chỗ, hoàn tất và dọn dẹp bằng Drive giả lập trong bộ nhớ. Adapter psql chỉ
dùng cho test, không phải bài kiểm chứng tương thích Neon HTTP.

## Kiểm thử hợp đồng Neon HTTP ngoại tuyến

```sh
pnpm test:catalog:neon-http
```

Adapter gọi `neon().query()` từ driver đã cài, với thời hạn mới cho mỗi request.
Các test chặn HTTP fetch của driver bằng URL giả đuôi `.invalid`. Chúng kiểm SQL,
thứ tự tham số, giải mã JSONB, chuỗi revision bigint chính xác, kết quả CAS không có
hàng và việc chuyển lỗi timeout lên phía gọi mà không retry tự động. Trong ca mất
phản hồi, mock lưu trạng thái đã commit trước khi ném lỗi. Chạy lại finalization
với cùng ID thao tác trả biên nhận đã lưu mà không ghi lần nữa. Với lỗi kết nối kiểu
này, coi kết quả chưa rõ cho đến khi đối chiếu bằng một lượt đọc.

| Kiểm tra | Xác minh điều gì |
| --- | --- |
| Neon HTTP ngoại tuyến | Mã hóa request, thứ tự tham số, giải mã phản hồi và hành vi client trước phản hồi giả. Không chạy SQL. |
| PostgreSQL dùng một lần qua psql | Ép kiểu và bind tham số thật, tính nguyên tử, cách ly và cạnh tranh CAS. Mất xác nhận được chèn sau commit thật. |
| Nhánh Neon cách ly được phê duyệt | HTTPS và xác thực thật, dạng phản hồi từ proxy Neon, thực thi PostgreSQL hosted và hành vi trước độ trễ quan sát được. Mất phản hồi giả không chứng minh cách Neon xử lý mất kết nối hoặc hủy thật. |

### Smoke test trên nhánh Neon cách ly

Chỉ chạy khi được duyệt. Tạo nhánh dùng một lần từ dự án phi production với dữ liệu
tổng hợp; tạo cơ sở dữ liệu trống và tài khoản test riêng có quyền tạo bảng thử nghiệm.
Xác nhận nhánh, endpoint và cơ sở dữ liệu trên Neon trước khi kết nối. Lấy chuỗi kết
nối trực tiếp của nhánh qua nơi lưu bí mật đã được duyệt và đặt `CATALOG_NEON_TEST_URL`
cho riêng tiến trình này. Không dùng cấu hình production hay `DATABASE_URL`.
Từ thư mục gốc của repo, sau khi cài dependency:

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNeonCatalogQuery } from "./experiments/catalog/neon-http.mjs";
import { loadTs } from "./tests/load-ts.mjs";

const url = process.env.CATALOG_NEON_TEST_URL;
assert.ok(url, "Set CATALOG_NEON_TEST_URL to the disposable branch database");
const query = createNeonCatalogQuery(url);
const { createPostgresCatalogStore } = loadTs("src/lib/catalog-postgres.ts");
const store = createPostgresCatalogStore(query);
const revision = "9007199254740993";
const state = {
  index: { version: 1, updatedAt: "2026-01-01T00:00:00Z", mangas: [{
    slug: "synthetic", title: "Chương 'mới' 第二", chapters: [],
  }] },
  retirements: [],
};
await query(readFileSync("experiments/catalog/schema.sql", "utf8"), []);
await query(
  "INSERT INTO manga_catalog_experiment (revision, state) VALUES ($1::bigint, $2::jsonb)",
  [revision, JSON.stringify(state)],
);
assert.deepEqual({ ...await store.read() }, { ...state, revision });
const left = structuredClone(state);
const right = structuredClone(state);
left.index.mangas[0].title += " A";
right.index.mangas[0].title += " B";
const results = await Promise.all([
  store.compareAndSwap(revision, left),
  createPostgresCatalogStore(createNeonCatalogQuery(url)).compareAndSwap(revision, right),
]);
assert.equal(results.filter(Boolean).length, 1);
assert.deepEqual({ ...await store.read() }, {
  ...(results[0] ? left : right), revision: "9007199254740994",
});
console.log("Neon HTTP smoke test passed");
JS
```

Để kiểm thời hạn của client với endpoint thật, chạy lệnh chỉ đọc `SELECT pg_sleep(3)`
qua adapter có timeout 1000 ms rồi xem lỗi và thời gian. Timeout phía client không
chứng minh server đã hủy truy vấn. Để kiểm khôi phục sau một commit đã biết, bọc fetch
cục bộ để đọc hết phản hồi UPDATE thành công rồi ném lỗi trước khi trả cho driver.
Đọc lại bằng client không bọc và đối chiếu revision cùng trạng thái. Việc này chỉ
mô phỏng mất phản hồi tại máy. Xóa nhánh dùng một lần và bỏ URL test sau khi xong.

## Mô hình đã chọn

Giữ nguyên ảnh trên Drive và `pages.json` bất biến. Sau một đợt chuyển đổi được
duyệt riêng trong tương lai, dùng một hàng PostgreSQL có revision bigint và JSONB
(`index`, `retirements`) làm nguồn metadata duy nhất. `CatalogStore.read` trả
revision dạng chuỗi để giữ độ chính xác bigint. Một lệnh có tham số
`UPDATE ... WHERE revision = ... RETURNING` ghi nguyên tử danh mục và nhật ký thu
hồi. Thiếu trạng thái thì từ chối, không lấy Drive làm nguồn dự phòng. Không giữ
giao dịch hay khóa DB trong lúc gọi Drive; chỉ cần driver Neon HTTP hiện có.

Prototype nhận hàm truy vấn được truyền vào thay vì tự lấy bí mật hoặc tạo kết nối.
Không tự chạy lại callback ghi vì `createFolder` và `saveJson` có tác dụng phụ.
CAS với revision cũ trả `CatalogConflict`; API tương lai cần trả 409 và yêu cầu
client tải lại để đối chiếu. Phải đọc lại khi chưa rõ commit đã xảy ra hay chưa,
không giả định rollback. Mất phản hồi không bảo đảm đúng một lần; cần khóa chống
lặp và ID upload theo giai đoạn trước khi chuyển đổi.

Ghi lại mỗi ID bị loại khỏi danh mục, kể cả `pages.json`, trước khi dọn. ID đã thu
hồi không được tái dùng hoặc chuyển sang nơi khác, kể cả sau khi đã dọn. Dọn bị gián
đoạn giữ lại bản ghi chờ. Hàm recovery giả lập xác nhận ứng viên không còn được
tham chiếu trực tiếp, nhờ hàm truyền vào kiểm quyền sở hữu và tổ tiên, rồi ghi nhận
bằng CAS. Nếu ghi nhận lỗi hoặc xung đột, bản ghi vẫn chờ. Giả định thao tác chuyển
vào thùng rác chạy lặp an toàn. Drive thật chưa kết nối với phần này.

Đổi lại, mô hình phải ghi cả hàng JSONB, các lượt ghi dùng chung revision, nhật ký
có thể lớn dần, và việc xác nhận dọn có thể gây thêm xung đột. Phù hợp với danh mục
nhỏ, ít lượt ghi; đo kích thước, độ trễ và dung lượng trước khi tách bảng manga/chapter
và outbox. Prototype chưa cần cron. Công cụ dọn thủ công có giới hạn là một lựa
chọn; chỉ cân nhắc tự động khi đã rà an toàn.

## Đặt chỗ khi tải chương

Prototype nhận một ID thao tác và manifest chứa các ID Drive được cấp trước cho
thư mục, `pages.json` và từng trang. Lưu đặt chỗ trước khi tải tạm. Dùng lại ID với
manifest khác sẽ bị từ chối. Có thể tra lại cùng manifest sau khi không rõ phản
hồi đặt chỗ. Ghi tạm chạy lặp theo ID. Hoàn tất kiểm manifest rồi ghi chương,
danh sách cần thu hồi và biên nhận trong cùng một CAS. Chạy lại thao tác đã commit
trả biên nhận gốc, kể cả khi truyền revision cũ. Các hàng cũ chưa có upload vẫn hợp lệ.

Truyền revision từ snapshot dùng để quyết định chương sẽ thay vào cả `reserve`
và `finalize`. Đặt chỗ kiểm, lưu revision gốc rồi tăng revision. Hoàn tất chấp nhận
revision gốc nếu chỉ đặt chỗ đó đã làm revision tiến lên. Nếu xung đột, đọc snapshot
mới trước khi truyền revision mới hoặc chủ động hủy đặt chỗ. Xung đột không xóa
đặt chỗ và file tạm. Nếu chưa rõ hoàn tất thành công hay chưa, chạy lại cùng ID
để lấy biên nhận. Hủy và hoàn tất dùng chung CAS; không hủy được thao tác đã commit.
Upload bỏ dở phải được hủy tường minh.

Chỉ dọn đặt chỗ đã hủy. Drive giả chặn lượt ghi đến muộn, đối chiếu manifest
với tham chiếu đang dùng, nội dung `pages.json`, quyền sở hữu và các mục con
trước khi xóa. Nếu không đọc được danh sách trang hoặc có mục con không thuộc
thao tác, hoãn dọn. Catalog không cho các lượt ghi khác dùng lại ID đã đặt chỗ,
kể cả sau khi dọn. Adapter đòi hỏi manifest bất biến và quyền sở hữu độc quyền
trong cả khoảng giữa kiểm tra và xóa. Dọn có thể chạy lại sau mất phản hồi hoặc
xung đột khi xác nhận DB. Giữ bản ghi để làm biên nhận và chặn dùng lại ID.
Không có lịch hết hạn hoặc adapter Drive thật.

## Đặt chỗ khi tạo truyện

`createCatalogMangaCreations` dùng chung nhật ký, revision CAS và quy trình dọn
với upload chương. Đặt chỗ slug và ID thư mục cấp trước dưới thư mục gốc đã cấu
hình trước khi ghi tạm. Client lấy ID gốc từ cấu hình tin cậy và kiểm thư mục cha
ở cả bước đặt chỗ, ghi tạm và hoàn tất. Vẫn có thể hủy và dọn đặt chỗ ở gốc cũ.
Khi thử lại, dùng cùng ID thao tác và manifest. Đặt chỗ đang hoạt động chặn các
yêu cầu khác cho cùng slug; hoàn tất kiểm slug lần nữa với danh mục hiện tại.
Truyện và biên nhận commit cùng lúc. Nếu mất phản hồi, chạy lại hoàn tất để lấy
biên nhận, kể cả với revision cũ.

Xung đột không giải phóng thư mục đã đặt chỗ. Đối chiếu snapshot mới rồi thử lại,
hoặc hủy và chạy dọn. Adapter Drive truyền vào phải kiểm quyền sở hữu, quan hệ tổ
tiên và chặn ghi đến muộn trước khi chuyển thư mục vào thùng rác. Test dùng Drive
giả, có ca mục con ngoại lai làm hoãn dọn. ID thư mục vẫn bị chặn tái sử dụng sau
khi dọn. Route production chưa dùng prototype này.

Chạy riêng bằng `node --test tests/catalog-manga-create.test.mjs`. Bộ test mặc
định cũng chạy ca này.

## Điều kiện trước khi dùng production

1. Xác minh adapter và hành vi lỗi trên driver Neon HTTP đã cài trong môi trường cách
   ly được duyệt. Test PostgreSQL dùng một lần kiểm ngữ nghĩa SQL mà không gọi Neon.
2. Với mọi điểm nhập upload/metadata, xác minh bìa, thư mục chương, `pages.json` và
   từng trang đều thuộc đúng thư mục cha quản lý độc quyền; cấm tái dùng hoặc di chuyển
   file đã thu hồi. Nếu không, upload cũ có thể trỏ vào thư mục đã chuyển vào thùng rác.
   Áp dụng đặt chỗ cho các điểm còn lại và đặt quy tắc hết hạn thao tác bỏ dở.
3. Viết worker dọn an toàn (chưa có). Xác minh quyền sở hữu, quan hệ tổ tiên Drive,
   tham chiếu trang, đặt chỗ đang hoạt động và thời gian chờ dành cho người đọc/cache;
   không cho các bất biến đổi giữa lúc kiểm và xóa. Không để xóa cha làm mất file con
   còn dùng; xử lý đúng thứ tự. 403/404 không chứng minh đã xóa. Nếu kết quả chưa rõ,
   giữ chờ đến khi xác minh, thử lại có backoff và giữ bản ghi chặn dùng lại ID.
4. Nối mọi route đọc/ghi, cả upload session và image proxy, vào cùng catalog nguồn.
   Trả 409 khi xung đột, phân biệt lỗi cache/mạng sau commit với lỗi ghi. Đổi cache
   key/tag, chỉ invalidate sau khi xác nhận commit và chờ cache trước khi dọn.
   Không ghi song song Drive `index.json` và DB, không âm thầm quay lại Drive.
   Tắt script migrate-pages và deployment ghi cũ, kể cả preview có quyền truy cập.
5. Lập kế hoạch chuyển đổi được duyệt riêng: dừng mọi bên ghi, sao lưu index cũ,
   xác minh ID, đếm và đối chiếu metadata chuẩn, khởi tạo DB đúng một lần, kiểm chế độ
   chỉ đọc rồi mới cho ghi. Giữ index cũ bất biến để backup, không làm nguồn dự phòng.
   Nếu rollback sau khi đã phát sinh ghi mới, cần đối chiếu tường minh. Prototype
   chưa có import thật, cấu hình môi trường hay deploy.

## Giới hạn bằng chứng

Test client và PostgreSQL dùng một lần chỉ kiểm prototype. Gọi Drive/Neon thật, tích
hợp route HTTP và triển khai production nằm ngoài phạm vi. Không đọc hoặc chuyển
dữ liệu thật trong bộ test này.
