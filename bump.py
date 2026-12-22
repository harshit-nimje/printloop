#!/usr/bin/env python3
"""bump.py <version> <body-file>  — run scripts/bump.mjs, replace the skeleton changelog it inserted, then
regenerate the in-app release notes from the README."""
import re, subprocess, sys, pathlib

ver = sys.argv[1]
body = pathlib.Path(sys.argv[2]).read_text().strip()
r = subprocess.run(["node", "scripts/bump.mjs", ver], capture_output=True, text=True)
print(r.stdout.strip() or r.stderr.strip())

head = f"## What's new in {ver}\n"
# 8.1.10 — the body is a changelog entry, and an entry already has its heading. Writing one that starts with the
# heading put it in the file twice — `## What's new in 8.1.4` immediately followed by `## What's new in 8.1.4`, four
# releases running (8.1.4, 8.1.7, 8.1.8, 8.1.9) on the repo's front page. test/version.test.mjs read the first
# heading, matched it, and passed. The heading is the script's job, so it is stripped from the body.
body = re.sub(r"\A#{2,}\s+What's new in\s+\d+\.\d+\.\d+\s*\n+", "", body).strip()
if not body:
    sys.exit("the body file is empty once its heading is removed")

md = pathlib.Path("README.md")
s = md.read_text()
n = s.count(head)
if n == 0:
    sys.exit(f"README.md has no '{head.strip()}' heading — bump.mjs did not insert its skeleton")
if n > 1:
    sys.exit(f"README.md has {n} '{head.strip()}' headings; collapse them to one before filling the section")
i = s.index(head)
# the section runs to the next release heading, or to the end of the file if this is the oldest one. The old
# `s.index(...) + 1` raised ValueError on that second case instead of writing the last section.
nxt = s.find("\n## What's new in ", i + len(head))
j = len(s) if nxt < 0 else nxt + 1
s = s[:i] + head + "\n" + body + "\n\n" + s[j:]
md.write_text(s)
print(f"README section for {ver} written ({len(body)} chars)")

# 8.1.14 — pages/changelog.js is the sheet the app draws when the version line in Profile is held. It is generated
# from the README section just written, so a release that skips this leaves the sheet showing the previous one, and
# test/changelog.test.mjs fails the build. Run it here rather than in CI: the deploy runs tests, not a build.
r = subprocess.run(["node", "scripts/changelog.mjs"], capture_output=True, text=True)
print(r.stdout.strip() or r.stderr.strip())
if r.returncode:
    sys.exit("scripts/changelog.mjs failed — the app's release notes are stale")
