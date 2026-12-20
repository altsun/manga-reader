# Manga Reader: run the existing advisory report on relevant main pushes

Risk L2: CI routing changes when an existing read-only report runs. A push
to `main` changing the pnpm lockfile or either scanner-policy file queues
that report. The manual main route remains available. The exact repository,
Git ref and event are checked in Bash before checking out the event SHA. No
pull-request scanner, schedule, deployment, new tool or required check is
introduced. Manual and push runs have distinct concurrency groups; GitHub may
supersede a pending report within a group.

Run `python3 verification/osv-report.py check pnpm-lock.yaml` from the
repository root (Python 3.12+ and Bash). The existing Catalog PR workflow uses
that command without invoking the live scanner. The verifier reads the actual
workflow text, checks the trigger/guard/checkout order and executes only the
strictly restricted case guard against a finite input matrix. Its independent
oracle admits two source contexts: canonical owned main manual runs, and
canonical owned main pushes whose changed-file subset contains one of the
three declared material paths. The test covers 6,912 composed routing states
(120 permitted) and seven deliberate workflow defects: widened branch filter,
privileged PR event, wrong path, write permissions, dropped push handling,
case alias admission and mutable checkout. These test the policy, not actual
GitHub event delivery or scanner discovery. The GitHub
[path-filter and diff limits](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore)
can skip reports or cause extra dispatches; use native manual dispatch for a
missed report. Any live result requires the normal GitHub run on exact main.

No scanner invocation, archive decoder, lock coverage, output or failure
semantics changed. A `NO MATCHES REPORTED (ADVISORY DECODING NOT VERIFIED)` result is
not proof of no known findings; incomplete receipt or archive failures remain
`NOT SCANNED` with nonzero exit. Application source, installed runtime, other
languages and exploitation are outside scope.
