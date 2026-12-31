#!/usr/bin/env python3
"""Reject real secrets in tracked files of this public repository.

The tracked ``.env`` intentionally holds only the public backend URL and
publishable key that published builds need (see AGENTS.md). This guard keeps
that true: it fails CI when a tracked file contains a high-confidence secret
pattern, or when a tracked ``.env*`` file declares any variable outside the
public allowlist. Findings report file, line and rule only -- never the value.
"""

from __future__ import annotations

import base64
import binascii
import json
import re
import subprocess
import sys
from pathlib import Path

# The only variables allowed in a tracked .env* file: public build config.
PUBLIC_ENV_VARS = {
    "SUPABASE_PROJECT_ID",
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_URL",
    "VITE_SUPABASE_PROJECT_ID",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_URL",
}

SECRET_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("private key block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----")),
    ("Supabase secret key", re.compile(r"\bsb_secret_[A-Za-z0-9_-]{10,}")),
    ("Supabase access token", re.compile(r"\bsbp_[a-f0-9]{32,}")),
    ("GitHub token", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}")),
    ("GitHub fine-grained token", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Stripe live secret", re.compile(r"\bsk_live_[A-Za-z0-9]{16,}")),
    ("Slack token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{30,}")),
]

JWT_RE = re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")
ENV_LINE_RE = re.compile(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=")


def jwt_is_service_role(token: str) -> bool:
    """True when a JWT payload claims the privileged service_role."""
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload))
    except (ValueError, binascii.Error, IndexError):
        return False
    return isinstance(claims, dict) and claims.get("role") == "service_role"


def scan_text(path: str, text: str) -> list[str]:
    findings: list[str] = []
    is_env = Path(path).name.startswith(".env")
    for number, line in enumerate(text.splitlines(), start=1):
        if is_env:
            match = ENV_LINE_RE.match(line)
            if match and match.group(1) not in PUBLIC_ENV_VARS:
                findings.append(
                    f"{path}:{number}: variable {match.group(1)} is not in the "
                    "public .env allowlist (secrets belong in the platform secret store)"
                )
        for rule, pattern in SECRET_PATTERNS:
            if pattern.search(line):
                findings.append(f"{path}:{number}: possible {rule} in tracked file")
        for token in JWT_RE.findall(line):
            if jwt_is_service_role(token):
                findings.append(f"{path}:{number}: possible service_role JWT in tracked file")
    return findings


def tracked_files(root: Path) -> list[Path]:
    output = subprocess.run(
        ["git", "ls-files", "-z"], cwd=root, capture_output=True, check=True
    ).stdout
    return [root / name.decode() for name in output.split(b"\0") if name]


def main(argv: list[str]) -> int:
    root = Path(__file__).resolve().parent.parent
    files = [Path(arg) for arg in argv] if argv else tracked_files(root)
    findings: list[str] = []
    for file in files:
        try:
            text = file.read_text(encoding="utf-8", errors="strict")
        except (OSError, UnicodeDecodeError):
            continue  # binary or unreadable: nothing textual to leak here
        label = str(file.relative_to(root)) if file.is_relative_to(root) else file.name
        findings.extend(scan_text(label, text))
    if findings:
        print("Secret guard failed. Remove the secret, rotate it if it was ever "
              "pushed, and keep only public build config in tracked files:")
        for finding in findings:
            print(f"  {finding}")
        return 1
    print(f"Secret guard passed: {len(files)} file(s) scanned, no secret pattern found.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
