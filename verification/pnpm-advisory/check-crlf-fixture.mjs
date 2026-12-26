// L2 verification of the positive CRLF test fixture. No policy/parser changes.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixtureExpression = "lock.replace(/\\r?\\n/g, '\\r\\n')";
const oldExpression = "lock.replace(/\\n/g, '\\r\\n')";
const normalizeFixture = value => value.replace(/\r?\n/g, '\r\n');

// Independent character scanner: canonicalize only LF and CRLF, reject bare CR.
function oracle(value) {
  let output = '';
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\r') {
      if (value[i+1] !== '\n') return null;
      output += '\r\n';
      i++;
    } else if (value[i] === '\n') {
      output += '\r\n';
    } else {
      output += value[i];
    }
  }
  return output;
}

let valid = 0;
let malformed = 0;
let oldMutationWitnesses = 0;
function enumerate(prefix, remaining) {
  const expected = oracle(prefix);
  const actual = normalizeFixture(prefix);
  if (expected === null) {
    malformed++;
    assert.equal(oracle(actual), null, 'bare CR must not be silently normalized');
  } else {
    valid++;
    assert.equal(actual, expected, 'independent newline projection mismatch');
    assert.equal(normalizeFixture(actual), actual, 'CRLF conversion must be idempotent');
    if (prefix.replace(/\n/g, '\r\n') !== expected) oldMutationWitnesses++;
  }
  if (remaining) {
    for (const character of ['x', '\r', '\n']) enumerate(prefix + character, remaining - 1);
  }
}
enumerate('', 7);
assert.deepEqual([valid, malformed, oldMutationWitnesses], [696, 2584, 441],
  'non-vacuity and historical incorrect-conversion mutation witnesses');

const source = readFileSync(new URL('./check.mjs', import.meta.url), 'utf8');
assert.equal(source.split(fixtureExpression).length, 2, 'expected unique repaired fixture expression');
const oldMutation = source.replace(fixtureExpression, oldExpression);
assert.notEqual(oldMutation, source, 'old fixture mutation must change source');
assert.equal(oldMutation.replace(oldExpression, fixtureExpression), source,
  'mutation changes only the positive control construction');

const manifest = readFileSync(new URL('../../package.json', import.meta.url));
const lock = readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8');
// Build temporary fixtures only. The real verifier continues validating the real lock.
assert.notEqual(oracle(lock), null, 'current checkout has malformed line endings');
const lf = lock.replace(/\r\n/g, '\n');
const crlf = normalizeFixture(lf);
const required = '      pnpm:\n        specifier:';
assert.ok(lf.includes(required), 'negative-control anchor not found');
const bareCr = lf.replace(required, '      pnpm:\r        specifier:');
const doubledCr = lf.replace(required, '      pnpm:\r\r\n        specifier:');
assert.notEqual(bareCr, lf);
assert.notEqual(doubledCr, lf);

const dirname = mkdtempSync(join(tmpdir(), 'pnpm-advisory-crlf-fixture-'));
let actualCases = 0;
try {
  const checkDirectory = join(dirname, 'verification', 'pnpm-advisory');
  mkdirSync(checkDirectory, {recursive: true});
  const checkPath = join(checkDirectory, 'check.mjs');
  writeFileSync(join(dirname, 'package.json'), manifest);
  for (const [name, bytes, originalPass, repairedPass] of [
    ['LF', lf, true, true],
    ['CRLF', crlf, false, true],
    ['bare CR in required line', bareCr, false, false],
    ['doubled CR in required line', doubledCr, false, false],
  ]) {
    writeFileSync(join(dirname, 'pnpm-lock.yaml'), bytes);
    for (const [label, checker, pass] of [
      ['old fixture mutant', oldMutation, originalPass],
      ['repaired fixture', source, repairedPass],
    ]) {
      writeFileSync(checkPath, checker);
      const run = spawnSync(process.execPath, [checkPath], {
        cwd: dirname, encoding: 'utf8', timeout: 15_000, maxBuffer: 128 * 1024,
      });
      assert.ifError(run.error);
      assert.equal(run.signal, null, 'checker terminated unexpectedly');
      assert.equal(run.status, pass ? 0 : 1, name + ' / ' + label + '\n' + run.stderr);
      if (pass) {
        assert.match(run.stdout, /60 finite version cases and 10 rejected lockfile\/manifest negative controls\./,
          'actual policy control receipt missing');
      } else {
        assert.match(run.stderr, /missing locked pnpm package-manager dependency/,
          'expected mandatory fixture rejection not observed');
      }
      actualCases++;
    }
  }
} finally {
  rmSync(dirname, {recursive: true});
}
assert.equal(actualCases, 8);
console.log('CRLF fixture: ' + (valid+malformed) + ' newline states, ' + oldMutationWitnesses +
  ' old-conversion mutation witnesses, ' + actualCases + ' actual checker subprocess controls passed.');
