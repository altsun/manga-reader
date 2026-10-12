// Chuyển danh sách trang của từng chương từ index.json ra pages.json trong thư mục chương.
// Chạy 1 lần:  node --env-file=.env.local scripts/migrate-pages.mjs [--apply]
// Không có --apply thì chỉ in ra sẽ làm gì. Chạy lại an toàn: chương đã có pagesFileId được bỏ qua.

const env = process.env;
const apply = process.argv.includes("--apply");
const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";

const { access_token: token } = await (
  await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  })
).json();

async function drive(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${res.status} ${await res.text()}`);
  return res;
}

async function createJson(data, name, parentId) {
  const boundary = `b${crypto.randomUUID()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name, parents: [parentId], mimeType: "application/json" }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data, null, 2)}\r\n--${boundary}--`;
  const res = await drive(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()).id;
}

async function findFiles(name, parentId) {
  const q = `name = '${name}' and '${parentId}' in parents and trashed = false`;
  return (await (await drive(`${DRIVE}/files?${new URLSearchParams({ q, fields: "files(id)" })}`)).json()).files;
}

const indexFiles = await findFiles("index.json", env.DRIVE_ROOT_FOLDER_ID);
if (indexFiles.length !== 1) throw new Error(`Tìm thấy ${indexFiles.length} file index.json, cần đúng 1`);
const indexId = indexFiles[0].id;
const readIndex = async () => (await drive(`${DRIVE}/files/${indexId}?alt=media`)).json();
const index = await readIndex();

const todo = index.mangas.flatMap((manga) => manga.chapters.filter((c) => !c.pagesFileId).map((c) => ({ manga, c })));
console.log(`${todo.length} chương cần chuyển`);
if (!apply) {
  console.log("Chạy lại với --apply để thực hiện.");
  process.exit(0);
}

let done = 0;
let next = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < todo.length) {
      const { manga, c } = todo[next++];
      // Dùng lại pages.json của lần chạy trước (nếu có) thay vì tạo bản trùng.
      const existing = await findFiles("pages.json", c.folderId);
      c.pagesFileId = existing[0]?.id ?? (await createJson(c.pages, "pages.json", c.folderId));
      if (++done % 50 === 0) console.log(`  ${done}/${todo.length} (${manga.slug})`);
    }
  }),
);

// Đọc lại index ngay trước khi ghi để không đè mất chương được thêm trong lúc script chạy.
const migrated = new Map(todo.map(({ c }) => [c.folderId, c.pagesFileId]));
const fresh = await readIndex();
for (const c of fresh.mangas.flatMap((m) => m.chapters)) {
  if (c.pagesFileId || !migrated.has(c.folderId)) continue;
  c.pagesFileId = migrated.get(c.folderId);
  c.pageCount = c.pages.length;
  delete c.pages;
}
fresh.updatedAt = new Date().toISOString();
await drive(`${UPLOAD}/files/${indexId}?uploadType=media`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(fresh, null, 2),
});
const left = fresh.mangas.flatMap((m) => m.chapters).filter((c) => !c.pagesFileId).length;
console.log(`Xong: ${done} chương, index.json còn ${JSON.stringify(fresh, null, 2).length} byte, ${left} chương chưa chuyển.`);
