#!/usr/bin/env bash
# =============================================================================
# NorteShopMoz — Backup Status Report
#
# Relatório dos dumps locais, do destino off-site configurado e da ligação ao
# PostgreSQL gerido (Supabase via DB_URL). Lê o .env.prod em modo seguro (nunca
# o executa como shell) e nunca imprime passwords.
#
# Uso: ./scripts/backup_status.sh
# Variáveis: ENV_FILE (omissão <repo>/.env.prod), BACKUP_DIR, WAL_DIR (legado),
#            PG_DUMP_IMAGE (imagem usada se não houver psql no host).
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# Carrega variáveis do .env.prod sem executar o ficheiro. Um valor já definido
# no ambiente ganha (permite testar/override sem editar o .env.prod).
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

load_env_defaults "${ENV_FILE:-${PROJECT_DIR}/.env.prod}"

BACKUP_DIR="${BACKUP_DIR:-/backups/norteshop}"
WAL_DIR="${WAL_DIR:-/backups/wal_archive}"
MODE="${MODE:-url}"
DB_URL="${DB_URL:-}"
DB_USER="${DB_USER:-}"
DB_PASSWORD="${DB_PASSWORD:-}"
PG_DUMP_IMAGE="${PG_DUMP_IMAGE:-postgres:17-alpine}"

log() { echo -e "\033[0;32m[$(date '+%Y-%m-%d %H:%M:%S')]\033[0m $1"; }
warn() { echo -e "\033[1;33m[$(date '+%Y-%m-%d %H:%M:%S')] WARNING:\033[0m $1"; }
error() { echo -e "\033[0;31m[$(date '+%Y-%m-%d %H:%M:%S')] ERROR:\033[0m $1"; }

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

# Separa user/password da URI para os passar por ambiente (nunca em argumentos).
prepare_pg_target() {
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

# Executa uma consulta de leitura contra o PostgreSQL gerido. Usa o psql do
# host ou, se faltar, a imagem oficial via Docker (como o backup.sh).
psql_query() {
    local sql="$1"
    prepare_pg_target

    if command -v psql >/dev/null 2>&1; then
        (
            [[ -n "$NSM_PG_USER" ]] && export PGUSER="$NSM_PG_USER"
            [[ -n "$NSM_PG_PASSWORD" ]] && export PGPASSWORD="$NSM_PG_PASSWORD"
            exec psql "$NSM_PG_URL" -X -q -t -A -v ON_ERROR_STOP=1 -c "$sql"
        )
        return
    fi

    if ! command -v docker >/dev/null 2>&1; then
        return 127
    fi

    (
        export PG_URL="$NSM_PG_URL"
        local -a env_args=(-e PG_URL)
        if [[ -n "$NSM_PG_USER" ]]; then
            export PGUSER="$NSM_PG_USER"
            env_args+=(-e PGUSER)
        fi
        if [[ -n "$NSM_PG_PASSWORD" ]]; then
            export PGPASSWORD="$NSM_PG_PASSWORD"
            env_args+=(-e PGPASSWORD)
        fi
        docker run --rm "${env_args[@]}" "$PG_DUMP_IMAGE" sh -c \
            'exec psql "$PG_URL" -X -q -t -A -v ON_ERROR_STOP=1 -c "$1"' _ "$sql"
    )
}

echo "========================================"
echo "  NorteShopMoz - Backup Status Report"
echo "  $(date '+%Y-%m-%d %H:%M:%S')"
echo "========================================"
echo ""

# Diretórios
echo "📁 Diretórios:"
echo "  Backup dir: ${BACKUP_DIR} $([[ -d "${BACKUP_DIR}" ]] && echo "✅" || echo "❌")"
if [[ -d "${WAL_DIR}" ]]; then
    echo "  WAL dir (legado): ${WAL_DIR} ✅"
else
    echo "  WAL archive: não aplicável (PostgreSQL gerido no Supabase — usar Backups/PITR do painel)"
fi
echo ""

# Backups recentes
echo "📦 Backups Recentes:"
RECENT_BACKUPS=""
if [[ -d "${BACKUP_DIR}" ]]; then
    RECENT_BACKUPS=$(find "${BACKUP_DIR}" -name "norteshop_*.sql.gz" -type f -mtime -7 -printf "%T@ %p\n" 2>/dev/null | sort -rn | head -10 || true)
fi
if [[ -n "${RECENT_BACKUPS}" ]]; then
    echo "${RECENT_BACKUPS}" | while read -r timestamp filepath; do
        date_str=$(date -d "@${timestamp%.*}" '+%Y-%m-%d %H:%M:%S' 2>/dev/null || echo "unknown")
        size=$(du -h "${filepath}" | cut -f1)
        echo "  ✅ $(basename "${filepath}") - ${date_str} (${size})"
    done
else
    warn "Nenhum backup encontrado nos últimos 7 dias!"
fi
echo ""

# Estatísticas
if [[ -d "${BACKUP_DIR}" ]]; then
    OLDEST=$(find "${BACKUP_DIR}" -name "norteshop_*.sql.gz" -type f -printf '%T@ %p\n' 2>/dev/null | sort -n | head -1 || true)
    NEWEST=$(find "${BACKUP_DIR}" -name "norteshop_*.sql.gz" -type f -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -1 || true)
    if [[ -n "${OLDEST}" && -n "${NEWEST}" ]]; then
        OLDEST_DATE=$(date -d "@${OLDEST%% *}" '+%Y-%m-%d %H:%M' 2>/dev/null)
        NEWEST_DATE=$(date -d "@${NEWEST%% *}" '+%Y-%m-%d %H:%M' 2>/dev/null)
        COUNT=$(find "${BACKUP_DIR}" -name "norteshop_*.sql.gz" -type f | wc -l)
        TOTAL_SIZE=$(du -sh "${BACKUP_DIR}" 2>/dev/null | cut -f1)

        echo "📊 Estatísticas:"
        echo "  Total de backups: ${COUNT}"
        echo "  Tamanho total: ${TOTAL_SIZE}"
        echo "  Mais antigo: ${OLDEST_DATE}"
        echo "  Mais recente: ${NEWEST_DATE}"

        RECENT_COUNT=$(find "${BACKUP_DIR}" -name "norteshop_*.sql.gz" -type f -mtime -1 | wc -l)
        if [[ ${RECENT_COUNT} -gt 0 ]]; then
            log "✅ Backup nas últimas 24h: ${RECENT_COUNT}"
        else
            warn "⚠️  Nenhum backup nas últimas 24h!"
        fi
    fi
fi
echo ""

# Destino off-site (sem mostrar segredos; verifica o objeto remoto quando possível)
echo "☁️  Cópia off-site:"
if [[ "${SKIP_OFFSITE_BACKUP:-0}" == "1" ]]; then
    warn "SKIP_OFFSITE_BACKUP=1 — backups só locais (NÃO recomendado)"
elif [[ -n "${BACKUP_S3_BUCKET:-}" ]]; then
    if command -v aws >/dev/null 2>&1; then
        latest_remote="$(aws s3api list-objects-v2 --bucket "${BACKUP_S3_BUCKET}" --prefix "norteshop/" \
            --query 'sort_by(Contents,&LastModified)[-1].[LastModified,Key]' --output text 2>/dev/null || true)"
        if [[ -n "$latest_remote" && "$latest_remote" != "None"* && "$latest_remote" != *$'\t'None* ]]; then
            echo "  ✅ S3 acessível: s3://${BACKUP_S3_BUCKET}/norteshop/ — último: ${latest_remote}"
        else
            echo "  ❌ S3 configurado (${BACKUP_S3_BUCKET}), mas não foi possível listar/confirmar objetos em norteshop/ (credenciais/permissões/rede?)"
        fi
    else
        echo "  ❌ BACKUP_S3_BUCKET definido, mas o CLI 'aws' não está no PATH"
    fi
elif [[ -n "${OFFSITE_BACKUP_CMD:-}" ]]; then
    echo "  ⚠️  OFFSITE_BACKUP_CMD configurado (destino definido pelo comando; confirme o último envio no log/fornecedor)"
else
    echo "  ❌ Sem destino off-site (BACKUP_S3_BUCKET / OFFSITE_BACKUP_CMD)"
fi
echo ""

# Espaço em disco
echo "💾 Espaço em Disco:"
disk_target="${BACKUP_DIR}"
while [[ ! -e "$disk_target" && "$disk_target" != "/" ]]; do
    disk_target="$(dirname "$disk_target")"
done
df -h "$disk_target" 2>/dev/null | tail -1 | awk '{print "  Disponível: " $4 " / " $2 " (" $5 " usado) em " $6}' \
    || warn "Não foi possível verificar espaço em ${disk_target}"
echo ""

# PostgreSQL gerido (Supabase) / modo local
echo "🐘 PostgreSQL:"
if [[ "$MODE" == "docker" ]]; then
    warn "MODE=docker: base local num contentor próprio (não Supabase); verifique com 'docker compose ps' e 'scripts/backup.sh --verify-only'."
elif [[ -z "$DB_URL" ]]; then
    error "❌ DB_URL não definido em ${ENV_FILE:-${PROJECT_DIR}/.env.prod} — não é possível sondar a base gerida."
else
    if db_info="$(psql_query "SELECT pg_size_pretty(pg_database_size(current_database())) || '|' || current_database();" 2>/dev/null)" && [[ -n "$db_info" ]]; then
        db_size="${db_info%%|*}"
        db_name="${db_info#*|}"
        table_count="$(psql_query "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';" 2>/dev/null || echo "?")"
        log "✅ PostgreSQL (Supabase) acessível via DB_URL"
        echo "  Base: ${db_name}"
        echo "  Tamanho DB: ${db_size}"
        echo "  Tabelas (public): ${table_count}"
    else
        error "❌ PostgreSQL (Supabase) inacessível via DB_URL! Verifique credenciais, Session Pooler :5432 e saída do VPS."
    fi
fi

echo ""
echo "========================================"
echo "  Relatório gerado em: $(date '+%Y-%m-%d %H:%M:%S')"
echo "========================================"
