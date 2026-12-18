"""L2 advisory policy. Adapted from altsun/agent-ops #75.

Run: python3 verification/osv-report.py check pnpm-lock.yaml
The finite model independently specifies complete two-package coverage,
source identity, scanner exit codes, error presence and finding presence.
The known-answer fixture has a toolchain document and an application
second document. Missing, extra, and malformed inputs fail closed.
This is a bounded model of the report contract, not a proof of OSV, YAML
parsing in general, or an absence of vulnerabilities. CI does not run OSV.
"""
import datetime as dt
from email.utils import format_datetime, parsedate_to_datetime
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import re
import sys
import zipfile
import zlib

LOCK = "pnpm-lock.yaml"
UNKNOWN = "NOT SCANNED"
NAME = r"(?:@[a-z0-9._-]+/)?[a-z0-9._-]+"
VERSION = r"[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?(?:\+[A-Za-z0-9.-]+)?"
KEY = re.compile(rf"  ('?)({NAME})@({VERSION})\1:[ ]*(?:\{{\}})?$")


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
            intact = (0 < len(entries) <= 250_000
                    and len({entry.filename for entry in entries}) == len(entries)
                    and sum(entry.file_size for entry in entries) <= 2 * 1024**3
                    and any(not entry.is_dir() and entry.file_size for entry in entries)
                    and db.testzip() is None)
            if not intact:
                return False
            active = False
            for entry in entries:
                if entry.is_dir():
                    continue
                if not entry.filename.endswith(".json") or not 0 < entry.file_size <= 16 * 1024**2:
                    return False
                advisory = json.loads(db.read(entry))
                if not isinstance(advisory, dict) or not isinstance(advisory.get("id"), str) or not advisory["id"].strip():
                    return False
                affected = advisory.get("affected", [])
                if not isinstance(affected, list):
                    return False
                for item in affected:
                    if not isinstance(item, dict) or not isinstance(item.get("package"), dict):
                        return False
                    pkg = item["package"]
                    active |= (not advisory.get("withdrawn") and pkg.get("ecosystem") == "npm"
                               and isinstance(pkg.get("name"), str) and bool(pkg["name"].strip()))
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
    return {(0, False): "NO KNOWN FINDINGS", (1, True): "FINDINGS"}.get((code, found), UNKNOWN)


def check(path):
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
                    full + "  '@fixture/reader@1.2.3': {}\n"):
        try:
            inventory(invalid)
        except ValueError:
            continue
        raise AssertionError("unsupported lock accepted")

    accepted = {(0, 3, True, False, False): "NO KNOWN FINDINGS",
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
    def archive(content):
        cache = BytesIO()
        with zipfile.ZipFile(cache, "w") as db:
            db.writestr("FAKE-FIXTURE-1.json", content)
        return cache

    active = '{"id":"FAKE-FIXTURE-1","affected":[{"package":{"ecosystem":"npm","name":"fixture"}}]}'
    cache = archive(active)
    now = dt.datetime(2026, 12, 18, tzinfo=dt.timezone.utc)
    fresh = "Last-Modified: " + format_datetime(now, usegmt=True)
    old = "Last-Modified: " + format_datetime(now - dt.timedelta(days=8), usegmt=True)
    assert database_accepted(fresh, now, cache)
    assert not database_accepted(old, now, cache)
    assert not database_accepted(fresh, now, BytesIO(b"bad ZIP"))
    # Both are well-formed ZIP archives and have a good timestamp.
    assert not database_accepted(fresh, now, archive('{"id": broken'))
    withdrawn = active.replace('{"id"', '{"withdrawn":"2026-12-17T00:00:00Z","id"')
    assert not database_accepted(fresh, now, archive(withdrawn))
    count = len(inventory(path.read_text(encoding="utf-8")))
    print(f"{cases} receipt states, 5 lock rejection controls, 5 archive cases; {count} package keys")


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
        verdict = classify(inventory(source.read_text()), int(code), json.loads(receipt.read_text()))
    except (OSError, ValueError, RecursionError):
        if args and args[0] in ("check", "db"):
            print("lock or database input validation failed")
            return 2
        verdict = UNKNOWN
    print(verdict)
    return 2 if verdict == UNKNOWN else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
