import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function checkVersions(pins, resolved) {
  const [react, dom] = pins;
  return typeof react === 'string' && stable.test(react) &&
    [dom, ...resolved].every((version) => version === react);
}

const stableVersions = new Set(['18.3.1', '19.2.8', '19.3.1']);
const domain = [...stableVersions, '^19.3.1', '019.3.1', '19.3.1-rc.0', undefined];
function verify(check) {
  let cases = 0;
  for (const pinReact of domain)
    for (const pinDom of domain)
      for (const loadedReact of domain)
        for (const loadedDom of domain) {
          const values = [pinReact, pinDom, loadedReact, loadedDom];
          const expected = new Set(values).size === 1 && stableVersions.has(pinReact);
          assert.equal(check(values.slice(0, 2), values.slice(2)), expected);
          cases++;
        }
  return cases;
}
const cases = verify(checkVersions);
assert.throws(
  () => verify((pins, resolved) =>
    [...pins, ...resolved].every(v => typeof v === 'string' && v.startsWith('19.'))),
  assert.AssertionError,
);

const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const require = createRequire(import.meta.url);
const react = require('react');
const dom = require('react-dom');
const requireFromDom = createRequire(require.resolve('react-dom'));
assert.ok(
  checkVersions(
    [manifest.dependencies.react, manifest.dependencies['react-dom']],
    [react.version, dom.version],
  ),
  'React and React DOM must match their exact stable package pins after a frozen install',
);
assert.equal(requireFromDom.resolve('react'), require.resolve('react'));
const { renderToString } = require('react-dom/server');
assert.equal(renderToString(react.createElement('p', null, 'React runtime ready')),
  '<p>React runtime ready</p>');
console.log(`React parity: ${cases} finite cases, 1 rejected negative control, real SSR smoke passed.`);
