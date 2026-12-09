# React runtime parity / Đồng bộ phiên bản React

Run with the project's pinned pnpm:

```sh
pnpm install --frozen-lockfile
node verification/react-runtime/check.mjs
```

**Property.** Both manifest pins and the two loaded React versions must be the
same exact stable version. The installed renderer must resolve the same React
module as the app. The checker compares its predicate against a set-based
oracle over 2,401 tuples, rejects a same-major-only mutant, checks the actual
installed versions after a frozen install, and renders one element server-side.
This is a bounded check plus an SSR smoke test, not a proof of all Next.js routes,
browser hydration, or compatibility with arbitrary future versions.

**Thuộc tính.** Hai phiên bản ghim trong manifest và hai phiên bản nạp lúc chạy
phải trùng khớp chính xác, không dùng khoảng phiên bản. React DOM phải nạp cùng
mô-đun React với ứng dụng. Bộ kiểm chứng duyệt 2.401 tổ hợp, phát hiện đối chứng
sai chỉ kiểm tra major, rồi thử render một phần tử với thư viện đã cài. Phạm vi
không bao gồm mọi route Next.js, hydration hay các phiên bản tương lai.

Local result: Node 24.22.3 and pnpm 12.6.0, React/React DOM 19.3.1.
The bounded checker, real SSR smoke, lint and production build passed.
The existing suite passed 78 tests; its live provider test was skipped.
