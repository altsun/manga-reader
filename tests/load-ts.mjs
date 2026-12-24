import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { API, ModuleKind, ScriptTarget, JsxEmit } from "@typescript/native/sync";

// Run isolated TypeScript modules with explicit dependencies, without Drive credentials.
export function loadTs(file, dependencies = {}, globals = {}) {
  const exports = {};
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const api = new API();
  let code;
  try {
    code = api.transpileModule(source, {
      compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2020, jsx: JsxEmit.ReactJSX },
      fileName: file,
    }).outputText;
  } finally {
    api[Symbol.dispose]();
  }
  vm.runInNewContext(code, { exports, URL, URLSearchParams, Request, Response, console, ...globals, require: (name) => {
    assert.ok(name in dependencies, `Unexpected import: ${name}`);
    return dependencies[name];
  } });
  return exports;
}
