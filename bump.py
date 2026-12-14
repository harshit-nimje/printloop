#!/usr/bin/env python3
"""bump.py <version> <body-file>  — run scripts/bump.mjs, then replace the skeleton changelog it inserted."""
import subprocess, sys, pathlib

ver, body = sys.argv[1], pathlib.Path(sys.argv[2]).read_text().strip()
r = subprocess.run(["node", "scripts/bump.mjs", ver], capture_output=True, text=True)
print(r.stdout.strip() or r.stderr.strip())
md = pathlib.Path("README.md")
s = md.read_text()
head = f"## What's new in {ver}\n"
i = s.index(head)
j = s.index("\n## What's new in ", i + 1) + 1
s = s[:i] + head + "\n" + body + "\n\n" + s[j:]
md.write_text(s)
print(f"README section for {ver} written ({len(body)} chars)")
