#!/bin/sh
# Guard de arranque do docker-compose.local-prod.yml.
# O stack local-prod usa o perfil Spring `prod` e lê credenciais de .env.prod;
# sem confirmação explícita pode apontar para Supabase/Upstash/pagamentos reais.
if [ "${LOCAL_PROD_CONFIRM:-}" != "1" ]; then
    echo "ERRO: docker-compose.local-prod.yml usa o perfil de produção e .env.prod." >&2
    echo "Confirme que NÃO está a apontar para produção e repita com:" >&2
    echo "  LOCAL_PROD_CONFIRM=1 docker compose --env-file .env.prod -f docker-compose.local-prod.yml up -d --build" >&2
    exit 1
fi
if [ -n "${LOCAL_PROD_ALLOWED_DB_HOST:-}" ]; then
    case "${DB_URL:-}" in
        *"@${LOCAL_PROD_ALLOWED_DB_HOST}"*|*"@${LOCAL_PROD_ALLOWED_DB_HOST}:"*|*"//${LOCAL_PROD_ALLOWED_DB_HOST}:"*|*"//${LOCAL_PROD_ALLOWED_DB_HOST}/"*) ;;
        *)
            echo "ERRO: DB_URL não aponta para LOCAL_PROD_ALLOWED_DB_HOST=${LOCAL_PROD_ALLOWED_DB_HOST}." >&2
            exit 1
            ;;
    esac
fi
exec java $JAVA_TOOL_OPTIONS -jar /app/app.jar
