#!/usr/bin/env bash
# =============================================================================
# NorteShopMoz — Verificação de robustez de produção
#
# Corre no CI e localmente (`./scripts/hardening-check.sh`). Falha se alguma das
# invariantes que evitam quedas/fugas em produção for revertida por engano:
#
#  1. Monitorização fechada   — portas em loopback, Grafana com password
#                               obrigatória, Prometheus sem admin API/lifecycle.
#  2. Healthcheck da API      — usa liveness (não depende de Redis/DB) e o
#                               deploy.sh tem teto de espera (não pendura).
#  3. TLS ↔ cookies           — produção não pode servir HTTP com cookies Secure
#                               nem declarar https:// sem conf SSL válida: a conf
#                               SSL é um template com ${APP_DOMAIN} (sem domínio
#                               fixo) e o deploy valida os certificados antes de
#                               subir o nginx.
#  4. Backups                 — deploy faz dump pré-deploy via DB_URL (Supabase);
#                               o backup.sh suporta URL (produção) e contentor
#                               local, com cópia off-site obrigatória.
#  5. Idle timeout de sessão  — configurado no backend, não só no cliente.
#  6. Deploy/TLS              — execução real do deploy.sh (aborta sem certs).
#  7. Rate limit e tokens     — pedidos autenticados por conta (CGNAT), tokens
#                               nunca no corpo, access token curto, uploads com
#                               volume, carrinhos de convidado expurgados.
#  8. Cache, uploads e CSP    — a cache do catálogo falha aberta (Redis em baixo
#                               não derruba o catálogo), o nginx aceita o upload
#                               de imagens (client_max_body_size), o healthcheck
#                               da API tem o `curl` instalado na imagem e o CSP só
#                               força HTTPS quando o pedido é HTTPS.
#  9. Manutenção/estatísticas — manutenção periódica e agregações no SQL.
# 10. Quedas evitadas         — prod sem contentores locais db/redis/redis-cache
#                               nem portas publicadas para estado; pool JDBC
#                               dimensionado, checkout numa só passagem ao
#                               catálogo, travão do checkout por contacto, regras de
#                               alerta carregadas/encaminhadas e expurgo de
#                               pedidos desligado por omissão.
# 11. Disco/memória/CSP       — limite de logs em todos os contentores (o
#                               json-file enchia o disco), shm_size se houver
#                               Postgres local, rate limit de janela fixa (a
#                               deslizante esgotava o Redis noeviction com uns
#                               milhares de IPs), travão nos emails públicos e
#                               CSP definido num só sítio.
# 12. Deploy em VPS          — o deploy é feito exclusivamente em VPS
#                               (nginx + frontend + api no docker-compose.prod.yml
#                               via deploy.sh). Não pode voltar a haver restos de
#                               PaaS (Railway) nem fluxos de deploy fora
#                               do VPS que passassem despercebidos.
# =============================================================================

set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

FAILED=0
pass() { echo -e "  \033[0;32m✔\033[0m $1"; }
fail() { echo -e "  \033[0;31m✘\033[0m $1"; FAILED=1; }

# `--unbound` para literais: procuramos texto, não regex.
has() { grep -qF -- "$2" "$1" 2>/dev/null; }
lacks() { ! grep -qF -- "$2" "$1" 2>/dev/null; }

MON="monitoring/docker-compose.monitoring.yml"
PROD="docker-compose.prod.yml"
DEPLOY="deploy.sh"
BACKUP="scripts/backup.sh"
APP_YAML="backend/src/main/resources/application.yaml"
AUTH="backend/src/main/java/mz/norteshopmoz/api/service/AuthService.java"

echo "1) Monitorização não exposta na internet"
for port in 9090 9093 3001 9100 9115 9187 9121 8081; do
    if grep -qE "^      - \"127\.0\.0\.1:${port}:" "$MON"; then
        pass "porta ${port} ligada a 127.0.0.1"
    else
        fail "porta ${port} não está ligada a 127.0.0.1 (exposta na internet)"
    fi
done
if grep -qE 'GRAFANA_ADMIN_PASSWORD:\?' "$MON"; then
    pass "Grafana exige password (sem valor por omissão)"
else
    fail "Grafana com password por omissão (admin123)"
fi
# Só conta como problema se for um item ACTIVO da lista `command:` — as flags
# aparecem também em comentários a explicar porque foram removidas.
if grep -qE "^ *- '--web\.enable-(admin-api|lifecycle)'" "$MON"; then
    fail "Prometheus com admin API / lifecycle (apaga dados e desliga remotamente)"
else
    pass "Prometheus sem admin API nem lifecycle"
fi

echo "2) Healthcheck e deploy com teto de espera"
if has "$PROD" "/actuator/health/liveness"; then
    pass "healthcheck da API usa liveness (independente de Redis/DB)"
else
    fail "healthcheck da API depende de /actuator/health (cai com o Redis)"
fi
if has "$APP_YAML" "liveness:" && has "$APP_YAML" "probes:"; then
    pass "sondas liveness/readiness configuradas"
else
    fail "sondas liveness/readiness não configuradas em application.yaml"
fi
if has "$DEPLOY" "API_WAIT_SECONDS" && has "$DEPLOY" "wait_for"; then
    pass "deploy.sh com teto de espera (não pendura)"
else
    fail "deploy.sh sem teto de espera (until … sleep infinito)"
fi
# Uma porta publicada já ocupada faz o Docker reverter o endpoint: o contentor
# arranca SEM rede e sem porta e o healthcheck (local ao contentor) diz "healthy".
if has "$DEPLOY" "docker-net-check.sh" && has "$DEPLOY" "SKIP_PORT_CHECK"; then
    pass "deploy.sh verifica as portas publicadas (evita contentor 'healthy' sem rede)"
else
    fail "deploy.sh sobe os contentores sem verificar as portas publicadas"
fi

echo "3) Coerência TLS ↔ cookies"
if has "$DEPLOY" "NGINX_CONF"; then
    pass "deploy.sh exige conf SSL do nginx quando APP_BASE_URL é https"
else
    fail "deploy.sh não valida a conf SSL do nginx para APP_BASE_URL https"
fi
NGINX_TPL="nginx/nginx.conf.template"
if has "$NGINX_TPL" '${APP_DOMAIN}' && has "$NGINX_TPL" '/etc/letsencrypt/live/${APP_DOMAIN}/fullchain.pem'; then
    pass "conf SSL é template com \${APP_DOMAIN} (sem domínio fixo nos certificados)"
else
    fail "conf SSL com caminho de certificado fixo: o nginx não arranca no domínio real"
fi
if grep -qE 'ssl_certificate[^;]*/live/[a-z0-9.-]+\.(com|net|org|mz)/' "$NGINX_TPL"; then
    fail "domínio fixo no caminho dos certificados de $NGINX_TPL"
else
    pass "nenhum domínio fixo nos caminhos dos certificados"
fi
if has "$DEPLOY" '$CERTBOT_CERTS/live/$APP_DOMAIN' && has "$DEPLOY" "fullchain.pem"; then
    pass "deploy.sh valida que os certificados existem antes de subir o nginx"
else
    fail "deploy.sh sobe o nginx sem verificar os certificados"
fi
if has "$DEPLOY" "nginx/nginx.conf.template"; then
    pass "deploy.sh renderiza a conf SSL (\${APP_DOMAIN} resolvido no host)"
else
    fail "deploy.sh não renderiza o template da conf SSL"
fi
if grep -qE '^      - \$\{CERTBOT_CERTS' "$PROD"; then
    pass "certificados do certbot montados no nginx (não só comentados)"
else
    fail "volume dos certificados comentado: ativar TLS exige editar o compose"
fi
if has "$NGINX_TPL" "/healthz" && has "$PROD" "http://localhost/healthz"; then
    pass "healthcheck do nginx em /healthz (não segue o redirect para HTTPS)"
else
    fail "healthcheck do nginx a bater em / (unhealthy no modo HTTPS)"
fi
if has "$PROD" 'NGINX_CONF:-'; then
    pass "conf do nginx configurável (HTTP por omissão, SSL quando pedido)"
else
    fail "docker-compose.prod.yml fixa a conf HTTP do nginx"
fi
if grep -q "APP_COOKIE_SECURE" backend/src/main/java/mz/norteshopmoz/api/config/ProductionConfigGuard.java; then
    pass "guard de arranque valida cookies Secure vs esquema"
else
    fail "sem validação de cookies Secure vs esquema no arranque"
fi

echo "4) Backups"
if has "$DEPLOY" "backup_before_deploy" && has "$DEPLOY" "pg_dump"; then
    pass "deploy.sh faz dump pré-deploy (as migrações não têm rollback)"
else
    fail "deploy.sh não faz backup antes de migrar"
fi
if has "$BACKUP" "exec -T \"\$DB_SERVICE\" pg_dump"; then
    pass "backup.sh mantém modo docker para stack local"
else
    fail "backup.sh perdeu suporte ao contentor PostgreSQL local"
fi
if has "$BACKUP" "dump_database_url" && has "$BACKUP" 'MODE:-url' && has "$DEPLOY" "dump_database_to_stdout"; then
    pass "backup (deploy e diário) usa DB_URL do Supabase (modo url)"
else
    fail "deploy/backup não fazem dump da base gerida via DB_URL"
fi
if has "$BACKUP" "--verify-only"; then
    pass "backup.sh trata --verify-only (o cron usa-o e antes falhava sempre)"
else
    fail "backup.sh não trata --verify-only"
fi
if [[ -f scripts/install-backup-cron.sh ]] && has scripts/install-backup-cron.sh "/etc/cron.d/norteshop-backups"; then
    pass "instalador de cron presente (os backups não ficam só num modelo)"
else
    fail "sem instalador de cron: os backups automáticos não são instalados"
fi
# Backup off-site OBRIGATÓRIO também no backup diário (não só no deploy): um dump
# guardado só no VPS perde-se com o host (disco, ransomware, corrupção).
if has scripts/backup.sh "offsite_backup" && has scripts/backup.sh "SKIP_OFFSITE_BACKUP" \
        && has scripts/install-backup-cron.sh "BACKUP_S3_BUCKET" \
        && has scripts/install-backup-cron.sh "SKIP_OFFSITE_BACKUP"; then
    pass "backup diário exige destino off-site (não fica só no VPS)"
else
    fail "backup diário pode ficar só no VPS (perde-se com o host)"
fi
if grep -qE "^30 2 \* \* \* root .*backup\.sh" scripts/install-backup-cron.sh; then
    pass "cron com caminho escapado/quoting seguro (sobrevive a caminhos com espaços)"
else
    fail "cron com caminho não seguro"
fi
if lacks scripts/install-backup-cron.sh "OFFSITE_TAG" && grep -qE 'ENV_FILE=' scripts/install-backup-cron.sh; then
    pass "cron não embute segredos/OFFSITE_BACKUP_CMD (lê .env.prod com permissões restritas)"
else
    fail "cron pode expor segredos ou comando off-site"
fi
if has "$BACKUP" "umask 077" && has "$BACKUP" "flock" && has "$BACKUP" "MAX_BACKUP_AGE_HOURS" && has "$BACKUP" "write_metrics"; then
    pass "backup com umask 077/lock/atomicidade/idade máxima/métricas"
else
    fail "backup sem lock/umask/validação de idade/métricas"
fi
if has "$BACKUP" "norteshop_uploads_" && has "$BACKUP" "backup_uploads"; then
    pass "backup inclui volume uploads"
else
    fail "backup não inclui uploads locais"
fi
if has "scripts/restore.sh" "ON_ERROR_STOP=1" && has "scripts/restore.sh" "--exit-on-error" && ! grep -qE 'pg_restore.*\|[[:space:]]*tail' scripts/restore.sh; then
    pass "restore com ON_ERROR_STOP/exit-on-error e sem falso sucesso por tail"
else
    fail "restore pode esconder erros ou reportar sucesso parcial"
fi
if has "scripts/pitr_setup.sh" "NÃO altera" && lacks "scripts/pitr_setup.sh" "rm -rf /var/lib/postgresql/data"; then
    pass "pitr_setup não destrutivo (gerador validado; sem apagar PGDATA)"
else
    fail "pitr_setup ainda contém fluxo destrutivo/inválido"
fi
if has "scripts/install-certbot-renew.sh" "certbot-renew.sh" && has "scripts/certbot-deploy-hook.sh" "nginx -t" && has "deploy.sh" "checkend"; then
    pass "certbot renew + deploy-hook + validação checkend presentes"
else
    fail "falta automação/validação de renovação TLS"
fi
if has "deploy.sh" "compose run --rm --no-deps nginx nginx -t" && has "deploy.sh" "force-recreate nginx" && has "deploy.sh" "rollback_deploy"; then
    pass "deploy valida nginx, recria upstreams e tem rollback/versões"
else
    fail "deploy sem nginx -t/recreate/rollback"
fi
if has "deploy.sh" "is_placeholder" && has "deploy.sh" "TROQUE-ME" && has "deploy.sh" "APP_DOMAIN" && has "deploy.sh" "chmod 600"; then
    pass "deploy rejeita placeholders e valida permissões/APP_DOMAIN"
else
    fail "deploy aceita placeholders/permissões inseguras"
fi
if has "monitoring/docker-compose.monitoring.yml" "nsm-prod-network" && has monitoring/prometheus/prometheus.yml "targets: ['api:8080']" && has monitoring/prometheus/prometheus.yml "targets: ['postgres-exporter:9187']" && lacks monitoring/prometheus/prometheus.yml "host.docker.internal"; then
    pass "Prometheus/exporters por nomes de serviço na rede correta"
else
    fail "Prometheus/exporters ainda inalcançáveis ou dependentes de host.docker.internal"
fi
if has monitoring/docker-compose.monitoring.yml "--path.rootfs=/rootfs" && has monitoring/docker-compose.monitoring.yml 'com.docker.network.driver.mtu: "1200"' && has monitoring/docker-compose.monitoring.yml "retention.size"; then
    pass "node-exporter rootfs, MTU 1200 e retenção máxima Prometheus"
else
    fail "node-exporter/MTU/retenção Prometheus incompletos"
fi
if has monitoring/prometheus/rules/nsm-alerts.yml "NsmBackupEmFalta" && has monitoring/prometheus/rules/nsm-alerts.yml "NsmCertificadoTlsCritico" && has monitoring/prometheus/rules/nsm-alerts.yml "NsmExportersCriticosDown" && has monitoring/prometheus/rules/nsm-alerts.yml "absent(up"; then
    pass "alertas up/absent, backup e TLS presentes"
else
    fail "faltam alertas up/absent/backup/TLS"
fi
if has "nginx/snippets/cloudflare-real-ip.conf" "CF-Connecting-IP" && has nginx/nginx.conf.template "ssl_reject_handshake on;" && has nginx/nginx.conf.template "default_server" && has nginx/snippets/security-headers.conf "geolocation=(self)"; then
    pass "nginx com real IP Cloudflare, default_server 444, HSTS canónico e Permissions-Policy coerente"
else
    fail "configuração de borda nginx incompleta"
fi
if has "docker-compose.prod.yml" "PROXY_TOKEN" && has "docker-compose.prod.yml" "CLIENT_IP_HEADER" && has "docker-compose.prod.yml" "DB_POOL_SIZE" && has "docker-compose.prod.yml" "FLYWAY_URL" && has "docker-compose.prod.yml" "NEXT_PUBLIC_SUPPORT_PHONE"; then
    pass "compose prod repassa variáveis de backend/frontend documentadas"
else
    fail "compose prod omite variáveis suportadas"
fi
if has "docker-compose.prod.yml" "condition: service_healthy" && has "docker-compose.prod.yml" "read_only: true" && has "docker-compose.prod.yml" "cap_drop:" && has "docker-compose.yml" '"127.0.0.1:8080:8080"'; then
    pass "depends_on healthy/hardening de contentores/dev API em loopback"
else
    fail "hardening de contentores/dependências/porta dev incompleto"
fi
if [[ -f backend/.dockerignore ]] && has frontend/.dockerignore ".dev.vars" && has frontend/.dockerignore ".open-next" && has backend/.dockerignore "target"; then
    pass ".dockerignore backend/frontend cobre segredos e artefactos"
else
    fail ".dockerignore incompleto"
fi

echo "5) Inatividade de sessão"
if has "$APP_YAML" "idle-timeout-minutes"; then
    pass "idle timeout configurado no servidor"
else
    fail "sem idle timeout no servidor (a sessão de 30 min era só do cliente)"
fi
if has "$AUTH" "isExpired(" && has "$AUTH" "sessionIdleService.end("; then
    pass "refresh e logout respeitam a janela de inatividade"
else
    fail "refresh/logout não aplicam a janela de inatividade"
fi

echo "6) Domínio e TLS do deploy (execução real do deploy.sh)"
# Corre o deploy.sh a sério num diretório temporário, com certificados
# inexistentes: tem de abortar ANTES de tocar no docker, com o domínio derivado
# de APP_BASE_URL no diagnóstico. Uma conf SSL com domínio fixo (norteshopmoz.com)
# + APP_BASE_URL de outro domínio = nginx sem certificado válido.
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
cp "$DEPLOY" "$tmp_dir/deploy.sh"
: > "$tmp_dir/docker-compose.prod.yml"
cat > "$tmp_dir/.env.prod" <<'ENVFILE'
JWT_SECRET=segredo_de_teste_suficientemente_longo_1234567890
DB_URL=postgresql://postgres:dbpass@db.exemplo.com:5432/postgres?sslmode=require
DB_PASSWORD=dbpass
REDIS_HOST=redis.exemplo.com
REDIS_PASSWORD=redispass
RESEND_API_KEY=re_test
CLOUDINARY_CLOUD_NAME=cloud
CLOUDINARY_API_KEY=key
CLOUDINARY_API_SECRET=secret
APP_BASE_URL=https://loja.exemplo.com
CORS_ALLOWED_ORIGINS=https://loja.exemplo.com
NEXT_PUBLIC_API_URL=https://loja.exemplo.com
APP_COOKIE_SECURE=true
ENVFILE
deploy_out=""
if deploy_out="$(cd "$tmp_dir" && SKIP_PORT_CHECK=1 CERTBOT_CERTS="$tmp_dir/certbot-inexistente" bash deploy.sh prod 2>&1)"; then
    fail "deploy.sh não abortou sem certificados (subiria o nginx sem TLS)"
elif grep -q "loja.exemplo.com" <<<"$deploy_out" && grep -q "Certificado em falta" <<<"$deploy_out"; then
    pass "deploy.sh deriva o domínio de APP_BASE_URL e aborta sem certificados"
else
    fail "deploy.sh não deu diagnóstico do domínio/certificado em falta: $(head -1 <<<"$deploy_out")"
fi

# Sem APP_BASE_URL https, a conf HTTP tem de continuar a ser aceite (o caminho
# das lojas que ainda servem por IP não pode ficar bloqueado). O docker e o curl
# são substituídos por shims: o objetivo é ver o que o deploy.sh faria, sem
# tocar em contentores nem esperar por sondas.
mkdir -p "$tmp_dir/bin"
cat > "$tmp_dir/bin/docker" <<'SHIM'
#!/bin/sh
[ -n "${SHIM_LOG:-}" ] && echo "NGINX_CONF=${NGINX_CONF:-<por-omissao>}" >>"$SHIM_LOG"
exit 0
SHIM
cat > "$tmp_dir/bin/curl" <<'SHIM'
#!/bin/sh
echo '{"status":"UP"}'
SHIM
# Shim do CLI 'aws': o deploy exige um destino off-site e usa `aws s3 cp` quando
# BACKUP_S3_BUCKET está definido. Um no-op bem-sucedido deixa o deploy avançar.
cat > "$tmp_dir/bin/aws" <<'SHIM'
#!/bin/sh
exit 0
SHIM
cat > "$tmp_dir/bin/pg_dump" <<'SHIM'
#!/bin/sh
echo 'CREATE TABLE backup_smoke_test (id int);'
SHIM
chmod +x "$tmp_dir/bin/docker" "$tmp_dir/bin/curl" "$tmp_dir/bin/aws" "$tmp_dir/bin/pg_dump"

cat > "$tmp_dir/.env.prod" <<'ENVFILE'
JWT_SECRET=segredo_de_teste_suficientemente_longo_1234567890
DB_URL=postgresql://postgres:dbpass@db.exemplo.com:5432/postgres?sslmode=require
DB_PASSWORD=dbpass
REDIS_HOST=redis.exemplo.com
REDIS_PASSWORD=redispass
RESEND_API_KEY=re_test
CLOUDINARY_CLOUD_NAME=cloud
CLOUDINARY_API_KEY=key
CLOUDINARY_API_SECRET=secret
APP_BASE_URL=http://203.0.113.9
CORS_ALLOWED_ORIGINS=http://203.0.113.9
NEXT_PUBLIC_API_URL=http://203.0.113.9
APP_COOKIE_SECURE=false
BACKUP_S3_BUCKET=nsm-backups-teste
ENVFILE
if http_out="$(cd "$tmp_dir" && SKIP_PORT_CHECK=1 PATH="$tmp_dir/bin:$PATH" bash deploy.sh prod 2>&1)"; then
    if grep -q "Certificado em falta" <<<"$http_out"; then
        fail "deploy.sh exigiu certificados em modo HTTP (bloquearia lojas sem domínio)"
    elif [[ -e "$tmp_dir/nginx/.generated/default.conf" ]]; then
        fail "modo HTTP gerou uma conf SSL (esperava a conf HTTP por omissão)"
    elif grep -q "Loja em HTTP" <<<"$http_out"; then
        pass "modo HTTP usa a conf HTTP por omissão, sem exigir certificados"
    else
        fail "modo HTTP não avisou que a loja serve HTTP"
    fi
else
    fail "deploy.sh falhou em modo HTTP: $(tail -1 <<<"$http_out")"
fi

# Backup off-site OBRIGATÓRIO: um dump guardado só no VPS que estamos a
# substituir não protege contra a perda do host — e as migrações Flyway, que
# correm no arranque, não têm rollback. Sem destino configurado o deploy TEM de
# abortar (e explicar o que falta), não avançar em silêncio.
cat > "$tmp_dir/.env.prod" <<'ENVFILE'
JWT_SECRET=segredo_de_teste_suficientemente_longo_1234567890
DB_URL=postgresql://postgres:dbpass@db.exemplo.com:5432/postgres?sslmode=require
DB_PASSWORD=dbpass
REDIS_HOST=redis.exemplo.com
REDIS_PASSWORD=redispass
RESEND_API_KEY=re_test
CLOUDINARY_CLOUD_NAME=cloud
CLOUDINARY_API_KEY=key
CLOUDINARY_API_SECRET=secret
APP_BASE_URL=http://203.0.113.9
CORS_ALLOWED_ORIGINS=http://203.0.113.9
NEXT_PUBLIC_API_URL=http://203.0.113.9
APP_COOKIE_SECURE=false
ENVFILE
if no_offsite_out="$(cd "$tmp_dir" && SKIP_PORT_CHECK=1 PATH="$tmp_dir/bin:$PATH" bash deploy.sh prod 2>&1)"; then
    fail "deploy.sh avançou sem destino de backup off-site (perde-se a cópia com o host)"
elif grep -q "backup off-site" <<<"$no_offsite_out" && grep -q "BACKUP_S3_BUCKET" <<<"$no_offsite_out"; then
    pass "deploy.sh exige um destino de backup off-site (aborta sem ele)"
else
    fail "deploy.sh abortou sem explicar o requisito de backup off-site: $(tail -1 <<<"$no_offsite_out")"
fi

echo "7) Rate limit, tokens, uploads e carrinhos de convidado"
RATELIMIT="backend/src/main/java/mz/norteshopmoz/api/config/RateLimitFilter.java"
AUTH_DTO="backend/src/main/java/mz/norteshopmoz/api/web/dto/AuthDtos.java"
CART_CTRL="backend/src/main/java/mz/norteshopmoz/api/web/CartController.java"
if has "$RATELIMIT" "api:u:" && has "$RATELIMIT" "anon-api"; then
    pass "rate limit chaveia pedidos autenticados por conta (não por IP)"
else
    fail "rate limit por IP: clientes atrás de CGNAT partilham a quota e recebem 429"
fi
# O bucket anónimo (carrinho de convidado, cupão) tem de ser generoso — um limite
# baixo por IP estrangula todos os clientes que partilham um IP de operadora.
if has "$APP_YAML" 'anon-api:' && has "$APP_YAML" 'max-requests: ${RATE_LIMIT_ANON_MAX:600}'; then
    pass "bucket anónimo generoso (sobrevive a CGNAT)"
else
    fail "sem bucket anónimo generoso: carrinho/cupão anónimos estrangulados por IP"
fi
if grep -qE "record AuthResponse\(UserDto user, String csrfToken, long expiresInSeconds\)" "$AUTH_DTO"; then
    pass "AuthResponse não devolve tokens no corpo (só cookies HttpOnly)"
else
    fail "AuthResponse devolve tokens JWT no corpo (XSS/registos ficam com o refresh token)"
fi
if has "$PROD" 'JWT_EXPIRATION: ${JWT_EXPIRATION:-3600}'; then
    pass "access token de 1 hora em produção (sessão longa via refresh rotativo)"
else
    fail "access token de longa duração em produção (era 7 dias)"
fi
if has "$PROD" "- uploads:/app/uploads" && grep -qE "^  uploads:" "$PROD"; then
    pass "uploads com volume persistente (as imagens sobrevivem ao deploy)"
else
    fail "uploads no disco efémero do contentor: imagens de produto perdem-se no deploy"
fi
if has "$APP_YAML" "guest-retention-days" \
        && [[ -f backend/src/main/resources/db/migration/V2__guest_cart_cleanup.sql ]] \
        && [[ -f backend/src/main/java/mz/norteshopmoz/api/service/GuestCartCleanup.java ]]; then
    pass "carrinhos de convidado expurgados (updated_at + tarefa agendada)"
else
    fail "carrinhos de convidado sem expurgo: crescimento ilimitado da base de dados"
fi
if has "$CART_CTRL" "GUEST_ID"; then
    pass "X-Guest-Id validado (formato e tamanho)"
else
    fail "X-Guest-Id aceite sem validação (um header longo rebentava com 500)"
fi

echo "8) Manutenção periódica e estatísticas agregadas no SQL"
if has "$APP_YAML" "maintenance:" \
        && [[ -f backend/src/main/java/mz/norteshopmoz/api/service/MaintenanceCleanup.java ]] \
        && [[ -f backend/src/main/java/mz/norteshopmoz/api/service/OrphanDataCleanup.java ]]; then
    pass "manutenção periódica (sessões e idempotência no Redis + órfãos na BD)"
else
    fail "sem manutenção periódica: chaves órfãs acumulam no Redis/BD"
fi
# ShedLock: com mais de uma réplica, todas correriam as tarefas periódicas em
# paralelo. O lock partilhado na base de dados garante uma só execução por período.
SHEDLOCK_CFG="backend/src/main/java/mz/norteshopmoz/api/config/SchedulerLockConfig.java"
if [[ -f "$SHEDLOCK_CFG" ]] && has "$SHEDLOCK_CFG" "@EnableSchedulerLock" \
        && has "$SHEDLOCK_CFG" "usingDbTime" \
        && [[ -f backend/src/main/resources/db/migration/V7__shedlock.sql ]] \
        && has backend/src/main/java/mz/norteshopmoz/api/service/MaintenanceCleanup.java "@SchedulerLock" \
        && has backend/src/main/java/mz/norteshopmoz/api/service/GuestCartCleanup.java "@SchedulerLock"; then
    pass "agendadores com lock distribuído (ShedLock; uma execução por período entre réplicas)"
else
    fail "agendadores sem lock distribuído (várias réplicas correm a manutenção em paralelo)"
fi
ORDER_REPO="backend/src/main/java/mz/norteshopmoz/api/repository/OrderRepository.java"
ORDER_SVC="backend/src/main/java/mz/norteshopmoz/api/service/OrderService.java"
ORDER_QUERY_SVC="backend/src/main/java/mz/norteshopmoz/api/service/OrderQueryService.java"
if has "$ORDER_REPO" "group by" && has "$ORDER_QUERY_SVC" "salesStats"; then
    pass "estatísticas de vendas agregadas no SQL (sem varrer pedidos em memória)"
else
    fail "estatísticas a somar pedidos em memória (O(n) de memória/latência)"
fi
if [[ -f backend/src/main/resources/db/migration/V3__orders_stats_indexes.sql ]]; then
    pass "índices das agregações (V3) presentes"
else
    fail "sem índices para as agregações do painel"
fi

echo "9) Cache, uploads, healthcheck e CSP"
CACHE_CFG="backend/src/main/java/mz/norteshopmoz/api/config/RedisCacheConfig.java"
# Sem errorHandler próprio o Spring usa o SimpleCacheErrorHandler, que RELANÇA:
# Redis da cache em baixo → todos os endpoints de catálogo respondem 500.
if has "$CACHE_CFG" "CacheErrorHandler" && has "$CACHE_CFG" "implements CachingConfigurer"; then
    pass "cache do catálogo falha aberta (Redis fora não derruba o catálogo)"
else
    fail "cache sem tratamento de erro: uma falha do Redis derruba todo o catálogo (500)"
fi
# Publicar uma imagem de produto falhava com 413: o nginx corta a 1 MB por omissão.
if has "nginx/conf.d/norteshopmoz.conf" "client_max_body_size" \
        && has "nginx/nginx.conf.template" "client_max_body_size"; then
    pass "nginx aceita o upload de imagens (client_max_body_size)"
else
    fail "client_max_body_size em falta no nginx: uploads acima de 1 MB devolvem 413"
fi
# A imagem runtime (eclipse-temurin:21-jre) não traz curl NEM wget: o healthcheck
# ficava sempre a falhar e o deploy preso à espera de UP.
if has "backend/Dockerfile" "curl" \
        && grep -qE 'test: \["CMD", "curl", "-fsS", "http://localhost:8080/actuator/health/liveness"\]' "$PROD"; then
    pass "healthcheck da API com curl instalado na imagem (sem wget inexistente)"
else
    fail "healthcheck da API usa um binário ausente na imagem (contentor sempre unhealthy)"
fi
# Em HTTP (modo IP) o upgrade-insecure-requests reescrevia tudo para https:// e a
# loja ficava inutilizável no browser, sem um único erro no servidor.
PROXY_TS="frontend/src/proxy.ts"
if has "$PROXY_TS" 'isProduction && isHttps ? ["upgrade-insecure-requests"]'; then
    pass "CSP só força HTTPS quando o pedido é HTTPS"
else
    fail "upgrade-insecure-requests incondicional: em modo HTTP a loja deixa de funcionar no browser"
fi
# A cobrança no gateway é uma chamada externa: dentro da transação segurava a
# ligação JDBC e o lock do cupão durante toda a latência do gateway.
if has "$ORDER_SVC" "transactions.execute" && has "$ORDER_SVC" "paymentService.authorize"; then
    pass "cobrança fora da transação de escrita (transação curta para stock/cupão/pedido)"
else
    fail "cobrança dentro da transação: gateway lento esgota o pool e derruba a API"
fi
# A listagem do painel carregava o histórico completo (com itens EAGER) e filtrava
# em memória: memória e latência a crescer sem limite com o número de pedidos.
if has "$ORDER_QUERY_SVC" "PageRequest.of" && has "$ORDER_REPO" "Page<Order> findByStatus" \
        && lacks "$ORDER_REPO" "findAllByOrderByDateDesc"; then
    pass "listagem de pedidos paginada e filtrada no SQL (não carrega o histórico)"
else
    fail "listagem de pedidos sem paginação no SQL (carrega todos os pedidos para memória)"
fi

echo "10) Quedas evitadas: portas, pool JDBC, alertas e checkout"
# A produção usa Supabase + Upstash externos: não pode voltar a ter contentores
# locais de estado (a API passaria a resolver `db`/`redis` inexistentes e a
# voltar a depender de portas publicadas no VPS).
if grep -qE '^  (db|redis|redis-cache):' "$PROD"; then
    fail "docker-compose.prod.yml voltou a definir contentores locais de estado (use Supabase/Upstash)"
else
    pass "produção sem contentores locais db/redis/redis-cache (Supabase/Upstash externos)"
fi
if has "$PROD" 'DB_URL: ${DB_URL:?' && has "$PROD" 'REDIS_HOST: ${REDIS_HOST:?' \
        && has "$PROD" 'REDIS_SSL: ${REDIS_SSL:-true}'; then
    pass "API recebe DB_URL/Redis externos (TLS por omissão) do .env.prod"
else
    fail "API sem ligação externa obrigatória a Supabase/Upstash"
fi
# As portas de db/redis/redis-cache NÃO podem voltar a ser publicadas no host. Se
# outra coisa já ocupar a porta, o Docker reverte o endpoint e o contentor fica a
# correr SEM rede e sem porta — mas "healthy" (o healthcheck corre lá dentro). A
# loja cai e o `docker compose ps` mostra tudo verde. Foi o incidente de agosto
# (nsm-redis-prod contra o Redis do sistema na 6379).
for port in 5432 6379 6380; do
    if grep -qE "^      - \"(127\.0\.0\.1:)?${port}:${port}\"" "$PROD"; then
        fail "docker-compose.prod.yml publica a porta ${port}: um conflito no host deixa o contentor sem rede (loja avariada com tudo 'healthy')"
    else
        pass "porta ${port} não publicada no host (só acessível pela rede do compose)"
    fi
done
# O preflight tem de distinguir "a minha stack já publica a porta" de "outro
# stack publica a porta": no segundo caso o `up -d` reproduz o estado silencioso.
if has scripts/docker-net-check.sh "com.docker.compose.project" \
        && has scripts/docker-net-check.sh "outro stack"; then
    pass "preflight de portas distingue o próprio stack de um stack alheio"
else
    fail "preflight aceita qualquer contentor como dono da porta (falso negativo)"
fi
# Sem dimensionar o pool, o Hikari usa 10 ligações contra 200 threads do Tomcat:
# uma base de dados lenta deixa a loja inteira à espera (e a 500).
if has "$APP_YAML" "hikari:" && has "$APP_YAML" "maximum-pool-size:" \
        && has "$APP_YAML" "connection-timeout:"; then
    pass "pool JDBC dimensionado (não usa os 10 por omissão com 200 threads)"
else
    fail "pool JDBC por omissão (10): a base de dados lenta derruba a API inteira"
fi
# O checkout passou a resolver cada produto UMA vez (era três ciclos sobre os
# itens, cada um com a sua consulta e a sua ligação ao pool).
if has "$ORDER_SVC" "resolveProduct(item, resolved)"; then
    pass "checkout resolve cada produto uma só vez (N consultas e não ~3N)"
else
    fail "checkout com múltiplas passagens ao catálogo (consultas a multiplicar por pedido)"
fi
# Cada pedido desconta stock real + envia email para o endereço que o cliente
# indicar: mesmo exigindo conta, um script com contas descartáveis esgota o
# catálogo e usa a loja como relay sem este travão por contacto.
THROTTLE="backend/src/main/java/mz/norteshopmoz/api/service/OrderThrottleService.java"
if [[ -f "$THROTTLE" ]] && has "$ORDER_SVC" "orderThrottle.assertAllowed" \
        && has "$ORDER_SVC" "orderThrottle.recordCreated"; then
    pass "checkout com travão por contacto (stock e abuso de email)"
else
    fail "checkout sem travão: um script esgota o stock e dispara emails em massa"
fi
# O TTL é definido no MESMO script que faz o INCR (encanamento partilhado em
# RedisCounterThrottle): um INCR seguido de um EXPIRE em chamadas distintas deixa
# — se algo falhar pelo meio — uma chave sem TTL para sempre, e na instância
# `noeviction` essas chaves só crescem até esgotar a memória.
COUNTERS="backend/src/main/java/mz/norteshopmoz/api/config/RedisCounterThrottle.java"
if [[ -f "$COUNTERS" ]] && has "$COUNTERS" "INCR_WINDOW_LUA" && has "$COUNTERS" "PEXPIRE" \
        && has "$THROTTLE" "counters.increment"; then
    pass "contadores com TTL atómico (sem chaves eternas na instância noeviction)"
else
    fail "contadores sem TTL atómico: podem encher a memória do Redis (noeviction)"
fi
# Regras de alerta: a aplicação degrada em vez de morrer (fail-open), por isso
# uma avaria parcial é invisível sem alertas activos.
RULES="monitoring/prometheus/rules/nsm-alerts.yml"
if [[ -f "$RULES" ]] && has monitoring/prometheus/prometheus.yml "rule_files:" \
        && has monitoring/prometheus/prometheus.yml "alertmanagers:"; then
    pass "alertas carregados e encaminhados para o Alertmanager"
else
    fail "sem regras/encaminhamento de alertas: a degradação (fail-open) fica invisível"
fi
if has "$RULES" "probe_success{job=\"nsm-readiness\"}" \
        && has monitoring/prometheus/prometheus.yml "blackbox-exporter"; then
    pass "readiness sondada de fora (a API de pé sem Redis/BD é alertada)"
else
    fail "readiness não monitorizada: 'healthy mas fora da rede' passa despercebido"
fi
if [[ -f monitoring/alertmanager/alertmanager.yml ]] \
        && has monitoring/docker-compose.monitoring.yml "ALERT_WEBHOOK_URL" \
        && has monitoring/docker-compose.monitoring.yml "exec /bin/alertmanager"; then
    pass "Alertmanager com destino obrigatório (não sobe sem para onde avisar)"
else
    fail "Alertmanager sem destino: os alertas disparariam sem avisar ninguém"
fi
# A obrigatoriedade é imposta por um guarda de arranque, e não por `${VAR:?}`:
# o `${…:?}` aborta o `docker compose up` de TODO o ficheiro, mesmo com o perfil
# `alerting` inativo, e quem só quer dashboards deixava de conseguir subir a stack.
if lacks monitoring/docker-compose.monitoring.yml 'ALERT_WEBHOOK_URL:?'; then
    pass "sem \${VAR:?} no compose de monitorização (dashboards não ficam bloqueados)"
else
    fail "\${ALERT_WEBHOOK_URL:?} bloqueia a stack de dashboards (verificado: o compose interpola tudo)"
fi
# `host.docker.internal` só existe automaticamente no Docker Desktop; num VPS
# Linux, sem `extra_hosts`, o Prometheus e os exporters não resolvem o host.
if has monitoring/docker-compose.monitoring.yml "host.docker.internal:host-gateway"; then
    pass "extra_hosts para o host em Linux (Prometheus/exporters resolvem a API)"
else
    fail "sem extra_hosts: no VPS Linux nada em host.docker.internal resolve (up=0 falso)"
fi
# Retenção de pedidos: LIGADA por omissão (730 dias). Sem expurgo a tabela cresce
# sem fim; num VPS único o disco cheio para o PostgreSQL e a loja deixa de aceitar
# pedidos. Só apaga pedidos TERMINAIS antigos — nunca pedidos em curso.
if has "$APP_YAML" 'retention-days: ${ORDERS_RETENTION_DAYS:730}'; then
    pass "expurgo de pedidos ligado por omissão (730 dias, só terminais)"
else
    fail "retenção de pedidos por omissão em falta (a tabela cresce sem fim)"
fi

echo "11) Disco, memória do Redis, email público e CSP"
# Sem limite de logs, o driver json-file cresce sem fim no MESMO disco do
# PostgreSQL. O nginx escreve uma linha por pedido: quando o disco enche, o
# Postgres deixa de escrever WAL e a loja PARA de aceitar pedidos.
if has "$PROD" "x-logging: &default-logging" && has "$PROD" "max-size:" \
        && [[ "$(grep -c 'logging: \*default-logging' "$PROD")" -ge 3 ]]; then
    pass "limite de logs em todos os serviços de produção (disco não enche)"
else
    fail "sem limite de logs: o json-file cresce até encher o disco"
fi
if has "$MON" "x-logging: &default-logging" && has "$MON" "max-size:"; then
    pass "limite de logs na stack de monitorização"
else
    fail "monitorização sem limite de logs (também enche o disco do servidor)"
fi
# /dev/shm de 64 MB faz os workers paralelos do Postgres falharem nas agregações
# do painel — e o erro só aparece com a tabela já grande, ou seja em produção.
# Em produção a base é gerida (Supabase), pelo que não há contentor Postgres
# local; se voltar a haver um, tem de declarar shm_size.
if has "$PROD" "shm_size:"; then
    pass "shm_size definido no PostgreSQL local"
elif lacks "$PROD" "image: postgres:" && has "$PROD" "Supabase"; then
    pass "PostgreSQL gerido (Supabase): sem contentor local (shm_size não aplicável)"
else
    fail "Postgres sem shm_size: consultas paralelas falham com /dev/shm de 64 MB"
fi
# O rate limiter guardava um membro de ZSET por pedido: o balde `safe` (2000/min
# por IP) chegava a ~108 KB por IP, e ~3700 IPs enchiam os 400 MB do Redis de
# estado. Com noeviction isso não descarta, FALHA — deixando de gravar refresh
# tokens e chaves de idempotência. A janela fixa consome O(chaves).
RATELIMITER="backend/src/main/java/mz/norteshopmoz/api/config/RateLimiter.java"
# Só conta se for um comando ACTIVO do script Lua (as palavras aparecem também
# nos comentários a explicar o que foi substituído).
if has "$RATELIMITER" "FIXED_WINDOW_LUA" \
        && grep -qE "redis\.call\('INCR'" "$RATELIMITER" \
        && ! grep -qE "redis\.call\('ZADD'" "$RATELIMITER"; then
    pass "rate limit de janela fixa (memória O(chaves) e não O(limite))"
else
    fail "rate limit com janela deslizante: um scraper com poucos milhares de IPs esgota o Redis noeviction"
fi
# Os endpoints públicos de email (registo, recuperação, reenvio) mandam mensagens
# para o endereço que o PEDIDO indicar: sem travão, queima-se a cota do fornecedor
# (os clientes reais deixam de receber a confirmação do pedido) e a reputação do domínio.
MAIL_THROTTLE="backend/src/main/java/mz/norteshopmoz/api/service/EmailThrottleService.java"
if [[ -f "$MAIL_THROTTLE" ]] && has "$AUTH" "emailThrottle.assertAllowed" \
        && has "$AUTH" "emailThrottle.recordSent"; then
    pass "travão nos emails de endpoints públicos (register/forgot-password/reenvio)"
else
    fail "endpoints públicos de email sem travão: cota do fornecedor e reputação do domínio em risco"
fi
if has "$APP_YAML" "email-throttle:" && has "$APP_YAML" "max-per-address:"; then
    pass "travão de email configurável (por endereço + travão global)"
else
    fail "travão de email sem configuração (limites não ajustáveis por ambiente)"
fi
# Dois cabeçalhos CSP ⇒ o browser aplica a INTERSEÇÃO: uma diretiva em falta num
# deles (a origem da API em connect-src) bloqueava tudo o que o outro permitia.
NGINX_HTTP="nginx/conf.d/norteshopmoz.conf"
# Procura a DIRETIVA ativa (add_header Content-Security-Policy), não a menção:
# o ficheiro explica em comentário porque é que o CSP saiu daqui.
if ! grep -qE '^[[:space:]]*add_header[[:space:]]+Content-Security-Policy' "$NGINX_TPL" \
        && ! grep -qE '^[[:space:]]*add_header[[:space:]]+Content-Security-Policy' "$NGINX_HTTP"; then
    pass "CSP definido num só sítio (middleware do Next) — sem interseção de políticas"
else
    fail "nginx a definir CSP além do Next: o browser aplica a interseção e pode bloquear a API"
fi
# `add_header` numa location substitui os herdados do `server`: as locations de
# estáticos ficavam sem nosniff.
if has "$NGINX_HTTP" "include /etc/nginx/snippets/security-headers.conf;" \
        && has "$NGINX_TPL" "include /etc/nginx/snippets/security-headers.conf;" \
        && [[ -f nginx/snippets/security-headers.conf ]]; then
    pass "cabeçalhos de segurança incluídos nas locations com add_header próprio"
else
    fail "locations de estáticos sem os cabeçalhos de segurança (add_header não é herdado)"
fi
if has "$PROD" "./nginx/snippets:/etc/nginx/snippets:ro"; then
    pass "snippet dos cabeçalhos montado no nginx (o include não falha em runtime)"
else
    fail "snippet não montado: o 'include' deixa o nginx sem arrancar"
fi

echo "12) Deploy em VPS (compose prod + deploy.sh) sem vestígios de PaaS órfãos"
# O deploy em VPS passa por nginx → frontend + api no mesmo compose. O frontend
# pode também ser servido na Cloudflare Workers (OpenNext, ver frontend/README.md),
# mas qualquer vestígio de PaaS abandonado (Railway) é configuração morta
# que induz em erro a operação e pode fazer um deploy silencioso para outro sítio.
if has "$PROD" "context: ./frontend" && has "$PROD" "context: ./backend" \
        && has "$PROD" "container_name: nsm-nginx-prod"; then
    pass "compose de produção constrói frontend + api e serve-os pelo nginx no VPS"
else
    fail "docker-compose.prod.yml sem frontend/api/nginx para o deploy em VPS"
fi
if [[ -x "$DEPLOY" ]] && has "$DEPLOY" "COMPOSE_FILE=\"docker-compose.\${ENV}.yml\"" \
        && has "$DEPLOY" "ENV_FILE=\".env.\${ENV}\""; then
    pass "deploy.sh é o caminho de deploy (compose + .env por ambiente)"
else
    fail "deploy.sh em falta ou sem o contrato compose/.env do VPS"
fi
for stale in ".env.railway.example" "backend/railway.json" "deploy-all.sh"; do
    if [[ -e "$stale" ]]; then
        fail "vestígio de PaaS órfão em $stale (os alvos suportados são VPS e Cloudflare Workers)"
    else
        pass "sem vestígios de PaaS órfãos ($stale)"
    fi
done
if grep -rIqiE "railway" .github/workflows/ 2>/dev/null; then
    fail "workflow de CI/CD ainda referencia Railway (os alvos suportados são VPS e Cloudflare Workers)"
else
    pass "workflows de CI/CD sem deploy para Railway"
fi

echo "13) Validação real de configuração (parse/sintaxe)"
compose_config_check() {
    local file="$1"; shift
    env "$@" docker compose -f "$file" config --quiet >/dev/null 2>&1
}
COMMON_COMPOSE_ENV=(
    "DB_URL=postgresql://postgres:ci-placeholder@db.example.com:5432/postgres?sslmode=require"
    "DB_PASSWORD=ci-placeholder"
    "REDIS_HOST=redis.example.com"
    "REDIS_PASSWORD=ci-placeholder"
    "JWT_SECRET=ci-placeholder-ci-placeholder-ci-placeholder"
    "ADMIN_PASSWORD=ci-placeholder-admin-password"
    "CORS_ALLOWED_ORIGINS=http://localhost:3000"
    "APP_BASE_URL=http://localhost:3000"
    "NEXT_PUBLIC_API_URL=http://localhost:3000"
    "GRAFANA_ADMIN_PASSWORD=ci-placeholder-grafana-password"
)
if ! command -v docker >/dev/null 2>&1; then
    fail "docker não disponível para validar docker compose config"
else
    for compose_file in docker-compose.yml docker-compose.prod.yml docker-compose.local-prod.yml monitoring/docker-compose.monitoring.yml; do
        if [[ -f "$compose_file" ]] && compose_config_check "$compose_file" "${COMMON_COMPOSE_ENV[@]}"; then
            pass "docker compose config válido: $compose_file"
        else
            fail "docker compose config inválido: $compose_file"
        fi
    done
fi

for script_file in deploy.sh scripts/*.sh; do
    [[ -f "$script_file" ]] || continue
    if bash -n "$script_file" 2>/dev/null; then
        pass "sintaxe bash válida: $script_file"
    else
        fail "erro de sintaxe bash: $script_file"
    fi
done
if command -v node >/dev/null 2>&1; then
    if node --check scripts/generate-vapid-keys.mjs 2>/dev/null; then
        pass "sintaxe Node válida: scripts/generate-vapid-keys.mjs"
    else
        fail "erro de sintaxe Node: scripts/generate-vapid-keys.mjs"
    fi
fi

if python3 -c 'import yaml' >/dev/null 2>&1; then
    if python3 - <<'PY'
import sys, yaml
files = [
    "monitoring/prometheus/prometheus.yml",
    "monitoring/prometheus/rules/nsm-alerts.yml",
    "monitoring/alertmanager/alertmanager.yml",
    "monitoring/postgres-exporter/queries.yaml",
]
for path in files:
    try:
        with open(path, encoding="utf-8") as fh:
            yaml.safe_load(fh)
    except Exception as exc:
        print(f"YAML inválido {path}: {exc}", file=sys.stderr)
        sys.exit(1)
with open("monitoring/postgres-exporter/queries.yaml", encoding="utf-8") as fh:
    queries = yaml.safe_load(fh)
if not isinstance(queries, dict) or not queries:
    print("queries.yaml deve ser um mapa não vazio", file=sys.stderr)
    sys.exit(1)
for name, spec in queries.items():
    if not isinstance(spec, dict) or not isinstance(spec.get("query"), str) or not spec["query"].strip() or not isinstance(spec.get("metrics"), list) or not spec["metrics"]:
        print(f"queries.yaml schema inválido em {name!r}: esperado {{query, metrics}}", file=sys.stderr)
        sys.exit(1)
PY
    then
        pass "YAML de monitorização/alertas/queries válido (schema postgres_exporter incluído)"
    else
        fail "YAML de monitorização/alertas/queries inválido"
    fi
else
    echo "  - PyYAML não disponível; validação YAML detalhada ignorada"
fi

if command -v promtool >/dev/null 2>&1; then
    if promtool check rules monitoring/prometheus/rules/nsm-alerts.yml >/dev/null 2>&1; then
        pass "promtool: regras de alerta válidas"
    else
        fail "promtool: regras de alerta inválidas"
    fi
else
    echo "  - promtool não disponível; validação de regras ignorada"
fi
if command -v amtool >/dev/null 2>&1; then
    tmp_am="$(mktemp)"
    sed 's|\${ALERT_WEBHOOK_URL}|http://127.0.0.1:9/webhook|g' monitoring/alertmanager/alertmanager.yml > "$tmp_am"
    if amtool check-config "$tmp_am" >/dev/null 2>&1; then
        pass "amtool: configuração do Alertmanager válida"
    else
        fail "amtool: configuração do Alertmanager inválida"
    fi
    rm -f "$tmp_am"
else
    echo "  - amtool não disponível; validação do Alertmanager ignorada"
fi
if command -v shellcheck >/dev/null 2>&1; then
    if shellcheck -S error deploy.sh scripts/*.sh >/dev/null 2>&1; then
        pass "shellcheck (erros): scripts válidos"
    else
        fail "shellcheck (erros): problemas em scripts"
    fi
else
    echo "  - shellcheck não disponível; validação estática ignorada"
fi
if command -v yamllint >/dev/null 2>&1; then
    if yamllint -d '{extends: relaxed, rules: {line-length: disable}}' docker-compose.yml docker-compose.prod.yml docker-compose.local-prod.yml monitoring/docker-compose.monitoring.yml monitoring/prometheus/prometheus.yml monitoring/prometheus/rules/nsm-alerts.yml monitoring/alertmanager/alertmanager.yml monitoring/postgres-exporter/queries.yaml >/dev/null 2>&1; then
        pass "yamllint (relaxed): YAML válido"
    else
        fail "yamllint (relaxed): YAML inválido"
    fi
else
    echo "  - yamllint não disponível; validação de estilo YAML ignorada"
fi
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 \
        && docker image inspect nginx:1.27-alpine >/dev/null 2>&1; then
    nginx_tmp="$(mktemp -d)"
    cp nginx/conf.d/norteshopmoz.conf "$nginx_tmp/http.conf"
    if docker run --rm -v "$nginx_tmp/http.conf:/etc/nginx/conf.d/default.conf:ro" \
            -v "$PWD/nginx/snippets:/etc/nginx/snippets:ro" \
            nginx:1.27-alpine nginx -t >/dev/null 2>&1; then
        pass "nginx -t: configuração HTTP válida"
    else
        fail "nginx -t: configuração HTTP inválida"
    fi
    if command -v openssl >/dev/null 2>&1; then
        mkdir -p "$nginx_tmp/certs/live/test.local"
        openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
            -subj "/CN=test.local" -keyout "$nginx_tmp/certs/live/test.local/privkey.pem" \
            -out "$nginx_tmp/certs/live/test.local/fullchain.pem" >/dev/null 2>&1
        sed 's|\${APP_DOMAIN}|test.local|g' nginx/nginx.conf.template > "$nginx_tmp/https.conf"
        if docker run --rm -v "$nginx_tmp/https.conf:/etc/nginx/conf.d/default.conf:ro" \
                -v "$PWD/nginx/snippets:/etc/nginx/snippets:ro" \
                -v "$nginx_tmp/certs:/etc/letsencrypt:ro" \
                nginx:1.27-alpine nginx -t >/dev/null 2>&1; then
            pass "nginx -t: configuração HTTPS válida"
        else
            fail "nginx -t: configuração HTTPS inválida"
        fi
    else
        echo "  - openssl não disponível; nginx -t HTTPS ignorado"
    fi
    rm -rf "$nginx_tmp"
else
    echo "  - daemon Docker/imagem nginx indisponíveis; nginx -t ignorado"
fi

echo
if (( FAILED )); then
    echo -e "\033[0;31mVerificação falhou: há invariantes de produção quebradas.\033[0m"
    exit 1
fi
echo -e "\033[0;32mVerificação de robustez de produção: tudo em ordem.\033[0m"
