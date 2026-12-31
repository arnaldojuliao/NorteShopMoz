#!/usr/bin/env python3
"""Varredura determinística de padrões de segredos em ficheiros tracked.

Complementa o TruffleHog (que no CI só bloqueia em resultados verificados):
deteta chaves/tokens/URIs com credenciais de fornecedores usados pelo projeto,
mesmo quando não são verificáveis online. Não imprime valores encontrados.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAX_BYTES = 2_000_000

EXCLUDED_PREFIXES = (
    "backend/src/test/",
    "frontend/tests/",
    ".github/scripts/",
)
EXCLUDED_PATH_RE = re.compile(
    r"(^|/)(?:.*\.(?:test|spec)\.(?:[cm]?[jt]sx?)|package-lock\.json|pnpm-lock\.yaml)$"
)

# Valores manifestamente de exemplo/teste/placeholders públicos documentados.
PLACEHOLDER_RE = re.compile(
    r"(?i)("
    r"troque|substitua|your[_-]|example|placeholder|change[_-]?me|seu[_-]|sua[_-]|"
    r"xxx|\$\{|\{\{|<[^>]+>|dummy|fake|sample|mock|ci-placeholder|"
    r"test[-_]?secret|token-da-meta|password-123|pass@123|login@123|"
    r"correct@123|segredo@123|admin@2026|dev-secret|s3cr3t|se,ret@pass|"
    r"\[YOUR-PASSWORD\]|password\b|senha\b|user:pass\b|dbpass|exemplo\.com|"
    r"segredo_de_teste|host:5432/db"
    r")"
)

PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("private_key", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("stripe_live_key", re.compile(r"\b(?:sk|rk)_live_[A-Za-z0-9]{8,}")),
    ("resend_api_key", re.compile(r"\bre_[A-Za-z0-9_]{20,}")),
    (
        "github_token",
        re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})"),
    ),
    ("aws_access_key", re.compile(r"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}")),
    ("supabase_secret", re.compile(r"\bsb_secret_[A-Za-z0-9_-]{16,}")),
    ("debitopay_key", re.compile(r"\bsk_(?:live|sandbox)_[A-Za-z0-9_-]{16,}")),
    (
        "db_uri_with_password",
        re.compile(r"\b(?:postgres(?:ql)?|mysql|mariadb)://[^\s:/@]+:[^\s@]+@[^\s]+", re.I),
    ),
    (
        "redis_uri_with_password",
        re.compile(r"\brediss?://[^\s:/@]*:[^\s@]+@[^\s]+", re.I),
    ),
    ("cloudinary_uri", re.compile(r"\bcloudinary://[^\s]+")),
    (
        "vapid_private_key_assignment",
        re.compile(r"(?i)VAPID_PRIVATE_KEY\s*[=:]\s*[\"']?([A-Za-z0-9_\-]{25,})"),
    ),
]


def tracked_files() -> list[str]:
    out = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
    return [p for p in out.decode("utf-8", errors="replace").split("\0") if p]


def should_skip(path: str) -> bool:
    if path.startswith(EXCLUDED_PREFIXES):
        return True
    return bool(EXCLUDED_PATH_RE.search(path))


def main() -> int:
    findings: list[tuple[str, int, str]] = []
    for rel in tracked_files():
        if should_skip(rel):
            continue
        fp = ROOT / rel
        try:
            if not fp.is_file() or fp.stat().st_size > MAX_BYTES:
                continue
            raw = fp.read_bytes()
            if b"\x00" in raw[:4096]:
                continue
            text = raw.decode("utf-8")
        except (OSError, UnicodeDecodeError):
            continue

        for lineno, line in enumerate(text.splitlines(), 1):
            for name, pattern in PATTERNS:
                for match in pattern.finditer(line):
                    value = match.group(1) if match.lastindex else match.group(0)
                    if PLACEHOLDER_RE.search(value) or PLACEHOLDER_RE.search(match.group(0)):
                        continue
                    findings.append((rel, lineno, name))
                    break

    if findings:
        print("Potenciais segredos em ficheiros tracked (valores omitidos):", file=sys.stderr)
        for rel, lineno, name in findings:
            print(f"  {rel}:{lineno}: {name}", file=sys.stderr)
        return 1

    print(f"OK: nenhum padrão de segredo de alto sinal em {len(tracked_files())} ficheiros tracked.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
