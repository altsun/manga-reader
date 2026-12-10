# Dependabot compatibility policy

Base reviewed: `4735ee77a45a80f14d60573d25e12366491efd94`.

```sh
node verification/dependabot/check.mjs
```

Ordinary npm version updates permit same-major minor and patch updates for `@types/node`; major migrations require coordinating Node and its types. Other dependencies,
cron schedules and any GitHub Actions configuration remain unchanged. Do not
use `ignore.versions`, a dependency-wide ignore, or a global SemVer rule to
encode this policy: security updates must not be excluded. GitHub documents
that `ignore.update-types` applies to version updates only:
https://github.blog/changelog/2021-05-21-dependabot-version-updates-can-now-ignore-major-minor-patch-releases/

The independent compatibility oracle checks representative newer stable
versions in each of the three disjoint first-differing-component classes,
including the rejected Dependabot PR target, for security/version modes and
other dependencies. The verifier also rejects mutations of the actual YAML.
Its deliberately strict canonical configuration check accepts full-line
comments, blank lines and CRLF, but requires review when the policy shape
changes. This is bounded verification of the policy, not a proof of GitHub's
service, registry availability, security settings or every package's behavior.
Pre-release resolution and downgrades are outside the model.

`pnpm test` already executes `verification/node-types/check.mjs` (729 states and one negative control, plus the real installed Node major/pin check).

Security PRs outside the compatibility boundary must remain visible and receive
urgent manual triage (upgrade runtime/parser together or find a compatible fix);
never bypass compatibility CI merely because a PR fixes a vulnerability.
Review/remove the restriction whenever runtime or parser support changes.
No dependency, lockfile, schedule, permissions or deployment change is needed.

The historical 24.19.4 → 26.6.11 regression is checked separately from the
live candidate model. The live matrix derives every release from its current
pin, so it also runs when an aligned Node/types upgrade reaches or exceeds
26.6.11. This remains an offline policy model, not a live Dependabot run.
