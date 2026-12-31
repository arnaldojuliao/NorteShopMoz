#!/usr/bin/env bash
set -euo pipefail
umask 077

# Instala cron diário para renovação certbot com deploy-hook e lock.
# Uso: sudo ./scripts/install-certbot-renew.sh
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="/etc/cron.d/norteshop-certbot"
LOG_DIR="${LOG_DIR:-/var/log}"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    echo "ERRO: precisa de root (use sudo)." >&2
    exit 1
fi
if ! command -v certbot >/dev/null 2>&1; then
    echo "ERRO: certbot não está instalado." >&2
    exit 1
fi
if [[ ! -x "$PROJECT_DIR/scripts/certbot-renew.sh" || ! -x "$PROJECT_DIR/scripts/certbot-deploy-hook.sh" ]]; then
    echo "ERRO: scripts certbot-renew.sh/certbot-deploy-hook.sh ausentes ou sem +x." >&2
    exit 1
fi
if [[ "$PROJECT_DIR" == *$'\n'* || "$LOG_DIR" == *$'\n'* ]]; then
    echo "ERRO: caminhos com quebras de linha não suportados." >&2
    exit 1
fi
sh_quote() { printf "'%s'" "${1//\'/\'\\\'\'}"; }
script_q="$(sh_quote "$PROJECT_DIR/scripts/certbot-renew.sh")"
tmp_file="$(mktemp "${TARGET}.XXXXXX")"
trap 'rm -f "$tmp_file"' EXIT
cat > "$tmp_file" <<EOF
# NorteShopMoz — renovação TLS automática (certbot renew + deploy-hook)
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root flock -n /var/lock/norteshop-certbot-renew.lock /bin/bash ${script_q} >> ${LOG_DIR}/norteshop-certbot.log 2>&1
EOF
chmod 0644 "$tmp_file"
chown root:root "$tmp_file" 2>/dev/null || true
mv -f "$tmp_file" "$TARGET"
trap - EXIT
echo "Instalado: $TARGET (cron diário 03:30; certbot renew + deploy-hook nginx)"
