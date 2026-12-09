# Node runtime and type alignment / Đồng bộ Node và kiểu dữ liệu

```sh
pnpm install --frozen-lockfile
node verification/node-types/check.mjs
```

**Property.** The stable `@types/node` pin and installed version match exactly,
and their major must equal the Node major actually running the repository's
test suite (currently 24). The predicate is compared with a table-tagged oracle
over all 729 representative triples. A mutant allowing a different runtime
major is rejected. A frozen install connects the checked dependency to the lock
file. This does not prove all APIs exist in every Node patch or assert what
runtime an external deployment uses; no deployment settings are changed.

**Thuộc tính.** Phiên bản ghim và phiên bản cài của `@types/node` phải trùng
khớp; major phải bằng major Node chạy bộ test (hiện là 24). Bộ kiểm chứng
duyệt đủ 729 tổ hợp đại diện và loại đối chứng sai cho phép khác major.
Không suy ra API của từng bản vá Node hoặc runtime trên dịch vụ triển khai.

Local result: Node 24.22.3 with `@types/node@24.19.4`; all 729 cases,
one negative control, and frozen-install version parity passed.
