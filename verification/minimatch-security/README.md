# Minimatch dependency verification

Dependabot alert #10 ([GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw))
applies to development dependency minimatch 11.0.1, resolved through
eslint-config-next and @typescript-eslint/typescript-estree. The fix reuses the
existing targeted minimatch@10 override and keeps unrelated 3.1.5 resolutions
unchanged. 11.0.12 also clears the patched-version floors for
[GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) (11.0.8)
and [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w)
(11.0.10). This is a development dependency update, not a Next.js runtime update.

[Upstream 11.0.12](https://github.com/isaacs/minimatch/releases/tag/v11.0.12)
supports Node 20 or >=22; the repository's CI runs Node 24. The newer
[11.0.13](https://github.com/isaacs/minimatch/releases/tag/v11.0.13) triggered
the package manager's release-age exclusion when tested, so no exclusion was
added and 11.0.12 was selected.

## Offline invariant and controls

Run from the repository root:

- `node verification/minimatch-security/check.mjs`
- `node verification/minimatch-security/glob-smoke.mjs` after a frozen pnpm install.

The first check exhaustively compares a stable-version predicate with an
independent finite oracle on 390 release tuples. It then checks the real
workspace override, locked override, package and snapshot declarations and
resolution edges, including CRLF. Seven negative controls cover stale
workspace/lock pins, an old consumer edge or package declaration, a changed
independent 3.x declaration, and a matching but unsafe or prerelease override.
The second check resolves the actual installed minimatch from the lint
dependency chain and runs three benign path/glob cases.

The model covers this repository's currently generated pnpm lockfile shape and
known stable 11.x advisory floors, not arbitrary YAML or future advisories. It
does not test or prove the package's implementation of the upstream security
fix. No vulnerability payloads are used.
