# NorteShopMoz

![CI](https://github.com/arnaldojuliao/NorteShopMoz/actions/workflows/ci.yml/badge.svg)

Plataforma de **e-commerce / dropshipping** moderna, totalmente responsiva e otimizada para conversão, feita para clientes de **Moçambique**.

---

## ✨ Funcionalidades

- 🛍️ **Catálogo de produtos** com categorias, slugs amigáveis e imagens (Cloudinary ou armazenamento local)
- 🛒 **Carrinho de compras** para visitantes (armazenado em Redis) e clientes registados
- 👤 **Autenticação JWT** com verificação de email e login social (Google / Facebook)
- 📦 **Checkout para visitantes** (guest checkout) com chaves de idempotência
- 💳 **Pagamentos** em modo `simulated` (sem cobrança real) ou `live` (PaySuite: M-Pesa, e-Mola, mKesh e cartão, com checkout hospedado e confirmação por webhook)
- 🔁 **Devoluções** com fluxo próprio: pedido do cliente dentro da janela, aprovação da operação e reembolso automático (pagamento online) — falhas de webhook e estornos vão para a fila de reconciliação
- 🧑‍💼 **Painel admin** completo: pedidos com pastas semanais e tracking, estatísticas por período com export CSV, CRUD de produtos, categorias, cupões, inventário com histórico de stock, avaliações, utilizadores (promover/bloquear) e incidências de pagamento
- 📧 **Email transacional** via Resend (verificação de conta, notificações) e canal WhatsApp opcional (provedor genérico, respeita as preferências do cliente)
- 🔐 **Segurança**: rate limiting por endpoint, CORS configurável, scans automáticos no CI, auditoria com export opcional para SIEM
- 📊 **Observabilidade**: health checks, métricas Prometheus e dashboards Grafana

## 🛠️ Tecnologias

| Camada | Tecnologia |
|---|---|
| Backend | Java 21 · Spring Boot 4.1 · Maven |
| Frontend | Next.js 16 · React 19 · Tailwind CSS |
| Base de dados | PostgreSQL 16 (Supabase gerido) |
| Cache / carrinho | Redis 7 (Upstash gerido, TLS) |
| Proxy reverso | Nginx |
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
└── .github/workflows/ci.yml  # Pipeline de CI/CD
```

## 🚀 Começar (desenvolvimento)

### Pré-requisitos

- JDK 21+ e Maven (`mvn -v`)
- Node.js 20+ e npm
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
| `JWT_SECRET` | Segredo dos tokens (**mín. 32 caracteres**) |
| `CORS_ALLOWED_ORIGINS` | Origens permitidas (ex.: `https://norteshop.com`). Em dev inclua **as duas** formas do host local (`http://localhost:3000` **e** `http://127.0.0.1:3000`) — ver [Resolução de problemas](#-resolução-de-problemas) |
| `RESEND_API_KEY`, `RESEND_FROM` | Email transacional. Em produção o `RESEND_FROM` **tem de usar um domínio verificado** no Resend — `…@resend.dev` é o domínio de teste e só entrega ao dono da conta (os clientes não recebem confirmações). O arranque em `prod` avisa se detetar `resend.dev` |
| `CLOUDINARY_*` | Armazenamento de imagens de produto |
| `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID/SECRET` | Login social (opcional). O `GOOGLE_CLIENT_SECRET` **não** é usado (a validação é por ID token/`tokeninfo`) |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_FACEBOOK_APP_ID` | Login social no browser (**build time**). Têm de ser **iguais** a `GOOGLE_CLIENT_ID`/`FACEBOOK_APP_ID`: o backend valida o `aud` do token do Google contra o seu Client ID, por isso um ID diferente (ou um cliente apagado no Google Cloud) faz o login falhar |
| `PAYMENTS_MODE` | `simulated` (omissão) ou `live` — `live` usa a PaySuite e exige `PAYMENTS_API_KEY`; sem ela a API **não arranca** e, com `simulated`, o arranque em `prod` avisa que a loja **não** cobra online (o checkout esconde M-Pesa/e-Mola/cartão) |
| `PAYMENTS_API_KEY` / `PAYMENTS_WEBHOOK_SECRET` | Token da PaySuite (Settings → API Access) e chave que assina as notificações (`X-Signature`). Sem o segredo, os pedidos ficam presos em "Aguarda pagamento", porque a PaySuite confirma só por webhook |
| `PAYMENTS_WEBHOOK_URL` / `PAYMENTS_RETURN_URL` | URLs públicos da loja enviados em cada pagamento (notificação e regresso do cliente). Omitir usa a configuração de conta na PaySuite |
| `WHATSAPP_API_URL` / `WHATSAPP_API_TOKEN` | Canal WhatsApp (consumidor das preferências `notifWhatsapp*`). Provedor genérico: POST JSON `{to, message}` com Bearer opcional. Vazio = desligado (o email continua a ser o canal garantido; só contas com a preferência ligada recebem) |
| `WHATSAPP_ADMIN_PHONE` | Número do admin (só dígitos, com indicativo). Recebe por WhatsApp o aviso de pedido em "Aguarda pagamento" que ficou sem link do gateway — além do email para `ADMIN_EMAIL`. Vazio = só email |
| `AUDIT_WEBHOOK_URL` | Export opcional dos eventos de auditoria para um SIEM/endpoint próprio (POST JSON assíncrono; falha aberta). Vazio = só log local |
| `NEXT_PUBLIC_API_BASE_URL` | URL da API consumido pelo frontend |
| `APP_COOKIE_SECURE` | Cookies `Secure` (obrigatório `true` com HTTPS; `false` só enquanto a loja servir HTTP) |
| `APP_DOMAIN` | Domínio público do TLS. Se não for definido é derivado de `APP_BASE_URL` |
| `CERTBOT_CERTS`, `CERTBOT_WWW` | Pastas dos certificados e do webroot do certbot (por omissão `./certbot/conf` e `./certbot/www`) |
| `NGINX_CONF` | Conf do nginx a montar. Por omissão a HTTP (`./nginx/conf.d/norteshopmoz.conf`); com HTTPS o `deploy.sh` gera-a de `nginx/nginx.conf.template` |
| `SESSION_IDLE_TIMEOUT_MINUTES` | Inatividade máxima de uma sessão, imposta pelo servidor (Redis) |
| `DB_POOL_SIZE` | Ligações do pool JDBC (omissão **20**; o Hikari usava 10 contra 200 threads do Tomcat — uma base de dados lenta deixava a loja inteira à espera) |
| `DB_POOL_MIN_IDLE`, `DB_POOL_CONNECTION_TIMEOUT_MS` | Ligações mínimas (5) e espera máxima por uma ligação (10 s) |
| `REDIS_TIMEOUT` | Timeout de cada comando ao Redis (omissão **1s**); é o custo por chamada enquanto o Redis estiver pendurado |
| `ORDERS_MAX_PER_CONTACT`, `ORDERS_CONTACT_WINDOW_MINUTES` | Teto de pedidos por contacto (email/telefone) e janela — protege o stock e o email sem punir CGNAT |
| `ORDERS_MAX_GLOBAL_PER_HOUR` | Travão global de anomalia (pedidos criados por hora) |
| `ORDERS_RETENTION_DAYS` | Expurgo de pedidos terminais mais antigos que N dias (omissão **730**; **0 = desligado**; nunca apaga pedidos em curso) |
| `BACKUP_DIR` | Destino dos dumps (pré-deploy e os do cron) |
| `BACKUP_S3_BUCKET` / `OFFSITE_BACKUP_CMD` | Destino de backup **off-site** — o `deploy.sh` só avança depois de confirmar uma cópia **fora do VPS** (um dump só no host que pode falhar não é backup). Forçar sem ele (não recomendado): `SKIP_OFFSITE_BACKUP=1` |
| `GRAFANA_ADMIN_PASSWORD` | Password do Grafana (obrigatória desde que a stack de monitorização fechou as portas) |
| `ALERT_WEBHOOK_URL` | Destino das notificações de alerta (qualquer webhook). **Obrigatório** para subir o Alertmanager (`--profile alerting`) |

⚠️ **Em produção não há fallbacks inseguros** — todas as variáveis marcadas como obrigatórias têm de estar definidas.

## 🧪 Testes

```bash
# Backend (H2 em memória + Redis local em localhost:6379 nos testes de
# contexto; Testcontainers/Docker nos testes de integração)
cd backend && mvn test

# Frontend — unitários e E2E
cd frontend
npm run test          # Vitest
npm run test:e2e      # Playwright

# Invariantes de produção (config, não código)
./scripts/hardening-check.sh
```

## 🔄 CI/CD

O pipeline (`.github/workflows/ci.yml`) corre em cada push/PR para `main`/`develop`:

| Job | O que faz |
|---|---|
| Backend – Test & Build | `mvn test` + package (H2 em memória + Redis efémero do CI) |
| Frontend – Test & Build | Lint + Vitest + build Next.js |
| CodeQL (java/javascript) | Análise estática de segurança |
| Secret Scanning | TruffleHog no histórico completo |
| Security Scans | Trivy + OWASP Dependency Check → GitHub Security |
| Validate Docker Compose | Validação dos ficheiros compose + `scripts/hardening-check.sh` |
| Integration – E2E & API contract | Sobe PostgreSQL + Redis efémeros do CI, a API e o build do Next; corre os **7 specs do Playwright** e o `backend/scripts/validate-api.mjs` contra a API |
| Build & Push Docker | Publica imagens em `ghcr.io/<owner>/norteshopmoz-{api,frontend}` |

## 🚢 Produção (VPS + Supabase + Upstash)

```bash
cp .env.prod.example .env.prod    # preenche TODAS as variáveis obrigatórias
./deploy.sh prod                  # build + backup + up (docker-compose.prod.yml)
```

Arquitetura:

- **VPS**: `nginx` (80/443) → `frontend` (Next.js :3000) + `api` (Spring Boot
  :8080). A API fica publicada só em `127.0.0.1:8080`; o acesso público é pelo
  nginx em `/api/...`.
- **Base de dados**: PostgreSQL gerido no **Supabase** (`DB_URL`). Não há
  contentor `db` no VPS.
- **Redis**: **Upstash** (`REDIS_HOST/REDIS_PORT/REDIS_PASSWORD`, TLS
  obrigatório). Não há contentor `redis`/`redis-cache` no VPS.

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

### Deploy na Vercel

A loja Next.js vive em `frontend/` e o projeto da Vercel tem o **Root Directory**
apontado para esse diretório (Settings → Build and Deployment), por isso a
configuração do deployment vive em `frontend/vercel.json`, ao lado do
`package.json` — e **não** na raiz do repositório.

Com o Root Directory definido, o build corre dentro dele e não alcança nada
acima: a documentação da Vercel diz que a app «will not be able to access files
outside of that directory» e que não se pode usar `..` para subir um nível. Um
`vercel.json` (ou um script) na raiz não serve, portanto: foi o que produziu
`bash: scripts/vercel-install.sh: No such file or directory` (exit 127) enquanto
a configuração ainda estava na raiz — o comando era lido, mas executava já
dentro do Root Directory, onde `scripts/` não existe.

| Campo | Porquê |
|---|---|
| `framework: nextjs` | fixa o preset; sem ele a deteção podia cair em «Other» e perdia-se o SSR e o middleware |
| `installCommand: npm ci --include=dev` | `tailwind`, `postcss` e `typescript` são devDependencies e o `next build` precisa delas |
| `buildCommand: npm run build` | igual ao do `Dockerfile` |
| `outputDirectory: .next` | fixa o output do Root Directory (`frontend/.next`). Sem isto, uma definição antiga `frontend/.next` no painel faz a Vercel procurar `frontend/frontend/.next` |

O `output: 'standalone'` do `next.config.ts` é para o Docker: o `next build`
continua a escrever o `.next` normal (`BUILD_ID`, `static/`, `server/`) e é esse
que a Vercel empacota.

O `installCommand`, o `buildCommand` e o `outputDirectory` deste ficheiro
**substituem** os valores correspondentes do painel. Em particular, o
`outputDirectory: .next` corrige o caso em que o painel ainda tem
`frontend/.next` (do desenho em que a raiz do repositório era o Root Directory):
com Root Directory=`frontend/`, esse valor resolve para
`frontend/frontend/.next` e o build falha com `NEXT_OUTPUT_DIR_MISSING`.

O `output: 'standalone'` do `next.config.ts` é para o Docker: na Vercel só é
ativado fora dela (`process.env.VERCEL`), porque no Next 16.3 o adapter da
Vercel rebenta com `output: 'standalone'`.

As variáveis públicas (`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SITE_URL`,
`NEXT_PUBLIC_APP_URL`) têm de existir como env vars do projeto na Vercel: sem
elas o bundle cai no `http://localhost:8080` por omissão. Para o browser falar
com a API na mesma origem (necessário para cookies `SameSite=Lax`), define
`NEXT_PUBLIC_API_BASE_URL=https://<loja>` e `API_PROXY_TARGET=https://api.<loja>`;
o `next.config.ts` reescreve `/api/*` e `/uploads/*` para o backend. Para o SSR
não passar pelo domínio público, define `API_INTERNAL_BASE_URL=https://api.<loja>`.

O rewrite é autenticado: define `API_PROXY_SECRET` na Vercel com o mesmo valor
da env var `PROXY_TOKEN` no Railway (a API vive em
`https://<serviço>.up.railway.app`, criada a partir do repo GitHub com
Root Directory=`backend` e config `backend/railway.json`). A middleware acrescenta
`X-Proxy-Token` e a API só aceita o `X-Real-IP` (IP do visitante enviado pela
Vercel) quando esse segredo confere; sem isto, pedidos diretos podiam forjar o
header e fugir ao rate limit. No Railway, `CLIENT_IP_HEADER=X-Real-IP`.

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
- Roda segredos periodicamente — ver [`SECRET_ROTATION.md`](SECRET_ROTATION.md)
- O pipeline bloqueia pushes com segredos detectados (TruffleHog) e vulnerabilidades críticas (Trivy/CodeQL)
- **O checkout é público** (`POST /api/orders`, aceita convidados, sem CSRF). Cada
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
