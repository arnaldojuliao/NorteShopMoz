#!/usr/bin/env bash
set -euo pipefail
umask 077

# NorteShopMoz - Restore Script (PostgreSQL LOCAL / self-hosted)
#
# AVISO: produção usa Supabase (PostgreSQL gerido). Este script NÃO restaura o
# Supabase: faz DROP/CREATE DATABASE e usa pg_isready em host/porta — operações
# que o pooler gerido não permite. Alvos *.supabase.com/*.supabase.co são
# recusados de propósito. Para o Supabase use o painel (Database > Backups/PITR)
# ou psql contra DB_URL num projeto/base limpo (ver README > Backups).
#
# Uso: ./scripts/restore.sh <backup_file> [target_db] [target_user]
# Segurança: por omissão cria um dump de segurança da BD alvo antes de a apagar
# (SKIP_PRE_RESTORE_BACKUP=1 para saltar, NÃO recomendado), aborta em qualquer
# erro SQL (ON_ERROR_STOP / --exit-on-error) e valida tabelas + Flyway history.

BACKUP_FILE="${1:-}"
DB_NAME="${2:-norteshopmoz}"
DB_USER="${3:-norteshopmoz}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_PASSWORD="${DB_PASSWORD:-}"
MIN_TABLES="${MIN_TABLES:-1}"
REQUIRE_FLYWAY_HISTORY="${REQUIRE_FLYWAY_HISTORY:-1}"
PRE_RESTORE_BACKUP_DIR="${PRE_RESTORE_BACKUP_DIR:-/backups/norteshop}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')]${NC} $1"; }
warn() { echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1"; }
error() { echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" >&2; }

host_lower="${DB_HOST,,}"
if [[ "$host_lower" == *supabase.co* || "$host_lower" == *supabase.com* || "$host_lower" == *pooler.supabase* ]]; then
    error "restore.sh não suporta o PostgreSQL gerido do Supabase (alvo: ${DB_HOST})."
    error "Use o painel do Supabase (Backups/PITR) ou psql contra DB_URL num projeto/base limpo."
    exit 1
fi

if [[ -z "${BACKUP_FILE}" ]]; then
    error "Uso: $0 <backup_file> [target_db] [target_user]"
    error "Exemplo: $0 /backups/norteshop/norteshop_full_20260825_120000.sql.gz norteshopmoz norteshopmoz"
    exit 1
fi
if [[ ! -f "${BACKUP_FILE}" || ! -r "${BACKUP_FILE}" ]]; then
    error "Arquivo de backup não encontrado/legível: ${BACKUP_FILE}"
    exit 1
fi
if [[ ! "$DB_NAME" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    error "Nome de base inválido: ${DB_NAME} (use letras, números e underscore)."
    exit 1
fi
if [[ ! "$DB_USER" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    error "Utilizador inválido: ${DB_USER}."
    exit 1
fi
if [[ ! "$DB_PORT" =~ ^[0-9]{1,5}$ ]]; then
    error "Porta inválida: ${DB_PORT}."
    exit 1
fi

if [[ -z "${PGPASSWORD:-}" && -n "$DB_PASSWORD" ]]; then
    export PGPASSWORD="$DB_PASSWORD"
fi
if [[ -z "${PGPASSWORD:-}" && ! -f "${HOME}/.pgpass" ]]; then
    warn "PGPASSWORD não definido e ~/.pgpass inexistente: o psql/pg_restore podem pedir password."
fi

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/nsm-restore.XXXXXX")"
cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT
RESTORE_INPUT="${WORK_DIR}/restore.input"

log "Iniciando restore do backup: ${BACKUP_FILE}"
log "Banco alvo: ${DB_NAME} | Usuário: ${DB_USER} | Host: ${DB_HOST}:${DB_PORT}"

log "Preparando/verificando integridade do backup..."
if gzip -t "${BACKUP_FILE}" 2>/dev/null; then
    gunzip -c "${BACKUP_FILE}" > "${RESTORE_INPUT}"
else
    cp "${BACKUP_FILE}" "${RESTORE_INPUT}"
fi
chmod 600 "${RESTORE_INPUT}"
if [[ ! -s "${RESTORE_INPUT}" ]]; then
    error "Backup vazio ou inválido: ${BACKUP_FILE}"
    exit 1
fi

log "Verificando conexão com banco..."
if ! pg_isready -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "postgres" -q; then
    error "Não foi possível conectar ao PostgreSQL em ${DB_HOST}:${DB_PORT}"
    exit 1
fi

if [[ "${FORCE:-0}" != "1" ]]; then
    warn "ATENÇÃO: Esta operação vai SUBSTITUIR o banco de dados '${DB_NAME}'!"
    warn "Todos os dados atuais serão PERDIDOS (será criado dump de segurança antes)."
    read -r -p "Tem certeza que deseja continuar? (digite 'SIM' para confirmar): " CONFIRM
    if [[ "${CONFIRM}" != "SIM" ]]; then
        log "Operação cancelada pelo usuário."
        exit 0
    fi
fi

if [[ "${SKIP_PRE_RESTORE_BACKUP:-0}" != "1" ]]; then
    mkdir -p -m 700 "${PRE_RESTORE_BACKUP_DIR}"
    chmod 700 "${PRE_RESTORE_BACKUP_DIR}" 2>/dev/null || true
    PRE_BACKUP_FILE="${PRE_RESTORE_BACKUP_DIR}/pre-restore_${DB_NAME}_$(date +%Y%m%d_%H%M%S).dump.gz"
    log "Criando dump de segurança da BD alvo antes de apagar: ${PRE_BACKUP_FILE}"
    if ! pg_dump -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -Fc 2>/dev/null | gzip -9 > "${PRE_BACKUP_FILE}.tmp"; then
        rm -f "${PRE_BACKUP_FILE}.tmp"
        error "Falha ao criar dump de segurança de ${DB_NAME}; restore abortado (use SKIP_PRE_RESTORE_BACKUP=1 para forçar, NÃO recomendado)."
        exit 1
    fi
    if ! gunzip -t "${PRE_BACKUP_FILE}.tmp" 2>/dev/null; then
        rm -f "${PRE_BACKUP_FILE}.tmp"
        error "Dump de segurança inválido; restore abortado."
        exit 1
    fi
    chmod 600 "${PRE_BACKUP_FILE}.tmp"
    mv "${PRE_BACKUP_FILE}.tmp" "${PRE_BACKUP_FILE}"
    log "Dump de segurança guardado: ${PRE_BACKUP_FILE}"
fi

log "Desconectando usuários ativos do banco '${DB_NAME}'..."
psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "postgres" -v ON_ERROR_STOP=1 -v dbname="${DB_NAME}" >/dev/null <<'SQL'
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = :'dbname' AND pid <> pg_backend_pid();
SQL

warn "Removendo/recriando banco de dados '${DB_NAME}'..."
psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "postgres" -v ON_ERROR_STOP=1 \
    -v dbname="${DB_NAME}" -v dbuser="${DB_USER}" >/dev/null <<'SQL'
DROP DATABASE IF EXISTS :"dbname";
CREATE DATABASE :"dbname" OWNER :"dbuser";
SQL

log "Restaurando backup..."
if pg_restore --list "${RESTORE_INPUT}" >/dev/null 2>&1; then
    log "Formato custom/tar detetado — pg_restore --exit-on-error"
    pg_restore \
        -h "${DB_HOST}" \
        -p "${DB_PORT}" \
        -U "${DB_USER}" \
        -d "${DB_NAME}" \
        --no-owner \
        --no-privileges \
        --exit-on-error \
        --jobs=4 \
        "${RESTORE_INPUT}"
else
    log "Formato SQL puro — psql ON_ERROR_STOP=1"
    psql \
        -h "${DB_HOST}" \
        -p "${DB_PORT}" \
        -U "${DB_USER}" \
        -d "${DB_NAME}" \
        -v ON_ERROR_STOP=1 \
        --quiet \
        -f "${RESTORE_INPUT}"
fi

log "Validando restore..."
TABLE_COUNT="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -X -t -A \
    -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" | tr -d '[:space:]')"
if [[ ! "$TABLE_COUNT" =~ ^[0-9]+$ ]] || (( TABLE_COUNT < MIN_TABLES )); then
    error "Validação falhou: ${TABLE_COUNT} tabelas em public (mínimo ${MIN_TABLES})."
    exit 1
fi
if [[ "$REQUIRE_FLYWAY_HISTORY" == "1" ]]; then
    FLYWAY_PRESENT="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -X -t -A \
        -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'flyway_schema_history';" | tr -d '[:space:]')"
    if [[ "$FLYWAY_PRESENT" != "1" ]]; then
        error "Validação falhou: flyway_schema_history ausente (defina REQUIRE_FLYWAY_HISTORY=0 se for um dump legado)."
        exit 1
    fi
fi

ROW_COUNT="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -X -t -A \
    -v ON_ERROR_STOP=1 -c "SELECT COALESCE(sum(n_live_tup), 0) FROM pg_stat_user_tables;" | tr -d '[:space:]')"
log "Tabelas restauradas: ${TABLE_COUNT} | Total de linhas (aprox): ${ROW_COUNT}"

log "Atualizando estatísticas..."
psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -X -v ON_ERROR_STOP=1 -c "ANALYZE;" >/dev/null

log "Restore concluído e validado com sucesso!"
log "Banco: ${DB_NAME} | Tabelas: ${TABLE_COUNT} | Linhas: ${ROW_COUNT}"

if [[ -n "${SLACK_WEBHOOK_URL:-}" ]]; then
    payload_file="${WORK_DIR}/slack.json"
    printf '{"text":"Restore concluído: %s -> %s (%s tabelas, %s linhas)"}\n' \
        "${BACKUP_FILE//\\/\\\\}" "${DB_NAME}" "${TABLE_COUNT}" "${ROW_COUNT}" > "$payload_file"
    curl -fsS --max-time 10 -X POST "${SLACK_WEBHOOK_URL}" \
        -H 'Content-Type: application/json' --data-binary "@${payload_file}" > /dev/null \
        || warn "Notificação Slack falhou (restore concluído)."
fi

log "Restore finalizado com sucesso!"
