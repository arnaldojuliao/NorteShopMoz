#!/usr/bin/env bash
set -euo pipefail
umask 077

# =============================================================================
# NorteShopMoz — PITR (Point-in-Time Recovery) — helper SEGURO e NÃO destrutivo
#
# Em produção a base é Supabase (gerido): use o painel (Database > Backups/PITR).
# Este script destina-se apenas a PostgreSQL self-hosted/local e NÃO altera,
# apaga, para nem arranca o PostgreSQL. Gera apenas a configuração de WAL
# archiving validada e imprime o procedimento de recuperação.
#
# IMPORTANTE: PITR exige um BACKUP FÍSICO BASE (pg_basebackup) + arquivo de WAL.
# Dumps lógicos (.sql.gz do backup.sh) NÃO servem para PITR.
#
# Uso:
#   ./scripts/pitr_setup.sh --check
#   ./scripts/pitr_setup.sh --write-config   # gera postgresql.wal_archive.conf
# =============================================================================

PGDATA="${PGDATA:-/var/lib/postgresql/data}"
WAL_ARCHIVE_DIR="${WAL_ARCHIVE_DIR:-/backups/wal_archive}"

log() { echo -e "\033[0;32m[$(date '+%Y-%m-%d %H:%M:%S')]\033[0m $1"; }
warn() { echo -e "\033[1;33m[$(date '+%Y-%m-%d %H:%M:%S')] WARNING:\033[0m $1"; }
error() { echo -e "\033[0;31m[$(date '+%Y-%m-%d %H:%M:%S')] ERROR:\033[0m $1"; }

usage() {
    cat <<'USAGE'
Uso:
  ./scripts/pitr_setup.sh --check
  ./scripts/pitr_setup.sh --write-config
  ./scripts/pitr_setup.sh --help

--check         valida ferramentas/diretórios e mostra o procedimento seguro
                (não modifica PGDATA nem reinicia o PostgreSQL).
--write-config  cria ${WAL_ARCHIVE_DIR}/postgresql.wal_archive.conf (600) com
                archive_mode/wal_level/archive_command seguros; NÃO edita
                postgresql.conf nem reinicia o serviço.

PITR só é válido com backup físico base (pg_basebackup) + arquivo de WAL.
Dumps lógicos (backup.sh) não são base backup. O fluxo destrutivo antigo deste
script foi removido (apagava PGDATA e gerava um restore inválido).
USAGE
}

MODE="${1:---check}"
case "$MODE" in
    --help|-h) usage; exit 0 ;;
    --check|--write-config) ;;
    --restore)
        error "Restauro PITR automático/destrutivo removido por segurança."
        error "Use pg_basebackup + recovery.signal (ficheiro VAZIO) + postgresql.auto.conf num diretório separado; ver --check."
        exit 2
        ;;
    *) error "Opção desconhecida: ${MODE}"; usage >&2; exit 2 ;;
esac

if [[ "$WAL_ARCHIVE_DIR" == *"'"* || "$WAL_ARCHIVE_DIR" == *$'\n'* ]]; then
    error "WAL_ARCHIVE_DIR não pode conter apóstrofo ou quebra de linha."
    exit 1
fi

log "Verificando ferramentas para PITR (PostgreSQL self-hosted)..."
missing=0
for bin in pg_basebackup pg_ctl psql; do
    if command -v "$bin" >/dev/null 2>&1; then
        log "  ✔ ${bin}: $(command -v "$bin")"
    else
        warn "  ✘ ${bin} não encontrado no PATH"
        missing=1
    fi
done
if [[ -d "$PGDATA" ]]; then
    log "  ✔ PGDATA existe: ${PGDATA}"
else
    warn "  ! PGDATA não encontrado: ${PGDATA} (esperado se não estiver neste host)"
fi

cat <<EOF

Configuração recomendada para ${WAL_ARCHIVE_DIR} (rever antes de aplicar):
  wal_level = replica
  archive_mode = on
  archive_command = 'test ! -f "${WAL_ARCHIVE_DIR}/%f" && cp "%p" "${WAL_ARCHIVE_DIR}/%f"'
  archive_timeout = 300
  max_wal_size = 2GB
  min_wal_size = 512MB
  checkpoint_timeout = 10min
  checkpoint_completion_target = 0.9
  log_checkpoints = on
  log_lock_waits = on

Backup físico base (obrigatório para PITR; dumps .sql.gz NÃO servem):
  pg_basebackup -h <host> -U <user> -D /backups/base -Fp -Xs -P -R

Restauro PITR (em diretório separado, NUNCA sobre o PGDATA ativo sem paragem
controlada e confirmação):
  1. Parar PostgreSQL e preservar o PGDATA atual (não apagar sem backup).
  2. Copiar o backup físico base para o diretório de restauro.
  3. Criar recovery.signal VAZIO no diretório de restauro.
  4. Acrescentar a postgresql.auto.conf:
       restore_command = 'cp "${WAL_ARCHIVE_DIR}/%f" "%p"'
       recovery_target_time = '<YYYY-MM-DD HH:MM:SS+00>'
       recovery_target_action = 'promote'
  5. Arrancar PostgreSQL com pg_ctl -D <dir> -o "-p <porta_alternativa>" start.
  6. Confirmar promoção com pg_isready/psql e validar dados antes de trocar de porta.

Em Supabase gerido, ignore este script e use o painel (Database > Backups/PITR).
EOF

if [[ "$MODE" == "--write-config" ]]; then
    mkdir -p -m 700 "$WAL_ARCHIVE_DIR"
    chmod 700 "$WAL_ARCHIVE_DIR" 2>/dev/null || true
    if [[ "$(id -u)" -eq 0 ]] && id postgres >/dev/null 2>&1; then
        chown postgres:postgres "$WAL_ARCHIVE_DIR"
    fi
    CONFIG_FILE="${WAL_ARCHIVE_DIR}/postgresql.wal_archive.conf"
    tmp_file="${CONFIG_FILE}.tmp.$$"
    cat > "$tmp_file" <<EOF
# Gerado por scripts/pitr_setup.sh --write-config
# Incluir em postgresql.conf (ou copiar para conf.d) e reiniciar o PostgreSQL.
wal_level = replica
archive_mode = on
archive_command = 'test ! -f "${WAL_ARCHIVE_DIR}/%f" && cp "%p" "${WAL_ARCHIVE_DIR}/%f"'
archive_timeout = 300
max_wal_size = 2GB
min_wal_size = 512MB
checkpoint_timeout = 10min
checkpoint_completion_target = 0.9
log_checkpoints = on
log_lock_waits = on
EOF
    chmod 600 "$tmp_file"
    mv -f "$tmp_file" "$CONFIG_FILE"
    log "Configuração gerada: ${CONFIG_FILE} (PGDATA não foi modificado)."
    log "Aplique manualmente (include/postgresql.conf) e reinicie o serviço; teste com pg_switch_wal()."
    if (( missing )); then
        warn "Ferramentas em falta; instale postgresql-client antes de usar pg_basebackup."
    fi
fi
