# OSV self-test runtime admission (L3)

The existing self-test is an admission check for advisory-report evidence.
Its receipt must mean that all existing self-test checks ran, or the command
must fail closed. The actual scan classifier, advisory database acceptance,
reporting semantics, and main-only scanner policy are unchanged. This is
L3 because a self-test result contributes to a security-reporting invariant.
No vulnerability reproduction, live scanner or external data is required.

## Bounded specification and evidence

The abstract states are interpreter modes 0, 1, and 2, crossed with valid
and invalid input (six worlds). A self-test may emit its completion receipt
only when assertions are enabled and all existing checks finish. An
incompatible runtime must return 2 at admission without a partial or
successful receipt; a malformed input under a compatible runtime must
return 2 without the final receipt. The guard is explicit, before checking
workflow or lockfile. The ordinary scanner's existing checks are not changed.

`check-osv-selftest-runtime.py` specifies the six-world truth table
independently of the actual admission implementation. Every outcome is
reachable in the model. It rejects three deliberately incorrect abstract
admission policies and independently tests the actual CLI against
predefined exit-code and output contracts. The matrix exercises six
interpreter configurations and a real tracked lockfile or a malformed
synthetic lockfile: 2 complete receipts, 2 deliberate malformed-input
rejections, and 8 deliberate incompatible-runtime rejections. The harness
uses explicit failure checks and does not rely on Python assertions. These
are bounded proof and integration witnesses, not a proof of all Python
implementations, the scanner, advisory completeness, or absence of CVEs.

Run from the repository root:

```sh
python3 verification/osv-report.py check pnpm-lock.yaml
python3 verification/check-osv-selftest-runtime.py
node verification/dependabot/check.mjs
```

The ordinary offline Catalog PR CI runs both Python commands. There is no
change to the existing main-only scan workflow or its trigger scope. As an
existing material path, a merged change to `verification/osv-report.py`
may queue the previously configured main scan; it is not run by this test.

Local acceptance at base `1ada85df0a370170b111e850b6c39beb9efa589a` plus
this patch (Linux x86_64, Python 3.12.16, Bash 5.2.37, Node 24.24.0):

| Evidence | Result |
| --- | --- |
| Existing OSV check | PASS (exit 0); 6,912 routing states / 120 eligible, 7 routing mutants rejected; 192 receipt states, 3 JSON receipt and 6 lock controls, 678 archive cases, 517 locked package keys |
| Admission model + actual CLI | PASS (exit 0); 6 worlds, 3 model mutants rejected, 12 CLI outcomes as specified; 5.733 s observed |
| Harness with assertions disabled | PASS (exit 0), same 12 expected child outcomes; 6.657 s observed; harness checks remain explicit |
| Existing Dependabot rule verifier | PASS (exit 0); 42 states, 5 policy and 7 configuration negatives rejected |
| Full hosted CI, native Windows, live scanner, advisory database | NOT RUN locally; no new scan or security-clean claim |

Timings are single local observations, not a hosted CI performance claim.
Finite modes do not purport to cover unsupported interpreter implementations;
existing integration uses Bash and Python 3.12+.

## Merge-gate command inventory receipt (L1)

The local merge-gate profile now lists the already-running OSV runtime
self-test immediately after the existing OSV report check. This is a one-line
metadata correction, not a new check, runtime change, scanner change or
permission change. At base `21a757300ac71d4d7cc6c56ba5d5e54039c12544`, the
workflow's 10 literal ordered commands were compared to the previous profile:
only the runtime self-test was missing. The corrected profile matches all 10;
all other profile fields and the workflow bytes are unchanged. The old 9-command
profile is the negative control and fails this comparison.

Reproduce the exact literal-command comparison from the repository root (this
is specific to the existing workflow layout, not a general YAML parser):

```sh
python3 - <<'PY'
from pathlib import Path
import json
import re

workflow = Path(".github/workflows/catalog-experiment.yml").read_text(encoding="utf-8")
profile = json.loads(Path(".github/merge-gate/profile.v1.json").read_text(encoding="utf-8"))
# Narrow extraction for the current single-job, literal run-step layout.
commands = []
for match in re.finditer(r"^      (?:- )? {0,2}run: (.+)$", workflow, re.M):
    value = match.group(1)
    if value == "|":
        commands.extend(re.match(r"\n((?:          [^\n]+\n)+)", workflow[match.end():]).group(1).strip().split("\n"))
    else:
        commands.append(value)
commands = [command.strip() for command in commands]
assert len(commands) == 10
assert profile["test_commands"] == commands
for name in ("verification/osv-report.py", "verification/check-osv-selftest-runtime.py",
             "verification/dependabot/check.mjs", "pnpm-lock.yaml"):
    assert Path(name).is_file()
print("10 ordered literal commands match the workflow")
PY
```

The existing offline distribution checker also passed with the canonical profile
from Agent Ops pin `25893dba9c1b96b43274e85026f6cef52ae2fbec` supplied via
`--canonical-profile`:

```sh
python3 -B .github/merge-gate/check.py --repo-root . --canonical-profile /path/to/manga-reader.json
```

Canonical profile source: [pinned manga-reader.json](https://github.com/altsun/agent-ops/blob/25893dba9c1b96b43274e85026f6cef52ae2fbec/merge-gate/profiles/manga-reader.json).
The existing checker verifies distribution and required job/workflow digest
integrity, not exact test command coverage; that is why the literal comparison
is separate. The checks passed on native Linux Python 3.12.16 in an isolated
source snapshot, with no actual OSV scan, dependencies acquired, CI dispatch,
or production access. Runtime regression is not applicable to this metadata-only
change; the historical OSV self-test acceptance above is separate evidence.
