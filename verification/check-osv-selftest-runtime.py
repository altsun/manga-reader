"""Offline admission/receipt model and CLI regression for the OSV self-test.

No scanner or database acquisition is performed. The test itself uses
explicit failures, including when invoked in an incompatible runtime.
"""
import os
from itertools import product
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
CHECKER = ROOT / "verification/osv-report.py"
LOCK = ROOT / "pnpm-lock.yaml"
RUNTIME_ERROR = "OSV self-test requires assertions enabled\n"
INPUT_ERROR = "lock or database input validation failed\n"
ROUTING = r"6912 routing states, 120 positive cases, 7 rejected workflow mutations\n"
RECEIPT = (
    r"192 receipt states, 3 JSON receipt controls, 6 lock rejection controls, "
    r"678 archive cases; [1-9][0-9]* package keys\n"
)


def require(condition, description):
    if not condition:
        raise AssertionError(description)


def model(optimized, valid, admitted):
    """Abstract the CLI as admission → checks → terminal receipt/rejection."""
    if not admitted(optimized):
        return "runtime-rejected"
    return "receipt" if valid else "input-rejected"


def verify_model(admitted):
    # Independent known-answer table over interpreter mode and input validity.
    # The specification permits a receipt in precisely the normal+valid world.
    expected = {
        (0, False): "input-rejected", (0, True): "receipt",
        (1, False): "runtime-rejected", (1, True): "runtime-rejected",
        (2, False): "runtime-rejected", (2, True): "runtime-rejected",
    }
    observed = {state: model(*state, admitted) for state in product(range(3), (False, True))}
    require(observed == expected, "bounded admission contract mismatch")
    require(set(observed.values()) == {"runtime-rejected", "input-rejected", "receipt"},
            "vacuous admission model")


def main():
    # The abstract model mutant tests admission independently of the real
    # verifier or scanner. It is never installed into the application.
    verify_model(lambda optimized: optimized == 0)
    for mutant in (lambda _: False, lambda _: True, lambda mode: mode == 1):
        try:
            verify_model(mutant)
        except AssertionError as error:
            require(str(error) == "bounded admission contract mismatch", "unexpected model failure")
        else:
            raise AssertionError("admission model mutant survived")

    # Known-answer CLI matrix. Explicitly reset inherited Python settings for
    # the child, then exercise the settings in each fixture. The expected
    # verdicts are fixed independently of the observed subprocess results.
    base_env = {key: value for key, value in os.environ.items()
                if not key.upper().startswith("PYTHON")}
    modes = (
        ("default", (), {}, True),
        ("environment-zero", (), {"PYTHONOPTIMIZE": "0"}, True),
        ("flag-one", ("-O",), {}, False),
        ("flag-two", ("-OO",), {}, False),
        ("environment-one", (), {"PYTHONOPTIMIZE": "1"}, False),
        ("environment-two", (), {"PYTHONOPTIMIZE": "2"}, False),
    )
    positive = input_negative = runtime_negative = 0
    with TemporaryDirectory(prefix="manga-reader-osv-check-") as directory:
        invalid = Path(directory) / "invalid-lock.yaml"
        invalid.write_text("not a lockfile\n", encoding="utf-8")
        for label, flags, extra, supported in modes:
            for path, valid in ((LOCK, True), (invalid, False)):
                result = subprocess.run(
                    [sys.executable, *flags, "-B", str(CHECKER), "check", str(path)],
                    cwd=ROOT, env={**base_env, **extra}, capture_output=True,
                    text=True, timeout=30, check=False,
                )
                require(not result.stderr, f"{label}: unexpected stderr")
                if not supported:
                    require((result.returncode, result.stdout) == (2, RUNTIME_ERROR),
                            f"{label}: expected deliberate runtime rejection")
                    runtime_negative += 1
                elif valid:
                    require(result.returncode == 0 and re.fullmatch(ROUTING + RECEIPT, result.stdout),
                            f"{label}: expected complete check receipt")
                    positive += 1
                else:
                    require(result.returncode == 2 and re.fullmatch(ROUTING + INPUT_ERROR, result.stdout),
                            f"{label}: expected deliberate input rejection")
                    input_negative += 1
    require((positive, input_negative, runtime_negative) == (2, 2, 8),
            "CLI control partition drift")
    print("6 admission worlds; 3 model mutants rejected; "
          "12 CLI controls (2 valid, 2 bad input, 8 incompatible runtime)")


if __name__ == "__main__":
    main()
