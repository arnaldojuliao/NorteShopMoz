# NorteShopMoz

![CI](https://github.com/arnaldojuliao/NorteShopMoz/actions/workflows/ci.yml/badge.svg)

Plataforma de **e-commerce / dropshipping** moderna, totalmente responsiva e otimizada para conversão, feita para clientes de **Moçambique**.

---

## ✨ Funcionalidades

- 🛍️ **Catálogo de produtos** com **categorias hierárquicas de 3 níveis** (categoria → subcategoria → categoria específica), slugs amigáveis, mega menu, breadcrumbs, URLs `/category/...` e coleções dinâmicas (Só para você, Novidades, Em promoção)
- 🛒 **Carrinho de compras** para visitantes (armazenado em Redis) e clientes registados
- 👤 **Autenticação** com **Supabase Auth** (registo, login, verificação de email, recuperação de palavra-passe e login social Google/Facebook) ou JWT local em modo legado, com validação no backend por JWKS
- 📦 **Checkout autenticado** (conta de cliente) com chaves de idempotência
- 💳 **Pagamentos** online (M-Pesa, e-Mola, mKesh e cartão): em `simulated` (dev/demo, nunca registado em `prod`) cria uma referência `SIM-…` e deixa o pedido em **Aguarda pagamento**, sem link de pagamento; em `live` usa a **Debito Pay** (só o cartão tem checkout hospedado; mobile money usa o telefone) e confirma por **webhook assinado**
- 🔁 **Devoluções** com fluxo próprio: pedido do cliente dentro da janela, aprovação da operação e reembolso automático (pagamento online) — falhas de webhook e estornos vão para a fila de reconciliação
- 🧑‍💼 **Painel admin** completo: pedidos com pastas semanais e tracking, estatísticas por período com export CSV, CRUD de produtos, categorias, cupões, inventário com histórico de stock, avaliações, utilizadores (promover/bloquear) e incidências de pagamento
- 📧 **Email transacional** via Resend (verificação de conta, notificações) e canal WhatsApp opcional (provedor genérico ou WhatsApp Cloud API oficial da Meta, respeita as preferências do cliente)
- 🔐 **Segurança**: rate limiting por endpoint, CORS configurável, scans automáticos no CI, auditoria com export opcional para SIEM
- 📊 **Observabilidade**: health checks, métricas Prometheus e dashboards Grafana

## 🛠️ Tecnologias

| Camada | Tecnologia |
|---|---|
| Backend | Java 21 · Spring Boot 4.1 · Maven |
| Frontend | Next.js 16 · React 19 · Tailwind CSS |
| Autenticação | Supabase Auth (opcional) · JWT local em cookies HttpOnly (modo legado) |
| Base de dados | PostgreSQL 16 (Supabase gerido) |
| Cache / carrinho | Redis 7 (Upstash gerido, TLS) |
| Proxy reverso | Nginx (VPS) |
| Hospedagem do frontend | Docker/Nginx na VPS ou Cloudflare Workers (OpenNext) |
| Monitorização | Prometheus · Grafana · node/postgres/redis exporters · cAdvisor |
| CI/CD | GitHub Actions → imagens Docker no GHCR |

## 📁 Estrutura do projeto

```
NorteShopMoz/
├── backend/                  # API Spring Boot (Java 21)
│   └── src/main/java/mz/norteshopmoz/api/
├── frontend/                 # Loja Next.js 16 (App Router)
├── nginx/                    # Configuração do proxy reverso
├── monitoring/               # Stack Prometheus + Grafana
├── scripts/                  # Backup, restore, PITR, cron jobs
├── docker-compose.yml        # Desenvolvimento (só API; Supabase + Upstash externos)
├── docker-compose.prod.yml   # Produção (api + frontend + nginx)
├── docker-compose.local-prod.yml
├── deploy.sh                 # Deploy em produção
└── .github/workflows/       # CI/CD: ci.yml, backend-ci.yml, frontend-ci.yml
```

## 🚀 Começar (desenvolvimento)

### Pré-requisitos

- JDK 21+ e Maven (`mvn -v`)
- Node.js `>=22.22.2 <25` (ver `frontend/package.json` `engines`) e npm
- Docker e Docker Compose
- Projeto Supabase (PostgreSQL) e base Upstash (Redis) — ver abaixo

### 1. Serviços externos (Supabase + Upstash)

O projeto **não usa contentores locais** de PostgreSQL/Redis: a base de dados é
gerida no **Supabase** e o Redis no **Upstash**, também em desenvolvimento.

```bash
cp .env.example .env           # preencha DB_URL (Supabase) e REDIS_* (Upstash)
```

- `DB_URL`: URI do **Session Pooler** do Supabase (`:5432`, `?sslmode=require`).
  O backend aceita `postgresql://` e converte-a para JDBC.
- `REDIS_HOST`/`REDIS_PORT`/`REDIS_USERNAME`/`REDIS_PASSWORD`/`REDIS_SSL`:
  credenciais do Upstash (`username` é `default`; TLS obrigatório).
- O passo a passo de criação destes serviços está em
  [Produção → Configurar o Supabase](#configurar-o-supabase) e
  [Configurar o Upstash](#configurar-o-upstash) (use projetos separados para
  desenvolvimento e produção, se possível).
- **Supabase Auth (opcional)**: para ativar o login/registo no Supabase, defina
  também `SUPABASE_URL` no backend e `NEXT_PUBLIC_SUPABASE_URL` +
  `NEXT_PUBLIC_SUPABASE_ANON_KEY` no frontend (build time). Com estas variáveis
  vazias, a loja mantém o fluxo legado de cookies/JWT local — ver
  [Ativar o Supabase Auth](#ativar-o-supabase-auth-opcional).

### 2. Backend (porta 8080)

```bash
cd backend
# Defina no ambiente DB_URL e REDIS_* (os mesmos valores do .env)
mvn spring-boot:run           # http://localhost:8080
```

Documentação de saúde/métricas: `/actuator/health` · `/actuator/prometheus`

### 3. Frontend (porta 3000)

```bash
cd frontend
npm install
npm run dev                   # http://localhost:3000
```

Alternativa — subir só a API com Docker (contra Supabase + Upstash externos):

```bash
docker compose up -d --build
```

> Depois de subir a API (sobretudo após um reboot da máquina ou do Docker),
> confirme que o contentor ficou **ligado à rede** — um contentor pode ficar a
> correr sem rede e continuar a dizer `healthy`: `./scripts/docker-net-check.sh`.

## ⚙️ Variáveis de ambiente

Copia `.env.example` → `.env` (dev) ou `.env.prod.example` → `.env.prod` (produção).
As mais importantes:

| Variável | Descrição |
|---|---|
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | Ligação ao PostgreSQL. Em produção: URI do **Supabase** (Session Pooler :5432, `?sslmode=require`); o backend aceita `postgresql://` e converte para JDBC. `DB_USER`/`DB_PASSWORD` só são precisos se a URI não os incluir |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_SSL` | Redis. Em produção: **Upstash** (`REDIS_SSL=true`, username `default`). `CACHE_REDIS_*` é opcional; vazio usa a mesma ligação principal |
| `CACHE_REDIS_HOST`, `CACHE_REDIS_PORT`, `CACHE_REDIS_USERNAME`, `CACHE_REDIS_PASSWORD`, `CACHE_REDIS_DATABASE`, `CACHE_REDIS_SSL` | Cache do catálogo numa 2ª base Redis (opcional; vazio usa a ligação principal; `CACHE_REDIS_DATABASE=0`, TLS por omissão) |
| `PORT` | Porta HTTP da API (omissão `8080`) |
| `JWT_SECRET` | Segredo dos tokens (**mín. 32 caracteres**) |
| `JWT_EXPIRATION`, `JWT_REFRESH_EXPIRATION` | Validade do access token e do refresh token em segundos (omissão `3600` / `2592000` = 1h / 30 dias); tokens só em cookies HttpOnly |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Conta ADMIN semeada pelo `DataSeeder`. Em dev: `admin@norteshopmoz.com` / `Admin@2026`; em `prod` o arranque recusa a password de desenvolvimento e exige `ADMIN_PASSWORD` com **≥12 caracteres** |
| `TRUSTED_PROXIES`, `CLIENT_IP_HEADER`, `PROXY_TOKEN` | Confiança no proxy inverso: IPs/CIDR fidedignos, cabeçalho de IP do cliente (`X-Real-IP`/equivalente) e segredo `X-Proxy-Token` (ex.: proxy same-origin do Worker); sem eles o rate limit/lockout usa o peer direto |
| `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_API_MAX`, `RATE_LIMIT_ANON_MAX`, `RATE_LIMIT_SAFE_MAX`, `RATE_LIMIT_DEFAULT_MAX` | Tetos por minuto dos baldes de rate limit (auth 30, API 100, anónimo 600, safe 2000, omissão 60). O balde anónimo é generoso para CGNAT |
| `LOGIN_MAX_ATTEMPTS_PAIR`, `LOGIN_MAX_ATTEMPTS_EMAIL`, `LOGIN_MAX_ATTEMPTS_IP`, `LOGIN_WINDOW_MINUTES`, `LOGIN_LOCKOUT_MINUTES` | Política de lockout de login (5/15/200 tentativas, janela 15 min, bloqueio 5 min) |
| `MAIL_THROTTLE_ENABLED`, `MAIL_MAX_PER_ADDRESS`, `MAIL_ADDRESS_WINDOW_MINUTES`, `MAIL_MAX_GLOBAL_PER_HOUR` | Travão dos emails públicos (registo/recuperação/reenvio): 3/hora por endereço, 500/hora global; `MAIL_THROTTLE_ENABLED=false` desliga |
| `CORS_ALLOWED_ORIGINS` | Origens permitidas (ex.: `https://norteshop.com`). Em dev inclua **as duas** formas do host local (`http://localhost:3000` **e** `http://127.0.0.1:3000`) — ver [Resolução de problemas](#-resolução-de-problemas) |
| `RESEND_API_KEY`, `RESEND_FROM` | Email transacional. Em produção o `RESEND_FROM` **tem de usar um domínio verificado** no Resend — `…@resend.dev` é o domínio de teste e só entrega ao dono da conta (os clientes não recebem confirmações). O arranque em `prod` avisa se detetar `resend.dev` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Armazenamento de imagens de produto (fallback local em dev; ver `UPLOAD_DIR`) |
| `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Login social (opcional). O `GOOGLE_CLIENT_SECRET` **não** é usado (a validação é por ID token/`tokeninfo`) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_FACEBOOK_APP_ID` | Login social no browser (**build time**, modo legado). Têm de ser **iguais** a `GOOGLE_CLIENT_ID`/`FACEBOOK_APP_ID`: o backend valida o `aud` do token do Google contra o seu Client ID, por isso um ID diferente (ou um cliente apagado no Google Cloud) faz o login falhar. No modo Supabase Auth o login social é configurado no dashboard do Supabase |
| `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_ISSUER`, `SUPABASE_JWT_AUDIENCE` | Backend: validação dos access tokens do Supabase Auth via JWKS. `SUPABASE_URL` vazio desliga a validação Supabase (modo legado). Por omissão JWKS = `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, issuer = `<SUPABASE_URL>/auth/v1`, audience = `authenticated` |
| `SUPABASE_SERVICE_ROLE_KEY` | Reservada para operações administrativas futuras no backend. **Nunca** usar no frontend nem em variáveis `NEXT_PUBLIC_*` |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Frontend (**build time**): ativam o Supabase Auth no browser quando **ambas** estão preenchidas. Vazias = fluxo legado de cookies/JWT local. A anon key é pública; a service role key não |
| `NEXT_PUBLIC_SITE_URL` / `NEXT_PUBLIC_APP_URL` | Origem pública da loja usada nos `redirectTo` do Supabase (`/auth/callback?next=…`). Sem valor, o browser usa a própria origem |
| `PAYMENTS_MODE` | `simulated` (omissão, apenas fora de `prod`) ou `live` — `live` usa a Debito Pay e exige `PAYMENTS_API_KEY`, `PAYMENTS_MERCHANT_ID` e `PAYMENTS_WALLET_CODE`; sem eles a API **não arranca**. Em `prod` o gateway simulado não é registado: com `simulated` o arranque avisa e o checkout mostra os métodos indisponíveis (503) |
| `PAYMENTS_API_KEY`, `PAYMENTS_MERCHANT_ID`, `PAYMENTS_WALLET_CODE` | Chave do comerciante (Debito Pay → Settings → API Keys), UUID do merchant e código público de 5 dígitos da carteira (Settings → API) |
| `PAYMENTS_BASE_URL`, `PAYMENTS_TIMEOUT_MS`, `PAYMENTS_MAX_CONCURRENT`, `PAYMENTS_CHARGE_SLOT_TIMEOUT` | Configuração do gateway: raiz da API Debito Pay (omissão `https://api.debitopay.com/functions/v1`), timeout HTTP (15000 ms), cobranças simultâneas (8) e espera por vaga (10 s) |
| `PAYMENTS_WEBHOOK_SECRET` | Segredo que assina as notificações da Debito Pay (`X-DebitoPay-Signature` + `X-DebitoPay-Timestamp`, HMAC-SHA256 de `timestamp.corpo`). Sem o segredo, o webhook responde 503 e os pedidos ficam presos em "Aguarda pagamento" |
| `PAYMENTS_WEBHOOK_URL` / `PAYMENTS_RETURN_URL` | URLs públicos da loja (o webhook configura-se no painel da Debito Pay e `return-url` é enviado em cada pagamento para onde o cliente regressa) |
| `PAYMENT_EXPIRY_MINUTES` | Prazo para pagar pedidos em "Aguarda pagamento" antes de serem cancelados e o stock reposto (omissão: `15840` = 11 dias; `0` desliga). Os lembretes por email saem ao 5.º e 10.º dia (`PAYMENT_REMINDER_FIRST_DAYS`/`PAYMENT_REMINDER_SECOND_DAYS`), no máximo 2 por pedido |
| `WHATSAPP_PROVIDER` | `generic` (omissão) ou `cloud` (WhatsApp Cloud API oficial da Meta). Sem credenciais válidas o canal fica desligado (o email continua a ser o canal garantido; só contas com a preferência ligada recebem) |
| `WHATSAPP_API_URL` / `WHATSAPP_API_TOKEN` | Canal WhatsApp. Em `generic`: endpoint POST JSON `{to, message}` com Bearer opcional. Em `cloud`: `WHATSAPP_API_TOKEN` é o access token da Meta, `WHATSAPP_API_URL` é opcional e substitui a base `https://graph.facebook.com` (proxy/testes) |
| `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_API_VERSION` | Modo `cloud`: ID do número (Meta for Developers → WhatsApp → API Setup) e versão do Graph API (omissão `v21.0`). Ambos obrigatórios, exceto a versão |
| `WHATSAPP_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANGUAGE` | Modo `cloud`: template aprovado para mensagens iniciadas pela empresa (fora da janela de 24h); o corpo deve ter `{{1}}`, que recebe o texto da notificação. Idioma omissão `pt_PT`. Vazio = texto livre |
| `NEXT_PUBLIC_SUPPORT_EMAIL` / `NEXT_PUBLIC_PRIVACY_EMAIL` | Emails institucionais exibidos no site (caixas humanas Zoho Mail; ver [`ZOHO_MAIL_SETUP.md`](ZOHO_MAIL_SETUP.md)). O Resend continua a ser o canal transacional automático |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push (notificações do sistema). Gerar o par com `node scripts/generate-vapid-keys.mjs`; a chave pública é exposta em `GET /api/push/public-key`, a privada nunca sai do backend |
| `AUDIT_WEBHOOK_URL` | Export opcional dos eventos de auditoria para um SIEM/endpoint próprio (POST JSON assíncrono; falha aberta). Vazio = só log local |
| `UPLOAD_DIR`, `SPRINGDOC_ENABLED`, `SCHEDULER_POOL_SIZE` | Pasta de uploads local (omissão `./uploads`; em prod usar volume/Cloudinary), liga/desliga Swagger/OpenAPI (em `prod` desligado por omissão) e threads dos agendadores ShedLock (3) |
| `NEXT_PUBLIC_API_BASE_URL` | URL da API consumida pelo browser (dev `http://localhost:8080`; em produção same-origin/nginx ou `/` na Cloudflare Workers) — ver [Frontend na Cloudflare Workers](#frontend-na-cloudflare-workers-opennext) |
| `API_PROXY_TARGET` / `API_PROXY_SECRET` | Cloudflare Workers: destino do proxy same-origin (`/api`, `/uploads`) e segredo opcional igual a `PROXY_TOKEN` no backend |
| `APP_BASE_URL`, `APP_COOKIE_SECURE`, `APP_COOKIE_DOMAIN` | Origem pública da loja, flag `Secure` dos cookies (obrigatório `true` com HTTPS) e domínio opcional dos cookies (vazio = host-only) |
| `APP_DOMAIN` | Domínio público do TLS. Se não for definido é derivado de `APP_BASE_URL` |
| `CERTBOT_CERTS`, `CERTBOT_WWW` | Pastas dos certificados e do webroot do certbot (por omissão `./certbot/conf` e `./certbot/www`) |
| `NGINX_CONF` | Conf do nginx a montar. Por omissão a HTTP (`./nginx/conf.d/norteshopmoz.conf`); com HTTPS o `deploy.sh` gera-a de `nginx/nginx.conf.template` |
| `SESSION_IDLE_TIMEOUT_MINUTES` | Inatividade máxima de uma sessão, imposta pelo servidor (Redis) |
| `DB_POOL_SIZE` | Ligações do pool JDBC (omissão **20**; o Hikari usava 10 contra 200 threads do Tomcat — uma base de dados lenta deixava a loja inteira à espera) |
| `DB_POOL_MIN_IDLE`, `DB_POOL_CONNECTION_TIMEOUT_MS` | Ligações mínimas (5) e espera máxima por uma ligação (10 s) |
| `REDIS_TIMEOUT`, `REDIS_PROBE_INTERVAL_MS` | Timeout de cada comando ao Redis (omissão **1s**; é o custo por chamada enquanto o Redis estiver pendurado) e intervalo da sonda de conectividade (`REDIS_PROBE_INTERVAL_MS`) |
| `ORDERS_THROTTLE_ENABLED`, `ORDERS_MAX_PER_CONTACT`, `ORDERS_CONTACT_WINDOW_MINUTES` | Travão do checkout: liga/desliga, teto de pedidos por contacto (email/telefone) e janela — protege o stock e o email sem punir CGNAT |
| `ORDERS_MAX_GLOBAL_PER_HOUR` | Travão global de anomalia (pedidos criados por hora) |
| `ORDERS_RETENTION_DAYS` | Expurgo de pedidos terminais mais antigos que N dias (omissão **730**; **0 = desligado**; nunca apaga pedidos em curso) |
| `GUEST_CART_RETENTION_DAYS`, `GUEST_CART_CLEANUP_ENABLED`, `GUEST_CART_CLEANUP_INITIAL_DELAY_MS`, `GUEST_CART_CLEANUP_INTERVAL_MS`, `GUEST_CART_MAX_COUNT` | Expurgo dos carrinhos de convidado inativos (30 dias; ativo; 10 min/6 h; máximo 50000 carrinhos) |
| `MAINTENANCE_CLEANUP_ENABLED`, `MAINTENANCE_INITIAL_DELAY_MS`, `MAINTENANCE_INTERVAL_MS`, `MAINTENANCE_IDEMPOTENCY_MAX_KEYS` | Manutenção periódica (sessões/idempotência no Redis e órfãos na BD; 15 min/24 h; teto de chaves de idempotência 2000) |
| `BACKUP_DIR` | Destino dos dumps (pré-deploy e os do cron) |
| `BACKUP_S3_BUCKET` / `OFFSITE_BACKUP_CMD` | Destino de backup **off-site** — o `deploy.sh` só avança depois de confirmar uma cópia **fora do VPS** (um dump só no host que pode falhar não é backup). Forçar sem ele (não recomendado): `SKIP_OFFSITE_BACKUP=1` |
| `GRAFANA_ADMIN_PASSWORD` | Password do Grafana (obrigatória desde que a stack de monitorização fechou as portas) |
| `ALERT_WEBHOOK_URL` | Destino das notificações de alerta (qualquer webhook). **Obrigatório** para subir o Alertmanager (`--profile alerting`) |

⚠️ **Em produção não há fallbacks inseguros** — todas as variáveis marcadas como obrigatórias têm de estar definidas.

## 🧪 Testes

```bash
# Backend: JUnit/Spring (H2 em memória + Redis local em localhost:6379 para
# rate limit/cache/idempotência; FlywayMigrationTest usa Testcontainers/Docker
# e é ignorado se o Docker não estiver disponível)
(cd backend && mvn test && mvn -B jacoco:report)   # relatório em backend/target/site/jacoco

# Frontend: Vitest (34 ficheiros, 177 testes) e Playwright (6 specs, 30 testes)
(
  cd frontend
  npm ci
  npm run test
  npm run test:coverage
  npm run build          # obrigatório antes do E2E (o Playwright arranca `npm run start`)
  npm run test:e2e       # precisa do backend em http://localhost:8080 e das contas de teste
)

# Validação do contrato REST contra uma API a correr (DESTRUTIVO: cria/remove
# utilizadores, pedidos, cupões, reviews e cancela pedidos — só local/CI efémero)
API_BASE=http://localhost:8080 node backend/scripts/validate-api.mjs
# Em local usa as credenciais seed admin@norteshopmoz.com / Admin@2026 (perfil dev);
# substituir por ADMIN_EMAIL=... ADMIN_PASSWORD=... . Hosts não locais são recusados
# sem ALLOW_NON_LOCAL=1 (e nesse caso ADMIN_EMAIL/ADMIN_PASSWORD são obrigatórios).
# Em CI corre no job integration-tests contra PostgreSQL/Redis efémeros.

# Invariantes de produção (config, não código)
./scripts/hardening-check.sh
```

## 🔄 CI/CD

Estado atual dos workflows (fonte de verdade: `.github/workflows/*.yml`):

- **`.github/workflows/ci.yml`** — push/PR para `main`/`develop`, `workflow_dispatch` e schedule semanal (segunda, 02:00). Jobs: `codeql-analysis` (java/javascript), `secret-scan` (TruffleHog), `backend-test`, `backend-security`, `backend-docker` (push em `main`/`develop`), `frontend-test`, `frontend-security`, `frontend-docker` (push em `main`/`develop`), `docker-compose-validate` (`docker compose config` + `scripts/hardening-check.sh`), `integration-tests` (PostgreSQL 16 + Redis 7 efémeros, API, build Next, Playwright E2E e `validate-api.mjs` com `API_BASE=http://localhost:8080`) e `ci-summary`.
- **`.github/workflows/backend-ci.yml`** — push/PR para `main` com paths `backend/**` (+ `workflow_dispatch`): `test` (Maven + Redis, JaCoCo, package, SpotBugs) e `security` (OWASP Dependency Check + Trivy em push). Duplica parte do `ci.yml` em `main`.
- **`.github/workflows/frontend-ci.yml`** — push/PR para `main` com paths `frontend/**` (+ `workflow_dispatch`): `test` (npm ci, lint, Vitest, coverage, build Next) e `security` (npm audit, Snyk opcional, Trivy em push). Duplica parte do `ci.yml` em `main`; E2E/contrato correm apenas no `ci.yml`.

| Job do `ci.yml` | O que faz |
|---|---|
| Backend – Test & Build | `mvn test` + `jacoco:report` + package (H2 em memória + Redis efémero do CI); SpotBugs é executado em modo report-only |
| Frontend – Test & Build | Lint + Vitest + coverage + build Next.js |
| CodeQL (java/javascript) | Análise estática de segurança (SARIF para GitHub Security) |
| Secret Scanning | TruffleHog no histórico completo (falha com segredos verificados) |
| Security Scans | Trivy + OWASP Dependency Check + npm audit → relatórios/SARIF. **No estado atual os passos de scan de vulnerabilidades têm `continue-on-error: true` (report-only) e o Trivy só corre em `push`**; não bloqueiam o merge até esses gates serem endurecidos |
| Validate Docker Compose | `docker compose config` (com valores descartáveis) + `scripts/hardening-check.sh` |
| Integration – E2E & API contract | Sobe PostgreSQL + Redis efémeros do CI, constrói/arranca a API e o Next; corre Playwright e `backend/scripts/validate-api.mjs` |
| Build & Push Docker | Publica imagens em `ghcr.io/<owner>/norteshopmoz-{api,frontend}` apenas em push para `main`/`develop` |

## 🚢 Produção (VPS + Supabase + Upstash)

```bash
cp .env.prod.example .env.prod    # preenche TODAS as variáveis obrigatórias
./deploy.sh prod                  # build + backup + up (docker-compose.prod.yml)
```

O deploy completo em VPS usa `nginx → frontend + api`, com Supabase e
Upstash geridos externamente. O **frontend** pode alternativamente ser
publicado na **Cloudflare Workers** (OpenNext), mantendo o backend Spring Boot
na VPS — ver [Frontend na Cloudflare Workers](#frontend-na-cloudflare-workers-opennext).

Arquitetura:

- **VPS**: `nginx` (80/443) → `frontend` (Next.js :3000) + `api` (Spring Boot
  :8080). A API fica publicada só em `127.0.0.1:8080`; o acesso público é pelo
  nginx em `/api/...`.
- **Base de dados**: PostgreSQL gerido no **Supabase** (`DB_URL`). Não há
  contentor `db` no VPS.
- **Redis**: **Upstash** (`REDIS_HOST/REDIS_PORT/REDIS_PASSWORD`, TLS
  obrigatório). Não há contentor `redis`/`redis-cache` no VPS.

### Frontend na Cloudflare Workers (OpenNext)

O `frontend/` inclui a configuração completa para Cloudflare Workers
(`wrangler.jsonc`, `open-next.config.ts`, `public/_headers` e scripts
`cf:*`), sem alterar o deploy em VPS. O Worker serve o Next.js e faz proxy
same-origin de `/api/*` e `/uploads/*` para a API (`API_PROXY_TARGET`), pelo
que os cookies HttpOnly/CSRF continuam a funcionar.

Resumo:

```bash
cd frontend
npx wrangler login
NEXT_PUBLIC_SITE_URL=https://SEU-DOMINIO.com npm run cf:deploy
```

- **Modo atual**: sem R2 nem Durable Objects — o frontend usa os Workers
  Static Assets para o cache das páginas pré-geradas. A API Spring Boot,
  Supabase (PostgreSQL) e Upstash (Redis) continuam na VPS/geridos como hoje.
- **Plano**: o Workers Free funciona (100 000 pedidos/dia); o limite de 10 ms
  de CPU por invocação pode causar erros 1102 em SSR pesado, pelo que Workers
  Paid (US$5/mês) é recomendado para produção. No build Cloudflare as imagens
  são servidas diretamente das origens (Unsplash/Cloudinary, já otimizadas),
  sem `/_next/image` nem consumo de transformações do Cloudflare Images; o
  VPS/Docker mantém a otimização do `next/image`.
- **Backend**: definir `CORS_ALLOWED_ORIGINS` com a origem pública da loja,
  `APP_BASE_URL` com o mesmo domínio, `APP_COOKIE_SECURE=true`,
  `APP_COOKIE_DOMAIN` vazio e, opcionalmente, `PROXY_TOKEN` igual ao segredo
  `API_PROXY_SECRET` do Worker (para rate limit/lockout pelo IP real do
  cliente).
- **Passo a passo completo** (Workers Builds, variáveis de build/runtime,
  domínio personalizado e Supabase Auth): [frontend/README.md → Cloudflare Workers](frontend/README.md#cloudflare-workers)
  e [`frontend/.env.cloudflare.example`](frontend/.env.cloudflare.example).

### Configurar o Supabase

1. Crie o projeto no Supabase.
2. Em **Connect → Connection string**, copie a URI do **Session Pooler**
   (porta **5432**, host `aws-0-…pooler.supabase.com`) e substitua a password.
   - Use o Session Pooler e **não** o Transaction Pooler (`6543`): o Flyway
     precisa de sessão para executar as migrações.
   - Evite a ligação direta `db.<ref>.supabase.co`: costuma ser só IPv6.
3. Coloque a URI em `DB_URL` no `.env.prod` (ex.:
   `postgresql://postgres.<ref>:<password>@aws-0-<região>.pooler.supabase.com:5432/postgres?sslmode=require`).
   Deixe `DB_USER`/`DB_PASSWORD` vazios quando a URI já tem as credenciais —
   se os definir, têm de coincidir (variáveis separadas ganham à URI).

#### Ativar o Supabase Auth (opcional)

O **Supabase Auth** é o emissor de identidade (registo, login por email/password,
verificação de email, recuperação de palavra-passe, OAuth e MFA/TOTP gerido pelo
Supabase). O **Spring Boot** continua a ser a fonte de verdade das regras de
negócio: valida o access token Supabase via **JWKS**, resolve o `sub` para a
linha local em `public.users` (por `id` e, em fallback, por email), aplica a
`role` e o estado `banned` locais e mantém pedidos, favoritos, moradas, admin e
auditoria.

> **Ativação condicionada**: o frontend só entra em modo Supabase se
> `NEXT_PUBLIC_SUPABASE_URL` **e** `NEXT_PUBLIC_SUPABASE_ANON_KEY` estiverem
> preenchidas no build; o backend só valida tokens Supabase se `SUPABASE_URL`
> (ou `SUPABASE_JWKS_URL`) estiver definido. Com estas variáveis vazias, o fluxo
> legado de cookies HttpOnly/JWT local continua a funcionar (dev, testes e e2e).

1. **Obter URL e chaves**: em **Project Settings → API** (ou **API Keys**) copie
   o **Project URL** e a chave **anon/public** (pública). NUNCA copie a
   `service_role` para o frontend.
   - Backend (`.env` / `.env.prod` / secrets do compose):
     `SUPABASE_URL=https://<ref>.supabase.co` e,
     opcionalmente, `SUPABASE_SERVICE_ROLE_KEY` (reservada para operações
     administrativas futuras no backend).
   - Frontend (`.env.local` em dev; build args/`.env.prod` em produção —
     variáveis `NEXT_PUBLIC_*` são **incorporadas no build**, por isso é preciso
     rebuild/redeploy do frontend):
     `NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co` e
     `NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>`.
   - O backend tem de usar o **mesmo projeto Supabase** do frontend. Se usar
     domínio/custom domain ou proxy, ajuste `SUPABASE_JWKS_URL`,
     `SUPABASE_ISSUER` ou `SUPABASE_JWT_AUDIENCE` (omissões:
     `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`,
     `<SUPABASE_URL>/auth/v1` e `authenticated`).
2. **Chaves de assinatura JWT**: em **Authentication → Signing Keys** (ou
   **Project Settings → JWT Keys**, conforme a versão do dashboard), confirme
   que o projeto usa chaves assimétricas (**ECC/RSA**, publicadas no JWKS). O
   backend valida assinatura, `exp`, `iss` e `aud` com as chaves públicas do
   endpoint `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json`; o
   segredo simétrico legado (HS256) não é usado por este caminho.
3. **URL Configuration** (Authentication → URL Configuration):
   - **Site URL**: `https://<SEU-DOMINIO.com>` (em dev: `http://localhost:3000`).
   - **Redirect URLs**: adicione `https://<SEU-DOMINIO.com>/auth/callback**` e,
     para desenvolvimento, `http://localhost:3000/auth/callback**` (o `**` cobre
     a query string `?next=…` gerada pelo frontend). Ajuste o domínio se usar
     `www` ou outro host; `NEXT_PUBLIC_SITE_URL`/`NEXT_PUBLIC_APP_URL` devem
     apontar para a mesma origem pública.
4. **Templates de email** (Authentication → Email Templates):
   - **Confirmação de email**: mantenha o link com `{{ .ConfirmationURL }}` (o
     fluxo PKCE regressa a `/auth/callback?next=/verificar-email`) e inclua no
     corpo o código de 6 dígitos com **`{{ .Token }}`** — a UI de verificação
     (`/verificar-email` e o ecrã pós-registo) confirma o código via
     `verifyOtp({ email, token, type: "signup" })`. Sem `{{ .Token }}` no
     template, o utilizador só recebe o link e não o código.
   - **Recuperação de palavra-passe**: mantenha `{{ .ConfirmationURL }}`
     (redireciona para `/auth/callback?next=/recuperar-password?recovery=1`).
     O route handler também aceita links personalizados com
     `token_hash` + `type`.
   - Em **Authentication → Providers → Email** (ou configurações de Auth),
     mantenha o código OTP com **6 dígitos**; opcionalmente defina a validade
     para **900 s (15 min)** para coincidir com o contador da UI.
   - Configure **SMTP próprio** em **Authentication → SMTP Settings** para
     produção (o serviço de email integrado do Supabase tem limites baixos e não
     é adequado para clientes reais).
5. **OAuth (Google/Facebook)**: em **Authentication → Providers**, ative os
   fornecedores pretendidos e preencha Client ID/Secret. Nos consoles dos
   fornecedores, adicione o callback do Supabase
   `https://<ref>.supabase.co/auth/v1/callback`. No modo Supabase o frontend usa
   `signInWithOAuth({ provider })` e redireciona via `/auth/callback`; as
   variáveis legadas `NEXT_PUBLIC_GOOGLE_CLIENT_ID`/`NEXT_PUBLIC_FACEBOOK_APP_ID`
   deixam de ser necessárias para o login social.
6. **Contas e dados existentes**: a migração Flyway `V15__supabase_auth_sync.sql`
   torna `password_hash` opcional, instala os triggers de sincronização
   `auth.users → public.users` (quando o schema `auth` existe) e faz backfill das
   contas já existentes no Supabase Auth. Contas locais antigas mantêm o `id` e
   todas as FKs/pedidos; quando o mesmo email é registado no Supabase, o trigger
   atualiza apenas o perfil e preserva `role`, `banned`, preferências e password
   local. As passwords locais não são migradas — os utilizadores definem a nova
   palavra-passe no Supabase (ex.: registo/recuperação com o mesmo email). Para
   manter um admin semeado pelo `DataSeeder`, registe no Supabase Auth uma conta
   com o mesmo email do admin local: a `role=ADMIN` local é preservada.
7. **Mudança de utilizador no browser**: ao entrar em modo Supabase, o frontend
   limpa os cookies legacy (`nsm_at`/`nsm_rt`) via `/api/auth/logout` para o
   backend não dar precedência à sessão antiga sobre o `Authorization: Bearer`.
   Em pedidos com Bearer Supabase sem cookie legacy válido, o CSRF é dispensado;
   sessões por cookie continuam a exigi-lo.

### Configurar o Upstash

1. Crie a base Redis no Upstash (região mais próxima do VPS).
2. Em **Connect**, copie o endpoint (`REDIS_HOST`), a porta (`REDIS_PORT`,
   normalmente `6379`) e a password (`REDIS_PASSWORD`); o username é `default`.
3. Defina `REDIS_SSL=true`. Para a instância de **estado** (refresh tokens,
   idempotência, rate limit), mantenha a política de eviction em `noeviction`/
   `false` para o Upstash não descartar chaves.
4. Opcional: para separar a cache do catálogo, crie uma segunda base Upstash e
   preencha `CACHE_REDIS_HOST/PORT/USERNAME/PASSWORD` (database `0`). Se ficar
   vazia, a cache usa a ligação principal.

O `deploy.sh` faz o dump pré-deploy via `pg_dump` contra `DB_URL` (usa o
`pg_dump` do host ou, se faltar, a imagem `postgres:17-alpine` via Docker) e só
arranca a API depois de o backup/off-site estar confirmado. O VPS precisa de
saída para `*.pooler.supabase.com:5432` e `*.upstash.io:<porta>`.

### Disco e registos

Todos os serviços têm limite de log (`max-size: 10m`, `max-file: 5` → 50 MB máx.
por contentor). O driver `json-file` do Docker **não tem limite por omissão**, e o
nginx escreve uma linha por pedido: a ~10 req/s são ~170 MB/dia no disco do VPS
(partilhado com uploads e backups). Quando o disco enche, uploads e backups
falham e os contentores começam a ser reiniciados; o `NsmDiscoACurtas` cobre-o,
mas não substitui o teto.

A base de dados é gerida no Supabase (o `shm_size`/WAL do PostgreSQL local não
se aplicam ao VPS). O `deploy.sh` falha cedo em vez de deixar uma configuração
incoerente passar: valida as variáveis críticas, **verifica se as portas
publicadas estão livres** (uma porta ocupada faz o Docker arrancar o contentor
sem rede — ver [Resolução de problemas](#-resolução-de-problemas); escape:
`SKIP_PORT_CHECK=1`), exige a conf SSL do nginx quando `APP_BASE_URL` é
`https://` (ver abaixo), faz um **dump pré-deploy** da base gerida e espera pela
API com teto de tempo. No fim, avisa se o `/actuator/health/readiness` ficar
DOWN (a API não alcança o Supabase/Upstash e fica a degradar).

### HTTPS

O backend recusa arrancar com `APP_COOKIE_SECURE=true` e `APP_BASE_URL` não-https
(os cookies `Secure` são descartados pelo browser e o login falhava em silêncio).
Para servir HTTPS:

```bash
# 1. emissão dos certificados (certbot) em ./certbot/conf (já montados no compose)
certbot certonly --webroot -w ./certbot/www -d loja.exemplo.com
# 2. deploy — o domínio sai daqui e não de um valor fixo na conf do nginx
APP_DOMAIN=loja.exemplo.com ./deploy.sh prod
```

O `deploy.sh` **valida os certificados** (`fullchain.pem`/`privkey.pem`), renderiza
`nginx/nginx.conf.template` (substituindo `${APP_DOMAIN}`) para
`nginx/.generated/default.conf` e monta-o. A conf SSL deixou de ter domínio fixo:
antes apontava para `norteshopmoz.com` e, com outro domínio, o nginx não arrancava.

### Monitorização

```bash
# Dashboards — passe o .env.prod para os exporters usarem Supabase/Upstash
docker compose --env-file .env.prod -f monitoring/docker-compose.monitoring.yml up -d

# + alertas (recomendado em produção): qualquer webhook serve
# (Slack, Discord, ntfy.sh, endpoint próprio)
ALERT_WEBHOOK_URL='https://…' docker compose --env-file .env.prod \
  -f monitoring/docker-compose.monitoring.yml --profile alerting up -d
```

`GRAFANA_ADMIN_PASSWORD`, `DB_URL`, `REDIS_HOST` e `REDIS_PASSWORD` vêm do
`.env.prod`; o exporter PostgreSQL usa `DB_URL` (a URI `postgresql://` do
Supabase) e o exporter Redis usa `rediss://<REDIS_HOST>:<porta>`.

Prometheus recolhe métricas da API, PostgreSQL, Redis, nodes e containers. As
portas do Grafana/Prometheus/exporters ficam **ligadas a 127.0.0.1** (acesso por
túnel SSH) e o Prometheus corre sem admin API — antes estavam abertas na internet,
com a password `admin123` por omissão.

#### Alertas (porque é que isto não é opcional)

A aplicação foi desenhada para **degradar em vez de cair**: o rate limit, a
idempotência, o idle de sessão e a cache do catálogo falham abertos, a *liveness*
não vê o Redis e o frontend cai para os dados locais. É a decisão certa para uma
loja — mas torna uma **avaria parcial invisível**. Sem alertas, um Redis em baixo
ou um pool de base de dados saturado ficam à espera de que alguém olhe para um
dashboard.

As regras em `monitoring/prometheus/rules/nsm-alerts.yml` cobrem os estados em que
a loja «parece viva mas não vende»:

| Alerta | O que significa |
|---|---|
| `NsmApiDown` | A API não responde ao Prometheus |
| `NsmApiDegradada` | **A API está de pé mas não alcança o Redis/BD** — vende com as proteções desligadas (a sonda de *readiness*, via blackbox-exporter, é a única forma de o ver: o `/actuator/prometheus` não expõe a saúde das dependências) |
| `NsmTaxaDeErros5xx`, `NsmLatenciaAlta` | Erros ou lentidão sustentados |
| `NsmPoolJdbcSaturado`, `NsmPoolJdbcTimeouts` | Threads à espera de ligação à base de dados (a causa clássica de a API inteira parar) |
| `NsmBaseDeDadosIndisponivel`, `NsmRedisIndisponivel`, `NsmRedisSemMemoria` | Dependências em baixo ou sem memória (`noeviction`) |
| `NsmHeapJvmAlto`, `NsmDiscoACurtas`, `NsmContentorReinicia` | Recursos do servidor |

O Alertmanager (`monitoring/alertmanager/`) é o que avisa alguém: sem
`ALERT_WEBHOOK_URL` **não arranca** — uma stack de alertas que sobe sem destino dá
uma falsa sensação de estar a monitorizar.

> Os serviços que falam com o host usam `extra_hosts: host.docker.internal:host-gateway`:
> em Linux o nome só existe com esse mapeamento (no Docker Desktop é automático).
> Sem ele, o Prometheus não consegue recolher nada e todos os alertas disparam em
> falso («a API em baixo» com a API boa).

### Backups

**Instale os cron jobs** — `scripts/cron_jobs` é só um modelo de referência; o
instalador gera `/etc/cron.d/norteshop-backups` com o caminho real do projeto.
Sem isto não há backups automáticos:

```bash
sudo ./scripts/install-backup-cron.sh   # /etc/cron.d/norteshop-backups
sudo ./scripts/backup.sh full 30        # teste imediato
./scripts/backup.sh --verify-only       # confirma que o último dump abre e tem conteúdo
```

O `backup.sh` corre o `pg_dump` contra o `DB_URL` do Supabase (`MODE=url`, o
valor por omissão): usa o `pg_dump` do host ou, se não existir, a imagem
`postgres:17-alpine` via Docker; a password é lida do `.env.prod` e passada por
ambiente (nunca é escrita no ficheiro do cron nem nos argumentos do processo).
O `MODE=docker` continua disponível apenas para um PostgreSQL local/self-hosted
num contentor próprio (com `COMPOSE_FILE`/`DB_SERVICE` apontados para esse
stack) — não se aplica ao Supabase.

O `backup_status.sh` consulta os dumps locais, o destino off-site configurado e
a ligação ao Supabase via `DB_URL` (sem imprimir credenciais). O `restore.sh` e
o `pitr_setup.sh` continuam orientados ao PostgreSQL local e **não** se aplicam
ao Supabase; para o Supabase use o painel (**Database → Backups / PITR**) ou,
para um restauro lógico num projeto/base limpo, `psql` contra `DB_URL`:

```bash
# Exporte a DB_URL na shell atual (aspas simples: a password pode ter $ ou &)
export DB_URL='postgresql://postgres.<ref>:<password>@aws-0-<regiao>.pooler.supabase.com:5432/postgres?sslmode=require'
# Exemplo (só num projeto/base limpo — não apaga nem substitui schema existente):
gunzip -c backups/norteshop_full_YYYYMMDD_HHMMSS.sql.gz | psql "$DB_URL" -v ON_ERROR_STOP=1
```

### Verificação de robustez

```bash
./scripts/hardening-check.sh   # corre também no CI
```

Falha se alguma invariante de produção for revertida: monitorização exposta,
healthcheck da API dependente do Redis, HTTPS sem conf SSL, ausência de backup
pré-deploy ou perda do idle timeout de sessão.

## 🩺 Resolução de problemas

### O login falha com "Não foi possível ligar ao servidor"

Essa mensagem significa sempre a mesma coisa: **o browser não conseguiu ler a
resposta da API** (não diz nada sobre a internet do cliente). Há duas causas
frequentes, e a segunda esconde-se atrás da primeira.

**1. A origem da loja não está em `CORS_ALLOWED_ORIGINS`.**

O catálogo é renderizado no servidor Next (que não sofre CORS), por isso a loja
aparece **normal e completa** — só as chamadas feitas *pelo browser* (login,
registo, carrinho, checkout) falham. O browser bloqueia o pedido e reporta-o como
falha de rede, o que torna este caso muito difícil de adivinhar pelo sintoma.

```bash
# Se a 2.ª linha não aparecer, a origem está a ser bloqueada:
curl -s -o /dev/null -D - -H 'Origin: http://127.0.0.1:3000' \
  'http://localhost:8080/api/products?limit=1' | grep -i 'access-control-allow-origin'
```

Correção: acrescentar a origem usada (exatamente como aparece na barra de
endereços, incluindo `localhost` vs `127.0.0.1`) a `CORS_ALLOWED_ORIGINS` e
recriar o contentor da API (`docker compose up -d --force-recreate api`)
— a variável é lida no arranque do contentor, não em cada pedido.

**2. A API está a responder 500 ou o readiness está `DOWN` (Supabase/Upstash
inacessível).** Ver o ponto seguinte.

### A API responde 500 e o `/actuator/health/readiness` fica `DOWN`

Em produção a base é gerida no **Supabase** e o Redis no **Upstash**: não há
contentores locais `db`/`redis` nos ficheiros compose. A API denuncia a falha no
arranque (e a cada minuto, `REDIS_PROBE_INTERVAL_MS`):

```bash
docker compose -f docker-compose.prod.yml logs api | grep -E 'Redis INACESSÍVEL|Flyway|Hikari|\[PROD\]'
curl -s http://localhost:8080/actuator/health/readiness
```

Se o Redis (Upstash) estiver inacessível, a API **degrada em vez de cair**:
login, catálogo e checkout continuam a funcionar, mas rate limit, lockout,
idempotência, idle timeout de sessão, revogação de refresh tokens e cache do
catálogo ficam desligados (fail-open) e o *readiness* fica DOWN. Confirme:

- `DB_URL` usa o **Session Pooler** (`:5432`) e `?sslmode=require`; a password
  especial tem de estar percent-encoded na URI (ou use `DB_PASSWORD`).
- `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD` são os do Upstash, o username é
  `default` e `REDIS_SSL=true`.
- O VPS tem saída TCP para `*.pooler.supabase.com:5432` e
  `*.upstash.io:<porta>` e o DNS resolve esses nomes.

Testes rápidos (dentro do contentor da API, ajuste o nome se necessário):

```bash
docker exec nsm-api-prod getent hosts SEU-ENDPOINT.upstash.io
docker compose -f docker-compose.prod.yml logs --tail=100 api
```

Se o erro for rede do **próprio contentor** (ficou sem endpoint após uma colisão
de porta publicada), continua `healthy` porque o healthcheck corre lá dentro.
Detete e corrija com:

```bash
./scripts/docker-net-check.sh              # 1 linha por contentor: ✔ ou ✘
./scripts/docker-net-check.sh --fix        # reconecta com o alias do serviço
./scripts/docker-net-check.sh --preflight  # antes do 'up': portas livres?
```

> Se for preciso perceber *o que* ocupou uma porta, o daemon do Docker pode estar
> com `log-level: error` (`/var/snap/docker/current/config/daemon.json`); suba
> para `warn` ou `info` antes de reproduzir o problema.

> A API **deve** degradar em vez de morrer sem Redis: o rate limit, a
> idempotência e o idle de sessão falham abertos (com aviso) e o `/actuator/health`
> de *readiness* reporta o serviço em baixo para o orquestrador. Se um blip do
> Redis conseguir derrubar o login ou o catálogo, é uma regressão: o CI cobre-a
> em `RateLimitFilterTest`/`RateLimiterTest` e o `./scripts/hardening-check.sh`
> verifica que a cache do catálogo também falha aberta.

### `docker compose build` falha com `TLS handshake timeout` ou `failed to resolve source metadata`

É o **daemon** do Docker a tentar chegar ao Docker Hub sem proxy: o daemon não lê
as variáveis `HTTP(S)_PROXY` do teu shell (as dos contentores, essas, estão no
`docker-compose.yml`). Numa rede com saída forçada por proxy:

```bash
sudo systemctl edit docker     # Environment="HTTP_PROXY=..." "HTTPS_PROXY=..." "NO_PROXY=localhost,127.0.0.1,api"
sudo systemctl restart docker  # reinicia os contentores
```

Enquanto isso não estiver resolvido, o código da API pode ser actualizado sem
rede: o jar é compilado no host (as dependências já estão em `~/.m2`) e injetado
na imagem que já existe (que traz o `curl`, o utilizador `spring`, o
`ENTRYPOINT` e o `HEALTHCHECK`), sem puxar nada do Docker Hub.

```dockerfile
# backend/Dockerfile.prebuilt (temporário)
FROM norteshopmoz-api:latest
USER root
COPY --chown=spring:spring target/norteshopmoz-api-*.jar /app/app.jar
USER spring
```

```bash
cd backend && mvn -q -B -DskipTests package && cd ..
docker build -f backend/Dockerfile.prebuilt -t norteshopmoz-api:patched backend
docker tag norteshopmoz-api:patched norteshopmoz-api:latest
docker compose up -d --force-recreate api
# Em produção: docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --force-recreate api
curl -s localhost:8080/actuator/health          # {"status":"UP"}
```

O contentor recriado mostra o jar novo — o `/api/payments/methods` (endpoint que
só existe nas versões recentes) serve de teste rápido de que a versão em execução
é a que se acabou de compilar.

## 🔐 Notas de segurança

- Nunca faças commit de `.env` / `.env.prod` (já estão no `.gitignore`)
- Roda segredos periodicamente e mantém o estado/permissões atualizados — ver [`SECRET_ROTATION.md`](SECRET_ROTATION.md) (confirmar datas de rotação e `chmod 600 .env.prod` no VPS; o ficheiro é a referência)
- O CI corre TruffleHog (falha com segredos verificados) e CodeQL/Trivy/OWASP/npm audit (relatórios/SARIF). Os scans de vulnerabilidades estão atualmente em modo **report-only** (`continue-on-error`, ver workflows) — confirmar sempre `.github/workflows/*.yml` antes de assumir que bloqueiam o merge
- **Autenticação Supabase**: o backend valida os tokens Supabase apenas via
  JWKS (assinatura/`exp`/`iss`/`aud`), mas a `role` e o bloqueio continuam a vir
  de `public.users`; um token Supabase válido de uma conta bloqueada recebe
  `403`. A `SUPABASE_SERVICE_ROLE_KEY` é secreta e fica só no backend. Tokens
  Bearer Supabase não usam cookies ambientes e ficam isentos de CSRF; se existir
  sessão de cookie legacy válida, o cookie continua a ter precedência e o CSRF é
  exigido. Nunca coloque chaves `service_role` em variáveis `NEXT_PUBLIC_*`.
- **O checkout exige conta** (`POST /api/orders` é autenticado e, com sessão de
  cookie, protegido por CSRF double-submit). Cada
  pedido desconta stock real e envia um email para o endereço indicado pelo
  cliente. O `OrderThrottleService` trava por **contacto** (email/telefone) e por
  janela global — deliberadamente **não** por IP, porque em redes móveis
  moçambicanas (CGNAT) milhares de clientes partilham o mesmo endereço e um limite
  apertado por IP bloquearia vendas legítimas. Só contam pedidos **criados**
  (tentativas falhadas não gastam quota) e, com o Redis em baixo, o travão falha
  aberto (o checkout nunca é fechado por causa dele).
- **Os endereços de email públicos também têm travão** (`MAIL_MAX_PER_ADDRESS`,
  3/hora por endereço; `MAIL_MAX_GLOBAL_PER_HOUR`, 500/hora na loja).
  `POST /api/auth/register`, `/forgot-password` e `/resend-verification` enviam
  email para um endereço que o **pedido** indica, sem exigir conta: sem isto, uma
  lista de endereços queima a cota do fornecedor (e os clientes reais deixam de
  receber a confirmação do pedido), suja a reputação do domínio e enche a tabela
  de utilizadores de lixo. Só contam envios que **acontecem** — e o limite por IP
  sozinho não serve, porque o balde `auth` é por IP+path e em CGNAT esse IP é
  partilhado. Desligar só com `MAIL_THROTTLE_ENABLED=false`.
- **O rate limit é de janela fixa** (uma chave por balde, com `INCR`+`PEXPIRE` no
  mesmo script Lua). Era de janela deslizante, com **um membro de ZSET por
  pedido**: o balde `safe` (2000 pedidos/min por IP) chegava a 161 KB de memória
  por IP — alguns milhares de IPs enchiam os 400 MB do Redis de estado, que corre
  `noeviction`, e a partir daí *todas* as escritas falhavam (refresh tokens
  expulsos, idempotência perdida, proteções desligadas). Medido: 2000 pedidos no
  mesmo balde passaram de **161 KB para 48 bytes** (96 B no contentor, constante).
  Um *scraper* com milhares de IPs já não derruba a loja pelas próprias defesas.
- **O CSP vive num só sítio** — o middleware do Next (`frontend/src/proxy.ts`).
  O nginx define os restantes cabeçalhos via `nginx/snippets/security-headers.conf`
  (que é incluído em cada `location` com `add_header` próprio, porque no nginx uma
  `location` que declara um `add_header` deixa de herdar todos os do `server` —
  era o caso das locations de estáticos, que ficavam sem `nosniff`). Dois
  cabeçalhos CSP fazem o browser aplicar a **interseção** das políticas: uma
  diretiva em falta num deles (`connect-src` com a origem da API) bloqueia
  recursos que o outro permitia — a loja aparecia e o login falhava.
- **Os pedidos acumulam-se para sempre.** Sem expurgo, a tabela cresce
  indefinidamente e num VPS único o disco cheio para o PostgreSQL (a loja deixa de
  aceitar pedidos). Por omissão `ORDERS_RETENTION_DAYS=730` (~2 anos): apaga apenas
  pedidos **terminais** (entregues/cancelados) mais antigos do que N dias, numa
  transação, com WARN no log. `0` desliga o expurgo (mantém todo o histórico) —
  para quem tenha obrigações de conservação (fiscais/contabilidade).

---

Feito com ❤️ para Moçambique 🇲🇿
