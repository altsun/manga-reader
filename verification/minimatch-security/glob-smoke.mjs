import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const requireFrom = (resolver, name) => createRequire(resolver.resolve(name));
const fromNextConfig = requireFrom(require, 'eslint-config-next');
const fromTypeScriptEslint = requireFrom(fromNextConfig, 'typescript-eslint');
const fromParser = requireFrom(fromTypeScriptEslint, '@typescript-eslint/parser');
const fromEstree = requireFrom(fromParser, '@typescript-eslint/typescript-estree');
const entry = fromEstree.resolve('minimatch');
const { minimatch } = fromEstree('minimatch');

let version;
for (let dir = dirname(entry); dir !== dirname(dir); dir = dirname(dir)) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') continue;
    throw error;
  }
  if (manifest.name === 'minimatch') {
    version = manifest.version;
    break;
  }
}
const workspace = readFileSync(new URL('../../pnpm-workspace.yaml', import.meta.url), 'utf8');
const expected = /^  minimatch@10: (\S+)\r?$/m.exec(workspace)?.[1];
assert.ok(expected, 'missing minimatch@10 override');
assert.equal(version, expected, 'installed transitive minimatch differs from workspace override');
assert.equal(minimatch('src/app/page.tsx', 'src/**/*.{ts,tsx}'), true);
assert.equal(minimatch('src/app/style.css', 'src/**/*.{ts,tsx}'), false);
assert.equal(minimatch('scripts/check.ts', 'src/**/*.{ts,tsx}'), false);
console.log('Benign glob regression passed through eslint-config-next with minimatch ' + version + '.');
