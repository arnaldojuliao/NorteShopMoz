#!/usr/bin/env bash
set -euo pipefail
umask 077

# Deploy-hook do certbot: valida a configuração do nginx e recarrega-o após
# renovação de certificado. Chamado por scripts/certbot-renew.sh.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
COMPOSE_FILE="${COMPOSE_FILE:-$PROJECT_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.prod}"

if [[ ! -f "$ENV_FILE" ]]; then
    echo "[certbot-hook] ERRO: $ENV_FILE não encontrado." >&2
    exit 1
fi
if [[ -f "$PROJECT_DIR/nginx/.generated/default.conf" ]]; then
    export NGINX_CONF="$PROJECT_DIR/nginx/.generated/default.conf"
fi

compose() { docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }

if compose ps --status running --services 2>/dev/null | grep -qx nginx; then
    compose exec -T nginx nginx -t
    compose exec -T nginx nginx -s reload
    echo "[certbot-hook] nginx validado e recarregado com os certificados renovados."
else
    # Não arrancar o nginx sem o deploy completo; validar a configuração e avisar.
    compose run --rm --no-deps nginx nginx -t
    echo "[certbot-hook] nginx não está em execução; configuração validada (arranca no próximo deploy)."
fi
