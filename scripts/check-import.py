#!/usr/bin/env python3
"""Read-only, redacted checks for the initial product import. No network access."""

import hashlib
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "ahnyarhouse_pos"
SOURCE_COMMIT = "733cd8749b5ba7cd35300954160d71e8389c9f91"
IMPORT_COMMIT = "a737b9bb8643916d9cc70241f2e1854951dcaa18"
PRODUCT_REMOTE = "https://github.com/RizzRioo06/pos-platform.git"
errors = []


def git(*args, cwd=ROOT, binary=False, input=None):
    return subprocess.check_output(
        ["git", *args], cwd=cwd, input=input, text=not binary
    )


def fail(path, category):
    errors.append(f"{path}: {category}")


def digest(data):
    return hashlib.sha256(data).hexdigest()


SECRET_PATTERNS = {
    "private key": rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----",
    "provider token": rb"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{15,}|sk-(?:proj-)?[A-Za-z0-9_-]{30,})",
    "literal JWT": rb"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",
    "password hash": rb"\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}",
}


def scan(path, data):
    for category, pattern in SECRET_PATTERNS.items():
        if re.search(pattern, data):
            fail(path, category)


# Explicitly public credentials requested for the dedicated local demo. Match only
# these two reviewed values by digest, and only password fields in this one file.
# Other source literals and all secret-pattern/history checks remain unchanged.
PUBLIC_DEMO_PASSWORD_DIGESTS = {
    "ddfa08f04ffbedd937ce079026ead9826c0f4572feee5e45ff2a66d058c0c9d5",
    "f3f9bffdbf796db8c1a350dc869f304fb6b2b7cbb48431271049b6332d2bbcd2",
}


def source_literal_data(path, data):
    if path != "backend_pos/src/demo/credentials.ts":
        return data
    matches = list(re.finditer(rb'\bpassword:\s*"([^\"]*)"', data))
    if len(matches) != 2 or {digest(match.group(1)) for match in matches} != PUBLIC_DEMO_PASSWORD_DIGESTS:
        fail(path, "public demo credential values require explicit review")
        return data
    return re.sub(rb'\bpassword:\s*"([^\"]*)"', b'password: "[INTENTIONALLY_PUBLIC_DEMO_ONLY]"', data)


manifest = json.loads((ROOT / "docs/source-import-manifest.json").read_text())
rows = manifest["files"]
assert manifest["source_commit"] == SOURCE_COMMIT
assert len(rows) == len({row["path"] for row in rows}) == 534
assert git("remote").splitlines() == ["origin"]
assert git("remote", "get-url", "--push", "origin").strip() == PRODUCT_REMOTE

if REFERENCE.is_dir():
    assert git("rev-parse", "HEAD", cwd=REFERENCE).strip() == SOURCE_COMMIT
    assert not git("status", "--porcelain", cwd=REFERENCE).strip()
    source_paths = set(git("ls-files", cwd=REFERENCE).splitlines())
    assert source_paths == {row["path"] for row in rows}

# Derive sensitive source literals locally so the checker never republishes them.
client_literals = []
if REFERENCE.is_dir():
    public_source = (REFERENCE / "frontend_pos/src/features/customer/publicMenu.ts").read_text()
    client_literals.extend(re.findall(r'\b(?:phone|lineId):\s*"([^"]+)"', public_source))
    client_literals.extend(re.findall(r"\d+\.\d+%2C\d+\.\d+", public_source))
    client_literals.extend(re.findall(r"[?&]id=(\d+)", public_source))
    featured_source = (REFERENCE / "frontend_pos/src/features/customer/showcase.ts").read_text()
    client_literals.extend(re.findall(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", featured_source))
    seeded_reference = json.loads((REFERENCE / "SEEDED_DATA_REFERENCE.json").read_text())
    client_literals.append(seeded_reference["seededData"]["admin"]["password"])
    seed_source = (REFERENCE / "backend_pos/prisma/seed.ts").read_text()
    client_literals.extend(re.findall(r'ADMIN_PASSWORD\s*=\s*process\.env\.ADMIN_PASSWORD\s*\?\?\s*"([^"]+)"', seed_source))
    client_literals.extend(re.findall(r'bcrypt.hash\("([^"]+)",\s*10\)', seed_source))

import_paths = set(git("ls-tree", "-r", "--name-only", IMPORT_COMMIT).splitlines())

for row in rows:
    path = row["path"]
    if REFERENCE.is_dir():
        original = (REFERENCE / path).read_bytes()
        if digest(original) != row["source_sha256"]:
            fail(path, "reference hash changed")
    if row["status"] == "excluded":
        if path in import_paths and path not in ("README.md", "CONTRIBUTING.md"):
            fail(path, "excluded source artifact present")
        continue
    if path not in import_paths:
        fail(path, "retained file missing")
        continue
    actual = digest(git("show", f"{IMPORT_COMMIT}:{path}", binary=True))
    if actual != row["product_sha256"]:
        fail(path, "initial import snapshot hash differs from manifest")
    if row["status"] == "copied" and actual != row["source_sha256"]:
        fail(path, "unchanged import differs from source")

migrations = [r for r in rows if "/migrations/" in r["path"] and r["path"].endswith(".sql")]
assert len(migrations) == 46
assert all(r["status"] == "copied" for r in migrations)
assert next(r for r in rows if r["path"] == "LICENSE")["status"] == "copied"
for row in migrations + [r for r in rows if r["path"] == "LICENSE"]:
    current = ROOT / row["path"]
    if not current.is_file() or digest(current.read_bytes()) != row["source_sha256"]:
        fail(row["path"], "applied migration or license changed")

paths = git("ls-files", "--cached", "--others", "--exclude-standard", "-z").split("\0")
deleted = set(filter(None, git("ls-files", "--deleted", "-z").split("\0")))
paths = sorted(set(filter(None, paths)) - deleted)
assert "ahnyarhouse_pos/" not in paths
for path in paths:
    p = ROOT / path
    if not p.is_file():
        fail(path, "unexpected non-file entry")
        continue
    if path.startswith(("ahnyarhouse_pos/", "docs/investigations/", "README_IMAGES/", "server/")):
        fail(path, "excluded client/reference directory")
    if path.startswith("backend_pos/public/uploads/") and path != "backend_pos/public/uploads/.gitkeep":
        fail(path, "runtime upload")
    if p.name.startswith(".env") and p.name not in (".env.example", ".env.test.example"):
        fail(path, "private environment file")
    if p.suffix.lower() in (".jks", ".keystore", ".p12", ".pfx", ".pem", ".key", ".dump", ".bak"):
        fail(path, "private key or backup artifact")
    data = p.read_bytes()
    scan(path, data)
    literal_data = source_literal_data(path, data)
    if any(value.encode() in literal_data for value in client_literals if value):
        fail(path, "source credential, contact, location, or production item literal")
    if path.startswith(("frontend_pos/", "backend_pos/", ".github/")):
        normalized = data.decode("utf-8", errors="replace").replace("\\.", ".")
        if re.search(r"(?:https?|wss?)://[^\s\x22\x27`<>]*ahnyarhouse[.]com|(?:admin|api)(?:2)?[.]ahnyarhouse[.]com", normalized, re.I):
            fail(path, "client origin")
    if (p.suffix == ".xml" and "/android/" in path) or p.suffix == ".svg":
        try:
            ET.fromstring(data)
        except ET.ParseError:
            fail(path, "invalid XML/vector asset")

for asset in ("product-placeholder.svg", "showcase-placeholder.svg"):
    assert (ROOT / "frontend_pos/public" / asset).is_file()
for path in paths:
    if path.endswith((".tsx", ".ts", ".html")):
        text = (ROOT / path).read_text()
        for asset in re.findall(r'(?:src|href)="/([^"?]+\.(?:svg|png|jpg))"', text):
            if not asset.startswith("uploads/") and not (ROOT / "frontend_pos/public" / asset).is_file():
                fail(path, "static asset reference missing")

if "--staged" in sys.argv:
    index_paths = set(filter(None, git("ls-files", "-z").split("\0")))
    if index_paths != set(paths):
        fail("index", "staged path set differs from reviewed product files")
    for path in sorted(index_paths):
        staged = git("show", f":{path}", binary=True)
        scan(f"index/{path}", staged)
        if staged != (ROOT / path).read_bytes():
            fail(path, "staged content differs from reviewed file")

# Scan every reachable product blob and commit, including historical versions.
objects = git("rev-list", "--objects", "--all").splitlines()
payload = "\n".join(row.split(" ", 1)[0] for row in objects) + "\n"
raw = git("cat-file", "--batch", binary=True, input=payload.encode())
position = 0
scanned = 0
while position < len(raw):
    end = raw.index(b"\n", position)
    oid, kind, size = raw[position:end].decode().split()
    start = end + 1
    position = start + int(size) + 1
    if kind in ("blob", "commit"):
        scanned += 1
        scan(f"history/{oid[:12]}", raw[start : position - 1])

if errors:
    print("Import verification failed (matched values withheld):")
    print("\n".join(errors))
    sys.exit(1)

print(f"PASS: import snapshot accounts for {len(rows)} source files; 46 migrations and LICENSE verified.")
print(f"PASS: {len(paths)} product files and {scanned} reachable history objects checked; no values disclosed.")
print("PASS: excluded artifacts absent, product remote correct, XML/vector assets parse.")
print("Scope: selected secret patterns only; not a comprehensive security clearance.")
