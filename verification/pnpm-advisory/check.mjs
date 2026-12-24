// L2 offline advisory guard; not a scanner, exploit test, or proof of absence.
// Run from the repository root: node verification/pnpm-advisory/check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const manifest = read('package.json');
const lock = read('pnpm-lock.yaml');

// GHSA-jg5c-8mvg-5wph (CVE-2026-145650), npm/pnpm, SEMVER:
// introduced 12.0.0, fixed 12.10.0.
const introduced = [12n, 0n, 0n];
const fixed = [12n, 10n, 0n];
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parts(version) {
  const match = stable.exec(version);
  assert.ok(match, 'expected a stable three-part pnpm version: ' + version);
  return match.slice(1).map(BigInt);
}

function compare(left, right) {
  for (let index = 0; index < 3; index++) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

function affected(version) {
  const current = parts(version);
  return compare(current, introduced) >= 0 && compare(current, fixed) < 0;
}

function verifyLock(manifestText, lockText) {
  const parsed = JSON.parse(manifestText);
  const declared = /^pnpm@([^\s]+)$/.exec(parsed.packageManager ?? '');
  assert.ok(declared, 'package.json must declare pnpm in packageManager');
  const version = declared[1];
  assert.ok(stable.test(version), 'packageManager must pin a stable pnpm version');
  assert.equal(affected(version), false,
    'pnpm ' + version + ' is affected by GHSA-jg5c-8mvg-5wph');

  const normalized = lockText.replace(/\r\n/g, '\n');
  const tool = normalized.split(/^---[ \t]*$/m)
    .find(doc => /^    packageManagerDependencies:[ \t]*$/m.test(doc));
  assert.ok(tool, 'missing lockfile packageManagerDependencies document');

  const entry = /^      pnpm:\n        specifier: (\S+)\n        version: (\S+)$/m.exec(tool);
  assert.ok(entry, 'missing locked pnpm package-manager dependency');
  assert.equal(entry[1], version, 'lockfile specifier must match packageManager');
  assert.equal(entry[2], version, 'lockfile version must match packageManager');

  const packages = [...tool.matchAll(/^  ['"]?(pnpm|@pnpm\/exe(?:\.[a-z0-9-]+)?)@([^'":\s]+)['"]?:$/gm)];
  assert.ok(packages.some(match => match[1] === 'pnpm'), 'missing locked pnpm package');
  assert.ok(packages.some(match => match[1].startsWith('@pnpm/exe.')),
    'missing locked @pnpm/exe platform packages');
  assert.ok(packages.length >= 4, 'expected pnpm and platform package and snapshot entries');
  for (const [, name, locked] of packages) {
    assert.equal(locked, version, name + ' package or snapshot must match packageManager');
  }

  const edges = [...tool.matchAll(/^      ['"]?(@pnpm\/exe(?:\.[a-z0-9-]+)?)['"]?: (\S+)$/gm)];
  assert.ok(edges.length > 0, 'missing @pnpm/exe optional dependency edges');
  for (const [, name, locked] of edges) {
    assert.equal(locked, version, name + ' optional dependency edge must match packageManager');
  }

  const outside = [...normalized.matchAll(
    /^  ['"]?(pnpm|@pnpm\/exe(?:\.[a-z0-9-]+)?)@([^'":\s]+)['"]?:$/gm)];
  assert.equal(outside.length, packages.length,
    'pnpm toolchain packages must stay in the packageManagerDependencies document');
  return version;
}

const manifestWith = version => JSON.stringify({
  ...JSON.parse(manifest),
  packageManager: 'pnpm@' + version,
});

const verified = verifyLock(manifest, lock);

// Independent finite oracle for stable versions in the sampled majors:
// the advisory covers exactly the 12.x line below minor 10.
let cases = 0;
for (const major of [11, 12, 13]) {
  for (const minor of [0, 1, 9, 10, 11]) {
    for (const patch of [0, 1, 9, 10]) {
      const version = [major, minor, patch].join('.');
      assert.equal(affected(version), major === 12 && minor < 10, version);
      cases++;
    }
  }
}
assert.equal(verifyLock(manifest, lock.replace(/\r?\n/g, '\r\n')), verified,
  'CRLF lockfile must verify');

// Positive boundary control: the first fixed release is admitted.
assert.equal(verifyLock(manifestWith('12.10.0'), lock.replaceAll(verified, '12.10.0')), '12.10.0');
// Double-quoted YAML keys are valid and must still be inspected.
assert.equal(verifyLock(manifest,
  lock.replace('  pnpm@' + verified + ':', '  "pnpm@' + verified + '":')), verified);

const controls = [
  [manifestWith('12.6.0'), lock.replaceAll(verified, '12.6.0'), /affected/],
  [manifestWith('12.9.9'), lock.replaceAll(verified, '12.9.9'), /affected/],
  [manifest, lock.replace('        specifier: ' + verified, '        specifier: 12.6.0'), /specifier/],
  [manifest, lock.replace('        version: ' + verified, '        version: 12.6.0'), /version must match/],
  [manifest, lock.replace('@pnpm/exe.win32-x64@' + verified, '@pnpm/exe.win32-x64@12.6.0'),
    /package or snapshot/],
  [manifest, lock.replace("'@pnpm/exe.win32-x64': " + verified, "'@pnpm/exe.win32-x64': 12.6.0"),
    /optional dependency edge/],
  [manifest, lock.replace('  pnpm@' + verified + ':', '  "pnpm@12.6.0":'),
    /package or snapshot/],
  [manifest, lock.replace("      '@pnpm/exe.win32-x64': " + verified,
    '      "@pnpm/exe.win32-x64": 12.6.0'), /optional dependency edge/],
  [JSON.stringify({ ...JSON.parse(manifest), packageManager: undefined }), lock, /must declare pnpm/],
  [manifestWith('12.30'), lock, /stable pnpm version/],
];
for (const [index, [mutatedManifest, mutatedLock, expected]] of controls.entries()) {
  assert.ok(mutatedManifest !== manifest || mutatedLock !== lock,
    'negative control ' + (index + 1) + ' made no change');
  assert.throws(() => verifyLock(mutatedManifest, mutatedLock), expected,
    'negative control ' + (index + 1));
}

console.log('pnpm ' + verified + ': ' + cases + ' finite version cases and ' +
  controls.length + ' rejected lockfile/manifest negative controls.');
