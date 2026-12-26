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

## Legacy TypeScript role (PR #65)

Base: `1ada85df0a370170b111e850b6c39beb9efa589a`; rejected Dependabot head
`4b7beaed7463a5b0920ce08d29254899f97f84d9`. PR #59 adopted TypeScript 7.1.2
under the native alias and retained TypeScript 6.0.3 for Next/ESLint.
The installed compiler-role check failed on #65 and
typescript-eslint 8.70.1's peer range remains `>=4.8.4 <6.1.0`.
Do not migrate the legacy role merely to make a dependency PR green.
The added literal `typescript` ignore covers version-update major changes
only. No manifest, lock, alias, compiler verifier, CI workflow, security
scanner or runtime change. The prior Node rule remains unchanged.

The existing verifier now derives each rule from the exact reviewed config.
It retains the 42 Node states and original five policy/seven YAML mutations,
and adds 56 legacy compiler states (53 eligible, three excluded), five
policy mutations, seven actual YAML mutations and 16 same-major native-alias
controls. The alias controls consider the manifest-name and underlying-name
representations; both leave native 7.x minor/patch updates unfiltered.
The historical 6.0.3 → 7.1.2 witness is independent of the live pin.
Canonical LF and CRLF configurations must yield the same policy.
Local Node 24.24.0 offline policy replay and an independent parsed YAML
comparison on the exact exported base/candidate passed. This does not
prove hosted Dependabot alias resolution or availability.

Security updates remain visible: the added `update-types` field does not
suppress security updates. The [official code-security reference](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#ignore)
and the [updater's ignore-condition logging](https://github.com/dependabot/dependabot-core/blob/main/updater/lib/dependabot/job.rb)
distinguish security updates from this version-update rule. If a security
update requires a new major, keep it visible and coordinate the compiler,
parser and framework compatibility in a separate migration. No live
Dependabot job was dispatched.
