#!/usr/bin/env bash
# =============================================================================
# NorteShopMoz — Script de Deploy Rápido (VPS único)
# Uso: ./deploy.sh [prod|staging]
#
# Variáveis opcionais:
#   SKIP_BACKUP=1             não faz o dump pré-deploy (não recomendado)
#   SKIP_PORT_CHECK=1         não verifica portas publicadas (não recomendado)
#   SKIP_OFFSITE_BACKUP=1     não exige cópia off-site (NÃO recomendado)
#   ALLOW_DEGRADED_READINESS=1 continua com readiness DOWN (NÃO recomendado)
#   ROLLBACK_ON_FAILURE=0     desliga rollback automático de imagem
#   BACKUP_DIR                destino dos dumps (omissão ./backups)
#   CERT_MIN_VALID_SECONDS    validade mínima do certificado (omissão 7 dias)
#   RELEASE_TAG               tag de release (omissão timestamp-git-sha)
# =============================================================================

set -euo pipefail
umask 077

ENV="${1:-prod}"
COMPOSE_FILE="docker-compose.${ENV}.yml"
ENV_FILE=".env.${ENV}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"

API_WAIT_SECONDS="${API_WAIT_SECONDS:-300}"
FRONTEND_WAIT_SECONDS="${FRONTEND_WAIT_SECONDS:-180}"
PG_DUMP_IMAGE="${PG_DUMP_IMAGE:-postgres:17-alpine}"
CERT_MIN_VALID_SECONDS="${CERT_MIN_VALID_SECONDS:-604800}"

RELEASE_TAG="${RELEASE_TAG:-$(date +%Y%m%d_%H%M%S)-$(git rev-parse --short HEAD 2>/dev/null || echo local)}"
export NSM_API_IMAGE="${NSM_API_IMAGE:-norteshopmoz-api:${RELEASE_TAG}}"
export NSM_FRONTEND_IMAGE="${NSM_FRONTEND_IMAGE:-norteshopmoz-frontend:${RELEASE_TAG}}"
ROLLBACK_API_TAG="norteshopmoz-api:rollback"
ROLLBACK_FRONTEND_TAG="norteshopmoz-frontend:rollback"
HAVE_ROLLBACK_API=0
HAVE_ROLLBACK_FRONTEND=0
HAVE_ROLLBACK_NGINX=0
NGINX_IMAGE_REF=""
DEPLOY_ACTIVE=0
NGINX_UPDATED=0

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { echo -e "${GREEN}[DEPLOY]${NC} $*"; }
warn() { echo -e "${YELLOW}[AVISO]${NC} $*"; }
err() { echo -e "${RED}[ERRO]${NC} $*" >&2; }

compose() { docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"; }

# Carrega um ficheiro .env SEM o executar como shell.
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
        export "${key}"
    done < "$file"
}

host_of_url() {
    local host="${1#*://}"
    host="${host%%/*}"
    printf '%s' "${host%%:*}"
}

is_placeholder() {
    local lower="${1,,}"
    [[ "$lower" == *"troque-me"* || "$lower" == *"change_me"* || "$lower" == *"change-me"* \
        || "$lower" == *"your_"* || "$lower" == *"your-"* || "$lower" == *"seuproject"* \
        || "$lower" == *"seu-endpoint"* || "$lower" == *"seu-dominio"* || "$lower" == *"seu_ip_vps"* \
        || "$lower" == *"sua_senha"* || "$lower" == *"suasenha"* || "$lower" == *"a-tua-loja"* \
        || "$lower" == *"loja.exemplo"* || "$lower" == *"exemplo.com"* || "$lower" == *"example.com"* \
        || "$lower" == *"substituir"* || "$lower" == *"placeholder"* ]]
}

check_env_permissions() {
    local file="$1" mode
    [[ -f "$file" ]] || return 0
    mode="$(stat -c '%a' "$file" 2>/dev/null || echo '')"
    if [[ "$mode" =~ ^[0-7]+$ ]] && (( (8#$mode & 077) != 0 )); then
        err "${file} tem permissões ${mode} (grupo/outros com acesso). Execute: chmod 600 ${file}"
        exit 1
    fi
}

# -----------------------------------------------------------------------------
# Verificações prévias
# -----------------------------------------------------------------------------
if [[ ! -f "$ENV_FILE" ]]; then
    err "Ficheiro $ENV_FILE não encontrado. Copie .env.prod.example para $ENV_FILE e preencha."
    exit 1
fi
if [[ ! -f "$COMPOSE_FILE" ]]; then
    err "Ficheiro $COMPOSE_FILE não encontrado."
    exit 1
fi

check_env_permissions "$ENV_FILE"
load_env_file "$ENV_FILE"

critical_vars=(
    "JWT_SECRET"
    "DB_URL"
    "REDIS_HOST"
    "REDIS_PASSWORD"
    "RESEND_API_KEY"
    "CLOUDINARY_CLOUD_NAME"
    "CLOUDINARY_API_KEY"
    "CLOUDINARY_API_SECRET"
    "APP_BASE_URL"
    "CORS_ALLOWED_ORIGINS"
    "NEXT_PUBLIC_API_URL"
    "ADMIN_PASSWORD"
)
for var in "${critical_vars[@]}"; do
    value="${!var:-}"
    if [[ -z "$value" ]]; then
        err "Variável crítica $var não definida em $ENV_FILE"
        exit 1
    fi
    if is_placeholder "$value"; then
        err "Variável crítica $var usa valor placeholder de template em $ENV_FILE — substitua por um valor real."
        exit 1
    fi
done

jwt_len="$(printf '%s' "$JWT_SECRET" | wc -c)"
if (( jwt_len < 32 )); then
    err "JWT_SECRET demasiado curto (${jwt_len} bytes; mínimo 32). Gere com: openssl rand -base64 48"
    exit 1
fi
if [[ "$JWT_SECRET" == "norteshopmoz-dev-secret-change-me-in-production-2026" ]]; then
    err "JWT_SECRET é o segredo de desenvolvimento público — proibido em produção."
    exit 1
fi
if (( ${#ADMIN_PASSWORD} < 12 )) || [[ "$ADMIN_PASSWORD" == "Admin@2026" ]]; then
    err "ADMIN_PASSWORD inválida (mínimo 12 caracteres e não pode ser a password de dev)."
    exit 1
fi
if [[ "$APP_BASE_URL" != http://* && "$APP_BASE_URL" != https://* ]]; then
    err "APP_BASE_URL inválida: use http://... ou https://..."
    exit 1
fi

# A base é gerida (Supabase): credenciais na DB_URL ou em DB_USER/DB_PASSWORD.
if [[ -z "${DB_PASSWORD:-}" && ! "$DB_URL" =~ ^(postgres|postgresql)://[^/@]+:[^/@]+@ ]]; then
    err "DB_URL não contém user:password e DB_PASSWORD está vazio em $ENV_FILE."
    err "Use a connection string completa do Supabase (Session Pooler, porta 5432) ou defina DB_USER/DB_PASSWORD."
    exit 1
fi
if [[ "$DB_URL" == jdbc:* && -z "${DB_USER:-}" ]]; then
    err "DB_URL é JDBC e DB_USER está vazio em $ENV_FILE."
    exit 1
fi
if [[ "$DB_URL" != postgres://* && "$DB_URL" != postgresql://* && "$DB_URL" != jdbc:postgresql://* ]]; then
    err "DB_URL inválida (use postgresql://… ou jdbc:postgresql://…)."
    exit 1
fi

if [[ "${PAYMENTS_MODE:-simulated}" == "live" ]]; then
    for var in PAYMENTS_API_KEY PAYMENTS_MERCHANT_ID PAYMENTS_WALLET_CODE PAYMENTS_WEBHOOK_SECRET; do
        value="${!var:-}"
        if [[ -z "$value" ]] || is_placeholder "$value"; then
            err "PAYMENTS_MODE=live exige $var real em $ENV_FILE."
            exit 1
        fi
    done
fi
for var in RESEND_FROM PAYMENTS_WEBHOOK_URL PAYMENTS_RETURN_URL; do
    value="${!var:-}"
    if [[ -n "$value" ]] && is_placeholder "$value"; then
        err "$var contém placeholder de template em $ENV_FILE."
        exit 1
    fi
done

# -----------------------------------------------------------------------------
# Coerência TLS ↔ cookies, domínio e certificados
# -----------------------------------------------------------------------------
if [[ "$APP_BASE_URL" == https://* ]]; then
    APP_DOMAIN="${APP_DOMAIN:-$(host_of_url "$APP_BASE_URL")}"
    if [[ -z "$APP_DOMAIN" ]] || ! [[ "$APP_DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || is_placeholder "$APP_DOMAIN"; then
        err "APP_DOMAIN inválido/placeholder ('$APP_DOMAIN'). Defina um domínio real."
        exit 1
    fi
    base_host="$(host_of_url "$APP_BASE_URL")"
    if [[ "${APP_DOMAIN,,}" != "${base_host,,}" ]]; then
        err "APP_DOMAIN='$APP_DOMAIN' não coincide com o host de APP_BASE_URL='$base_host'."
        err "Remova APP_DOMAIN (é derivado automaticamente) ou alinhe os dois valores."
        exit 1
    fi
    export APP_DOMAIN
    CERTBOT_CERTS="${CERTBOT_CERTS:-./certbot/conf}"
    export CERTBOT_CERTS

    cert_dir="$CERTBOT_CERTS/live/$APP_DOMAIN"
    for cert_file in fullchain.pem privkey.pem; do
        if [[ ! -r "$cert_dir/$cert_file" ]]; then
            err "Certificado em falta: $cert_dir/$cert_file"
            err "Emita-o com: certbot certonly --webroot -w ${CERTBOT_WWW:-./certbot/www} -d $APP_DOMAIN --deploy-hook \"$PWD/scripts/certbot-deploy-hook.sh\""
            err "Ou aponte CERTBOT_CERTS para a pasta que contém live/$APP_DOMAIN/."
            err "Sem certificado válido o nginx não arranca e a loja fica sem HTTPS."
            exit 1
        fi
    done
    if ! command -v openssl >/dev/null 2>&1; then
        err "openssl não encontrado — necessário para validar o certificado TLS."
        exit 1
    fi
    if ! openssl x509 -in "$cert_dir/fullchain.pem" -noout -checkend "$CERT_MIN_VALID_SECONDS" >/dev/null 2>&1; then
        err "Certificado inválido ou expira em menos de ${CERT_MIN_VALID_SECONDS}s: $cert_dir/fullchain.pem"
        err "Renove com ./scripts/certbot-renew.sh antes do deploy."
        exit 1
    fi
    cert_pub="$(openssl x509 -in "$cert_dir/fullchain.pem" -noout -pubkey 2>/dev/null | openssl pkey -pubout 2>/dev/null | sha256sum | awk '{print $1}')"
    key_pub="$(openssl pkey -in "$cert_dir/privkey.pem" -pubout 2>/dev/null | sha256sum | awk '{print $1}')"
    if [[ -z "$cert_pub" || -z "$key_pub" || "$cert_pub" != "$key_pub" ]]; then
        err "fullchain.pem e privkey.pem não correspondem ($cert_dir)."
        exit 1
    fi

    mkdir -p nginx/.generated
    NGINX_CONF="./nginx/.generated/default.conf"
    export NGINX_CONF
    sed "s|\${APP_DOMAIN}|$APP_DOMAIN|g" nginx/nginx.conf.template > "$NGINX_CONF"
    if grep -qF '${APP_DOMAIN}' "$NGINX_CONF"; then
        err "Ficaram placeholders por resolver em $NGINX_CONF — a abortar."
        exit 1
    fi
    if [[ -d monitoring/prometheus/targets ]]; then
        target_tmp="monitoring/prometheus/targets/tls-targets.json.tmp.$$"
        printf '[{"targets":["https://%s"],"labels":{"environment":"production"}}]\n' "$APP_DOMAIN" > "$target_tmp"
        chmod 644 "$target_tmp"
        mv -f "$target_tmp" monitoring/prometheus/targets/tls-targets.json
    fi

    if [[ "${APP_COOKIE_SECURE:-true}" != "true" ]]; then
        warn "APP_BASE_URL é https:// mas APP_COOKIE_SECURE=${APP_COOKIE_SECURE}. Os cookies de sessão"
        warn "vão sem a flag Secure. Use APP_COOKIE_SECURE=true (por omissão)."
    fi
    log "TLS: domínio $APP_DOMAIN, conf SSL gerada em $NGINX_CONF, certificado válido (>=${CERT_MIN_VALID_SECONDS}s), cookies Secure."
else
    if [[ "${APP_COOKIE_SECURE:-true}" == "true" ]]; then
        err "APP_BASE_URL='$APP_BASE_URL' não é https:// e APP_COOKIE_SECURE=true."
        err "O backend recusa arrancar nesta combinação (cookies Secure são descartados em HTTP)."
        err "Configure HTTPS, ou defina APP_COOKIE_SECURE=false enquanto a loja servir HTTP."
        exit 1
    fi
    if [[ -d monitoring/prometheus/targets ]]; then
        printf '[]\n' > monitoring/prometheus/targets/tls-targets.json
        chmod 644 monitoring/prometheus/targets/tls-targets.json
    fi
    warn "Loja em HTTP: os cookies de sessão viajam em claro. Configure HTTPS assim que possível."
fi

if [[ "$CORS_ALLOWED_ORIGINS" == *localhost* ]]; then
    warn "CORS_ALLOWED_ORIGINS contém 'localhost' ($CORS_ALLOWED_ORIGINS) — defina o domínio real da loja."
fi

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
wait_for() {
    local description="$1"
    local max_seconds="$2"
    shift 2
    local waited=0
    until "$@" >/dev/null 2>&1; do
        if (( waited >= max_seconds )); then
            err "Timeout à espera de: $description (${max_seconds}s). Deploy abortado."
            compose ps >&2 || true
            compose logs --tail=80 api >&2 || true
            return 1
        fi
        sleep 3
        waited=$((waited + 3))
    done
    log "$description — OK (${waited}s)"
}

capture_previous_images() {
    local prev
    if docker inspect -f '{{.Image}}' nsm-api-prod >/dev/null 2>&1; then
        prev="$(docker inspect -f '{{.Image}}' nsm-api-prod 2>/dev/null || true)"
        if [[ -n "$prev" ]]; then
            docker tag "$prev" "$ROLLBACK_API_TAG" >/dev/null 2>&1 && HAVE_ROLLBACK_API=1 || true
        fi
    fi
    if docker inspect -f '{{.Image}}' nsm-frontend-prod >/dev/null 2>&1; then
        prev="$(docker inspect -f '{{.Image}}' nsm-frontend-prod 2>/dev/null || true)"
        if [[ -n "$prev" ]]; then
            docker tag "$prev" "$ROLLBACK_FRONTEND_TAG" >/dev/null 2>&1 && HAVE_ROLLBACK_FRONTEND=1 || true
        fi
    fi
    if docker inspect -f '{{.Image}}' nsm-nginx-prod >/dev/null 2>&1; then
        prev="$(docker inspect -f '{{.Image}}' nsm-nginx-prod 2>/dev/null || true)"
        NGINX_IMAGE_REF="$(docker inspect -f '{{.Config.Image}}' nsm-nginx-prod 2>/dev/null || true)"
        if [[ -n "$prev" ]]; then
            docker tag "$prev" "nginx:rollback" >/dev/null 2>&1 && HAVE_ROLLBACK_NGINX=1 || true
        fi
    fi
}

rollback_deploy() {
    if [[ "${ROLLBACK_ON_FAILURE:-1}" != "1" ]]; then
        warn "ROLLBACK_ON_FAILURE=${ROLLBACK_ON_FAILURE}: rollback automático desligado."
        return 0
    fi
    log "Rollback: a restaurar imagens anteriores..."
    if (( HAVE_ROLLBACK_API == 1 )); then
        docker tag "$ROLLBACK_API_TAG" "$NSM_API_IMAGE" >/dev/null 2>&1 || true
        compose up -d --no-deps --force-recreate api >/dev/null 2>&1 || warn "Falha ao recriar API antiga."
    fi
    if (( HAVE_ROLLBACK_FRONTEND == 1 )); then
        docker tag "$ROLLBACK_FRONTEND_TAG" "$NSM_FRONTEND_IMAGE" >/dev/null 2>&1 || true
        compose up -d --no-deps --force-recreate frontend >/dev/null 2>&1 || warn "Falha ao recriar frontend antigo."
    fi
    if (( NGINX_UPDATED == 1 )) && (( HAVE_ROLLBACK_NGINX == 1 )); then
        docker tag "nginx:rollback" "${NGINX_IMAGE_REF:-nginx:1.27-alpine}" >/dev/null 2>&1 || true
        compose up -d --no-deps --force-recreate nginx >/dev/null 2>&1 || warn "Falha ao recriar nginx antigo."
    elif (( HAVE_ROLLBACK_API == 1 || HAVE_ROLLBACK_FRONTEND == 1 )); then
        compose up -d --no-deps --force-recreate nginx >/dev/null 2>&1 || warn "Falha ao recriar nginx."
    fi
    warn "Rollback de imagens concluído; migrações Flyway NÃO são revertidas automaticamente (use o backup pré-deploy/PITR Supabase se necessário)."
}

on_exit() {
    local rc=$?
    if (( rc != 0 && DEPLOY_ACTIVE == 1 )); then
        warn "Deploy falhou (rc=$rc)."
        rollback_deploy || true
    fi
    trap - EXIT
    exit "$rc"
}
trap on_exit EXIT

# -----------------------------------------------------------------------------
# Dump pré-deploy + offsite
# -----------------------------------------------------------------------------
offsite_backup() {
    local file="$1"

    if [[ -n "${OFFSITE_BACKUP_CMD:-}" ]]; then
        log "A enviar o backup para o destino off-site (OFFSITE_BACKUP_CMD)…"
        if ! bash -c "$OFFSITE_BACKUP_CMD" _ "$file"; then
            err "O comando de backup off-site falhou — a abortar (as migrações não têm rollback)."
            return 1
        fi
        log "Backup off-site confirmado (OFFSITE_BACKUP_CMD)."
        return 0
    fi

    if [[ -z "${BACKUP_S3_BUCKET:-}" ]]; then
        err "Sem destino de backup off-site configurado em $ENV_FILE."
        err "Um backup só no mesmo VPS não protege contra a perda do host."
        err "Defina BACKUP_S3_BUCKET=<bucket> (requer o CLI 'aws') ou"
        err "OFFSITE_BACKUP_CMD='<comando que recebe o dump em \$1>'."
        err "Para avançar mesmo assim (NÃO recomendado): SKIP_OFFSITE_BACKUP=1"
        return 1
    fi

    if ! command -v aws >/dev/null 2>&1; then
        err "BACKUP_S3_BUCKET definido mas o CLI 'aws' não está instalado no host."
        return 1
    fi

    local key="norteshop/$(basename "$file")"
    log "A enviar o backup para s3://$BACKUP_S3_BUCKET/${key} …"
    if ! aws s3 cp "$file" "s3://$BACKUP_S3_BUCKET/${key}" --storage-class STANDARD_IA; then
        err "Falha no upload para S3 — a abortar (as migrações não têm rollback)."
        return 1
    fi
    if ! aws s3api head-object --bucket "$BACKUP_S3_BUCKET" --key "$key" >/dev/null 2>&1; then
        err "O upload S3 não foi confirmado (head-object falhou) — a abortar."
        return 1
    fi
    log "Backup off-site confirmado (s3://$BACKUP_S3_BUCKET)."
}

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

dump_database_to_stdout() {
    prepare_pg_dump_target
    if command -v pg_dump >/dev/null 2>&1; then
        (
            [[ -n "$NSM_PG_USER" ]] && export PGUSER="$NSM_PG_USER"
            [[ -n "$NSM_PG_PASSWORD" ]] && export PGPASSWORD="$NSM_PG_PASSWORD"
            exec pg_dump "$NSM_PG_URL" --no-owner --no-privileges
        )
        return
    fi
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

backup_before_deploy() {
    if [[ "${SKIP_BACKUP:-0}" == "1" ]]; then
        warn "SKIP_BACKUP=1 — a avançar SEM backup. As migrações não têm rollback."
        return 0
    fi
    mkdir -p -m 700 "$BACKUP_DIR"
    chmod 700 "$BACKUP_DIR" 2>/dev/null || true
    local file="${BACKUP_DIR}/pre-deploy_$(date +%Y%m%d_%H%M%S).sql.gz"
    log "Backup pré-deploy da base de dados → $file"

    if ! dump_database_to_stdout | gzip > "$file"; then
        rm -f "$file"
        err "Falha no backup pré-deploy — a abortar (use SKIP_BACKUP=1 para forçar)."
        err "Verifique DB_URL/DB_USER/DB_PASSWORD e se o VPS alcança o Supabase (Session Pooler :5432)."
        exit 1
    fi
    chmod 600 "$file" 2>/dev/null || true
    if ! gunzip -t "$file" 2>/dev/null || [[ "$(gunzip -c "$file" | wc -c)" -lt 1024 ]]; then
        rm -f "$file"
        err "O backup pré-deploy está corrompido ou demasiado pequeno — a abortar."
        exit 1
    fi
    log "Backup guardado e verificado ($(du -h "$file" | cut -f1))."

    if [[ "${SKIP_OFFSITE_BACKUP:-0}" == "1" ]]; then
        warn "SKIP_OFFSITE_BACKUP=1 — backup só LOCAL. Se o VPS se perder, perde também o backup."
        return 0
    fi
    offsite_backup "$file" || exit 1
    warn "Dump guardado em $file. Para repor no Supabase use o painel/PITR ou psql num projeto limpo;"
    warn "o scripts/restore.sh continua orientado ao PostgreSQL local (ver README > Backups)."
}

# -----------------------------------------------------------------------------
# Build & Deploy
# -----------------------------------------------------------------------------
if [[ "${SKIP_PORT_CHECK:-0}" != "1" ]]; then
    log "A verificar as portas publicadas (evita contentores sem rede)..."
    if [[ ! -x ./scripts/docker-net-check.sh ]]; then
        warn "scripts/docker-net-check.sh não encontrado — verificação de portas ignorada."
    elif ! COMPOSE_FILE="$COMPOSE_FILE" ./scripts/docker-net-check.sh --preflight; then
        err "Há portas já ocupadas: o contentor correspondente arrancaria sem rede."
        err "Liberte a porta ou arranque com SKIP_PORT_CHECK=1 (não recomendado)."
        exit 1
    fi
fi

backup_before_deploy
capture_previous_images

DEPLOY_ACTIVE=1
log "A fazer build das imagens (${NSM_API_IMAGE} / ${NSM_FRONTEND_IMAGE})..."
compose build --pull

log "A validar configuração do nginx..."
if ! compose run --rm --no-deps nginx nginx -t; then
    err "Configuração do nginx inválida — deploy abortado antes de subir."
    exit 1
fi

log "A subir API (aplica as migrações Flyway no arranque)..."
compose up -d api

if ! wait_for "API saudável (liveness)" "$API_WAIT_SECONDS" \
        curl --noproxy '*' --max-time 5 -fsS http://127.0.0.1:8080/actuator/health/liveness; then
    exit 1
fi

# Gate de readiness real (readinessState + DB + Redis). Por omissão bloqueia o
# deploy; ALLOW_DEGRADED_READINESS=1 permite continuar explicitamente.
if ! wait_for "API readiness (DB/Redis)" "$API_WAIT_SECONDS" \
        curl --noproxy '*' --max-time 5 -fsS http://127.0.0.1:8080/actuator/health/readiness; then
    if [[ "${ALLOW_DEGRADED_READINESS:-0}" == "1" ]]; then
        warn "Readiness DOWN (ALLOW_DEGRADED_READINESS=1): rate limit, bloqueio de brute-force e revogação de sessões podem estar DESLIGADOS."
    else
        err "Readiness DOWN: a API não alcança o Supabase (PostgreSQL) ou o Upstash (Redis)."
        err "Verifique DB_URL/DB_PASSWORD, REDIS_HOST/REDIS_PASSWORD e REDIS_SSL=true."
        err "Para forçar (NÃO recomendado): ALLOW_DEGRADED_READINESS=1 ./deploy.sh $ENV"
        exit 1
    fi
fi

log "A subir Frontend..."
compose up -d frontend
if ! wait_for "Frontend saudável" "$FRONTEND_WAIT_SECONDS" \
        curl --noproxy '*' --max-time 5 -fsS http://127.0.0.1:3000/; then
    exit 1
fi

log "A (re)criar Nginx para resolver os novos upstreams e aplicar a configuração..."
compose up -d --no-deps --force-recreate nginx
NGINX_UPDATED=1
if ! wait_for "Nginx saudável (/healthz)" "$FRONTEND_WAIT_SECONDS" \
        curl --noproxy '*' --max-time 5 -fsS http://127.0.0.1/healthz; then
    exit 1
fi

if [[ "${PAYMENTS_MODE:-simulated}" != "live" ]]; then
    warn "PAYMENTS_MODE=${PAYMENTS_MODE:-simulated}: pagamentos online (M-Pesa/e-Mola/mKesh/cartão) DESATIVADOS (503)."
    warn "Sem métodos de pagamento, a loja NÃO consegue fechar encomendas. Configure a Debito Pay (PAYMENTS_API_KEY, PAYMENTS_MERCHANT_ID, PAYMENTS_WALLET_CODE) e use PAYMENTS_MODE=live."
fi

DEPLOY_ACTIVE=0
log "Deploy concluído! Verificando saúde dos serviços..."
compose ps

echo
log "Endpoints:"
echo "  Frontend:  $APP_BASE_URL"
echo "  API:       $NEXT_PUBLIC_API_URL"
echo "  Health:    http://127.0.0.1:8080/actuator/health (interno)"
echo
warn "Não esqueça de:"
echo "  1. Configurar os backups automáticos COM destino off-site (scripts/install-backup-cron.sh + BACKUP_S3_BUCKET)"
echo "  2. Configurar a renovação TLS automática: scripts/install-certbot-renew.sh (deploy-hook incluído)"
echo "  3. Monitorizar logs: docker compose -f $COMPOSE_FILE logs -f"
echo "  4. Rever os avisos [PROD] do arranque da API: docker compose -f $COMPOSE_FILE logs api | grep '\[PROD\]'"
echo "  5. Subir a monitorização COM alertas — sem destino, as regras disparam e ninguém é avisado:"
echo "       GRAFANA_ADMIN_PASSWORD='<password>' ALERT_WEBHOOK_URL='<webhook>' docker compose --env-file .env.prod -f monitoring/docker-compose.monitoring.yml --profile alerting up -d"
echo "     (a aplicação degrada em vez de cair: uma avaria parcial só se vê nos alertas)"
echo "  6. Confirmar o travão do checkout (ORDERS_MAX_PER_CONTACT / ORDERS_MAX_GLOBAL_PER_HOUR) e a retenção"
echo "     de pedidos — ORDERS_RETENTION_DAYS (por omissão 730 dias; 0 = desligado, nunca apaga pedidos em curso)"
