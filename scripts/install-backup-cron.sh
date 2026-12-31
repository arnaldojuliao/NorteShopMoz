#!/usr/bin/env bash
set -euo pipefail
umask 077

# =============================================================================
# NorteShopMoz — Instala os cron jobs de backup
#
# Uso: sudo ./scripts/install-backup-cron.sh
#
# Gera /etc/cron.d/norteshop-backups sem credenciais nem comandos off-site no
# ficheiro (o backup.sh lê .env.prod diretamente, com permissões 600). O cron
# apenas invoca backup.sh full 30, --verify-only e a limpeza de 30 dias.
# =============================================================================

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="/etc/cron.d/norteshop-backups"
LOG_DIR="${LOG_DIR:-/var/log}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'
log() { echo -e "${GREEN}[cron]${NC} $*"; }
warn() { echo -e "${YELLOW}[cron]${NC} $*"; }
err() { echo -e "${RED}[cron]${NC} $*" >&2; }

sh_quote() {
    local value="$1"
    printf "'%s'" "${value//\'/\'\\\'\'}"
}

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    err "Precisa de root para escrever em /etc/cron.d (use sudo)."
    exit 1
fi

if [[ ! -f "${PROJECT_DIR}/scripts/backup.sh" ]]; then
    err "Não encontrei scripts/backup.sh em ${PROJECT_DIR}."
    exit 1
fi

if [[ "$PROJECT_DIR" == *$'\n'* || "$LOG_DIR" == *$'\n'* ]]; then
    err "Caminhos com quebras de linha não são suportados."
    exit 1
fi

if [[ ! -f "${PROJECT_DIR}/.env.prod" ]]; then
    warn "Não existe ${PROJECT_DIR}/.env.prod — o backup precisa de DB_URL (Supabase) e do destino off-site."
fi

# Carrega .env.prod SEM o executar como shell (mesma política do deploy.sh).
load_env_file() {
    local file="$1" line key value dq='"' sq="'"
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        line="${line#"${line%%[![:space:]]*}"}"
        [[ -z "$line" || "$line" == \#* ]] && continue
        [[ "$line" == export[[:space:]]* ]] && line="${line#export }"
        [[ "$line" == *=* ]] || continue
        key="${line%%=*}"
        value="${line#*=}"
        key="${key//[[:space:]]/}"
        [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
        if [[ ${#value} -ge 2 ]]; then
            if [[ "${value:0:1}" == "$dq" && "${value: -1}" == "$dq" ]]; then value="${value:1:${#value}-2}"; fi
            if [[ "${value:0:1}" == "$sq" && "${value: -1}" == "$sq" ]]; then value="${value:1:${#value}-2}"; fi
        fi
        printf -v "$key" '%s' "$value"
        export "$key"
    done < "$file"
}

ENV_FILE="${PROJECT_DIR}/.env.prod"
if [[ -f "$ENV_FILE" ]]; then
    env_mode="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo '')"
    if [[ "$env_mode" =~ ^[0-7]+$ ]] && (( (8#$env_mode & 077) != 0 )); then
        err "${ENV_FILE} tem permissões ${env_mode}; corrija com: chmod 600 ${ENV_FILE}"
        exit 1
    fi
    load_env_file "$ENV_FILE"
fi

# Backup off-site OBRIGATÓRIO (validado agora; o backup.sh volta a lê-lo do
# .env.prod em runtime, pelo que nenhum segredo/comando é escrito no cron).
if [[ "${SKIP_OFFSITE_BACKUP:-0}" == "1" ]]; then
    warn "SKIP_OFFSITE_BACKUP=1 — vou instalar backups só LOCAIS (NÃO recomendado)."
elif [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
    if ! command -v aws >/dev/null 2>&1; then
        err "BACKUP_S3_BUCKET=${BACKUP_S3_BUCKET} em .env.prod, mas o CLI 'aws' não está instalado."
        err "Instale o awscli e configure credenciais least-privilege (não root) para o utilizador do cron."
        exit 1
    fi
    log "Destino off-site: s3://${BACKUP_S3_BUCKET}"
elif [[ -n "${OFFSITE_BACKUP_CMD:-}" ]]; then
    log "Destino off-site: OFFSITE_BACKUP_CMD (lido do .env.prod em runtime)"
else
    err "Sem destino de backup off-site em ${PROJECT_DIR}/.env.prod."
    err "Defina BACKUP_S3_BUCKET=<bucket> ou OFFSITE_BACKUP_CMD='<comando que recebe o dump em \$1>'."
    err "Um backup só no mesmo VPS não protege contra a perda do host."
    err "Para instalar mesmo assim (NÃO recomendado): SKIP_OFFSITE_BACKUP=1 sudo $0"
    exit 1
fi

BACKUP_DIR_VALUE="${BACKUP_DIR:-/backups/norteshop}"
if [[ "$BACKUP_DIR_VALUE" == *$'\n'* ]]; then
    err "BACKUP_DIR com quebra de linha não é suportado."
    exit 1
fi

log "Caminho do projeto: ${PROJECT_DIR}"
mkdir -p -m 700 "$BACKUP_DIR_VALUE"

script_q="$(sh_quote "${PROJECT_DIR}/scripts/backup.sh")"
logdir_q="$(sh_quote "${LOG_DIR}")"
backupdir_q="$(sh_quote "${BACKUP_DIR_VALUE}")"

tmp_file="$(mktemp "${TARGET}.XXXXXX")"
trap 'rm -f "$tmp_file"' EXIT
cat > "$tmp_file" <<EOF
# NorteShopMoz — backups automáticos (gerado por scripts/install-backup-cron.sh)
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
SHELL=/bin/bash
# O backup.sh lê credenciais/offsite do .env.prod (600); nada de segredos aqui.
MODE=url
ENV_FILE=${PROJECT_DIR}/.env.prod
BACKUP_DIR=${BACKUP_DIR_VALUE}
BACKUP_METRICS_DIR=${BACKUP_METRICS_DIR:-/var/lib/node_exporter/textfile_collector}

# Backup completo diário às 02:30 (tráfego baixo) — DB + uploads + offsite.
30 2 * * * root ${script_q} full 30 >> ${LOG_DIR}/norteshop-backup.log 2>&1

# Verificação diária: dump mais recente existe, é recente (<26h), abre e tem conteúdo.
0 4 * * * root ${script_q} --verify-only >> ${LOG_DIR}/norteshop-verify.log 2>&1

# Limpeza semanal de dumps antigos (retenção principal fica no backup.sh).
0 3 * * 0 root find ${backupdir_q} -maxdepth 1 -type f -name '*.sql.gz' -mtime +30 -delete >> ${LOG_DIR}/norteshop-cleanup.log 2>&1
EOF
chmod 0644 "$tmp_file"
chown root:root "$tmp_file" 2>/dev/null || true
mv -f "$tmp_file" "$TARGET"
trap - EXIT
log "Instalado: ${TARGET} (sem segredos embutidos)"

echo
log "Teste imediato (recomendado):"
echo "  sudo bash ${script_q} full 30"
echo "  sudo bash ${script_q} --verify-only"
echo
warn "Confirme que ${BACKUP_DIR_VALUE} existe e tem espaço: df -h ${BACKUP_DIR_VALUE}"
warn "Para alertas de backup, o node-exporter lê ${BACKUP_METRICS_DIR:-/var/lib/node_exporter/textfile_collector}."
