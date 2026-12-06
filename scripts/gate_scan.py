"""Autopilot text scans.

  python scripts/gate_scan.py <base-ref>   no en or em dashes and no identity terms in lines added
                                           since <base-ref>, and no identity terms in dist/
  python scripts/gate_scan.py --tree DIR   no identity terms in any text file under DIR (run on the
                                           copy of the repo before it is sent to a model)

Identity terms come from ~/.clovercroft-identity-terms (one per line, outside the repo so the
names never enter the code). The scan fails if that file is missing or empty.
"""
import os
import pathlib
import re
import subprocess
import sys

DASHES = (chr(0x2013), chr(0x2014))
TEXT = (".ts", ".tsx", ".js", ".mjs", ".html", ".css", ".json", ".md", ".txt", ".svg", ".py", ".sh", ".yml", ".conf")
NOWIN = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}


def fail(msg):
    print("GATE FAIL: " + msg, file=sys.stderr)
    sys.exit(1)


def term_pattern():
    terms_file = pathlib.Path(os.path.expanduser("~/.clovercroft-identity-terms"))
    if not terms_file.is_file():
        fail("identity term list %s is missing" % terms_file)
    terms = [t.strip().lower() for t in terms_file.read_text(encoding="utf-8").splitlines() if t.strip()]
    if not terms:
        fail("identity term list is empty")
    # Whole words only, so 'rotateOnAxis' in three.js does not match a short term.
    return re.compile(r"\b(?:" + "|".join(re.escape(t) for t in terms) + r")\b", re.I)


def scan_files(root, pat, suffixes):
    n = 0
    for f in pathlib.Path(root).rglob("*"):
        if f.is_file() and f.suffix in suffixes and "node_modules" not in f.parts:
            n += 1
            if pat.search(f.read_text(encoding="utf-8", errors="replace")):
                fail("identity term in %s (term not printed)" % f)
    return n


def main():
    pat = term_pattern()
    if sys.argv[1] == "--tree":
        n = scan_files(sys.argv[2], pat, TEXT)
        print("ok   tree scan: %d files, no identity terms" % n)
        return

    base = sys.argv[1]
    diff = subprocess.run(
        ["git", "diff", "-U0", base + "...HEAD"], capture_output=True, check=True, **NOWIN
    ).stdout.decode("utf-8", "replace")
    added = [l[1:] for l in diff.splitlines() if l.startswith("+") and not l.startswith("+++")]
    for line in added:
        if any(d in line for d in DASHES):
            fail("en or em dash in an added line: " + line.strip()[:120])
        if pat.search(line):
            fail("identity term in an added line (term not printed)")

    if not pathlib.Path("dist").is_dir():
        fail("dist/ missing: build first")
    scan_files("dist", pat, (".js", ".html", ".css", ".json", ".txt", ".svg"))
    print("ok   scans: dashes, identity (%d added lines, dist)" % len(added))


if __name__ == "__main__":
    main()
