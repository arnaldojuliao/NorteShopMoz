#!/usr/bin/env bash
set -euo pipefail
umask 077

# Renova certificados certbot (webroot definido na config de cada certificado)
# e executa o deploy-hook que valida e recarrega o nginx.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK="$SCRIPT_DIR/certbot-deploy-hook.sh"

if ! command -v certbot >/dev/null 2>&1; then
    echo "[certbot-renew] ERRO: certbot não está instalado." >&2
    exit 1
fi
if [[ ! -x "$HOOK" ]]; then
    echo "[certbot-renew] ERRO: hook não executável: $HOOK" >&2
    exit 1
fi

exec certbot renew --non-interactive --deploy-hook "$HOOK"
