"""L2 advisory policy. Adapted from altsun/agent-ops #75.

Run: python3 verification/osv-report.py check pnpm-lock.yaml
The finite model independently specifies complete two-package coverage,
source identity, scanner exit codes, error presence and finding presence.
The known-answer fixture has a toolchain document and an application
second document. Missing, extra, and malformed inputs fail closed.
Archive fixtures independently cover timestamp, withdrawal, freshness and
record shape, including valid ZIPs with unusable advisory contents. The
pinned scanner can silently skip a record rejected by its ProtoJSON decoder;
package coverage does not establish advisory decoding coverage.
This is a bounded model of the report contract, not a proof of OSV, YAML
parsing in general, or an absence of vulnerabilities. Ordinary PR CI runs only offline checks.
The advisory workflow may scan on material main pushes or by main dispatch.
"""
import datetime as dt
from email.utils import format_datetime, parsedate_to_datetime
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import re
import sys
import unicodedata
import zipfile
import zlib

LOCK = "pnpm-lock.yaml"
UNKNOWN = "NOT SCANNED"
NAME = r"(?:@[a-z0-9._-]+/)?[a-z0-9._-]+"
ADVISORY_NAME = r"(?:@[A-Za-z0-9._-]+/)?[A-Za-z0-9._-]+"
VERSION = r"[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?(?:\+[A-Za-z0-9.-]+)?"
KEY = re.compile(rf"  ('?)({NAME})@({VERSION})\1:[ ]*(?:\{{\}})?$")


def strict_json_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate advisory field")
        obj[key] = value
    return obj


def invalid_json_constant(_):
    raise ValueError("invalid JSON constant")


def decode_json(raw):
    return json.loads(raw, object_pairs_hook=strict_json_object, parse_constant=invalid_json_constant)


def timestamp(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z", value
    ):
        raise ValueError("incorrect OSV timestamp")
    dt.datetime.fromisoformat(value)


def range_events(span):
    if not isinstance(span, dict) or span.get("type") not in ("SEMVER", "ECOSYSTEM", "GIT"):
        raise ValueError("invalid OSV range type")
    if "repo" in span and not isinstance(span["repo"], str):
        raise ValueError("invalid OSV range repository")
    events = span.get("events")
    if not isinstance(events, list) or not events:
        raise ValueError("missing OSV range events")
    parsed = []
    for event in events:
        if not isinstance(event, dict) or len(event) != 1:
            raise ValueError("invalid OSV range event")
        kind, value = next(iter(event.items()))
        if kind not in ("introduced", "fixed", "last_affected", "limit") or not isinstance(value, str):
            raise ValueError("invalid OSV range event value")
        parsed.append((kind, value))
    return parsed


def npm_range(span, events):
    if span["type"] == "GIT":  # Not evaluable against npm versions.
        return False
    kinds = set()
    for kind, value in events:
        # ECOSYSTEM endpoints are opaque version strings per the OSV schema.
        # Leave their interpretation to the pinned scanner; this is a shape check.
        ecosystem_version = span["type"] == "ECOSYSTEM" and bool(value.strip())
        if not (ecosystem_version or re.fullmatch(VERSION, value) or (kind, value) in (("introduced", "0"), ("limit", "*"))):
            raise ValueError("invalid npm range endpoint")
        kinds.add(kind)
    if "introduced" not in kinds or {"fixed", "last_affected"} <= kinds:
        raise ValueError("invalid OSV range event set")
    return True


def advisory_status(raw):
    advisory = decode_json(raw)
    identifier = advisory.get("id") if isinstance(advisory, dict) else None
    if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}", identifier):
        raise ValueError("invalid OSV identifier")
    timestamp(advisory.get("modified"))
    for key in ("published", "withdrawn"):
        if key in advisory:
            timestamp(advisory[key])
    for key in ("schema_version", "summary", "details"):
        if key in advisory and not isinstance(advisory[key], str):
            raise ValueError("invalid advisory text field")
    for key in ("aliases", "related", "upstream"):
        values = advisory.get(key, [])
        if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
            raise ValueError("invalid advisory identifier list")
    affected = advisory.get("affected", [])
    if not isinstance(affected, list):
        raise ValueError("invalid OSV affected list")
    usable = False
    for item in affected:
        if not isinstance(item, dict):
            raise ValueError("invalid OSV affected entry")
        # The scanner decodes the whole record, including non-npm siblings.
        versions, ranges = item.get("versions", []), item.get("ranges", [])
        if not isinstance(versions, list) or any(not isinstance(v, str) for v in versions) or not isinstance(ranges, list):
            raise ValueError("invalid OSV versions or ranges")
        decoded_ranges = [(span, range_events(span)) for span in ranges]
        if "package" not in item:  # OSV allows separate repository-only GIT entries.
            continue
        pkg = item["package"]
        if not isinstance(pkg, dict) or any(not isinstance(pkg.get(k), str) or not pkg[k].strip()
                                           for k in ("ecosystem", "name")):
            raise ValueError("invalid OSV package")
        if "purl" in pkg and not isinstance(pkg["purl"], str):
            raise ValueError("invalid OSV purl")
        if pkg["ecosystem"] != "npm":
            continue
        name = pkg["name"]
        # Accept historical registry labels and explicit non-SemVer versions
        # as data, without treating either as evidence of usable npm matching.
        if any(character.isspace() or unicodedata.category(character) in ("Cc", "Cf", "Cs")
               for character in name):
            raise ValueError("invalid npm package name")
        if any(not v.strip() for v in versions):
            raise ValueError("invalid npm versions")
        # Validate each range, including malformed ranges accompanying an explicit version.
        range_usable = False
        for span, events in decoded_ranges:
            range_usable |= npm_range(span, events)
        usable |= bool(re.fullmatch(ADVISORY_NAME, name)) and (
            any(re.fullmatch(VERSION, v) for v in versions) or range_usable
        )
    return identifier, usable and "withdrawn" not in advisory


def database_accepted(headers, now, archive):
    values = [line.partition(":")[2].strip() for line in headers.splitlines()
              if line.lower().startswith("last-modified:")]
    if len(values) != 1:
        return False
    try:
        updated = parsedate_to_datetime(values[0])
        if updated.tzinfo is None or not dt.timedelta() <= now - updated <= dt.timedelta(days=7):
            return False
        with zipfile.ZipFile(archive) as db:
            entries = db.infolist()
            if (not 0 < len(entries) <= 250_000
                    or len({entry.filename for entry in entries}) != len(entries)
                    or sum(entry.file_size for entry in entries) > 2 * 1024**3):
                return False
            active, identifiers = False, set()
            for entry in entries:
                if entry.is_dir():
                    continue
                if not entry.filename.endswith(".json") or not 0 < entry.file_size <= 16 * 1024**2:
                    return False
                # Reading the entire bounded member also validates its CRC.
                with db.open(entry) as member:
                    raw = member.read(16 * 1024**2 + 1)
                if len(raw) != entry.file_size:
                    return False
                identifier, usable = advisory_status(raw)
                if identifier in identifiers:
                    return False
                identifiers.add(identifier)
                active |= usable
            return active
    except (OSError, TypeError, ValueError, OverflowError, RuntimeError,
            zipfile.BadZipFile, NotImplementedError, EOFError, RecursionError, zlib.error):
        return False


def inventory(raw):
    # Strict recognition of this repo's generated pnpm v9 layout, not generic YAML.
    if "\t" in raw or len(raw) > 2 * 1024 * 1024:
        raise ValueError("unsupported lockfile")
    docs = re.split(r"(?m)^---[ ]*$", raw)
    if not docs[0].strip():
        docs.pop(0)
    if len(docs) not in (1, 2):
        raise ValueError("unsupported number of documents")
    result, kinds = set(), []
    for doc in docs:
        if not re.match(r"^\s*lockfileVersion:[ ]+'9\.0'[ ]*(?:\n|$)", doc):
            raise ValueError("unsupported version")
        sections = re.split(r"(?m)^([a-zA-Z][a-zA-Z0-9]*):[ ]*$", doc)
        keys = sections[1::2]
        if not {"importers", "packages"} <= set(keys) or len(keys) != len(set(keys)):
            raise ValueError("missing or repeated section")
        importers = sections[keys.index("importers") * 2 + 2]
        app = bool(re.search(r"(?m)^    (?:devDependencies|dependencies):[ ]*$", importers))
        tools = bool(re.search(r"(?m)^    packageManagerDependencies:[ ]*$", importers))
        if app == tools:
            raise ValueError("unsupported importer")
        kinds.append("app" if app else "tools")
        found = set()
        for line in sections[keys.index("packages") * 2 + 2].splitlines():
            if not line.strip() or line.startswith("    "):
                continue
            match = KEY.fullmatch(line)
            if match is None or match.group(2, 3) in found:
                raise ValueError("invalid or duplicate package key")
            found.add(match.group(2, 3))
        if not found:
            raise ValueError("empty package mapping")
        result.update(found)
    if kinds not in (["app"], ["tools", "app"]):
        raise ValueError("missing application document")
    return result


def classify(expected, code, data):
    if not expected or code not in (0, 1) or not isinstance(data, dict) or data.get("errors"):
        return UNKNOWN
    rows = data.get("results")
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        return UNKNOWN
    source = rows[0].get("source")
    if not isinstance(source, dict) or source.get("path") not in (LOCK, "./" + LOCK, "/locks/" + LOCK):
        return UNKNOWN
    packages = rows[0].get("packages")
    if not isinstance(packages, list) or not packages:
        return UNKNOWN
    observed, found = set(), False
    for row in packages:
        if not isinstance(row, dict) or not isinstance(row.get("package"), dict):
            return UNKNOWN
        pkg = row["package"]
        name, ver = pkg.get("name"), pkg.get("version")
        if pkg.get("ecosystem") != "npm" or not isinstance(name, str) or not isinstance(ver, str):
            return UNKNOWN
        observed.add((name, ver))
        advisories = row.get("vulnerabilities", [])
        if not isinstance(advisories, list) or any(
            not isinstance(v, dict) or not isinstance(v.get("id"), str) or not v["id"].strip()
            for v in advisories
        ):
            return UNKNOWN
        found |= bool(advisories)
    if observed != expected:
        return UNKNOWN
    return {(0, False): "NO MATCHES REPORTED (ADVISORY DECODING NOT VERIFIED)", (1, True): "FINDINGS"}.get((code, found), UNKNOWN)


def classify_receipt(expected, code, raw):
    try:
        return classify(expected, code, decode_json(raw))
    except (ValueError, RecursionError):
        return UNKNOWN


def verify_main_workflow(workflow):
    """Model the checked-in routing, restricted Bash guard and checkout order."""
    from subprocess import run

    before_paths = """name: OSV offline dependency report (advisory)
on:
  workflow_dispatch:
  push:
    branches: [main]
    paths:
"""
    after_paths = """permissions:
  contents: read
concurrency:
  group: osv-dependency-report-${{ github.event_name }}
  cancel-in-progress: false
jobs:
  report:
    if: github.repository == 'altsun/manga-reader' && github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - name: Require exact main event before checkout
        shell: bash
        run: |
"""
    after_guard = """      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false
          ref: ${{ github.sha }}
      - name: Collect advisory verdict for the exact tracked lockfile
        shell: bash
        run: |
"""
    if not workflow.startswith(before_paths) or workflow.count(after_paths) != 1:
        raise AssertionError("unexpected trigger, privilege, or report job")
    path_block, rest = workflow[len(before_paths):].split(after_paths, 1)
    if not re.fullmatch(r"(?:      - '[A-Za-z0-9_./-]+'\n)+", path_block):
        raise AssertionError("unexpected paths grammar")
    configured = re.findall(r"'([^']+)'", path_block)
    if rest.count(after_guard) != 1:
        raise AssertionError("unexpected checkout or scanner step")
    guard, scanner = rest.split(after_guard, 1)
    grammar = r'''          case "\$GITHUB_REPOSITORY:\$GITHUB_REF:\$GITHUB_EVENT_NAME" in
            [A-Za-z0-9/|:_-]+\) ;;
            \*\) printf '%s\\n' 'NOT SCANNED \(out-of-scope event\)'; exit 2 ;;
          esac
'''
    if not re.fullmatch(grammar, guard) or any(
        line.strip() and not line.startswith("          ") for line in scanner.splitlines()
    ):
        raise AssertionError("unexpected shell guard or extra step")

    # Independent specification: list the allowed context triples and the
    # three paths whose membership can make an eligible push material.
    paths = (
        "pnpm-lock.yaml", ".github/workflows/osv-dependency-report.yml",
        "verification/osv-report.py", "docs/README.md", "app/page.tsx", "PNPM-LOCK.YAML",
    )
    if len(configured) != 3 or set(configured) != set(paths[:3]):
        raise AssertionError("unintended configured paths")
    manual = ("altsun/manga-reader", "refs/heads/main", "workflow_dispatch")
    automated = ("altsun/manga-reader", "refs/heads/main", "push")
    cases = permitted = 0
    for context in product(
        ("altsun/manga-reader", "altsun/Manga-Reader", "fork/manga-reader"),
        ("refs/heads/main", "refs/heads/MAIN", "refs/heads/main-next", "refs/heads/feature",
         "refs/tags/main", "refs/pull/9/merge"),
        ("push", "workflow_dispatch", "pull_request", "pull_request_target", "schedule", "workflow_run"),
    ):
        repo, ref, event = context
        result = run(
            ["bash", "--noprofile", "--norc", "-c", guard],
            env={"GITHUB_REPOSITORY": repo, "GITHUB_REF": ref, "GITHUB_EVENT_NAME": event},
            capture_output=True, text=True, check=False, timeout=3,
        )
        if result.stderr or (result.returncode, result.stdout) not in (
            (0, ""), (2, "NOT SCANNED (out-of-scope event)\n"),
        ):
            raise AssertionError("guard did not return a deliberate verdict")
        if (result.returncode == 0) != (context in (manual, automated)):
            raise AssertionError("shell guard changed exact context handling")

        for mask in range(1 << len(paths)):
            changes = {p for i, p in enumerate(paths) if mask & (1 << i)}
            scheduled = event == "workflow_dispatch" or (
                event == "push" and ref == "refs/heads/main" and bool(changes.intersection(configured))
            )
            # GitHub expressions perform case-insensitive string comparison;
            # the actual shell guard must still impose canonical casing.
            job = repo.lower() == "altsun/manga-reader" and ref.lower() == "refs/heads/main" and (
                event in ("push", "workflow_dispatch")
            )
            want = context == manual or (context == automated and bool(mask & 0b111))
            observed = scheduled and job and result.returncode == 0
            if observed != want:
                raise AssertionError((context, changes))
            cases += 1
            permitted += int(observed)
    if (cases, permitted) != (6912, 120):
        raise AssertionError("unexpected or vacuous routing state partition")
    return cases, permitted


def check_main_routing(workflow):
    cases, permitted = verify_main_workflow(workflow)
    mutations = (
        ("    branches: [main]", "    branches: [main, feature]", "unexpected trigger"),
        ("  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request_target:\n", "unexpected trigger"),
        ("      - 'pnpm-lock.yaml'\n", "      - 'docs/README.md'\n", "unintended configured paths"),
        ("  contents: read", "  contents: write", "unexpected trigger"),
        ("            altsun/manga-reader:refs/heads/main:push|", "            ", "shell guard changed"),
        ("refs/heads/main:workflow_dispatch) ;;",
         "refs/heads/main:workflow_dispatch|altsun/manga-reader:refs/heads/MAIN:workflow_dispatch) ;;",
         "shell guard changed"),
        ("          ref: ${{ github.sha }}", "          ref: main", "unexpected checkout"),
    )
    for old, new, reason in mutations:
        if workflow.count(old) != 1:
            raise AssertionError("workflow mutation anchor drift")
        try:
            verify_main_workflow(workflow.replace(old, new, 1))
        except AssertionError as error:
            if reason not in str(error):
                raise
        else:
            raise AssertionError("workflow mutation survived")
    print(f"{cases} routing states, {permitted} positive cases, {len(mutations)} rejected workflow mutations")


class VerificationRuntimeError(RuntimeError):
    """The self-test cannot certify a run with disabled assertions."""


def check(path):
    # This is intentionally not itself an assertion. Reject an incompatible
    # interpreter before any self-test work or successful receipt is produced.
    if not __debug__:
        raise VerificationRuntimeError("OSV self-test requires assertions enabled")
    workflow = Path(__file__).resolve().parents[1] / ".github/workflows/osv-dependency-report.yml"
    check_main_routing(workflow.read_text(encoding="utf-8"))
    tools = """---
lockfileVersion: '9.0'
importers:
  .:
    packageManagerDependencies:
      pnpm:
        version: 12.6.0
packages:
  pnpm@12.6.0: {}
"""
    app = """---
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      '@fixture/reader':
        version: 1.2.3
packages:
  '@fixture/reader@1.2.3': {}
"""
    expected = {("pnpm", "12.6.0"), ("@fixture/reader", "1.2.3")}
    full = tools + app
    assert inventory(full) == expected
    assert inventory(app) == {("@fixture/reader", "1.2.3")}
    for invalid in (tools, full.replace("@1.2.3", "@file:local"),
                    full.replace("'9.0'", "'8.0'", 1), full + "---\n",
                    full + "  '@fixture/reader@1.2.3': {}\n", full.replace("@fixture/reader", "@Fixture/Reader")):
        try:
            inventory(invalid)
        except ValueError:
            continue
        raise AssertionError("unsupported lock accepted")

    accepted = {(0, 3, True, False, False): "NO MATCHES REPORTED (ADVISORY DECODING NOT VERIFIED)",
                (1, 3, True, False, True): "FINDINGS"}
    packages = (("pnpm", "12.6.0"), ("@fixture/reader", "1.2.3"), ("unexpected", "9.9.9"))
    cases = 0
    for key in product(range(3), range(8), (False, True), (False, True), (False, True)):
        code, mask, path_ok, errors, found = key
        receipt = {"results": [{"source": {"path": LOCK if path_ok else "unexpected"},
                               "packages": [{"package": {"name": n, "version": v, "ecosystem": "npm"},
                                             "vulnerabilities": [{"id": "FAKE-FIXTURE-1"}] if found else []}
                                            for i, (n, v) in enumerate(packages) if mask & (1 << i)]}],
                   "errors": ["incomplete"] if errors else []}
        assert classify(expected, code, receipt) == accepted.get(key, UNKNOWN), key
        cases += 1
    # Add identical duplicates without changing the decoded values under a
    # permissive parser. Only JSON structure differs from the passing witness.
    ordinary_receipt = json.dumps({"results": [{"source": {"path": LOCK}, "packages": [
        {"package": {"name": name, "version": version, "ecosystem": "npm"}}
        for name, version in sorted(expected)
    ]}]})
    assert classify_receipt(expected, 0, ordinary_receipt) == (
        "NO MATCHES REPORTED (ADVISORY DECODING NOT VERIFIED)"
    )
    duplicate_receipts = tuple(ordinary_receipt.replace(token, token + ", " + token, 1)
                               for token in ('"path": "pnpm-lock.yaml"', '"ecosystem": "npm"'))
    for duplicate in duplicate_receipts:
        assert duplicate != ordinary_receipt
        assert json.loads(duplicate) == json.loads(ordinary_receipt)
        assert classify_receipt(expected, 0, duplicate) == UNKNOWN

    def archive(*contents):
        cache = BytesIO()
        with zipfile.ZipFile(cache, "w") as db:
            for index, content in enumerate(contents):
                db.writestr(f"fixture-{index}.json", content)
        return cache

    now = dt.datetime(2026, 12, 18, tzinfo=dt.timezone.utc)
    fresh = "Last-Modified: " + format_datetime(now, usegmt=True)
    modified = "2026-12-17T00:00:00Z"
    package = {"ecosystem": "npm", "name": "@fixture/reader"}
    git = {"type": "GIT", "repo": "https://example.invalid/repo",
           "events": [{"introduced": "0"}]}
    semver = {"type": "SEMVER", "events": [{"introduced": "0"}, {"fixed": "1.2.4"}]}
    ecosystem = {"type": "ECOSYSTEM", "events": [{"introduced": "1.0.0"}, {"last_affected": "1.2.3"}]}
    literal = {"package": package, "versions": ["1.2.3"]}
    ranged = {"package": package, "ranges": [semver]}
    shapes = {
        "explicit-version": [literal],
        "semver-range": [ranged],
        "ecosystem-range": [{"package": package, "ranges": [ecosystem]}],
        "mixed": [{"ranges": [git]}, {"package": {"ecosystem": "PyPI", "name": "fixture"}},
                  {"package": package}, ranged],
        "identity-only": [{"package": package}],
        "empty-range": [{"package": package, "versions": [], "ranges": []}],
        "git-only": [{"ranges": [git]}, {"package": package, "ranges": [git]}],
        "fixed-only": [{"package": package, "ranges": [{"type": "SEMVER", "events": [{"fixed": "1.2.4"}]}]}],
        "bad-event": [{"package": package, "ranges": [
            {"type": "SEMVER", "events": [{"introduced": "invalid"}]}]}],
        "ecosystem-opaque": [{"package": package, "ranges": [
            {"type": "ECOSYSTEM", "events": [{"introduced": "vendor/build-4"}, {"fixed": "epoch:4.2.1"}]}]}],
        "ecosystem-blank": [{"package": package, "ranges": [
            {"type": "ECOSYSTEM", "events": [{"introduced": "  "}]}]}],
        "ecosystem-number": [{"package": package, "ranges": [
            {"type": "ECOSYSTEM", "events": [{"introduced": 13.0}]}]}],
        "bad-version": [{"package": package, "versions": [" "]}],
        "string-ranges": [{"package": package, "ranges": "broken"}],
        "string-ranges-pypi": [ranged, {"package": {"ecosystem": "PyPI", "name": "fixture"}, "ranges": "broken"}],
        "string-ranges-git": [ranged, {"ranges": "broken"}],
    }
    short_events = [{"introduced": "13.0"}, {"fixed": "14.2.30"}]
    shapes.update({
        "ecosystem-short": [{"package": package, "ranges": [{"type": "ECOSYSTEM", "events": short_events}]}],
        "semver-short": [{"package": package, "ranges": [{"type": "SEMVER", "events": short_events}]}],
        "legacy-uppercase": [{"package": {**package, "name": "FixtureReader"}, "ranges": [semver]}],
        "legacy-uppercase-scoped": [{"package": {**package, "name": "@Fixture/Reader"}, "ranges": [semver]}],
        "legacy-unscoped-slash-only": [{
            "package": {**package, "name": "legacy/package"}, "ranges": [semver],
        }],
        "legacy-names-with-canonical": [
            ranged,
            {"package": {**package, "name": "legacy/package"}, "ranges": [semver]},
            {"package": {**package, "name": "vendor:historic-label"}, "ranges": [semver]},
        ],
        "short-explicit-only": [{"package": package, "versions": ["12.0"]}],
        "short-explicit-with-canonical": [literal, {"package": package, "versions": ["12.0"]}],
        "unicode-control-with-canonical": [
            ranged, {"package": {**package, "name": "legacy\u0080label"}, "ranges": [semver]},
        ],
        "unicode-format-with-canonical": [
            ranged, {"package": {**package, "name": "legacy\u200blabel"}, "ranges": [semver]},
        ],
        "unicode-surrogate-with-canonical": [
            ranged, {"package": {**package, "name": "legacy\ud800label"}, "ranges": [semver]},
        ],
        "broken-advisory-name": [{"package": {**package, "name": "Fixture Reader"}, "ranges": [semver]}],
    })
    positive_shapes = {"explicit-version", "semver-range", "ecosystem-range", "mixed",
                       "ecosystem-short", "ecosystem-opaque", "legacy-uppercase", "legacy-uppercase-scoped",
                       "legacy-names-with-canonical", "short-explicit-with-canonical"}
    archive_cases = 0
    for shape, stamp, withdrawn, age in product(shapes, (modified, None, "2026-13-01T00:00:00Z"),
                                                (False, True), (-1, 0, 7, 8)):
        record = {"id": "FAKE-FIXTURE-1", "affected": shapes[shape]}
        if stamp is not None:
            record["modified"] = stamp
        if withdrawn:
            record["withdrawn"] = modified
        dated = "Last-Modified: " + format_datetime(now - dt.timedelta(days=age), usegmt=True)
        cache = archive(json.dumps(record))
        with zipfile.ZipFile(cache) as fixture_zip:
            assert fixture_zip.testzip() is None
        oracle = shape in positive_shapes and stamp == modified and not withdrawn and age in (0, 7)
        assert database_accepted(dated, now, cache) == oracle, (shape, stamp, withdrawn, age)
        archive_cases += 1
    good = json.dumps({"id": "FAKE-FIXTURE-1", "affected": [literal], "modified": modified})
    assert not database_accepted(fresh, now, BytesIO(b"bad ZIP"))
    assert not database_accepted(fresh, now, archive(good, '{"id": broken'))
    assert not database_accepted(fresh, now, archive(good, good))
    assert not database_accepted(fresh, now, archive(good.replace('"id":', '"id":"other","id":')))
    assert not database_accepted(fresh, now, archive(good.replace('"FAKE-FIXTURE-1"', 'NaN')))
    assert not database_accepted(fresh, now, archive(good.replace('"modified":', '"summary":42,"modified":')))
    archive_cases += 6
    count = len(inventory(path.read_text(encoding="utf-8")))
    print(f"{cases} receipt states, 3 JSON receipt controls, 6 lock rejection controls, {archive_cases} archive cases; {count} package keys")


def main(args):
    try:
        if len(args) == 2 and args[0] == "check":
            check(Path(args[1]))
            return 0
        if len(args) == 3 and args[0] == "db":
            valid = database_accepted(Path(args[1]).read_text(), dt.datetime.now(dt.timezone.utc), Path(args[2]))
            return 0 if valid else 2
        lock, code, report, stderr = args
        source, receipt = Path(lock), Path(report)
        if (not 0 < receipt.stat().st_size <= 16 * 1024 * 1024 or Path(stderr).stat().st_size or
                not 0 < source.stat().st_size <= 2 * 1024 * 1024):
            raise ValueError("incomplete scanner receipt")
        verdict = classify_receipt(inventory(source.read_text()), int(code), receipt.read_text())
    except VerificationRuntimeError as error:
        print(error)
        return 2
    except (OSError, ValueError, RecursionError):
        if args and args[0] in ("check", "db"):
            print("lock or database input validation failed")
            return 2
        verdict = UNKNOWN
    print(verdict)
    return 2 if verdict == UNKNOWN else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
