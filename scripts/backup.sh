#!/usr/bin/env bash
set -euo pipefail
umask 077

# =============================================================================
# NorteShopMoz — Backup da base de dados + uploads locais
#
# Uso:
#   ./scripts/backup.sh                       # dump completo + uploads, retenção 7 dias
#   ./scripts/backup.sh full 30               # completo, mantém 30 dias
#   ./scripts/backup.sh --verify-only         # verifica o último dump e sai
#
# Variáveis de ambiente:
#   MODE            url (omissão) | docker | host
#                   url    → pg_dump contra DB_URL (Supabase Session Pooler ou
#                            JDBC). Usa o pg_dump do host ou, na falta dele, a
#                            imagem PG_DUMP_IMAGE via Docker.
#                   docker → dump DENTRO de um contentor PostgreSQL local/
#                            self-hosted (COMPOSE_FILE/DB_SERVICE apontados
#                            para esse stack; não se aplica ao Supabase);
#                   host   → pg_dump do host com DB_HOST/DB_PORT/DB_USER/DB_NAME
#                            (requer PGPASSWORD ou ~/.pgpass).
#   ENV_FILE        (omissão <repo>/.env.prod) — lido em modo seguro (nunca é
#                   executado como shell); variáveis já no ambiente ganham.
#   DB_URL          connection string do Supabase (modo url); pode incluir a
#                   password ou usar DB_PASSWORD/PGPASSWORD.
#   DB_NAME/DB_USER/DB_PASSWORD, DB_HOST/DB_PORT (modo host)
#   PG_DUMP_IMAGE   (omissão postgres:17-alpine) — usada se não houver pg_dump
#   COMPOSE_FILE, DB_SERVICE (modo docker)
#   BACKUP_DIR      (omissão /backups/norteshop; criado 700, ficheiros 600)
#   BACKUP_UPLOADS  (omissão 1) — inclui volume uploads da API no backup
#   BACKUP_S3_BUCKET   destino OFF-SITE (OBRIGATÓRIO — requer o CLI 'aws')
#                      ou OFFSITE_BACKUP_CMD='<comando que recebe o dump em $1>'
#   SKIP_OFFSITE_BACKUP=1  permite um backup só LOCAL (NÃO recomendado)
#   MAX_BACKUP_AGE_HOURS  idade máxima aceite por --verify-only (omissão 26)
#   BACKUP_METRICS_DIR    diretório textfile do node-exporter
#                         (omissão /var/lib/node_exporter/textfile_collector)
#   SLACK_WEBHOOK_URL (opcional; falha de notificação não invalida o backup)
#
# Nota: "incremental" não existe no PostgreSQL sem WAL archiving. Este script faz
# sempre dump completo; --verify-only confirma idade, integridade e conteúdo.
# =============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# Carrega variáveis do .env.prod SEM executar o ficheiro. Só preenche o que não
# vier já definido no ambiente (um override explícito do cron/shell ganha).
load_env_defaults() {
    local file="$1" line key value dq='"' sq="'"
    [[ -f "$file" ]] || return 0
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
        [[ -n "${!key+x}" ]] && continue
        if [[ ${#value} -ge 2 ]]; then
            if [[ "${value:0:1}" == "$dq" && "${value: -1}" == "$dq" ]]; then value="${value:1:${#value}-2}"; fi
            if [[ "${value:0:1}" == "$sq" && "${value: -1}" == "$sq" ]]; then value="${value:1:${#value}-2}"; fi
        fi
        printf -v "$key" '%s' "$value"
        export "$key"
    done < "$file"
}

# Decodifica %XX de user/password da URI (o '+' é literal em passwords).
percent_decode() {
    local input="$1" output="" hex
    while [[ "$input" == *%* ]]; do
        output+="${input%%\%*}"
        input="${input#*\%}"
        if [[ "${input:0:2}" =~ ^[0-9A-Fa-f]{2}$ ]]; then
            printf -v hex '\\x%s' "${input:0:2}"
            output+="$(printf '%b' "$hex")"
            input="${input:2}"
        else
            output+='%'
        fi
    done
    printf '%s%s' "$output" "$input"
}

# Prepara alvo do pg_dump sem password na linha de comando. Aceita a URI do
# Supabase ou JDBC; DB_USER/DB_PASSWORD explícitos ganham à URI.
# Resultado em NSM_PG_URL / NSM_PG_USER / NSM_PG_PASSWORD.
prepare_pg_dump_target() {
    NSM_PG_URL="${DB_URL#jdbc:}"
    NSM_PG_USER=""
    NSM_PG_PASSWORD=""
    local scheme="" userinfo="" rest="" uri_user="" uri_pass=""
    if [[ "$NSM_PG_URL" =~ ^(postgres|postgresql)://([^/@]*)@(.*)$ ]]; then
        scheme="${BASH_REMATCH[1]}"
        userinfo="${BASH_REMATCH[2]}"
        rest="${BASH_REMATCH[3]}"
        NSM_PG_URL="${scheme}://${rest}"
        uri_user="${userinfo%%:*}"
        if [[ "$userinfo" == *:* ]]; then
            uri_pass="${userinfo#*:}"
        fi
        uri_user="$(percent_decode "$uri_user")"
        uri_pass="$(percent_decode "$uri_pass")"
    fi
    NSM_PG_USER="${DB_USER:-$uri_user}"
    NSM_PG_PASSWORD="${DB_PASSWORD:-$uri_pass}"
}

ENV_FILE="${ENV_FILE:-${PROJECT_DIR}/.env.prod}"
load_env_defaults "$ENV_FILE"

BACKUP_DIR="${BACKUP_DIR:-/backups/norteshop}"
MODE="${MODE:-url}"
COMPOSE_FILE="${COMPOSE_FILE:-${PROJECT_DIR}/docker-compose.prod.yml}"
DB_SERVICE="${DB_SERVICE:-db}"
DB_NAME="${DB_NAME:-norteshopmoz}"
DB_USER="${DB_USER:-postgres}"
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-5432}"
DB_URL="${DB_URL:-}"
PG_DUMP_IMAGE="${PG_DUMP_IMAGE:-postgres:17-alpine}"
MAX_BACKUP_AGE_HOURS="${MAX_BACKUP_AGE_HOURS:-26}"
BACKUP_UPLOADS="${BACKUP_UPLOADS:-1}"
BACKUP_METRICS_DIR="${BACKUP_METRICS_DIR:-/var/lib/node_exporter/textfile_collector}"
METRICS_FILE="${BACKUP_METRICS_FILE:-${BACKUP_METRICS_DIR}/norteshop_backup.prom}"
LOCK_FILE="${BACKUP_LOCK_FILE:-${BACKUP_DIR}/.backup.lock}"
START_EPOCH="$(date +%s)"
DB_TMP=""
UPLOADS_TMP=""
FINISHED=0

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${GREEN}[$(date '+%Y-%m-%d %H:%M:%S')]${NC} $1"; }
warn() { echo -e "${YELLOW}[$(date '+%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1"; }
error() { echo -e "${RED}[$(date '+%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" >&2; }

# Ficheiro de segredos não pode ser legível por grupo/outros.
check_env_permissions() {
    local file="$1" mode
    [[ -f "$file" ]] || return 0
    mode="$(stat -c '%a' "$file" 2>/dev/null || echo '')"
    if [[ "$mode" =~ ^[0-7]+$ ]] && (( (8#$mode & 077) != 0 )); then
        error "${file} tem permissões ${mode} (grupo/outros com acesso). Execute: chmod 600 ${file}"
        exit 1
    fi
}
check_env_permissions "$ENV_FILE"

ensure_backup_dir() {
    if [[ ! -d "$BACKUP_DIR" ]]; then
        mkdir -p -m 700 "$BACKUP_DIR"
    fi
    chmod 700 "$BACKUP_DIR" 2>/dev/null || true
}

LAST_SUCCESS_TS="$(awk '/^nsm_backup_last_success_timestamp_seconds / {print $2; exit}' "$METRICS_FILE" 2>/dev/null || true)"
case "$LAST_SUCCESS_TS" in
    ''|*[!0-9.]*) LAST_SUCCESS_TS="" ;;
esac

write_metrics() {
    local success="$1" duration="$2" size="${3:-0}" tmp
    [[ -d "$BACKUP_METRICS_DIR" ]] || mkdir -p -m 755 "$BACKUP_METRICS_DIR" 2>/dev/null || true
    [[ -d "$BACKUP_METRICS_DIR" ]] || return 0
    chmod 755 "$BACKUP_METRICS_DIR" 2>/dev/null || true
    tmp="${METRICS_FILE}.tmp.$$"
    {
        if [[ -n "$LAST_SUCCESS_TS" ]]; then
            printf 'nsm_backup_last_success_timestamp_seconds %s\n' "$LAST_SUCCESS_TS"
        fi
        printf 'nsm_backup_last_attempt_timestamp_seconds %s\n' "$(date +%s)"
        printf 'nsm_backup_last_attempt_success %s\n' "$success"
        printf 'nsm_backup_last_duration_seconds %s\n' "$duration"
        printf 'nsm_backup_last_size_bytes %s\n' "$size"
    } > "$tmp" 2>/dev/null || return 0
    chmod 644 "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$METRICS_FILE" 2>/dev/null || rm -f "$tmp" 2>/dev/null || true
}

cleanup() {
    local rc=$?
    [[ -n "${DB_TMP:-}" ]] && rm -f "$DB_TMP"
    [[ -n "${UPLOADS_TMP:-}" ]] && rm -f "$UPLOADS_TMP"
    if (( rc != 0 && FINISHED == 0 )); then
        write_metrics 0 "$(( $(date +%s) - START_EPOCH ))" 0 || true
    fi
    exit "$rc"
}
trap cleanup EXIT

# -----------------------------------------------------------------------------
# --verify-only: confirma que o dump mais recente existe, é recente, abre e tem
# conteúdo. O cron usa-o como teste de fumo.
# -----------------------------------------------------------------------------
verify_only() {
    local target="${1:-}" require_fresh="${2:-1}" mtime now age max_age size
    if [[ -z "$target" ]]; then
        target="$(find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'norteshop_*.sql.gz' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 | cut -d' ' -f2- || true)"
    fi
    if [[ -z "$target" || ! -f "$target" ]]; then
        error "Nenhum ficheiro de backup em ${BACKUP_DIR} — os backups NÃO estão a correr."
        exit 1
    fi
    if [[ "$require_fresh" == "1" ]]; then
        mtime="$(stat -c %Y "$target" 2>/dev/null || date -r "$target" +%s 2>/dev/null || echo 0)"
        now="$(date +%s)"
        age=$(( now - mtime ))
        max_age=$(( MAX_BACKUP_AGE_HOURS * 3600 ))
        if (( mtime <= 0 || age > max_age )); then
            error "Backup mais recente demasiado antigo (${age}s > ${max_age}s): ${target}"
            exit 1
        fi
    fi
    if ! gunzip -t "$target" 2>/dev/null; then
        error "Backup corrompido (gunzip -t falhou): ${target}"
        exit 1
    fi
    size=$(gunzip -c "$target" | wc -c)
    if (( size < 1024 )); then
        error "Backup suspeito (${size} bytes): ${target}"
        exit 1
    fi
    log "Backup verificado: ${target} ($(du -h "$target" | cut -f1), ${size} bytes de SQL)"
}

acquire_lock() {
    local mode="$1"
    ensure_backup_dir
    if command -v flock >/dev/null 2>&1; then
        exec 9>"$LOCK_FILE"
        chmod 600 "$LOCK_FILE" 2>/dev/null || true
        if [[ "$mode" == "shared" ]]; then
            if ! flock -s -n 9; then
                error "Existe um backup em curso (${LOCK_FILE}); tente novamente depois."
                exit 1
            fi
        elif ! flock -n 9; then
            error "Existe outro backup em curso (${LOCK_FILE}); a abortar."
            exit 1
        fi
    fi
}

if [[ "${1:-}" == "--verify-only" ]]; then
    acquire_lock shared
    verify_only "${2:-}" "1"
    exit 0
fi

BACKUP_TYPE="${1:-full}"
RETENTION_DAYS="${2:-7}"
if [[ "$BACKUP_TYPE" != "full" ]]; then
    error "Tipo de backup inválido: $BACKUP_TYPE. Use 'full' ou '--verify-only'."
    exit 1
fi
if [[ ! "$RETENTION_DAYS" =~ ^[0-9]+$ ]] || (( RETENTION_DAYS < 1 || RETENTION_DAYS > 3650 )); then
    error "Retenção inválida: ${RETENTION_DAYS} (use inteiro entre 1 e 3650 dias)."
    exit 1
fi

acquire_lock exclusive
ensure_backup_dir

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/norteshop_${BACKUP_TYPE}_${TIMESTAMP}.sql.gz"
DB_TMP="${BACKUP_FILE}.tmp"
LATEST_SYMLINK="${BACKUP_DIR}/latest.sql.gz"
UPLOADS_FILE="${BACKUP_DIR}/norteshop_uploads_${TIMESTAMP}.tar.gz"
UPLOADS_TMP="${UPLOADS_FILE}.tmp"
LATEST_UPLOADS_SYMLINK="${BACKUP_DIR}/latest_uploads.tar.gz"
UPLOADS_BACKED_UP=""

log "Iniciando backup ${BACKUP_TYPE} (modo ${MODE})..."

dump_database_url() {
    prepare_pg_dump_target

    if command -v pg_dump >/dev/null 2>&1; then
        (
            [[ -n "$NSM_PG_USER" ]] && export PGUSER="$NSM_PG_USER"
            [[ -n "$NSM_PG_PASSWORD" ]] && export PGPASSWORD="$NSM_PG_PASSWORD"
            exec pg_dump "$NSM_PG_URL" --no-owner --no-privileges
        )
        return
    fi

    # `-e VAR` passa a variável do ambiente ao contentor sem a pôr nos
    # argumentos do processo (a password nunca fica visível em `ps`).
    (
        export PG_DUMP_URL="$NSM_PG_URL"
        local -a env_args=(-e PG_DUMP_URL)
        if [[ -n "$NSM_PG_USER" ]]; then
            export PGUSER="$NSM_PG_USER"
            env_args+=(-e PGUSER)
        fi
        if [[ -n "$NSM_PG_PASSWORD" ]]; then
            export PGPASSWORD="$NSM_PG_PASSWORD"
            env_args+=(-e PGPASSWORD)
        fi
        docker run --rm "${env_args[@]}" "$PG_DUMP_IMAGE" sh -c \
            'exec pg_dump "$PG_DUMP_URL" --no-owner --no-privileges'
    )
}

dump_to_stdout() {
    if [[ "$MODE" == "docker" ]]; then
        if [[ ! -f "$COMPOSE_FILE" ]]; then
            error "COMPOSE_FILE=${COMPOSE_FILE} não existe (modo docker)."
            exit 1
        fi
        docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" \
            exec -T "$DB_SERVICE" pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges
    elif [[ "$MODE" == "url" ]]; then
        if [[ -z "$DB_URL" ]]; then
            error "DB_URL vazio em ${ENV_FILE} — obrigatório no modo url (produção/Supabase)."
            exit 1
        fi
        if [[ "$DB_URL" != postgres://* && "$DB_URL" != postgresql://* && "$DB_URL" != jdbc:postgresql://* ]]; then
            error "DB_URL inválida para pg_dump (use postgresql://… ou jdbc:postgresql://…)."
            exit 1
        fi
        dump_database_url
    else
        if [[ -z "${PGPASSWORD:-}" && ! -f "${HOME}/.pgpass" ]]; then
            error "Modo host sem PGPASSWORD nem ~/.pgpass — o pg_dump vai falhar a pedir password."
            error "Exporte PGPASSWORD no ambiente (ou use MODE=url com DB_URL)."
            exit 1
        fi
        pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges
    fi
}

backup_uploads() {
    [[ "$BACKUP_UPLOADS" == "1" ]] || { warn "BACKUP_UPLOADS=${BACKUP_UPLOADS}: uploads não incluídos."; return 0; }
    local cid volume
    cid="$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps -q api 2>/dev/null | head -1 || true)"
    volume=""
    if [[ -n "$cid" ]]; then
        volume="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' "$cid" 2>/dev/null || true)"
    fi
    if [[ -z "$volume" ]]; then
        error "Não encontrei o volume /app/uploads da API (contentor api em execução?). Use BACKUP_UPLOADS=0 para saltar explicitamente."
        exit 1
    fi
    log "Backup do volume uploads (${volume}) → ${UPLOADS_FILE}"
    if ! docker run --rm -v "${volume}:/data:ro" "$PG_DUMP_IMAGE" tar -C /data -czf - . > "$UPLOADS_TMP"; then
        rm -f "$UPLOADS_TMP"
        error "Falha ao arquivar o volume uploads (${volume})."
        exit 1
    fi
    if ! gunzip -t "$UPLOADS_TMP" 2>/dev/null; then
        rm -f "$UPLOADS_TMP"
        error "Arquivo de uploads corrompido."
        exit 1
    fi
    chmod 600 "$UPLOADS_TMP" 2>/dev/null || true
    mv "$UPLOADS_TMP" "$UPLOADS_FILE"
    UPLOADS_TMP=""
    ln -sfn "$(basename "$UPLOADS_FILE")" "$LATEST_UPLOADS_SYMLINK"
    UPLOADS_BACKED_UP="$UPLOADS_FILE"
}

if ! dump_to_stdout | gzip -9 > "$DB_TMP"; then
    error "O dump falhou — nenhum backup foi guardado."
    exit 1
fi

# O backup só conta depois de verificar integridade/conteúdo (ainda em .tmp).
verify_only "$DB_TMP" "0"
chmod 600 "$DB_TMP" 2>/dev/null || true
mv "$DB_TMP" "$BACKUP_FILE"
DB_TMP=""
ln -sfn "$(basename "$BACKUP_FILE")" "$LATEST_SYMLINK"
log "Symlink 'latest' atualizado: ${LATEST_SYMLINK}"

backup_uploads

# -----------------------------------------------------------------------------
# Cópia off-site (OBRIGATÓRIA, ANTES da retenção local)
# -----------------------------------------------------------------------------
offsite_backup() {
    local file="$1"

    if [[ -n "${OFFSITE_BACKUP_CMD:-}" ]]; then
        log "Enviando $(basename "$file") para o destino off-site (OFFSITE_BACKUP_CMD)..."
        if ! bash -c "${OFFSITE_BACKUP_CMD}" _ "${file}"; then
            error "O comando de backup off-site falhou para ${file}."
            return 1
        fi
        log "Cópia off-site confirmada (OFFSITE_BACKUP_CMD): $(basename "$file")"
        return 0
    fi

    if [[ -z "${BACKUP_S3_BUCKET:-}" ]]; then
        error "Sem destino de backup off-site."
        error "Defina BACKUP_S3_BUCKET=<bucket> (requer o CLI 'aws' autenticado) ou"
        error "OFFSITE_BACKUP_CMD='<comando que recebe o dump em \$1>'."
        error "Para permitir um backup só local (NÃO recomendado): SKIP_OFFSITE_BACKUP=1"
        return 1
    fi

    if ! command -v aws >/dev/null 2>&1; then
        error "BACKUP_S3_BUCKET definido mas o CLI 'aws' não está instalado no host."
        return 1
    fi

    local key="norteshop/$(basename "$file")"
    log "Enviando para s3://${BACKUP_S3_BUCKET}/${key} ..."
    if ! aws s3 cp "$file" "s3://${BACKUP_S3_BUCKET}/${key}" --storage-class STANDARD_IA; then
        error "Falha no upload para S3 — ${file} NÃO foi copiado off-site."
        return 1
    fi
    if ! aws s3api head-object --bucket "${BACKUP_S3_BUCKET}" --key "${key}" >/dev/null 2>&1; then
        error "O upload terminou mas o objeto não foi encontrado: s3://${BACKUP_S3_BUCKET}/${key}"
        return 1
    fi
    log "Cópia off-site confirmada: s3://${BACKUP_S3_BUCKET}/${key}"
}

if [[ "${SKIP_OFFSITE_BACKUP:-0}" == "1" ]]; then
    warn "SKIP_OFFSITE_BACKUP=1 — backup só LOCAL. Se o VPS se perder, perde também o backup."
else
    if ! offsite_backup "$BACKUP_FILE"; then
        error "Backup NÃO concluído: falta a cópia off-site de ${BACKUP_FILE}."
        exit 1
    fi
    if [[ -n "$UPLOADS_BACKED_UP" ]]; then
        if ! offsite_backup "$UPLOADS_BACKED_UP"; then
            error "Backup NÃO concluído: falta a cópia off-site de ${UPLOADS_BACKED_UP}."
            exit 1
        fi
    fi
fi

# -----------------------------------------------------------------------------
# Retenção local (apenas depois de offsite confirmado)
# -----------------------------------------------------------------------------
log "Removendo backups com mais de ${RETENTION_DAYS} dias..."
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'norteshop_*.sql.gz' -mtime +"${RETENTION_DAYS}" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'norteshop_uploads_*.tar.gz' -mtime +"${RETENTION_DAYS}" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'pre-deploy_*.sql.gz' -mtime +"${RETENTION_DAYS}" -delete

BACKUP_SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
DURATION=$(( $(date +%s) - START_EPOCH ))
LAST_SUCCESS_TS="$(date +%s)"
write_metrics 1 "$DURATION" "$(stat -c %s "$BACKUP_FILE" 2>/dev/null || echo 0)"
FINISHED=1
log "Backup concluído: ${BACKUP_FILE} (${BACKUP_SIZE}, ${DURATION}s)${UPLOADS_BACKED_UP:+ + $(basename "$UPLOADS_BACKED_UP")}"

json_escape() {
    printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n' ' '
}
if [[ -n "${SLACK_WEBHOOK_URL:-}" ]]; then
    slack_payload="{\"text\":\"Backup ${BACKUP_TYPE} concluído: $(json_escape "$BACKUP_FILE") (${BACKUP_SIZE})\"}"
    curl -fsS --max-time 10 -X POST "${SLACK_WEBHOOK_URL}" \
        -H 'Content-Type: application/json' -d "$slack_payload" > /dev/null \
        || warn "Notificação Slack falhou (o backup foi concluído)."
fi

log "Backup finalizado com sucesso!"
