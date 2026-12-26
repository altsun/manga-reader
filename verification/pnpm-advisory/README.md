# pnpm advisory guard

[GHSA-jg5c-8mvg-5wph](https://github.com/pnpm/pnpm/security/advisories/GHSA-jg5c-8mvg-5wph)
([CVE-2026-145650](https://nvd.nist.gov/vuln/detail/CVE-2026-145650)) is a
path-traversal in pnpm v12 global-virtual-store version slots: a dependency
manifest version can write files outside the store during a fresh or resolving
install when `enable-global-virtual-store=true`. The OSV advisory marks npm
`pnpm` `>= 12.0.0, < 12.10.0` as affected, fixed in `12.10.0`.

The `packageManager` pin moves from pnpm 12.6.0 to 12.30.1, and the generated
toolchain lockfile document moves its pnpm and platform binary entries to the
same release. Application dependency entries are unchanged. `@pnpm/exe` is no
longer a direct `packageManagerDependency`; pnpm 12.30.1 lists the
`@pnpm/exe.<platform>` binaries as optional dependencies directly.

## Offline invariant and controls

Run from the repository root (also part of `pnpm test`):

```sh
node verification/pnpm-advisory/check.mjs
```

The check reads the real manifest and lockfile and verifies that the pinned
pnpm release is stable and outside the advisory range, that
`packageManagerDependencies` pins pnpm to the same specifier and version, and
that every pnpm and `@pnpm/exe.<platform>` package, snapshot and optional edge
in the lockfile uses that same release with no older parallel toolchain.
Sixty finite stable-version cases compare the predicate against an independent
oracle; the fixed boundary 12.10.0 and a valid double-quoted YAML key are
positive controls. Negative controls reject consistent vulnerable versions,
stale specifier and version entries, a stale platform package/snapshot and
optional edge (single- and double-quoted), a missing `packageManager` field
and a non-stable version.

Local result (2026-12-23, Node 24.24.0, pnpm 12.30.1): the check passed 60
finite version cases and 10 rejected lockfile/manifest negative controls. The
pinned OSV scanner (`ghcr.io/google/osv-scanner:v2.8.0`, npm advisory archive
Last-Modified 2026-12-22) returned exit 1 with GHSA-jg5c-8mvg-5wph on the old
12.6.0 lockfile and exit 0 with no matches on the updated lockfile's 495
package identities. `verification/osv-report.py check` passed under Linux with
495 package keys.

Limits: this is a bounded offline manifest/lockfile guard tied to the advisory
range above. It does not run the scanner, execute the exploit, verify tarball
integrity, or prove the absence of other advisories. The advisory workflow is
unchanged.

## CRLF positive-fixture regression

A Windows checkout already containing CRLF line endings failed the existing
positive control because an unconditional LF-to-CRLF conversion inserted a
second carriage return. Normalize only the synthetic positive-control input
using an optional existing CR before LF. The parser, policy logic, manifest,
lockfile, and original positive/negative policy controls are unchanged.

Run the independent fixture verifier (also part of `pnpm test`):

```sh
node verification/pnpm-advisory/check-crlf-fixture.mjs
```

The verifier uses an independently implemented character scanner and exhaustive
strings of length 0–7 over text, CR and LF. It checks canonical conversion,
idempotence, malformed bare-CR preservation, and witnesses that fail with
the original conversion. In disposable local directories, it also invokes
the real policy checker and the fixture-only historical mutant with valid
LF/CRLF inputs and malformed CR inputs in a required field. It requires
positive receipts and specific negative-control failures; temporary fixtures
are removed after execution. These are bounded synthetic tests, not security
scanner or dependency-install results.

Local acceptance (2026-12-24; base `1ada85df0a370170b111e850b6c39beb9efa589a`):
native Windows Node 24.22.1, pnpm 12.30.1, an existing CRLF checkout and a
frozen offline 379-package cache install passed the original 60 policy
cases/10 negative controls and the new 3,280 newline states (696 valid,
2,584 malformed), 441 old-conversion mutation witnesses and eight actual
checker subprocess controls. The complete `pnpm test` command returned 0
with 93 application tests passing and one intentional live-test skip;
`pnpm lint`, `node node_modules/next/dist/bin/next typegen`,
`node node_modules/@typescript/native/bin/tsc --noEmit --incremental false`,
and the four offline Neon HTTP contract cases all passed. POSIX Node 24.24.0
verified the same two policy checkers using an LF copy of the original lock.
Native build, live crawler, actual database integration and a security scan
were not run; the fixtures do not establish a clean security verdict.
ESLint remains 9 and no dependencies or lockfile entries are changed.
