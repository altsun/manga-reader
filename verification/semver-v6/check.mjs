// L2 bounded lockfile delta and dependency-graph witness; not a runtime or exploit test.
// Run from the repo root with the base commit present: node verification/semver-v6/check.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = "eb98cd1a7c315c8c759e8823b1e8fc3e3702cb4f";
const oldHash = "BR7VvDCVHO+q2xBEWskxS6DJE1qRnb7DxzUrogb71CWoSficBxYsiAGd+Kl0mmq/MprG9yArRkyrQxTO6XjMzA==";
const newHash = "GYrCADwpu6yV5OAvchkQ27Z5wwMxWAEMg5NNWjyHh/5DboFFqbdbvYNIvZouQpxXyeMPoTOh0vdPYKlf0ZswdQ==";
const oldLock = execFileSync("git", ["show", base + ":pnpm-lock.yaml"], {encoding:"utf8"});
const lock = readFileSync("pnpm-lock.yaml", "utf8");
const originalManifest = execFileSync("git", ["show", base + ":package.json"], {encoding:"utf8"});
const manifest = readFileSync("package.json", "utf8");
const consumerOracle = [
  "@babel/core", "@babel/helper-compilation-targets", "eslint-plugin-import",
  "eslint-plugin-react", "node-exports-info",
];

function consumerSet(raw, version) {
  const divider = raw.split("\nsnapshots:\n");
  assert.equal(divider.length, 3);
  const found = [];
  let consumer = "";
  for (const line of divider.at(-1).split("\n")) {
    const key = /^  '?((?:@[^/@\s]+\/)?[^@'\s:]+)@/.exec(line);
    if (key) consumer = key[1];
    if (line === "      semver: " + version) found.push(consumer);
  }
  return found.sort();
}

function verify(candidate, candidateManifest) {
  assert.equal(candidateManifest, originalManifest);
  const neon = JSON.parse(candidateManifest).dependencies;
  assert.equal(neon["@neon/config"], "^1.14.22");
  assert.equal(neon["@neon/env"], "^2.1.24");
  assert.equal(candidate.split("semver@6.3.2:").length - 1, 2);
  assert.equal(candidate.split(newHash).length - 1, 1);
  assert.deepEqual(consumerSet(oldLock, "6.3.1"), consumerOracle);
  assert.deepEqual(consumerSet(candidate, "6.3.2"), consumerOracle);
  assert.deepEqual(consumerSet(candidate, "6.3.1"), []);
  assert.equal(candidate.replaceAll(/(?<=semver@|semver: )6\.3\.2/g, "6.3.1")
    .replace(newHash, oldHash), oldLock);
}
verify(lock, manifest);
assert.throws(() => verify(lock.replace("semver: 6.3.2", "semver: 6.3.1"), manifest));
assert.throws(() => verify(lock.replace(newHash, oldHash), manifest));
assert.throws(() => verify(lock.replace("semver@7.8.6:", "semver@7.8.7:"), manifest));
assert.throws(() => verify(lock, manifest.replace("^2.1.24", "^2.1.23")));
console.log("PASS: exact permitted lock delta, five consumers, two Neon pins, four negative controls");
