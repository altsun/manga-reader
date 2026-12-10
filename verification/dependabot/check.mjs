import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const manifest = JSON.parse(read('package.json'));
const dependency = "@types/node";
const expected = "version: 2\nupdates:\n  - package-ecosystem: \"npm\"\n    directory: \"/\"\n    schedule:\n      interval: \"cron\"\n      cronjob: \"0 1 * * *\"\n    ignore:\n      - dependency-name: \"@types/node\"\n        update-types: [\"version-update:semver-major\"]";

// This intentionally accepts only the reviewed YAML shape (apart from blank
// lines, full-line comments and CRLF). No extra keys, wildcard or range filters.
// A future policy change must update the model and review both together.
function validateConfig(text) {
  const normalized = text.replace(/\r\n/g, '\n').split('\n')
    .filter(line => line.trim() && !/^ *#/.test(line)).join('\n');
  assert.equal(normalized, expected, 'Dependabot policy drift: review config and verifier together');
  const line = normalized.split('\n').find(value => value.startsWith('        update-types: '));
  return JSON.parse(line.slice('        update-types: '.length));
}
const config = read('.github/dependabot.yml');
const ignored = validateConfig(config);
function stable(value) {
  assert.match(value, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  const parts = value.split('.').map(Number);
  assert.ok(parts.every(Number.isSafeInteger));
  return parts;
}
const pin = manifest.devDependencies[dependency];
const [major, minor, patch] = stable(pin);
const workflow = read('.github/workflows/catalog-experiment.yml');
const runtime = /^ +node-version: (\d+)$/m.exec(workflow);
assert.ok(runtime, 'review Node runtime and policy together');
assert.equal(major, Number(runtime[1]), 'Node types pin must match the CI runtime major');

// Stable upward releases partition into exactly patch, minor and major by
// their first differing component. The oracle below uses the compatibility
// boundary directly, not the ignore flags or classification function.
function updateType(from, to) {
  const index = from.findIndex((part, i) => part !== to[i]);
  assert.ok(index >= 0 && to[index] > from[index], 'expected a newer stable release');
  return 'version-update:semver-' + ['major', 'minor', 'patch'][index];
}
const candidates = [
  [major, minor, patch + 1], [major, minor, patch + 9],
  [major, minor + 1, 0], [major, minor + 4, 7],
  [major + 1, 0, 0], [major + 2, 6, 11], [major + 3, 6, 11],
];
const scopes = [['npm', dependency], ['npm', 'next'], ['npm', '@types/react']];
const states = scopes.flatMap(([ecosystem, name]) => [false, true].flatMap(security =>
  candidates.map(to => ({ecosystem, name, security, to}))));
const targeted = s => s.ecosystem === 'npm' && s.name === dependency;
const excluded = s => ignored.includes(updateType([major, minor, patch], s.to));
const eligible = s => s.security || !targeted(s) || !excluded(s);
const oracle = s => s.security || s.ecosystem !== 'npm' || s.name !== dependency || (s.to[0] === Number(runtime[1]));
function verify(candidate) {
  for (const s of states) assert.equal(candidate(s), oracle(s), JSON.stringify(s));
}
verify(eligible);

// Historical regression is independent of the live pin. Future aligned Node
// upgrades cannot turn this old event into a non-upward live candidate.
assert.equal(updateType(stable('24.19.4'), stable('26.6.11')), 'version-update:semver-major');
assert.ok(ignored.includes(updateType(stable('24.19.4'), stable('26.6.11'))));
for (const mutant of [
  () => true, // drops compatibility restriction
  s => !targeted(s) || !excluded(s), // incorrectly blocks security updates
  s => s.security || !excluded(s), // leaks policy to unrelated dependencies/ecosystems
  s => s.security || !targeted(s), // blocks compatible updates too
  s => s.security || !targeted(s) || s.to[0] === major && s.to[1] === minor, // also blocks minor
]) assert.throws(() => verify(mutant), assert.AssertionError);

// Mutate the real configuration, not just a parallel fixture/model.
const mutations = [
  config.replace(/    ignore:\r?\n(?:      [^\n]*\r?\n|        [^\n]*\r?\n)*/, ''),
  config.replace('dependency-name: "' + dependency + '"', 'dependency-name: "*"'),
  config.replace('update-types: ', 'versions: '),
  config.replace('"version-update:semver-major"', '"version-update:semver-patch"'),
  config.replace('cronjob: "0 1 * * *"', 'cronjob: "0 2 * * *"'),
  config.replace('    ignore:', '    open-pull-requests-limit: 0\n    ignore:'),
  config.replace('update-types: ', 'versions: [\"\u003e=25.0.0\"]\n        update-types: '),
];
for (const mutated of mutations) {
  assert.notEqual(mutated, config, 'negative control did not change config');
  assert.throws(() => validateConfig(mutated), assert.AssertionError);
}
console.log(`Dependabot: ${states.length} finite states; 5 policy and ${mutations.length} configuration negative controls rejected.`);
