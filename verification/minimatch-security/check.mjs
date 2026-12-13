import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const lock = read('pnpm-lock.yaml');
const workspace = read('pnpm-workspace.yaml');
const lowestPatched = 10;

function safeRelease(version) {
  const match = /^11\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?![\s\S])/.exec(version);
  if (!match) return false;
  const [, minor, patch] = match;
  return BigInt(minor) > 0n || BigInt(patch) >= BigInt(lowestPatched);
}

function verifyLock(lockfile, policy) {
  lockfile = lockfile.replace(/\r\n/g, '\n');
  policy = policy.replace(/\r\n/g, '\n');
  const selector = /^  minimatch@10: (\S+)$/gm;
  const desired = [...policy.matchAll(selector)].map(match => match[1]);
  assert.equal(desired.length, 1, 'expected exactly one existing minimatch@10 override');
  assert.ok(safeRelease(desired[0]), 'override must use a patched stable 11.x release');

  const override = [...lockfile.matchAll(selector)].map(match => match[1]);
  assert.deepEqual(override, desired, 'lockfile override must match workspace policy');

  // pnpm 12 writes its toolchain lock as another YAML document; check all
  // minimatch declarations and edges across both documents. This deliberately
  // targets pnpm's generated scalar version and package key format.
  const locked = [...lockfile.matchAll(/^  ['"]?minimatch@([^:'"\s(]+)(?:\([^\n]*\))?['"]?:$/gm)]
    .map(match => match[1]);
  const edges = [...lockfile.matchAll(/^      minimatch: ['"]?([^'"\s]+)['"]?$/gm)]
    .map(match => match[1]);
  assert.equal(locked.filter(version => version === '3.1.5').length, 2, 'preserve the independent 3.x package and snapshot');
  assert.ok(edges.includes('3.1.5'), 'preserve the independent 3.x dependency edges');
  assert.deepEqual(locked.filter(version => version !== '3.1.5'), [desired[0], desired[0]],
    'package and snapshot must both use the patched release, without an older parallel branch');
  const targeted = edges.filter(version => version !== '3.1.5');
  assert.ok(targeted.length > 0, 'expected a transitive consumer of the patched release');
  assert.ok(targeted.every(version => version === desired[0]), 'a dependency edge is still on another release');
  return desired[0];
}

const verified = verifyLock(lock, workspace);
const unsafeVersions = new Set(['11.0.0', '11.0.1', '11.0.2', '11.0.3', '11.0.4',
  '11.0.5', '11.0.6', '11.0.7', '11.0.8', '11.0.9']);
const samples = [3, 9, 10, 11, 12].flatMap(major => [0, 1, 10].flatMap(minor =>
  Array.from({ length: 26 }, (_, patch) => [major, minor, patch].join('.'))));
for (const version of samples) {
  // Independent finite oracle: allowed major and excluded advisory intervals,
  // not the version comparator used by the policy.
  assert.equal(safeRelease(version), version.startsWith('11.') && !unsafeVersions.has(version), version);
}
for (const invalid of ['11.0.13-beta.1', 'v11.0.13', '11.0.013', '11.0', '11.0.13 ', '11.0.13\n']) {
  assert.equal(safeRelease(invalid), false, invalid);
}

const controls = [
  [lock, workspace.replace('minimatch@10: ' + verified, 'minimatch@10: 11.0.1')],
  [lock.replace('minimatch@10: ' + verified, 'minimatch@10: 11.0.1'), workspace],
  [lock.replace('      minimatch: ' + verified, '      minimatch: 11.0.1'), workspace],
  [lock.replace('  minimatch@' + verified + ':', '  minimatch@11.0.1:'), workspace],
  [lock.replace('  minimatch@3.1.5:', '  minimatch@' + verified + ':'), workspace],
  [lock.replaceAll(verified, '11.0.9'), workspace.replace(verified, '11.0.9')],
  [lock.replaceAll(verified, '11.1.0-rc.1'), workspace.replace(verified, '11.1.0-rc.1')],
];
for (const [index, [mutatedLock, mutatedWorkspace]] of controls.entries()) {
  assert.ok(mutatedLock !== lock || mutatedWorkspace !== workspace, 'mutation made no change');
  assert.throws(() => verifyLock(mutatedLock, mutatedWorkspace), assert.AssertionError, 'negative control ' + (index + 1));
}
assert.equal(verifyLock(lock.replace(/\n/g, '\r\n'),
  workspace.replace(/\n/g, '\r\n')), verified);
console.log('Minimatch ' + verified + ': ' + samples.length + ' finite version cases and ' +
  controls.length + ' rejected lockfile/policy negative controls.');
