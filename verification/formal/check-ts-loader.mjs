import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readFileSync, unlinkSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, relative, basename } from "node:path";
import { createRequire } from "node:module";
import { loadTs } from "../../tests/load-ts.mjs";

// Exhaustive finite contract over input, dependency presence and JSX factory presence.
// Expected values are specified directly from arithmetic and the JSX runtime contract.
const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const legacy = require("typescript/package.json");
const native = require("@typescript/native/package.json");
assert.equal(legacy.name, "typescript");
assert.equal(native.name, "typescript");
assert.match(legacy.version, /^6\./);
assert.match(native.version, /^7\./);
assert.equal(manifest.devDependencies.typescript, legacy.version);
assert.equal(manifest.devDependencies["@typescript/native"], `npm:typescript@${native.version}`);
assert.equal(manifest.scripts["typecheck:native"], "node node_modules/@typescript/native/bin/tsc --noEmit --incremental false");
console.log(`Compiler roles: legacy ${legacy.version}; native ${native.version}`);
const dir = mkdtempSync(join(root, ".ts-loader-check-"));
try {
  const fixture = join(dir, "fixture.tsx");
  writeFileSync(fixture, `
import { amount } from "fixture-value";
declare const seed: number;
let calls: number = 0;
export function next(): number { return ++calls; }
export const result: number = seed + amount;
export const element = <span>{result}</span>;
`);
  function verify(loader) {
  let accepted = 0;
  let rejected = 0;
  for (const seed of [-1, 0, 1, 2]) {
    for (const amount of [-2, 0, 3]) {
      for (const provideValue of [false, true]) {
        for (const provideJSX of [false, true]) {
          const dependencies = {};
          if (provideValue) dependencies["fixture-value"] = { amount };
          if (provideJSX) dependencies["react/jsx-runtime"] = {
            jsx: (tag, props) => ({ tag, children: props.children }),
          };
          const load = () => loader(relative(root, fixture), dependencies, { seed });
          if (!provideValue || !provideJSX) {
            const missing = !provideJSX ? "react/jsx-runtime" : "fixture-value";
            // If both are absent either missing module is a valid first refusal.
            assert.throws(load, (error) => error.code === "ERR_ASSERTION" &&
              (error.message === `Unexpected import: ${missing}` ||
                (!provideValue && !provideJSX && error.message === "Unexpected import: fixture-value")));
            rejected++;
            continue;
          }
          const first = load();
          assert.equal(first.result, seed + amount);
          assert.equal(first.element.tag, "span");
          assert.equal(first.element.children, seed + amount);
          assert.equal(first.next(), 1);
          assert.equal(first.next(), 2);
          assert.equal(load().next(), 1, "each load needs an isolated module instance");
          accepted++;
        }
      }
    }
  }
  assert.equal(accepted, 12);
  assert.equal(rejected, 36);
  }
  verify(loadTs);
  console.log("TypeScript loader: 48 bounded cases, 12 accepted / 36 intended missing-dependency refusals");
  const source = readFileSync(join(root, "tests/load-ts.mjs"), "utf8");
  const mutations = [
    ["missing-import guard removed", "assert.ok(name in dependencies, `Unexpected import: ${name}`);", "void name;",
      (error) => error.code === "ERR_ASSERTION" && /validation function|Missing expected exception/.test(error.message)],
    ["dependency result corrupted", "return dependencies[name];", 'return name === "fixture-value" && name in dependencies ? { amount: 999 } : dependencies[name];',
      (error) => error.code === "ERR_ASSERTION" && error.operator === "strictEqual" && typeof error.actual === "number"],
  ];
  for (const [label, before, after, isIntendedRejection] of mutations) {
    assert.equal(source.split(before).length, 2, `stale mutation: ${label}`);
    const mutantPath = join(root, "tests", `${basename(dir)}-${mutations.findIndex((entry) => entry[0] === label)}.mjs`);
    writeFileSync(mutantPath, source.replace(before, after), { flag: "wx" });
    try {
      const mutant = await import(pathToFileURL(mutantPath).href);
      assert.throws(() => verify(mutant.loadTs), isIntendedRejection, label);
    } finally {
      unlinkSync(mutantPath);
    }
  }
  console.log("2/2 targeted loader mutations rejected");
} finally {
  rmSync(dir, { recursive: true });
}
