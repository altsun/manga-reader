import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

function major(version) {
  if (typeof version !== 'string') return null;
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(version);
  return match && match[0] === version ? match[1] : null;
}

function compatible(runtime, pin, installed) {
  const target = major(runtime);
  return target !== null && major(pin) === target && installed === pin;
}

const sample = [
  ['20.0.0', '20'],
  ['22.0.0', '22'],
  ['24.0.0', '24'],
  ['24.9.3', '24'],
  ['26.0.0', '26'],
  ['^24.0.0', null],
  ['24.0.0-rc.0', null],
  ['24.0.0\n', null],
  [undefined, null],
];

function verify(candidate) {
  let total = 0;
  for (const [runtime, runtimeId] of sample)
    for (const [pin, pinId] of sample)
      for (const [installed] of sample) {
        const expected = Boolean(runtimeId && runtimeId === pinId && pin === installed);
        assert.equal(candidate(runtime, pin, installed), expected);
        total++;
      }
  return total;
}

const cases = verify(compatible);
assert.throws(() => verify((runtime, pin, installed) =>
  major(runtime) !== null && major(pin) !== null && pin === installed), assert.AssertionError);

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const pin = manifest.devDependencies['@types/node'];
const installed = createRequire(import.meta.url)('@types/node/package.json').version;
assert.ok(compatible(process.versions.node, pin, installed),
  `Node type pin or installation mismatches runtime: Node ${process.versions.node}, ` +
  `manifest ${pin}, installed ${installed}`);
console.log(`Node types: ${cases} finite cases, 1 rejected negative control; Node ` +
  `${process.versions.node} matches @types/node@${installed} by major.`);
