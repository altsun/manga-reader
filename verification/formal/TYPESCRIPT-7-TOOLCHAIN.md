# TypeScript 7.1 dual-toolchain verification

Risk L2 (tooling/test gate compatibility); no app runtime or production change.
PR #59 source `96817071209ee5a6eb18313b10f0a7cf12b58fa5`, base
`736b3a34155e3353857c3a8406149a8fa7c6e47a`. TypeScript 7's native
API is not exposed at the legacy root entry. The baseline Windows
`node --test tests/languages.test.mjs` failed before running tests with
`Cannot read properties of undefined (reading 'CommonJS')`. Using the
new synchronous API alone fixed the test suite but ESLint 9 / typescript-eslint
8.70.1 still failed with an explicit TS7 incompatibility exception.

Use the existing TypeScript 6.0.3 compiler for Next.js and ESLint peers, and
the existing TS7.1.2 package under a distinct alias for the VM test loader
and the explicit native type-check. See [Microsoft's side-by-side guidance](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60)
and [7.1 API release](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/).
Existing lint, build, unit, Neon and PostgreSQL CI steps remain intact.
The native check runs after build generates Next.js route types;
`pnpm exec next typegen` is an equivalent preparation for a local
standalone check. The lock still contains and exposes both TS versions.

## Bounded verification and oracle

`node verification/formal/check-ts-loader.mjs` checks the installed
compiler roles and enumerates all 4 × 3 × 2 × 2 = 48 synthetic states:
seed, dependency value, value presence and JSX runtime presence. The
independent oracle is the integer sum and JSX contract (span and its
child), with zero implicit success when either required binding is
absent. Two missing bindings permit either first refusal. Valid loads
must start with fresh module-local state and advance 1, 2; a subsequent
load starts at 1. All 12 valid combinations and 36 intended refusals
are reachable. Two targeted source mutations remove the explicit
dependency guard and corrupt the supplied value; both must be rejected
for the stated reason. Temporary fixtures and mutant modules are
removed in finally blocks. This is a bounded model/conformance check of
loader behavior, not a proof of the TypeScript compiler or arbitrary JS.

## Reproduction

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm verify:formal
pnpm test:catalog:neon-http
pnpm lint
pnpm build
pnpm typecheck:native
node verification/dependabot/check.mjs
python3 verification/osv-report.py check pnpm-lock.yaml
```

Windows Node 24.22.1 / pnpm 12.30.1: baseline failure reproduced,
both installed compiler versions verified, 48 loader cases and 2/2
mutants passed, existing unit suite 93 pass / 1 pre-existing live
crawler skip, formal suite PASS, Neon mock contract 4/4, lint PASS,
Next.js build PASS, native type-check after build PASS. Dependabot
policy: 42 states, 5 policy and 7 config controls. WSL Ubuntu 22.04
with Python 3.12.16: OSV policy 6,912 routing states, 120 accepted,
7 rejected workflow mutations; 192 receipt states, 3 JSON controls,
6 lock refusals, 678 archive cases, 517 package keys. WSL Python 3.10
cannot parse the existing timestamp format; native Windows lacks the
workflow Bash oracle, so neither is a substitute for that WSL 3.12
receipt. The OSV policy is synthetic, not a live scan. Actual Linux
hosted CI and PostgreSQL integration remain to be observed on the
final revision. No production secrets or deployment, no live crawler
or external API test, no bypass of lint/type-check.
